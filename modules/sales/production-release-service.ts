import 'server-only';
import { createHash } from 'node:crypto';
import { initialSupplyRequests } from '@/modules/warehouse/production-supply-policy';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { DeskError } from './order-policy';
import { assertPreReleaseState } from './pre-release-assessment-policy';
import { allocateFinishedStock, SALES_FINISHED_REFERENCE, aggregateKitNeeds, assertReleaseState, compareNeeds, planWholeKitCoverage, parseRelease, RELEASE_GRANT, RELEASE_LIMITS, RELEASE_VIEW } from './production-release-policy';
import { prepareKitInTransaction, MaterialKitError } from '@/modules/warehouse/material-kit-service';
import { KIT_MEASURED_UNIT_SET } from '@/modules/warehouse/material-kit-policy';
import { parseStockDecimal, formatStockDecimal } from '@/modules/warehouse/stock-availability-policy';
import { verifiedMeasurementRemaining } from '@/modules/warehouse/stock-measurement-policy';
const fail=(message:string,status=409):never=>{throw new DeskError(message,status);};
const writeGrants=[RELEASE_GRANT,'production.work_order.create'] as const;
async function global(tx:Prisma.TransactionClient,actor:string,key:string){const g=await checkPermission({userId:actor,permission:key},tx);return g.allowed&&g.scopes.includes('ALL');}
async function requireAll(tx:Prisma.TransactionClient,actor:string,keys:readonly string[]){for(const key of keys)if(!await global(tx,actor,key))fail('مجوز سراسری لازم است.',403);}
function day(date:Date|null){return date?.toISOString().slice(0,10)??null;}
function tehranDay(now:Date){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');}
async function loadOrder(tx:Prisma.TransactionClient,actor:string,orderId:string,now:Date,allocateFinished=false,advisoryStart?:string){
  const r=await tx.salesProductionReview.findUnique({where:{salesOrderId:orderId},select:{salesOrderId:true,stage:true,revision:true,createdByUserId:true,salesActorId:true,proposedStart:true,proposedDelivery:true,release:{select:{salesOrderId:true}},salesOrder:{select:{orderNumber:true,status:true,requestedDeliveryDate:true,customer:{select:{isActive:true}},lines:{orderBy:{lineNumber:'asc'},take:11,select:{id:true,lineNumber:true,quantity:true,itemId:true,item:{select:{id:true,name:true,sku:true,itemType:true,baseUnit:true,isActive:true,productProfile:{select:{id:true}}}},workOrders:{select:{id:true},take:1},deliveryLines:{select:{id:true},take:1}}}}}}});
  if(!r)return fail('سفارش یافت نشد.',404);
  const start=advisoryStart??day(r.proposedStart),delivery=advisoryStart===undefined?day(r.proposedDelivery):day(r.salesOrder.requestedDeliveryDate);
  if(advisoryStart!==undefined)assertPreReleaseState({stage:r.stage,revision:r.revision,status:r.salesOrder.status,createdByUserId:r.createdByUserId,salesActorId:r.salesActorId,released:!!r.release,start:advisoryStart,requested:delivery},actor,tehranDay(now));
  else assertReleaseState({stage:r.stage,revision:r.revision,status:r.salesOrder.status,createdByUserId:r.createdByUserId,salesActorId:r.salesActorId,released:!!r.release,start,delivery},actor,tehranDay(now));
  if(!start||!delivery)return fail('موعد پیشنهادی نامعتبر است.');
  if(!r.salesOrder.customer.isActive||r.salesOrder.lines.length<1||r.salesOrder.lines.length>10)return fail('مشتری یا ردیف‌های سفارش نامعتبر هستند.');
  if(new Set(r.salesOrder.lines.map(l=>l.itemId)).size!==r.salesOrder.lines.length)return fail('محصول تکراری در سفارش.');
  if(r.salesOrder.lines.some(l=>!l.item.isActive||l.item.itemType!=='FINISHED_GOOD'||l.item.baseUnit!=='PIECE'||(!allocateFinished&&!l.item.productProfile)||l.workOrders.length||(allocateFinished&&l.deliveryLines?.length)))return fail('محصول شمارشی فعال با پروفایل ساخت و بدون دستور تولید قبلی لازم است.');
  return {r,start,delivery};
}
async function makePlan(tx:Prisma.TransactionClient,actor:string,orderId:string,locationId:string,now:Date,allocateFinished=false,advisoryStart?:string){
  const {r,start,delivery}=await loadOrder(tx,actor,orderId,now,allocateFinished,advisoryStart);
  const location=await tx.stockLocation.findFirst({where:{id:locationId,isActive:true,warehouse:{isActive:true}},select:{id:true,name:true,code:true,warehouse:{select:{name:true}}}});
  if(!location)return fail('محل انبار فعال نیست.',404);
  const productIds=r.salesOrder.lines.map(l=>l.itemId);
  const finished=allocateFinished?[]:await tx.stockBalance.findMany({where:{itemId:{in:productIds},status:'AVAILABLE',quantity:{gt:0},location:{isActive:true,warehouse:{isActive:true}}},select:{itemId:true},distinct:['itemId'],take:11});
  const finishedIds=new Set(finished.map(f=>f.itemId));
  let finishedPlan:ReturnType<typeof allocateFinishedStock>|null=null;
  let finishedSnapshot:string|null=null;
  if(allocateFinished){
    const [stock,holds]=await Promise.all([
      tx.stockBalance.findMany({where:{itemId:{in:productIds},status:'AVAILABLE',quantity:{gt:0},location:{isActive:true,warehouse:{isActive:true}},batch:{qualityStatus:'APPROVED'}},take:RELEASE_LIMITS.rows+1,orderBy:{id:'asc'},select:{id:true,itemId:true,locationId:true,batchId:true,quantity:true,batch:{select:{itemId:true,qualityStatus:true}}}}),
      tx.stockReservation.findMany({where:{itemId:{in:productIds},isActive:true},take:RELEASE_LIMITS.rows+1,orderBy:{id:'asc'},select:{id:true,itemId:true,locationId:true,batchId:true,quantity:true,referenceType:true,referenceId:true}}),
    ]);
    if(stock.length>RELEASE_LIMITS.rows||holds.length>RELEASE_LIMITS.rows)return fail('تعداد رزروهای محصول آماده از سقف بررسی بیشتر است.');
    try{finishedPlan=allocateFinishedStock(r.salesOrder.lines.map(l=>({lineId:l.id,itemId:l.itemId,quantity:l.quantity.toString()})),stock.map(b=>{if(!b.batchId||b.batch?.itemId!==b.itemId||b.batch.qualityStatus!=='APPROVED')return fail('بچ محصول آماده نامعتبر است.');return {itemId:b.itemId,locationId:b.locationId,batchId:b.batchId,quantity:b.quantity.toString()};}),holds.map(h=>({...h,quantity:h.quantity.toString()})));}catch(e){return fail(e instanceof Error?e.message:'موجودی محصول آماده نامعتبر است.');}
    finishedSnapshot=createHash('sha256').update(JSON.stringify({stock:stock.map(b=>({...b,quantity:b.quantity.toString()})),holds:holds.map(h=>({...h,quantity:h.quantity.toString()}))})).digest('hex');
    if(finishedPlan.reduce((n,l)=>n+l.allocations.length,0)>200)return fail('تعداد بچ‌های تخصیص محصول آماده بیش از سقف مجاز است.');
  }
  const plannedStartAt=new Date(start+'T00:00:00+03:30'),plannedEndAt=new Date(delivery+'T23:59:59.999+03:30');
  const orders: {
    lineId: string;
    orderNumber: string;
    productProfileId: string;
    itemId: string;
    sku: string;
    name: string;
    quantity: string;
    bomVersionId: string;
    bomVersion: number;
    routingVersionId: string;
    routingVersion: number;
    materials: Parameters<typeof aggregateKitNeeds>[0][number]['materials'];
    routeSteps: {
      id: string;
      sequence: number;
      operationCode: string;
      operationName: string;
      workCenterCode: string | null;
      inputUnit: string | null;
      outputUnit: string | null;
      incomingMultiplier: string | null;
      requiresQC: boolean;
      independentQcRequired: boolean;
      operatorReview: boolean;
      qualityPlan: { required: boolean } | null;
    }[];
    finishedStockExists: boolean;
  }[]=[];
  for(const line of r.salesOrder.lines){
    const quantity=finishedPlan?.find(f=>f.lineId===line.id)?.toProduce??line.quantity.toString();
    if(quantity==='0')continue;
    const profile=line.item.productProfile;if(!profile)return fail('پروفایل ساخت تعریف نشده است.');
    const boms=await tx.bomVersion.findMany({where:{productProfileId:profile.id,status:'APPROVED',AND:[{OR:[{effectiveFrom:null},{effectiveFrom:{lte:now}}]},{OR:[{effectiveUntil:null},{effectiveUntil:{gt:plannedStartAt>now?plannedStartAt:now}}]}]},take:2,select:{id:true,versionNumber:true,status:true,lines:{orderBy:{sequence:'asc'},take:101,select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{sku:true,name:true,baseUnit:true,isActive:true}}}}}});
    const routes=await tx.routingVersion.findMany({where:{productProfileId:profile.id,status:'APPROVED'},take:2,select:{id:true,versionNumber:true,createdByUserId:true,approvedByUserId:true,approvedAt:true,steps:{orderBy:{sequence:'asc'},take:31,select:{id:true,sequence:true,operationCode:true,operationName:true,workCenterCode:true,inputUnit:true,outputUnit:true,incomingMultiplier:true,requiresQC:true,independentQcRequired:true,operatorReview:true,qualityPlan:{select:{required:true}}}}}});
    if(boms.length!==1||routes.length!==1)return fail(line.item.sku+': یک BOM مؤثر و یک مسیر مصوب لازم است.');
    const b=boms[0],route=routes[0];
    if(!b.lines.length||b.lines.length>100||b.lines.some(l=>l.isOptional||!l.componentItem.isActive||l.componentItemId===line.itemId))return fail(line.item.sku+': BOM ناقص، اختیاری، غیرفعال یا دارای مصرف خود است.');
    if(!route.createdByUserId||!route.approvedByUserId||route.createdByUserId===route.approvedByUserId||!route.approvedAt||route.approvedAt>now||!route.steps.length||route.steps.length>30||route.steps.at(-1)?.outputUnit!=='PIECE'||route.steps.some((s,i)=>s.sequence!==i+1||!s.inputUnit||!s.outputUnit||!s.workCenterCode||(s.independentQcRequired&&!s.qualityPlan?.required)||(s.operatorReview&&(s.requiresQC||i===route.steps.length-1))||(i===0?s.incomingMultiplier!==null:(route.steps[i-1].outputUnit===s.inputUnit)!==(s.incomingMultiplier===null))))return fail(line.item.sku+': مسیر مصوب با واحدها و کنترل کیفیت معتبر لازم است.');
    const materials=b.lines.map(l=>({itemId:l.componentItemId,sku:l.componentItem.sku,name:l.componentItem.name,unit:l.componentItem.baseUnit,perFinishedUnit:l.quantity.toString(),wastePercentage:l.wastePercentage.toString()}));
    orders.push({lineId:line.id,orderNumber:`WO-${r.salesOrder.orderNumber}-${line.lineNumber}`,productProfileId:profile.id,itemId:line.itemId,sku:line.item.sku,name:line.item.name,quantity,bomVersionId:b.id,bomVersion:b.versionNumber,routingVersionId:route.id,routingVersion:route.versionNumber,materials,routeSteps:route.steps.map(s=>({...s,incomingMultiplier:s.incomingMultiplier?.toString()??null})),finishedStockExists:finishedIds.has(line.itemId)});
  }
  let demand:ReturnType<typeof aggregateKitNeeds>;
  if(finishedPlan?.some(f=>f.allocated!=='0'&&orders.some(o=>o.materials.some(m=>m.itemId===f.itemId))))return fail('محصول رزروشده هم‌زمان ماده اولیه سفارش است؛ نیازمند برنامه‌ریزی جداگانه.');
  try{demand=orders.length?aggregateKitNeeds(orders.map(o=>({workOrderId:o.lineId,orderNumber:o.orderNumber,status:'RELEASED',plannedQuantity:o.quantity,bomStatus:'APPROVED',materials:o.materials}))):{plans:[],count:0,lines:0,needs:[]};}catch(e){return fail(e instanceof Error?e.message:'برنامه مواد نامعتبر است.');}
  const itemIds=demand.needs.map(n=>n.itemId);
  const [balances,reservations]=itemIds.length?await Promise.all([
    tx.stockBalance.findMany({where:{locationId,itemId:{in:itemIds},status:'AVAILABLE',quantity:{gt:0},batch:{qualityStatus:'APPROVED'}},take:RELEASE_LIMITS.rows+1,orderBy:[{itemId:'asc'},{batchId:'asc'}],select:{id:true,itemId:true,batchId:true,quantity:true,batch:{select:{itemId:true,qualityStatus:true}},measurements:{where:{status:'APPROVED'},take:2,select:{status:true,verifiedRemaining:true,unverifiedBookQuantity:true}}}}),
    tx.stockReservation.findMany({where:{locationId,itemId:{in:itemIds},isActive:true},take:RELEASE_LIMITS.rows+1,orderBy:{id:'asc'},select:{id:true,itemId:true,batchId:true,quantity:true}}),
  ]):[[],[]];
  if(balances.length>RELEASE_LIMITS.rows||reservations.length>RELEASE_LIMITS.rows)return fail('تعداد رکوردهای انبار از سقف بررسی بیشتر است.');
  const units=new Map(demand.needs.map(n=>[n.itemId,n.unit]));
  const eligible=balances.map(b=>{if(!b.batchId||b.batch?.itemId!==b.itemId)return fail('هویت بچ انبار نامعتبر است.');const cert=b.measurements.length===1?b.measurements[0]:null;const verified=KIT_MEASURED_UNIT_SET.has(units.get(b.itemId)??'')?verifiedMeasurementRemaining(b.quantity.toString(),cert?{status:cert.status,verifiedRemaining:cert.verifiedRemaining?.toString()??null,unverifiedBookQuantity:cert.unverifiedBookQuantity?.toString()??null}:null)??'0':b.quantity.toString();return {itemId:b.itemId,batchId:b.batchId,verified};});
  const active=reservations.map(r=>({...r,quantity:r.quantity.toString()}));
  let needs:ReturnType<typeof compareNeeds>;
  try{needs=compareNeeds(demand.needs,eligible,active);}catch(e){return fail(e instanceof Error?e.message:'موجودی نامعتبر است.');}
  const coverage=planWholeKitCoverage(demand.plans,needs);
  const partialReady=finished.length===0&&coverage.prepared>0&&coverage.prepared<coverage.total;
  const availableReady=finished.length===0&&coverage.prepared<coverage.total;
  const availableMaterials=needs.map(n=>({...n,reserved:formatStockDecimal(parseStockDecimal(n.required)-parseStockDecimal(n.shortage))}));
  const warnings=[...(finished.length?['برای بعضی محصولات موجودی آماده وجود دارد؛ مسیر تخصیص محصول آماده هنوز تکمیل نشده است.']:[]),...(needs.some(n=>n.shortage!=='0')?['مواد این محل برای تمام کیت‌ها کافی نیست. مواد موجود قابل رزرو هستند؛ کیت ناقص تا تکمیل مواد قابل خروج نیست. درخواست تأمین کسری هنگام تأیید تولید ثبت می‌شود.']:[])];
  const token=advisoryStart!==undefined?'':createHash('sha256').update(JSON.stringify({orderId,revision:r.revision,start,delivery,locationId,orders,needs,eligible,active,coverage,finishedPlan,finishedSnapshot})).digest('hex');
  return {finishedPlan,products:r.salesOrder.lines.map(l=>{const o=orders.find(o=>o.lineId===l.id);return {lineId:l.id,sku:l.item.sku,name:l.item.name,quantity:l.quantity.toString(),toProduce:o?.quantity??'0',bomVersion:o?.bomVersion??null,routingVersion:o?.routingVersion??null,finishedStockExists:finishedIds.has(l.itemId)};}),orderId,revision:r.revision,start,delivery,location,orders,needs,plans:demand.plans,kitCount:demand.count,coverage,partialReady,availableReady,availableMaterials,token,warnings,ready:warnings.length===0,plannedStartAt,plannedEndAt};
}
/** No release token or execution identity is returned for the pre-proposal assessment. */
export async function readPreReleasePlanInTransaction(tx:Prisma.TransactionClient,actor:string,q:{orderId:string;locationId:string|null;start:string},now:Date){
  await requireAll(tx,actor,RELEASE_VIEW);
  if(!q.locationId){
    const {r,delivery}=await loadOrder(tx,actor,q.orderId,now,false,q.start);
    const locations=await tx.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},select:{id:true,name:true,code:true,warehouse:{select:{name:true}}},orderBy:[{warehouseId:'asc'},{code:'asc'}],take:RELEASE_LIMITS.locations+1});
    if(locations.length>RELEASE_LIMITS.locations)return fail('فهرست محل برداشت از سقف بررسی بیشتر است.');
    return {kind:'options' as const,orderNumber:r.salesOrder.orderNumber,requested:delivery,locations};
  }
  const p=await makePlan(tx,actor,q.orderId,q.locationId,now,false,q.start);
  return {kind:'assessment' as const,requested:p.delivery,start:p.start,location:p.location,orders:p.orders,plans:p.plans,needs:p.needs,kitCount:p.kitCount,warnings:p.warnings};
}
export async function readProductionRelease(actor:string,q:{orderId:string;locationId:string|null;allocateFinished?:boolean}){
  return prisma.$transaction(async tx=>{
    await requireAll(tx,actor,RELEASE_VIEW);
    const now=new Date();
    const canApprove=(await Promise.all(writeGrants.map(key=>global(tx,actor,key)))).every(Boolean);
    if(q.locationId){const p=await makePlan(tx,actor,q.orderId,q.locationId,now,q.allocateFinished);return {kind:'preview' as const,canApprove,revision:p.revision,token:p.token,ready:p.ready,partialReady:p.partialReady,availableReady:p.availableReady,availableMaterials:p.availableMaterials,coverage:p.coverage,warnings:p.warnings,location:p.location,start:p.start,delivery:p.delivery,kitCount:p.kitCount,needs:p.needs,products:p.products,finishedPlan:p.finishedPlan};}
    const {r,start,delivery}=await loadOrder(tx,actor,q.orderId,now,q.allocateFinished);
    const [locations,users]=await Promise.all([tx.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},select:{id:true,name:true,code:true,warehouse:{select:{name:true}}},orderBy:[{warehouseId:'asc'},{code:'asc'}],take:RELEASE_LIMITS.locations+1}),canApprove?tx.user.findMany({where:{isActive:true,accessLevel:'ERP',employeeAssignments:{some:{status:'ACTIVE'}}},select:{id:true,fullName:true,username:true},orderBy:[{fullName:'asc'},{id:'asc'}],take:RELEASE_LIMITS.receivers+1}):[]]);
    if(locations.length>RELEASE_LIMITS.locations||users.length>RELEASE_LIMITS.receivers)return fail('فهرست محل یا تحویل‌گیرنده از سقف بررسی بیشتر است.');
    const receivers=(await Promise.all(users.map(async user=>({user,allowed:(await checkPermission({userId:user.id,permission:'production.work_order.view'},tx)).allowed})))).filter(x=>x.allowed).map(x=>x.user);
    return {kind:'options' as const,canApprove,revision:r.revision,start,delivery,locations,receivers};
  },{isolationLevel:'RepeatableRead',timeout:20000});
}
export async function approveProductionRelease(actor:string,raw:unknown){
  const input=parseRelease(raw);
  try{return await prisma.$transaction(async tx=>{
    await requireAll(tx,actor,[...RELEASE_VIEW,...writeGrants]);
    const p=await makePlan(tx,actor,input.orderId,input.locationId,new Date(),input.allocateFinished);
    if(p.revision!==input.revision||p.token!==input.token)return fail('نسخه یا موجودی تغییر کرده است؛ دوباره پیش‌نمایش بگیرید.');
    const reserveAvailable=input.mode==='RESERVE_AVAILABLE';
    const partial=input.mode==='PARTIAL_KITS';
    if(reserveAvailable?!p.availableReady:partial?!p.partialReady:!p.ready)return fail(p.warnings.join(' ')||'نوع رزرو با پیش‌نمایش تطابق ندارد.');
    const preparedCount=(partial||reserveAvailable)?p.coverage.prepared:p.kitCount;
    const receiver=p.kitCount?await tx.user.findFirst({where:{id:input.receiverId,isActive:true,accessLevel:'ERP',employeeAssignments:{some:{status:'ACTIVE'}}},select:{id:true}}):null;
    if(p.kitCount&&(!receiver||!(await checkPermission({userId:input.receiverId,permission:'production.work_order.view'},tx)).allowed))return fail('تحویل‌گیرنده فعال و دارای مجوز تولید لازم است.');
    const supplyRequests=initialSupplyRequests(p.needs,p.start);
    const created:{id:string;number:string;kitCount:number}[]=[];
    // Unique approval record is the durable once-only gate; all subsequent writes roll back together.
    await tx.salesProductionRelease.create({data:{salesOrderId:p.orderId,actorUserId:actor,note:input.note,evidence:{sourceLocationId:input.locationId,receiverUserId:receiver?.id??null,token:p.token,start:p.start,delivery:p.delivery,needs:p.needs,orders:p.orders.map(o=>({lineId:o.lineId,orderNumber:o.orderNumber,quantity:o.quantity,bomVersionId:o.bomVersionId,routingVersionId:o.routingVersionId})),kitCount:p.kitCount,preparedKitCount:preparedCount,reservationMode:input.mode,supplyRequestCount:supplyRequests.length,initialCoverage:p.coverage,...(p.finishedPlan?{finishedAllocation:p.finishedPlan.map(({allocations,...line})=>({...line,batches:allocations}))}:{}),...(reserveAvailable?{initialAvailableMaterials:p.availableMaterials}: {})}}});
    for(const line of p.finishedPlan??[])for(const allocation of line.allocations)await tx.stockReservation.create({data:{...allocation,referenceType:SALES_FINISHED_REFERENCE,referenceId:line.lineId,isActive:true}});
    for(const [i,o] of p.orders.entries()){
      const workOrder=await tx.workOrder.create({data:{orderNumber:o.orderNumber,productProfileId:o.productProfileId,bomVersionId:o.bomVersionId,routingVersionId:o.routingVersionId,salesOrderLineId:o.lineId,plannedQuantity:o.quantity,status:'RELEASED',plannedStartAt:p.plannedStartAt,plannedEndAt:p.plannedEndAt,productSnapshot:{itemId:o.itemId,sku:o.sku,name:o.name,quantity:o.quantity,unit:'PIECE'},bomSnapshot:{id:o.bomVersionId,version:o.bomVersion,materials:o.materials},routingSnapshot:{id:o.routingVersionId,version:o.routingVersion,steps:o.routeSteps},notes:'Sales release '+p.orderId},select:{id:true,orderNumber:true}});
      const sequences=(partial||reserveAvailable)?p.coverage.lines[i].sequences:p.plans[i].kits.map(k=>k.sequence);
      for(const sequence of sequences)await prepareKitInTransaction(tx,{workOrderId:workOrder.id,sequence,sourceLocationId:input.locationId,receiverUserId:receiver!.id},actor);
      created.push({id:workOrder.id,number:workOrder.orderNumber,kitCount:sequences.length});
    }
    if(reserveAvailable){
      // Complete kits across all lines get priority. Remaining demand is held against the same real kit rows.
      for(const [i,o] of created.entries())for(const k of p.plans[i].kits.filter(k=>!p.coverage.lines[i].sequences.includes(k.sequence))){
        const waiting=await prepareKitInTransaction(tx,{workOrderId:o.id,sequence:k.sequence,sourceLocationId:input.locationId,receiverUserId:receiver!.id},actor,{allowIncomplete:true});
        if(waiting.status!=="WAITING_MATERIALS")return fail('پوشش کیت با پیش‌نمایش تطابق ندارد.');
      }
    }
    for(const request of supplyRequests)await tx.productionSupplyRequest.create({data:{...request,salesOrderId:p.orderId,locationId:input.locationId}});
    await tx.auditLog.create({data:{actorUserId:actor,action:'SALES_PRODUCTION_RELEASED' ,entityType:'SalesOrder',entityId:p.orderId,details:{workOrders:created,sourceLocationId:input.locationId,receiverUserId:receiver?.id??null,kitCount:p.kitCount,preparedKitCount:preparedCount,reservationMode:input.mode,supplyRequestCount:supplyRequests.length,finishedAllocation:p.finishedPlan,note:input.note,token:p.token}}});
    return {orderId:p.orderId,workOrders:created,kitCount:preparedCount,totalKitCount:p.kitCount,supplyRequestCount:supplyRequests.length};
  },{isolationLevel:'Serializable',timeout:45000});}catch(e){if(e instanceof MaterialKitError)throw new DeskError(e.message,e.statusCode);const code=e&&typeof e==='object'&&'code' in e?e.code:null;if(code==='P2002'||code==='P2034'||code==='P2028')return fail('تداخل هم‌زمان یا پایان مهلت تراکنش؛ هیچ تأیید ناقصی ثبت نمی‌شود. صفحه را تازه کنید.');throw e;}
}
