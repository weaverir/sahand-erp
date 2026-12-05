import 'server-only';
import type {Prisma} from '@/generated/prisma/client';
import {parseStockDecimal as qty,formatStockDecimal as fmt} from './stock-availability-policy';
import {KIT_MEASURED_UNIT_SET,KIT_REFERENCE_TYPE} from './material-kit-policy';
import {verifiedMeasurementRemaining} from './stock-measurement-policy';
import {validDay,tehranDay} from './supply-forecast-policy';
import {forecastFromReleaseEvidence,type ReleasedDemandEvidence} from './preventive-mrp-evidence';
import {profileKey,type StoredPreventiveProfile,PreventiveMrpError} from './preventive-mrp-config';
import {loadMrpPurchaseSummary} from './mrp-purchase-service';
import {combineOrderReadiness,type SupplyWorkOrderLink} from './conditional-supply-policy';
import {materialTiming} from './aps-material-timing';
import {BASELINE_LIMIT} from '../production/aps-baseline-policy';
import type {SupplyOrder,SupplySource,StockSupplySource} from './production-supply-progress-policy';
const fail=(s:string):never=>{throw new PreventiveMrpError(s,409);};
const ident=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
function record(v:unknown){if(!v||typeof v!=='object'||Array.isArray(v))return fail('سند تأیید تولید ناسازگار است.');return v as Record<string,unknown>;}
function text(v:unknown){if(typeof v!=='string'||!v)return fail('سند تأیید تولید ناقص است.');return v;}
function evidenceQuantity(v:string){try{return qty(v);}catch{return fail('مقدار ماده در سند آزادسازی نامعتبر است.');}}
const active=['RELEASED','IN_PROGRESS','PAUSED'] as const;
const MAX_ACTIVE=300,MAX_ORDERS=600,MAX_KITS=6000,MAX_STOCK=20000,MAX_MOVEMENTS=20000;
/** One bounded, transaction-owned data projection for all configured profiles. No writes. */
export async function readPreventiveSnapshot(tx:Prisma.TransactionClient,profiles:StoredPreventiveProfile[],now:Date){
  const today=tehranDay(now);
  const refs=await tx.workOrder.findMany({where:{status:{in:[...active]}},orderBy:{id:'asc'},take:MAX_ACTIVE+1,select:{id:true,orderNumber:true,salesOrderLineId:true,stockProductionRequestId:true,plannedQuantity:true,bomVersionId:true,routingVersionId:true,stockProductionRequest:{select:{status:true,version:true,quantity:true,createdById:true,reviewedById:true,reviewedAt:true}},salesOrderLine:{select:{salesOrderId:true}},bomVersion:{select:{lines:{take:101,select:{componentItemId:true}}}}}});
  if(refs.length>MAX_ACTIVE||refs.some(r=>r.bomVersion.lines.length>100||!r.bomVersion.lines.length))return fail('دامنه دستورات فعال یا فرمول ساخت خارج از سقف بررسی است؛ هیچ نتیجه سالم فرض نمی‌شود.');
  const saleIds=[...new Set(refs.flatMap(r=>r.salesOrderLine?[r.salesOrderLine.salesOrderId]:[]))];
  const releases=await tx.salesProductionRelease.findMany({where:{salesOrderId:{in:saleIds}},take:MAX_ACTIVE+1,select:{salesOrderId:true,createdAt:true,evidence:true,review:{select:{salesOrder:{select:{orderNumber:true,status:true}}}}}});
  if(releases.length>MAX_ACTIVE)return fail('تعداد اسناد آزادسازی خارج از سقف بررسی است.');
  const releaseBySale=new Map(releases.map(r=>[r.salesOrderId,r]));
  if(releaseBySale.size!==releases.length)return fail('اسناد آزادسازی تکراری است.');
  const unsupported=new Set<string>();
  const independent=refs.filter(r=>r.stockProductionRequestId);
  const requestIds=independent.map(r=>r.stockProductionRequestId!);
  if(new Set(requestIds).size!==requestIds.length||independent.some(r=>r.salesOrderLine||r.salesOrderLineId!==null))return fail('منشأ مستقل و فروش نمی‌توانند هم‌زمان به یک دستور تعلق داشته باشند.');
  const events=requestIds.length?await tx.auditLog.findMany({where:{entityType:'StockProductionRequest',entityId:{in:requestIds},action:{in:['STOCK_PRODUCTION_RELEASED','STOCK_PRODUCTION_REQUEST_REVIEW']}},take:MAX_ACTIVE*2+1,select:{entityId:true,action:true,actorUserId:true,createdAt:true,details:true}}):[];
  if(events.length>MAX_ACTIVE*2)return fail('سقف اسناد تأیید و آزادسازی تولید مازاد تکمیل شده است.');
  type SourceOrigin=Pick<SupplySource,'salesOrderId'|'salesStatus'|'evidence'>|Pick<StockSupplySource,'stockWorkOrderId'|'evidence'>;
  const sources:{orderId:string;orderNumber:string;createdAt:Date;origin:SourceOrigin;liveMaterials:Set<string>}[]=releases.map(r=>({orderId:r.salesOrderId,orderNumber:r.review.salesOrder.orderNumber,createdAt:r.createdAt,origin:{salesOrderId:r.salesOrderId,salesStatus:r.review.salesOrder.status,evidence:r.evidence},liveMaterials:new Set(refs.filter(o=>o.salesOrderLine?.salesOrderId===r.salesOrderId).flatMap(o=>o.bomVersion.lines.map(l=>l.componentItemId)))}));
  for(const w of independent){
    const request=w.stockProductionRequest;
    const releaseEvents=events.filter(e=>e.entityId===w.stockProductionRequestId&&e.action==='STOCK_PRODUCTION_RELEASED');
    const approvals=events.filter(e=>e.entityId===w.stockProductionRequestId&&e.action==='STOCK_PRODUCTION_REQUEST_REVIEW');
    if(!request||request.status!=='APPROVED'||!request.reviewedById||request.reviewedById===request.createdById||!request.reviewedAt||request.reviewedAt>now||releaseEvents.length!==1||approvals.length!==1)return fail('درخواست مستقل یا سابقه تأیید آن معتبر نیست.');
    const r=releaseEvents[0],a=approvals[0],approval=record(a.details),approved=record(approval.evidence),e=record(r.details);
    if(!r.actorUserId||!Number.isFinite(+r.createdAt)||!Number.isFinite(+request.reviewedAt)||!Number.isFinite(+a.createdAt)||a.createdAt>r.createdAt||r.actorUserId===request.createdById||r.createdAt<request.reviewedAt||r.createdAt>now||a.actorUserId!==request.reviewedById||approval.from!=='SUBMITTED'||approval.to!=='APPROVED'||approval.version!==request.version-1||approved.bomId!==w.bomVersionId||approved.routingId!==w.routingVersionId||approved.plannedKitCount!==e.kitCount||e.workOrderId!==w.id||e.orderNumber!==w.orderNumber||!['FULL','RESERVE_AVAILABLE'].includes(String(e.reservationMode))||w.plannedQuantity.toString()!==String(request.quantity))return fail('سند آزادسازی مستقل با درخواست و دستور ساخت تطابق ندارد.');
    // 5B-1 had only FULL release. Its original demand had no coverage fields or order array.
    // Recover that historical contract from the immutable approval and release; still reconcile live holds and issues below.
    let evidence:unknown=e;
    if(e.orders===undefined&&e.reservationMode==='FULL'&&Array.isArray(e.needs)){
      const needs=e.needs.map(v=>{const n=record(v);if(n.free!==undefined||n.shortage!==undefined)return fail('سند تاریخی پوشش کامل ناسازگار است.');return {...n,free:text(n.required),shortage:'0'};});
      evidence={...e,needs,orders:[{workOrderId:w.id,orderNumber:w.orderNumber,quantity:String(request.quantity),bomVersionId:w.bomVersionId,routingVersionId:w.routingVersionId}]};
    }
    sources.push({orderId:w.id,orderNumber:w.orderNumber,createdAt:r.createdAt,origin:{stockWorkOrderId:w.id,evidence},liveMaterials:new Set(w.bomVersion.lines.map(l=>l.componentItemId))});
  }
  if(sources.length>MAX_ACTIVE||new Set(sources.map(s=>s.orderId)).size!==sources.length)return fail('هویت یا تعداد منابع تقاضا ناسازگار است.');
  const stockIds=independent.map(w=>w.id);
  const stockSet=new Set(stockIds);
  for(const r of refs)if(!stockSet.has(r.id)&&(!r.salesOrderLine||!releaseBySale.has(r.salesOrderLine.salesOrderId)))for(const l of r.bomVersion.lines)unsupported.add(l.componentItemId);
  const sourceRows=sources.map(s=>{
    const e=record(s.origin.evidence);if(!ident(e.sourceLocationId)||!validDay(e.start)||!Array.isArray(e.needs)||e.needs.length>200||!e.needs.length)return fail('اطلاعات محل و نیاز سند آزادسازی نامعتبر است.');
    const locationId=e.sourceLocationId,start=e.start;
    const needs=e.needs.map(n=>{const a=record(n);if(!ident(a.itemId))return fail('شناسه ماده در سند آزادسازی نامعتبر است.');const required=text(a.required),shortage=text(a.shortage),free=text(a.free),rq=evidenceQuantity(required),sh=evidenceQuantity(shortage),fr=evidenceQuantity(free);if(rq<=BigInt(0)||sh!==(rq>fr?rq-fr:BigInt(0))||('stockWorkOrderId' in s.origin&&(fr>rq||e.reservationMode==='FULL'&&sh!==BigInt(0))))return fail('مقادیر سند آزادسازی ناسازگار است.');return {itemId:a.itemId,sku:text(a.sku),name:text(a.name),unit:text(a.unit),required,shortage,covered:fmt(rq-sh)};});
    if(new Set(needs.map(n=>n.itemId)).size!==needs.length)return fail('ماده تکراری در سند آزادسازی.');
    if([...s.liveMaterials].some(id=>!needs.some(n=>n.itemId===id))||('stockWorkOrderId' in s.origin&&needs.some(n=>!s.liveMaterials.has(n.itemId))))return fail('فرمول ساخت فعال با سند آزادسازی ناسازگار است.');
    return {...s,locationId,start,needs};
  });
  const configured=new Set(profiles.map(p=>profileKey(p.itemId,p.locationId)));
  const missingMap=new Map<string,{itemId:string;locationId:string;sku:string;name:string;unit:string;at:Date}>();
  for(const s of sourceRows)for(const n of s.needs)if(s.liveMaterials.has(n.itemId)&&!configured.has(profileKey(n.itemId,s.locationId))){const key=profileKey(n.itemId,s.locationId),old=missingMap.get(key);if(!old||old.at>s.createdAt)missingMap.set(key,{itemId:n.itemId,locationId:s.locationId,sku:n.sku,name:n.name,unit:n.unit,at:s.createdAt});}
  const missing=[...missingMap.values()].sort((a,b)=>a.sku.localeCompare(b.sku)||a.locationId.localeCompare(b.locationId));
  // Keep the actual source identity separate: a stock work order is never a sales order.
  const workOrderLinks:SupplyWorkOrderLink[]=refs.flatMap((r):SupplyWorkOrderLink[]=>stockSet.has(r.id)?[{workOrderId:r.id,stockWorkOrderId:r.id}]:r.salesOrderLine&&releaseBySale.has(r.salesOrderLine.salesOrderId)?[{workOrderId:r.id,salesOrderId:r.salesOrderLine.salesOrderId}]:[]);
  const readinessOrders=sourceRows.map(s=>({origin:'stockWorkOrderId' in s.origin?'STOCK_PRODUCTION' as const:'SALES' as const,orderId:s.orderId,orderNumber:s.orderNumber,requiredBy:s.start,materials:s.needs.map(n=>({itemId:n.itemId,locationId:s.locationId,sku:n.sku}))}));
  if(!profiles.length)return {today,forecasts:[],missing,unsupportedCount:unsupported.size,workOrderLinks,readiness:combineOrderReadiness(readinessOrders,[])};
  const itemIds=[...new Set(profiles.map(p=>p.itemId))],locationIds=[...new Set(profiles.map(p=>p.locationId))];
  const pairs=profiles.map(p=>({itemId:p.itemId,locationId:p.locationId}));
  const [items,locations,raw,balances,holds]=await Promise.all([
    tx.item.findMany({where:{id:{in:itemIds}},select:{id:true,sku:true,name:true,baseUnit:true,isActive:true}}),
    tx.stockLocation.findMany({where:{id:{in:locationIds}},select:{id:true,name:true,isActive:true,warehouse:{select:{name:true,isActive:true}}}}),
    tx.workOrder.findMany({where:{OR:[{salesOrderLine:{is:{salesOrderId:{in:saleIds}}}},{id:{in:stockIds}}]},orderBy:{id:'asc'},take:MAX_ORDERS+1,select:{id:true,salesOrderLineId:true,stockProductionRequestId:true,salesOrderLine:{select:{salesOrderId:true}},orderNumber:true,plannedQuantity:true,status:true,bomVersionId:true,routingVersionId:true,bomSnapshot:true,bomVersion:{select:{status:true,lines:{take:101,orderBy:{sequence:'asc'},select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{sku:true,name:true,baseUnit:true,isActive:true}}}}}},materialKits:{take:101,orderBy:{id:'asc'},select:{id:true,sequence:true,targetFinishedPieces:true,sourceLocationId:true,status:true,issuedAt:true,issuedByUserId:true,acceptedAt:true,lines:{where:{itemId:{in:itemIds}},take:501,select:{itemId:true,batchId:true,reservationId:true,quantity:true,reservation:{select:{id:true,itemId:true,batchId:true,locationId:true,referenceType:true,referenceId:true,quantity:true,isActive:true}}}}}}}}),
    tx.stockBalance.findMany({where:{OR:pairs,status:'AVAILABLE',quantity:{gt:0},batch:{qualityStatus:'APPROVED'}},take:MAX_STOCK+1,select:{itemId:true,locationId:true,batchId:true,quantity:true,batch:{select:{itemId:true,qualityStatus:true}},measurements:{where:{status:'APPROVED'},take:2,select:{status:true,verifiedRemaining:true,unverifiedBookQuantity:true}}}}),
    tx.stockReservation.findMany({where:{OR:pairs,isActive:true},take:MAX_STOCK+1,select:{id:true,itemId:true,locationId:true,batchId:true,quantity:true,referenceType:true,referenceId:true}}),
  ]);
  if(raw.length>MAX_ORDERS||balances.length>MAX_STOCK||holds.length>MAX_STOCK||raw.some(o=>o.materialKits.length>100||o.bomVersion.lines.length>100||o.materialKits.some(k=>k.lines.length>500)))return fail('سقف بررسی داده‌های تولید یا موجودی تکمیل شده است.');
  const kitIds=raw.flatMap(o=>o.materialKits.map(k=>k.id));
  if(kitIds.length>MAX_KITS||new Set(kitIds).size!==kitIds.length||workOrderLinks.some(r=>!raw.some(o=>o.id===r.workOrderId)))return fail('پوشش کامل دستورات تولید احراز نشد.');
  const movements=await tx.stockMovement.findMany({where:{itemId:{in:itemIds},referenceType:KIT_REFERENCE_TYPE,referenceId:{in:kitIds}},take:MAX_MOVEMENTS+1,select:{id:true,itemId:true,batchId:true,quantity:true,referenceId:true,description:true,sourceLocationId:true,destinationLocationId:true,movementType:true,status:true,postedAt:true}});
  if(movements.length>MAX_MOVEMENTS)return fail('سقف بررسی حواله‌ها تکمیل شده است.');
  const rawSource=(o:typeof raw[number])=>sourceRows.find(s=>'stockWorkOrderId' in s.origin?o.id===s.origin.stockWorkOrderId&&!o.salesOrderLine&&o.salesOrderLineId===null&&o.stockProductionRequestId===independent.find(w=>w.id===o.id)?.stockProductionRequestId:!o.stockProductionRequestId&&o.salesOrderLine?.salesOrderId===s.origin.salesOrderId);
  for(const o of raw){const s=rawSource(o);if(!s||o.materialKits.some(k=>k.sourceLocationId!==s.locationId))return fail('محل کیت با سند آزادسازی ناسازگار است.');}
  // Read recorded dates from the same transaction, not from a hypothetical APS preview.
  const baselines=await tx.productionApsBaseline.findMany({where:{revokedAt:null,workOrderId:{in:raw.filter(o=>o.status!=='COMPLETED').map(o=>o.id)}},take:BASELINE_LIMIT+1,select:{workOrderId:true,evidence:true,firstAt:true,finishAt:true,revokedAt:true}});
  const timing=materialTiming(baselines,raw.map(o=>({id:o.id,orderNumber:o.orderNumber,quantity:o.plannedQuantity.toString(),status:o.status,kits:o.materialKits})));
  const forecasts=profiles.map(p=>{
    const item=items.find(i=>i.id===p.itemId),loc=locations.find(l=>l.id===p.locationId);
    const meta={profile:p,sku:item?.sku??p.itemId,name:item?.name??p.itemId,location:loc?`${loc.warehouse.name} / ${loc.name}`:p.locationId};
    try{
      if(!item?.isActive||item.baseUnit!==p.unit||!loc?.isActive||!loc.warehouse.isActive)return fail('کالا یا محل برداشت غیرفعال یا واحد آن تغییر کرده است.');
      if(unsupported.has(p.itemId))return fail('دستور تولید فعال بدون سند آزادسازی قابل تطبیق برای این ماده وجود دارد.');
      const eligible=balances.filter(b=>b.itemId===p.itemId&&b.locationId===p.locationId).map(b=>{if(!b.batchId||b.batch?.itemId!==p.itemId||b.batch.qualityStatus!=='APPROVED'||b.measurements.length>1)return fail('بچ یا اندازه‌گیری انبار ناسازگار است.');const c=b.measurements[0];return {itemId:b.itemId,batchId:b.batchId,verified:KIT_MEASURED_UNIT_SET.has(p.unit)?verifiedMeasurementRemaining(b.quantity.toString(),c?{status:c.status,verifiedRemaining:c.verifiedRemaining?.toString()??null,unverifiedBookQuantity:c.unverifiedBookQuantity?.toString()??null}:null)??'0':b.quantity.toString()};});
      const ownHolds=holds.filter(h=>h.itemId===p.itemId&&h.locationId===p.locationId).map(h=>({...h,quantity:h.quantity.toString()}));
      const evidence:ReleasedDemandEvidence[]=sourceRows.filter(s=>s.locationId===p.locationId&&s.needs.some(n=>n.itemId===p.itemId)).map(s=>{
        const n=s.needs.find(n=>n.itemId===p.itemId)!;
        const work=raw.filter(o=>rawSource(o)===s);
        if(work.some(o=>o.bomVersion.lines.some(l=>l.isOptional||!l.componentItem.isActive)))return fail('فرمول ساخت دارای ماده اختیاری یا غیرفعال است.');
        const orders:SupplyOrder[]=work.map(o=>({id:o.id,lineId:o.salesOrderLineId,orderNumber:o.orderNumber,quantity:o.plannedQuantity.toString(),status:o.status,bomVersionId:o.bomVersionId,routingVersionId:o.routingVersionId,bomStatus:o.bomVersion.status,bomSnapshot:o.bomSnapshot,materials:o.bomVersion.lines.map(l=>({itemId:l.componentItemId,sku:l.componentItem.sku,name:l.componentItem.name,unit:l.componentItem.baseUnit,perFinishedUnit:l.quantity.toString(),wastePercentage:l.wastePercentage.toString()})),kits:o.materialKits.map(k=>({...k,lines:k.lines.filter(l=>l.itemId===p.itemId).map(l=>({...l,quantity:l.quantity.toString(),reservation:{...l.reservation,quantity:l.reservation.quantity.toString()}}))}))}));
        const ids=new Set(orders.flatMap(o=>o.kits.map(k=>k.id)));
        return {source:{...s.origin,itemId:n.itemId,sku:n.sku,name:n.name,unit:n.unit,locationId:s.locationId,required:n.required,initialCovered:n.covered,initialShortage:n.shortage,requiredBy:s.start},orders,movements:movements.filter(m=>m.itemId===p.itemId&&m.referenceId!==null&&ids.has(m.referenceId)).map(m=>({...m,quantity:m.quantity.toString()}))};
      });
      const result=forecastFromReleaseEvidence({profile:p,today,horizonDays:p.horizonDays,balances:eligible,holds:ownHolds,releases:evidence,receipts:[],complete:true,timing});
      const affectedOrders=sourceRows.filter(s=>result.affectedOrderIds.includes(s.orderId)).map(s=>s.orderNumber);
      return {...meta,result,affectedOrders,error:null};
    }catch(e){return {...meta,result:null,affectedOrders:[],error:e instanceof PreventiveMrpError?e.message:'تطبیق دقیق BOM، رزرو یا حواله ممکن نشد؛ بررسی دستی لازم است.'};}
  });
  const readiness=combineOrderReadiness(readinessOrders,forecasts.map(f=>({itemId:f.profile.itemId,locationId:f.profile.locationId,rows:f.result?.readiness??null})));
  return {today,forecasts,missing,unsupportedCount:unsupported.size,workOrderLinks,readiness};
}
/** Existing purchasing evidence is item-wide and date/location allocation is not established.
 * Do not turn it into available inventory or subtract it silently from a proposed order.
 */
export async function readPreventivePurchases(tx:Prisma.TransactionClient,itemId:string){
  const {totals}=await loadMrpPurchaseSummary(tx,itemId);
  const pending=['pendingRequest','approvedRequest','pendingOrder','approvedRemaining'] as const;
  return {totals,inProgress:pending.some(k=>qty(totals[k])>BigInt(0))};
}
