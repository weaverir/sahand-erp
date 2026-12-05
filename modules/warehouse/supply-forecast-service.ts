import 'server-only';
import type {Prisma} from '@/generated/prisma/client';
import {prisma} from '@/libs/prisma';
import {checkPermission} from '@/modules/permissions/access-control';
import {getLeaveReviewerContext} from '@/modules/attendance/leave-reviewer-context';
import {DeskError} from '@/modules/sales/order-policy';
import {SUPPLY_VIEW} from './production-supply-policy';
import {MRP_PURCHASE_GRANTS} from './mrp-purchase-policy';
import {loadSupplyProgress} from './production-supply-progress-service';
import {FORECAST_ACTION,FORECAST_ENTITY,SupplyForecastError,forecastState,parseForecast,tehranDay,validDay,dayDifference,forecastQuantity} from './supply-forecast-policy';
export async function canManageSupplyForecast(tx:Prisma.TransactionClient,actor:string,now:Date){
  const ctx=await getLeaveReviewerContext(tx,actor,now);
  if(!ctx?.roleKeys.has('ceo'))return false;
  for(const permission of MRP_PURCHASE_GRANTS){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||g.isSystemAdmin||!g.scopes.includes('ALL'))return false;}
  return true;
}
async function latest(tx:Prisma.TransactionClient,id:string){
  const row=await tx.auditLog.findFirst({where:{entityType:FORECAST_ENTITY,entityId:id,action:FORECAST_ACTION},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,createdAt:true,details:true}});
  if(!row)return null;
  const d=row.details;
  if(!d||typeof d!=='object'||Array.isArray(d)||!(d.eta===null||validDay(d.eta))||typeof d.note!=='string'||typeof d.observedShortage!=='string')throw new SupplyForecastError('سابقه تخمین تأمین نامعتبر است.',409);
  forecastQuantity(d.observedShortage);
  return {revision:row.id,eta:d.eta,note:d.note,at:row.createdAt.toISOString(),observedShortage:d.observedShortage};
}
export async function readSupplyForecast(actor:string,id:string){
  return prisma.$transaction(async tx=>{
    const now=new Date(),progress=await loadSupplyProgress(tx,actor,id),record=await latest(tx,id);
    return {record,canEdit:await canManageSupplyForecast(tx,actor,now),state:forecastState(progress.requiredBy,record?.eta??null,tehranDay(now),progress.shortage,record?.observedShortage),hasShortage:forecastQuantity(progress.shortage)>BigInt(0),today:tehranDay(now)};
  },{isolationLevel:'RepeatableRead',timeout:20000});
}
export async function saveSupplyForecast(actor:string,raw:unknown){
  const now=new Date(),command=parseForecast(raw,now);
  return prisma.$transaction(async tx=>{
    if(!await canManageSupplyForecast(tx,actor,now))throw new SupplyForecastError('ثبت تخمین فقط برای مدیرعامل دارای مجوز سراسری تأمین مجاز است.',403);
    const progress=await loadSupplyProgress(tx,actor,command.requestId),old=await latest(tx,command.requestId);
    if((old?.revision??null)!==command.expectedRevision)throw new SupplyForecastError('تخمین تغییر کرده است؛ صفحه را تازه کنید.',409);
    if(forecastQuantity(progress.shortage)<=BigInt(0))throw new SupplyForecastError('کسری جاری وجود ندارد؛ تخمین جدید ثبت نمی‌شود.',409);
    // Immutable revision; do not mutate stock, the original supply request, purchase or APS.
    const row=await tx.auditLog.create({data:{actorUserId:actor,entityType:FORECAST_ENTITY,entityId:command.requestId,action:FORECAST_ACTION,details:{eta:command.eta,note:command.note,previousRevision:old?.revision??null,observedShortage:progress.shortage,requiredBy:progress.requiredBy}},select:{id:true}});
    return {revision:row.id,state:forecastState(progress.requiredBy,command.eta,tehranDay(now),progress.shortage)};
  },{isolationLevel:'Serializable',timeout:20000});
}
/** Bounded current-work scan, not historical notification delivery. */
export async function supplyForecastAlerts(tx:Prisma.TransactionClient,actor:string,now:Date){
  if(!await canManageSupplyForecast(tx,actor,now))return {allowed:false,limited:false,alerts:[]};
  const rows=await tx.productionSupplyRequest.findMany({where:{OR:[{release:{review:{salesOrder:{status:{in:['CONFIRMED','IN_PRODUCTION']},lines:{some:{workOrders:{some:{status:{in:['RELEASED','IN_PROGRESS','PAUSED']}}}}}}}}},{stockWorkOrder:{status:{in:['RELEASED','IN_PROGRESS','PAUSED']},stockProductionRequestId:{not:null}}}]},orderBy:[{requiredBy:'asc'},{id:'asc'}],take:6,select:{id:true,createdAt:true,itemSku:true,stockWorkOrder:{select:{orderNumber:true}},release:{select:{review:{select:{salesOrder:{select:{orderNumber:true}}}}}}}});
  const alerts:{id:string;sku:string;orderNumber:string;revision:string|null;state:ReturnType<typeof forecastState>;at:Date}[]=[];
  let limited=rows.length>5;
  for(const r of rows.slice(0,5)){
    try{
      const p=await loadSupplyProgress(tx,actor,r.id),record=await latest(tx,r.id),state=forecastState(p.requiredBy,record?.eta??null,tehranDay(now),p.shortage,record?.observedShortage);
      if(state!=='NO_SHORTAGE'&&state!=='EARLY')alerts.push({id:r.id,sku:r.itemSku,orderNumber:r.release?.review.salesOrder.orderNumber??r.stockWorkOrder?.orderNumber??"مرجع نامعتبر",revision:record?.revision??null,state,at:record?new Date(record.at):r.createdAt});
    }catch(e){if(e instanceof DeskError||e instanceof SupplyForecastError){limited=true;continue;}throw e;}
  }
  return {allowed:true,limited,alerts};
}

