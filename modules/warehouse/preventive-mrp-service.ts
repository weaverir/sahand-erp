import 'server-only';
import type {Prisma} from '@/generated/prisma/client';
import {prisma} from '@/libs/prisma';
import {checkPermission} from '@/modules/permissions/access-control';
import {canManageSupplyForecast} from './supply-forecast-service';
import {PREVENTIVE_ACTION,PREVENTIVE_ENTITY,PREVENTIVE_ID,PreventiveMrpError,parsePreventiveRegistry,parsePreventiveCommand,applyPreventiveCommand,profileKey} from './preventive-mrp-config';
import {readPreventiveSnapshot,readPreventivePurchases} from './preventive-mrp-reader';
const where={entityType:PREVENTIVE_ENTITY,entityId:PREVENTIVE_ID,action:PREVENTIVE_ACTION} as const;
async function registry(tx:Prisma.TransactionClient){const row=await tx.auditLog.findFirst({where,orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,createdAt:true,details:true}});if(!row)return {revision:null,at:null,profiles:[] as ReturnType<typeof parsePreventiveRegistry>};try{return {revision:row.id,at:row.createdAt,profiles:parsePreventiveRegistry(row.details)};}catch{throw new PreventiveMrpError('سوابق تنظیمات تأمین ناسازگار است.',409);}}
const readGrants=['production.work_order.view','warehouse.stock.view','items.items.view'] as const;
async function hasGlobal(tx:Prisma.TransactionClient,actor:string,permissions:readonly string[]){for(const permission of permissions){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||g.isSystemAdmin||!g.scopes.includes('ALL'))return false;}return true;}
async function requireRead(tx:Prisma.TransactionClient,actor:string){if(!await hasGlobal(tx,actor,readGrants))throw new PreventiveMrpError('مجوز سراسری مشاهده تولید، کالا و موجودی لازم است.',403);}
/** Advisory APS bridge. Caller owns the read transaction; no private settings or purchase details returned. */
export async function readPreventiveReadinessInTransaction(tx:Prisma.TransactionClient,actor:string,now:Date){
  await requireRead(tx,actor);
  const settings=await registry(tx);
  const snapshot=await readPreventiveSnapshot(tx,settings.profiles,now);
  return {today:snapshot.today,workOrderLinks:snapshot.workOrderLinks,readiness:snapshot.readiness.map(r=>({origin:r.origin,orderId:r.orderId,orderNumber:r.orderNumber,state:r.state,readyDay:r.readyDay}))};
}
export async function savePreventiveProfile(actor:string,raw:unknown){
  const command=parsePreventiveCommand(raw);
  return prisma.$transaction(async tx=>{
    const now=new Date();if(!await canManageSupplyForecast(tx,actor,now))throw new PreventiveMrpError('ثبت سیاست تأمین فقط برای مدیرعامل دارای مجوزهای سراسری مجاز است.',403);
    const current=await registry(tx);
    if(current.revision!==command.expectedRevision)throw new PreventiveMrpError('تنظیمات تغییر کرده است؛ صفحه را تازه کنید.',409);
    if(command.action==='UPSERT'){
      const p=command.profile;
      const [item,location]=await Promise.all([tx.item.findUnique({where:{id:p.itemId},select:{isActive:true,baseUnit:true}}),tx.stockLocation.findUnique({where:{id:p.locationId},select:{isActive:true,warehouse:{select:{isActive:true}}}})]);
      if(!item?.isActive||item.baseUnit!==p.unit||!location?.isActive||!location.warehouse.isActive)throw new PreventiveMrpError('کالا، واحد یا محل برداشت معتبر نیست.',409);
    }
    const profiles=applyPreventiveCommand(current.profiles,command);
    // Only configuration evidence is appended, never purchase, stock, reservations or production.
    const result=await tx.auditLog.create({data:{...where,actorUserId:actor,details:{profiles}},select:{id:true}});
    return {revision:result.id};
  },{isolationLevel:'Serializable',timeout:15000});
}
const selectedId=(x:unknown)=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)?x:null;
export async function readPreventiveDashboard(actor:string,rawItem:unknown,rawLocation:unknown){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireRead(tx,actor);const canEdit=await canManageSupplyForecast(tx,actor,now),settings=await registry(tx);
    const snapshot=await readPreventiveSnapshot(tx,settings.profiles,now);
    const itemId=selectedId(rawItem),locationId=selectedId(rawLocation);
    const selected=itemId&&locationId?snapshot.forecasts.find(r=>r.profile.itemId===itemId&&r.profile.locationId===locationId)??null:snapshot.forecasts[0]??null;
    const canViewPurchases=await hasGlobal(tx,actor,['warehouse.purchase_request.view','warehouse.purchase_order.view']);
    let purchases:null|Awaited<ReturnType<typeof readPreventivePurchases>>=null,purchaseError=false;
    if(selected&&canViewPurchases){try{purchases=await readPreventivePurchases(tx,selected.profile.itemId);}catch{purchaseError=true;}}
    // Options are only for editors; no sensitive purchase price/supplier/customer details.
    const items=canEdit?await tx.item.findMany({where:{isActive:true},orderBy:[{sku:'asc'},{id:'asc'}],take:1001,select:{id:true,sku:true,name:true,baseUnit:true}}):[];
    const locations=canEdit?await tx.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},orderBy:[{code:'asc'},{id:'asc'}],take:201,select:{id:true,code:true,name:true,warehouse:{select:{name:true}}}}):[];
    const optionsLimited=items.length>1000||locations.length>200;
    return {canEdit,canViewPurchases,revision:settings.revision,profiles:settings.profiles,snapshot,selected,purchases,purchaseError,optionsLimited,items:items.slice(0,1000),locations:locations.slice(0,200)};
  },{isolationLevel:'RepeatableRead',timeout:20000});
}
export const PREVENTIVE_LABELS={OK:'در افق تقاضای ثبت‌شده کسری پیش‌بینی نشد',MONITOR:'پایش؛ هنوز زمان اقدام نرسیده',ACTION_DUE:'زمان اقدام برای تأمین',STOP_RISK:'ریسک توقف تولید قبل از تأمین',QUANTITY_OUTSIDE_PROFILE:'مقدار موردنیاز خارج از بازه تأمین تعریف‌شده'} as const;
export async function preventiveSupplyAlerts(tx:Prisma.TransactionClient,actor:string,now:Date){
  if(!await canManageSupplyForecast(tx,actor,now))return {allowed:false,limited:false,alerts:[]};
  const s=await registry(tx);
  let snapshot:Awaited<ReturnType<typeof readPreventiveSnapshot>>;
  try{snapshot=await readPreventiveSnapshot(tx,s.profiles,now);}catch(e){if(!(e instanceof PreventiveMrpError))throw e;return {allowed:true,limited:true,alerts:[{identity:['PREVENTIVE_DATA_ERROR',e.message],title:'پایش تأمین به دلیل ناسازگاری یا سقف داده‌ها کامل نشد؛ بررسی دستی لازم است.',at:s.at??new Date(now.toISOString().slice(0,10)+'T00:00:00Z'),urgent:true,overdue:false}]};}
  const alerts:{identity:string[];title:string;at:Date;urgent:boolean;overdue:boolean}[]=[];
  const when=s.at??new Date(now.toISOString().slice(0,10)+'T00:00:00Z');
  for(const r of snapshot.forecasts){
    const key=profileKey(r.profile.itemId,r.profile.locationId),data=r.result;
    if(!data){alerts.push({identity:[key,'DATA_ERROR',r.error??'unknown'],title:`بررسی شواهد تأمین لازم است — ${r.sku} / ${r.location}`,at:when,urgent:true,overdue:false});continue;}
    if(data.timing?.invalid)alerts.push({identity:[key,'APS_TIMING_REVIEW'],title:`بررسی تاریخ برنامه مصوب لازم است — ${r.sku} / ${r.location}؛ مهلت تأمین با مبنای محافظه‌کارانه محاسبه شده است.`,at:when,urgent:true,overdue:false});
    if(data.status==='OK'||data.status==='MONITOR')continue;
    // Stable receipt identity: changes to risk, quantity, or deadline create a new notification.
    alerts.push({identity:[key,data.status,data.suggestedQuantity,data.actionBy??'',data.firstShortage??''],title:`${PREVENTIVE_LABELS[data.status]} — ${r.sku} / ${r.location}؛ نیاز ناخالص ${data.suggestedQuantity} ${data.unit}`,at:when,urgent:true,overdue:data.status==='STOP_RISK'||(data.actionBy!==null&&data.actionBy<snapshot.today)});
  }
  for(const m of snapshot.missing)alerts.push({identity:[profileKey(m.itemId,m.locationId),'MISSING_PROFILE'],title:`مدت و مقدار تأمین تعریف نشده — ${m.sku}`,at:m.at,urgent:true,overdue:false});
  if(snapshot.unsupportedCount)alerts.push({identity:['UNSUPPORTED_ACTIVE',String(snapshot.unsupportedCount)],title:'بخشی از دستورات فعال فاقد سند آزادسازی قابل تطبیق است؛ پیش‌بینی کامل نیست.',at:when,urgent:true,overdue:false});
  // All configured profiles are checked. The existing feed is bounded; show a stable summary if needed.
  const sorted=alerts.sort((a,b)=>Number(b.overdue)-Number(a.overdue)||Number(b.urgent)-Number(a.urgent)||JSON.stringify(a.identity).localeCompare(JSON.stringify(b.identity)));
  const limited=sorted.length>50;
  const visible=limited?[...sorted.slice(0,49),{identity:['MORE_PREVENTIVE',String(sorted.length)],title:`${sorted.length} مورد تأمین نیازمند بررسی است؛ همه موارد در کارتابل تأمین پیشگیرانه`,at:when,urgent:true,overdue:false}]:sorted;
  return {allowed:true,limited,alerts:visible};
}

/** Same guarded read as the preventive dashboard, without purchase details or edit options. */
export async function readPreventiveOverviewInTransaction(tx:Prisma.TransactionClient,actor:string,now:Date){
  await requireRead(tx,actor);
  const settings=await registry(tx);
  return readPreventiveSnapshot(tx,settings.profiles,now);
}
