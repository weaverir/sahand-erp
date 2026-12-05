import { verifyPackLedger } from './issue-slip-policy.ts';
import { reconcileBatch, BatchTraceError } from './batch-trace-policy.ts';
import { initialFinishedAllocation } from '../sales/order-policy.ts';
import { parseStockDecimal, formatStockDecimal } from './stock-availability-policy.ts';
export const PACKING_VIEW=['warehouse.stock.view','items.items.view','sales.sales_order.view','production.work_order.view'] as const;
export const PACKING_LIMIT=200;
export class PackingReadinessError extends Error { readonly statusCode:number; constructor(message:string,statusCode=409){super(message);this.statusCode=statusCode;} }
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
const zero=BigInt(0), scale=BigInt(10000);
function count(q:string,positive=false){let n:bigint;try{n=parseStockDecimal(q);}catch{return fail('مقدار شمارشی نامعتبر است.');}if(n%scale!==zero||(positive&&n===zero))return fail('مقدار شمارشی نامعتبر است.');return n;}
function record(v:unknown):Record<string,unknown>|null{return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;}
export function parsePackingQuery(p:URLSearchParams){const keys=[...p.keys()];if(keys.some(k=>k!=='order')||keys.length>1)return fail('فیلتر نامعتبر است.',400);const order=p.get('order');if(order!==null&&(!order||order!==order.trim()||order.length>128||/[\x00-\x1f\x7f]/.test(order)))return fail('شماره سفارش نامعتبر است.',400);return {order};}
export type PackingLine={id:string;itemId:string;quantity:string;unit:string;active:boolean;itemType:string};
export type PackingWork={id:string;lineId:string;itemId:string;number:string;quantity:string;bomVersionId:string;routingVersionId:string;status:string};
export type Hold={id:string;itemId:string;batchId:string|null;locationId:string;quantity:string;referenceType:string;referenceId:string;isActive:boolean};
export type Receipt={id:string;kitId:string;workOrderId:string;itemId:string;batchId:string|null;locationId:string;quantity:string;status:string;kitStatus:string;kitTarget:number;requester:string;receiver:string|null;inspector:string|null;receivedAt:Date|null;inspectedAt:Date|null;handoffKitId:string;handoffStatus:string;handoffUnit:string;handoffGood:string|null};
export type SourcePackReceipt={id:string;itemId:string;kitId:string;batchId:string|null;destinationLocationId:string;quantity:string;status:string;requestedByUserId:string;receivedByUserId:string|null;inspectedByUserId:string|null;receivedAt:Date|null;inspectedAt:Date|null;kit:{id:string;qrCode:string;status:string;targetFinishedPieces:number;workOrder:{productProfile:{itemId:string}}};finalHandoff:{kitId:string;status:string;outputUnit:string;goodQuantity:string|null}};
type TraceInput=Parameters<typeof reconcileBatch>[0];
export type Candidate={id:string;itemId:string;batchNumber:string;qualityStatus:string;expiryDate:Date|null;balances:TraceInput['balances'];movements:(TraceInput['movements'][number]&{referenceType:string|null;referenceId:string|null})[];reservations:Hold[];locations:{id:string;active:boolean;name:string}[];sourceReceipt?:SourcePackReceipt|null};
/** Optional physical identity; never invent a pack for purchased/legacy/split stock.
 * This is display evidence only; allocation still requires existing verified reservations. */