/** Read-only date evidence; no purchase details, notes or unsupported assertion of stock. */
async function readDateProjection(tx:Prisma.TransactionClient,rows:readonly {id:string;itemSku:string;itemName:string;requiredBy:Date;salesOrderId:string|null;stockWorkOrderId?:string|null;stockWorkOrder?:{orderNumber:string}|null;release:{review:{salesOrder:{orderNumber:string}}}|null}[]){
  return Promise.all(rows.map(async r=>{
    const requiredBy=r.requiredBy.toISOString().slice(0,10);
    const base={id:r.id,sku:r.itemSku,name:r.itemName,salesOrderId:r.salesOrderId,stockWorkOrderId:r.stockWorkOrderId??null,orderNumber:r.release?.review.salesOrder.orderNumber??r.stockWorkOrder?.orderNumber??"مرجع نامعتبر",requiredBy};
    if(Boolean(r.salesOrderId)===Boolean(r.stockWorkOrderId)||Boolean(r.release)!==Boolean(r.salesOrderId)||Boolean(r.stockWorkOrder)!==Boolean(r.stockWorkOrderId))return {...base,eta:null,updatedAt:null,days:null,invalid:true};
    try{const e=await latest(tx,r.id);return {...base,eta:e?.eta??null,updatedAt:e?.at??null,days:e?.eta?dayDifference(requiredBy,e.eta):null,invalid:false};}
    catch(e){if(!(e instanceof SupplyForecastError))throw e;return {...base,eta:null,updatedAt:null,days:null,invalid:true};}
  }));
}
const dateSelect={id:true,itemSku:true,itemName:true,salesOrderId:true,stockWorkOrderId:true,stockWorkOrder:{select:{orderNumber:true}},requiredBy:true,release:{select:{review:{select:{salesOrder:{select:{orderNumber:true}}}}}}} as const;
async function hasGlobal(tx:Prisma.TransactionClient,actor:string,permissions:readonly string[]){
  for(const permission of permissions){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))return false;}return true;
}
export async function readSupplyForecastIndex(actor:string,ids:readonly string[]){
  if(ids.length>30||!ids.length)return [];
  return prisma.$transaction(async tx=>{
    if(!await hasGlobal(tx,actor,SUPPLY_VIEW))throw new SupplyForecastError('مجوز مشاهده تأمین لازم است.',403);
    const rows=await tx.productionSupplyRequest.findMany({where:{id:{in:[...ids]}},select:dateSelect,take:30});
    return readDateProjection(tx,rows);
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
export async function readApsSupplyForecasts(actor:string,workOrderIds:readonly string[]){
  return prisma.$transaction(async tx=>{
    if(!await hasGlobal(tx,actor,['production.work_order.view','production.aps.view','warehouse.stock.view','items.items.view']))return {allowed:false,limited:false,rows:[]};
    if(!workOrderIds.length||workOrderIds.length>200)return {allowed:true,limited:workOrderIds.length>200,rows:[]};
    const orders=await tx.workOrder.findMany({where:{id:{in:[...workOrderIds]},status:{in:['RELEASED','IN_PROGRESS']}},select:{id:true,orderNumber:true,salesOrderLine:{select:{salesOrderId:true}}},take:200});
    const ids=[...new Set(orders.flatMap(o=>o.salesOrderLine?[o.salesOrderLine.salesOrderId]:[]))];
    const requests=await tx.productionSupplyRequest.findMany({where:{OR:[{salesOrderId:{in:ids}},{stockWorkOrderId:{in:orders.map(o=>o.id)}}]},select:dateSelect,orderBy:[{requiredBy:'asc'},{id:'asc'}],take:31});
    const rows=await readDateProjection(tx,requests.slice(0,30));
    return {allowed:true,limited:requests.length>30,rows:rows.map(r=>({...r,workOrders:orders.filter(o=>r.stockWorkOrderId?o.id===r.stockWorkOrderId:o.salesOrderLine?.salesOrderId===r.salesOrderId).map(o=>o.orderNumber)}))};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
