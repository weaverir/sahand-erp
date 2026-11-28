import { PackingReadinessError,parsePackingQuery } from './packing-readiness-policy.ts';
import { MAX_PACKAGES,PACKING_RESERVATION } from './packing-manifest-policy.ts';
import type { StoredPackage,StoredHold } from './packing-confirmation-policy.ts';
import { parseMaterialCommand,PACKING_MATERIAL_REFERENCE,COUNTED_PACKAGING_UNITS } from './packing-material-policy.ts';
import { parseStockDecimal,formatStockDecimal } from './stock-availability-policy.ts';
import { reconcileBatch } from './batch-trace-policy.ts';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
const zero=BigInt(0),scale=BigInt(10000);
function count(q:string,positive=false){try{if(typeof q!=='string')throw Error();const n=parseStockDecimal(q);if(n%scale!==zero||(positive&&n===zero))throw Error();return n;}catch{return fail('مقدار شمارشی نامعتبر است.');}}
function exact(raw:unknown,keys:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('مدرک حواله نامعتبر است.');const r=raw as Record<string,unknown>;if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return fail('فیلد مدرک حواله نامعتبر است.');return r;}
function id(v:unknown):string{if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(v))return fail('شناسه مدرک نامعتبر است.');return v;}
function string(v:unknown):string{if(typeof v!=='string')return fail('مقدار مدرک نامعتبر است.');return v;}
export function parseDispatchQuery(p:URLSearchParams){const {order}=parsePackingQuery(p);if(!order)return fail('شماره سفارش لازم است.',400);return {order};}
export type MaterialMovement={id:string;itemId:string;batchId:string|null;sourceLocationId:string|null;destinationLocationId:string|null;quantity:string;movementType:string;status:string;referenceType:string|null;referenceId:string|null;postedAt:Date|null};
export function verifyDispatchMaterials(input:{order:string;manifestId:string;confirmationId:string;verifiedAt:Date;createdByUserId:string;posting:{id:string;postedByUserId:string;postedAt:Date;mode:string;note:string;evidence:unknown};movements:MaterialMovement[];now:Date}){
 const {posting:p}=input;id(p.id);id(input.confirmationId);if(!p.postedByUserId||p.postedByUserId===input.createdByUserId||![p.postedAt,input.verifiedAt,input.now].every(d=>Number.isFinite(+d))||+p.postedAt<+input.verifiedAt||+p.postedAt>+input.now)return fail('زمان یا مسئول ثبت اقلام معتبر نیست.');
 const e=exact(p.evidence,['version','confirmationId','lines']);if(e.version!==1||e.confirmationId!==input.confirmationId||!Array.isArray(e.lines)||e.lines.length>12||input.movements.length!==e.lines.length)return fail('مدرک مصرف اقلام ناقص است.');
 const raw=e.lines.map(x=>exact(x,['sku','batchNumber','warehouseCode','locationCode','quantity','balanceId','itemId','batchId','locationId','unit','previous','movementId']));
 const cmd=parseMaterialCommand({order:input.order,manifestId:input.manifestId,mode:p.mode,note:p.note,lines:raw.map(x=>({sku:x.sku,batchNumber:x.batchNumber,warehouseCode:x.warehouseCode,locationCode:x.locationCode,quantity:x.quantity}))});
 if(new Set(input.movements.map(m=>m.id)).size!==input.movements.length||new Set(raw.map(r=>r.movementId)).size!==raw.length||new Set(raw.map(r=>r.balanceId)).size!==raw.length)return fail('مدرک مصرف تکراری است.');
 for(const [i,r] of raw.entries()){const q=count(cmd.lines[i].quantity,true);id(r.balanceId);const item=id(r.itemId),batch=id(r.batchId),loc=id(r.locationId),mid=id(r.movementId);if(count(string(r.previous))<q||!COUNTED_PACKAGING_UNITS.some(u=>u===r.unit))return fail('مقدار یا واحد مصرف نامعتبر است.');
 const m=input.movements.find(m=>m.id===mid);if(!m||m.itemId!==item||m.batchId!==batch||m.sourceLocationId!==loc||m.destinationLocationId!==null||m.movementType!=='ISSUE'||m.status!=='POSTED'||m.referenceType!==PACKING_MATERIAL_REFERENCE||m.referenceId!==p.id||m.postedAt===null||+m.postedAt!==+p.postedAt||count(m.quantity,true)!==q)return fail('گردش قطعی اقلام با مدرک مصرف تطابق ندارد.');}
 return {mode:cmd.mode,lines:raw.length};
}
type Trace=Parameters<typeof reconcileBatch>[0];
export type DispatchBatch=Trace&{expiryDate:Date|null;locations:{id:string;active:boolean}[]};
export type DispatchPosition={itemId:string;batchId:string;locationId:string;balanceId:string;before:string;quantity:string;after:string;otherReserved:string;packageIds:string[];reservationIds:string[]};
/** Whole-order dispatch only; returns exact prospective debits, never mutates inputs. */
export function planDispatch(packages:StoredPackage[],ownHolds:StoredHold[],batches:DispatchBatch[],now:Date){
 if(!Number.isFinite(+now)||!packages.length||packages.length>MAX_PACKAGES||ownHolds.length>240||batches.length>MAX_PACKAGES||new Set(packages.map(p=>p.id)).size!==packages.length||new Set(ownHolds.map(h=>h.id)).size!==ownHolds.length||new Set(batches.map(b=>b.batchId)).size!==batches.length)return fail('تعداد یا هویت شواهد حواله نامعتبر است.');
 const k=(...v:string[])=>JSON.stringify(v);const positions=new Map<string,{itemId:string;batchId:string;locationId:string;quantity:bigint;packageIds:string[]}>();const required=new Map<string,bigint>();const supplied=new Map<string,bigint>();
 for(const [i,p] of packages.entries()){const q=count(p.quantity,true),initial=count(p.initialQuantity),produced=count(p.producedQuantity);if(p.sequence!==i+1||initial+produced!==q||!p.id||!p.salesOrderLineId||!p.itemId||!p.batchId||!p.locationId||(produced===zero?p.producedReservationId!==null:!p.producedReservationId))return fail('بسته نامعتبر است.');
 const posKey=k(p.itemId,p.batchId,p.locationId);let pos=positions.get(posKey);if(!pos){pos={itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,quantity:zero,packageIds:[]};positions.set(posKey,pos);}pos.quantity+=q;pos.packageIds.push(p.id);
 if(initial>zero){const key=k('SALES_ORDER_LINE',p.salesOrderLineId,p.itemId,p.batchId,p.locationId);required.set(key,(required.get(key)??zero)+initial);}
 if(produced>zero){const key=k(PACKING_RESERVATION,p.id,p.itemId,p.batchId,p.locationId);required.set(key,produced);if(ownHolds.filter(h=>h.referenceId===p.id&&h.referenceType===PACKING_RESERVATION).length!==1||!ownHolds.some(h=>h.id===p.producedReservationId&&h.referenceId===p.id&&h.referenceType===PACKING_RESERVATION))return fail('هویت رزرو تکمیلی تغییر کرده است.');}}
 for(const h of ownHolds){if(!h.isActive||!h.batchId)return fail('رزرو غیرفعال یا بدون بچ است.');const key=k(h.referenceType,h.referenceId,h.itemId,h.batchId,h.locationId);if(!required.has(key))return fail('رزرو اضافی یا متعلق به سفارش دیگر است.');supplied.set(key,(supplied.get(key)??zero)+count(h.quantity,true));}
 if([...required].some(([key,n])=>supplied.get(key)!==n))return fail('رزرو اختصاصی برای حواله کافی نیست.');
 if(batches.length!==new Set(packages.map(p=>p.batchId)).size)return fail('بچ اضافی یا مفقود است.');
 const result:DispatchPosition[]=[];const used=new Set<string>();
 for(const b of batches){if(b.unit!=='PIECE'||b.qualityStatus!=='APPROVED'||(b.expiryDate!==null&&(!Number.isFinite(+b.expiryDate)||+b.expiryDate<=+now))||b.movements.some(m=>!m.postedAt||!Number.isFinite(Date.parse(m.postedAt))||Date.parse(m.postedAt)>+now)||new Set(b.locations.map(l=>l.id)).size!==b.locations.length)return fail('بچ یا زمان گردش نامعتبر است.');
 let trace:ReturnType<typeof reconcileBatch>;try{trace=reconcileBatch(b);}catch{return fail('مدرک گردش بچ ناسازگار است.');}if(!trace.matching||trace.rows.some(r=>r.reservedAboveAvailable||r.qualityConflict))return fail('مانده یا گردش بچ ناسازگار است.');
 for(const pos of positions.values()){if(pos.batchId!==b.batchId)continue;if(pos.itemId!==b.itemId||!b.locations.some(l=>l.id===pos.locationId&&l.active))return fail('هویت یا محل بچ نامعتبر است.');
 const holds=ownHolds.filter(h=>h.itemId===pos.itemId&&h.batchId===pos.batchId&&h.locationId===pos.locationId);for(const h of holds){if(!b.reservations.some(r=>r.id===h.id&&r.itemId===h.itemId&&r.batchId===h.batchId&&r.locationId===h.locationId&&r.isActive&&count(r.quantity,true)===count(h.quantity,true)))return fail('رزرو اختصاصی در گردش بچ یافت نشد.');used.add(h.id);}
 const sum=holds.reduce((a,h)=>a+count(h.quantity,true),zero),row=trace.rows.find(r=>r.locationId===pos.locationId),balance=b.balances.find(r=>r.locationId===pos.locationId&&r.status==='AVAILABLE');if(sum!==pos.quantity||!row||!balance)return fail('مانده یا رزرو دقیق بسته یافت نشد.');const before=count(balance.quantity),other=count(row.reserved)-sum;if(before!==count(row.available)||other<zero||before-pos.quantity<other)return fail('خروج به رزرو سفارش دیگر آسیب می‌زند.');
 result.push({itemId:pos.itemId,batchId:pos.batchId,locationId:pos.locationId,balanceId:balance.id,before:formatStockDecimal(before),quantity:formatStockDecimal(pos.quantity),after:formatStockDecimal(before-pos.quantity),otherReserved:formatStockDecimal(other),packageIds:pos.packageIds,reservationIds:holds.map(h=>h.id).sort()});}}
 if(used.size!==ownHolds.length||result.length!==positions.size)return fail('مدرک حواله ناقص است.');return result.sort((a,b)=>a.balanceId.localeCompare(b.balanceId));
}