export function sourcePackIdentity(b:Candidate,locationId:string,now:Date){
 const r=b.sourceReceipt;if(!r||b.qualityStatus!=='APPROVED'||r.status!=='APPROVED'||r.batchId!==b.id||r.itemId!==b.itemId||r.destinationLocationId!==locationId||r.kitId!==r.kit.id||r.kit.status!=='ACCEPTED'||r.kit.workOrder.productProfile.itemId!==r.itemId||!/^KIT-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.kit.qrCode)||!Number.isInteger(r.kit.targetFinishedPieces)||r.kit.targetFinishedPieces<1||r.kit.targetFinishedPieces>100||!r.requestedByUserId||!r.receivedByUserId||!r.inspectedByUserId||new Set([r.requestedByUserId,r.receivedByUserId,r.inspectedByUserId]).size!==3||!r.receivedAt||!r.inspectedAt||r.finalHandoff.kitId!==r.kitId||r.finalHandoff.status!=='VERIFIED'||r.finalHandoff.outputUnit!=='PIECE'||r.finalHandoff.goodQuantity===null||b.balances.length!==1)return null;
 const balance=b.balances[0];if(balance.locationId!==locationId||balance.status!=='AVAILABLE')return null;
 try{const initial=count(r.quantity,true);if(initial>BigInt(r.kit.targetFinishedPieces)*scale||initial!==count(r.finalHandoff.goodQuantity,true))return null;
  const remaining=verifyPackLedger({receiptId:r.id,itemId:r.itemId,batchId:b.id,locationId,initial:formatStockDecimal(initial),before:balance.quantity,receivedAt:r.receivedAt,inspectedAt:r.inspectedAt,now,movements:b.movements.map(m=>({...m,postedAt:m.postedAt===null?null:new Date(m.postedAt)}))});
  return {code:r.kit.qrCode,initial:formatStockDecimal(initial),remaining};
 }catch{return null;}
}
export function packingBasis(lines:PackingLine[],works:PackingWork[],evidence:unknown){
 const e=record(evidence);if(!e||!Array.isArray(e.orders)||lines.length<1||lines.length>10||works.length>10||e.orders.length>10)return fail('مدارک آزادسازی سفارش ناقص است.');
 if(new Set(lines.map(l=>l.id)).size!==lines.length||new Set(lines.map(l=>l.itemId)).size!==lines.length||new Set(works.map(w=>w.id)).size!==works.length)return fail('ردیف تکراری یا مبهم است.');
 const finished=initialFinishedAllocation(e);if(Object.hasOwn(e,'finishedAllocation')&&(!finished||finished.length!==lines.length))return fail('مدرک تخصیص محصول آماده نامعتبر است.');
 const releaseOrders=e.orders;const used=new Set<string>();const plans=new Set<unknown>();
 const result=lines.map(l=>{if(!l.active||l.unit!=='PIECE'||l.itemType!=='FINISHED_GOOD')return fail('فقط محصول نهایی فعال شمارشی پشتیبانی می‌شود.');const requested=count(l.quantity,true),f=finished?.find(x=>x.lineId===l.id);if(finished&&(!f||count(f.requested,true)!==requested))return fail('مقدار سفارش با مدرک آزادسازی یکسان نیست.');
 const planned=count(f?.toProduce??l.quantity),allocated=requested-planned;const matched=works.filter(w=>w.lineId===l.id),p=releaseOrders.filter(x=>record(x)?.lineId===l.id);let workId:string|null=null;
 if(planned===zero){if(matched.length||p.length)return fail('دستور ساخت اضافی وجود دارد.');}else{if(matched.length!==1||p.length!==1)return fail('دستور ساخت سفارش ناقص یا تکراری است.');const w=matched[0],v=record(p[0])!;if(w.itemId!==l.itemId||w.number!==v.orderNumber||w.bomVersionId!==v.bomVersionId||w.routingVersionId!==v.routingVersionId||count(w.quantity,true)!==planned||typeof v.quantity!=='string'||count(v.quantity,true)!==planned||!['RELEASED','IN_PROGRESS','COMPLETED'].includes(w.status))return fail('دستور ساخت با آزادسازی معتبر تطابق ندارد.');used.add(w.id);plans.add(p[0]);workId=w.id;}
 return {...l,requested,allocated,planned,workId};});if(used.size!==works.length||plans.size!==releaseOrders.length)return fail('دستور ساخت خارجی در مدرک سفارش وجود دارد.');return result;
}
export function assessPacking(input:{lines:PackingLine[];works:PackingWork[];evidence:unknown;holds:Hold[];receipts:Receipt[];batches:Candidate[];now:Date}, verifiedPackingHoldIds:readonly string[] = []){
 const basis=packingBasis(input.lines,input.works,input.evidence);
 if(!Number.isFinite(+input.now)||[input.holds,input.receipts,input.batches].some(a=>a.length>PACKING_LIMIT)||new Set(input.batches.map(b=>b.id)).size!==input.batches.length||new Set(input.holds.map(h=>h.id)).size!==input.holds.length||new Set(input.receipts.map(r=>r.id)).size!==input.receipts.length)return fail('شواهد بیش از سقف یا تکراری است.',422);
 if(input.holds.some(h=>!h.isActive||!basis.some(l=>l.itemId===h.itemId)||!h.batchId||!h.locationId))return fail('رزرو بدون بچ یا نامعتبر؛ نیازمند بررسی انبار.');
 // Only the confirmation service may supply previously validated exact package holds.
 // Keep them in ledger reconciliation; credit them only at their own approved production position.
 const credits=new Set(verifiedPackingHoldIds);
 if(credits.size!==verifiedPackingHoldIds.length||credits.size>40||[...credits].some(id=>!input.holds.some(h=>h.id===id&&h.referenceType==='PACKING_PACKAGE'&&input.receipts.some(r=>r.status==='APPROVED'&&r.itemId===h.itemId&&r.batchId===h.batchId&&r.locationId===h.locationId))))return fail('رزرو بسته‌بندی معتبر نیست.');
 const lineIds=new Set(basis.map(l=>l.id));const own=input.holds.filter(h=>h.referenceType==='SALES_ORDER_LINE'&&lineIds.has(h.referenceId));
 if(own.some(h=>!basis.some(l=>l.id===h.referenceId&&l.itemId===h.itemId)||!input.batches.some(b=>b.id===h.batchId)))return fail('رزرو سفارش با محصول یا بچ تطابق ندارد.');
 if(input.receipts.some(r=>!basis.some(l=>l.workId===r.workOrderId&&l.itemId===r.itemId)))return fail('رسید محصول متعلق به سفارش نیست.');
 const rows=basis.map(l=>{
  const reasons:string[]=[];const candidates:{batchId:string;batchNumber:string;locationId:string;locationName:string;reserved:string;producedFree:string;proposed:string;availableBefore:string;remainingAfter:string;sourcePack:ReturnType<typeof sourcePackIdentity>}[]=[];
  const ownHolds=own.filter(h=>h.referenceId===l.id);const totalHold=ownHolds.reduce((n,h)=>n+count(h.quantity,true),zero);if(totalHold!==l.allocated)reasons.push('INITIAL_RESERVATION_CHANGED');
  const e=record(input.evidence)!;const historical=Array.isArray(e.finishedAllocation)?e.finishedAllocation.map(record).find(x=>x?.lineId===l.id):null;
  if(historical){const expected=historical.batches;if(!Array.isArray(expected)||expected.length>PACKING_LIMIT) return fail('مدرک بچ رزرو اولیه نامعتبر است.');const keys=new Set<string>();let sum=zero;for(const raw of expected){const b=record(raw);if(!b||b.itemId!==l.itemId||typeof b.batchId!=='string'||typeof b.locationId!=='string'||typeof b.quantity!=='string')return fail('مدرک بچ رزرو اولیه نامعتبر است.');const k=JSON.stringify([b.batchId,b.locationId]);if(keys.has(k))return fail('مدرک بچ رزرو اولیه تکراری است.');keys.add(k);const qty=count(b.quantity,true);sum+=qty;if(ownHolds.filter(h=>h.batchId===b.batchId&&h.locationId===b.locationId).reduce((n,h)=>n+count(h.quantity,true),zero)!==qty)reasons.push('INITIAL_RESERVATION_CHANGED');}if(sum!==l.allocated||ownHolds.some(h=>!keys.has(JSON.stringify([h.batchId,h.locationId]))))reasons.push('INITIAL_RESERVATION_CHANGED');}
  const receipts=input.receipts.filter(r=>r.workOrderId===l.workId);const approved=receipts.filter(r=>r.status==='APPROVED');
  if(new Set(approved.map(r=>r.kitId)).size!==approved.length||new Set(approved.map(r=>r.batchId)).size!==approved.length)return fail('رسید تأییدشده تکراری است.');
  if(approved.some(r=>!r.batchId||!input.batches.some(b=>b.id===r.batchId)))return fail('بچ رسید تأییدشده یافت نشد.');
  const approvedTotal=approved.reduce((n,r)=>n+count(r.quantity,true),zero);if(approvedTotal>l.planned)return fail('مقدار رسید تولید از برنامه ساخت بیشتر است.');
  if(receipts.some(r=>r.status==='RECEIVED'||r.status==='REQUESTED'))reasons.push('RECEIPT_PENDING');
  let holdCoverage=zero,producedCoverage=zero;
  for(const b of [...input.batches].sort((a,b)=>a.id.localeCompare(b.id))){
   const held=ownHolds.filter(h=>h.batchId===b.id),r=approved.find(r=>r.batchId===b.id);if(!held.length&&!r)continue;
   if(b.itemId!==l.itemId||b.qualityStatus!=='APPROVED'||(b.expiryDate!==null&&(!Number.isFinite(+b.expiryDate)||+b.expiryDate<=+input.now))){reasons.push('BATCH_NOT_ELIGIBLE');continue;}
   const all=input.holds.filter(h=>h.batchId===b.id);if(all.length!==b.reservations.length||all.some(h=>!b.reservations.some(v=>v.id===h.id&&v.itemId===h.itemId&&v.batchId===h.batchId&&v.locationId===h.locationId&&v.referenceType===h.referenceType&&v.referenceId===h.referenceId&&count(v.quantity,true)===count(h.quantity,true)&&v.isActive)))return fail('تصویر رزرو بچ ناسازگار است.');
   let trace:ReturnType<typeof reconcileBatch>;try{trace=reconcileBatch({itemId:l.itemId,batchId:b.id,unit:'PIECE',qualityStatus:b.qualityStatus,balances:b.balances,movements:b.movements,reservations:b.reservations});}catch(e){if(!(e instanceof BatchTraceError))throw e;reasons.push('LEDGER_MISMATCH');continue;}
   if(!trace.matching||trace.rows.some(x=>x.reservedAboveAvailable||x.qualityConflict)){reasons.push('LEDGER_MISMATCH');continue;}
   // Produced quantities must be the exact approved independent receipt, not merely planned or reported output.
   let producedValid=false;
   if(r){const movement=b.movements.filter(m=>m.movementType==='PRODUCTION_OUTPUT'&&m.referenceType==='ProductionFinishedReceipt'&&m.referenceId===r.id);const n=count(r.quantity,true);
    producedValid=r.kitStatus==='ACCEPTED'&&Number.isSafeInteger(r.kitTarget)&&r.kitTarget>0&&n<=BigInt(r.kitTarget)*scale&&r.handoffKitId===r.kitId&&r.handoffStatus==='VERIFIED'&&r.handoffUnit==='PIECE'&&r.handoffGood!==null&&count(r.handoffGood,true)===n&&!!r.requester&&!!r.receiver&&!!r.inspector&&new Set([r.requester,r.receiver,r.inspector]).size===3&&!!r.receivedAt&&!!r.inspectedAt&&Number.isFinite(+r.receivedAt)&&Number.isFinite(+r.inspectedAt)&&+r.receivedAt<=+r.inspectedAt&&+r.inspectedAt<=+input.now&&movement.length===1&&movement[0].destinationLocationId===r.locationId&&movement[0].sourceLocationId===null&&count(movement[0].quantity,true)===n&&b.movements.every(m=>m.id===movement[0].id||['TRANSFER','ISSUE','SALES_SHIPMENT','PRODUCTION_CONSUMPTION'].includes(m.movementType));
    if(!producedValid)reasons.push('RECEIPT_PROOF_INVALID');
   }
   for(const pos of trace.rows){const loc=b.locations.find(x=>x.id===pos.locationId);const reserved=held.filter(h=>h.locationId===pos.locationId).reduce((n,h)=>n+count(h.quantity,true),zero);if(!loc?.active){if(reserved>zero||(r&&pos.locationId===r.locationId))reasons.push('LOCATION_INACTIVE');continue;}
    const free=producedValid&&r&&pos.locationId===r.locationId?count(pos.available)-count(pos.reserved)+all.filter(h=>credits.has(h.id)&&h.locationId===pos.locationId).reduce((n,h)=>n+count(h.quantity,true),zero):zero;
    if(reserved===zero&&free===zero)continue;holdCoverage+=reserved;producedCoverage+=free;candidates.push({batchId:b.id,batchNumber:b.batchNumber,locationId:loc.id,locationName:loc.name,reserved:formatStockDecimal(reserved),producedFree:formatStockDecimal(free),proposed:'0',availableBefore:pos.available,remainingAfter:pos.available,sourcePack:sourcePackIdentity(b,loc.id,input.now)});
   }
  }
  if(holdCoverage!==l.allocated)reasons.push('RESERVED_NOT_AVAILABLE');
  // The two sources remain distinct. Unused finished stock of another order is never proposed.
  let leftHeld=l.allocated,leftProduced=l.planned;
  for(const c of candidates){const h=count(c.reserved),p=count(c.producedFree),a=h<leftHeld?h:leftHeld,d=p<leftProduced?p:leftProduced;leftHeld-=a;leftProduced-=d;c.proposed=formatStockDecimal(a+d);c.remainingAfter=formatStockDecimal(count(c.availableBefore)-a-d);}
  if(leftHeld>zero||leftProduced>zero)reasons.push('QUANTITY_SHORT');
  return {lineId:l.id,itemId:l.itemId,requested:formatStockDecimal(l.requested),initialReserved:formatStockDecimal(l.allocated),plannedProduction:formatStockDecimal(l.planned),approvedProduction:formatStockDecimal(approvedTotal),reservedAvailable:formatStockDecimal(holdCoverage),producedAvailable:formatStockDecimal(producedCoverage),proposed:formatStockDecimal(l.requested-leftHeld-leftProduced),shortage:formatStockDecimal(leftHeld+leftProduced),reasons:[...new Set(reasons)],candidates};
 });return {status:rows.every(r=>r.reasons.length===0)?'COVERED_FOR_REVIEW' as const:'REVIEW_REQUIRED' as const,rows};
}
