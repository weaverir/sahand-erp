import { PackingReadinessError,parsePackingQuery } from './packing-readiness-policy.ts';
import { allocatePackages,MAX_PACKAGES,PACKING_RESERVATION,type PackingCoverage } from './packing-manifest-policy.ts';
import { parseStockDecimal } from './stock-availability-policy.ts';
export const PACKING_CONFIRM='warehouse.packing.confirm';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
const scale=BigInt(10000),zero=BigInt(0);
function count(raw:string){try{const v=parseStockDecimal(raw);if(v%scale!==zero)throw Error();return v;}catch{return fail('مقدار شمارشی نامعتبر است.');}}
function exact(raw:unknown,keys:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('بدنه نامعتبر است.',400);const o=raw as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail('فیلد نامعتبر است.',400);return o;}
function id(v:unknown){if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(v))return fail('شناسه نامعتبر است.',400);return v;}
export type ObservedPackage={code:string;quantity:string};
export type ConfirmationCommand={order:string;manifestId:string;observed:ObservedPackage[];note:string};
export function parseConfirmation(raw:unknown):ConfirmationCommand{
 const v=exact(raw,['order','manifestId','observed','note']);
 if(typeof v.order!=='string')return fail('شماره سفارش نامعتبر است.',400);
 if(typeof v.note!=='string'||v.note.trim().length<3||v.note.trim().length>500||/[\x00-\x1f\x7f]/.test(v.note))return fail('شرح نامعتبر است.',400);
 if(!Array.isArray(v.observed)||v.observed.length<1||v.observed.length>MAX_PACKAGES)return fail('تعداد بسته نامعتبر است.',400);
 const observed=v.observed.map(raw=>{const p=exact(raw,['code','quantity']);if(typeof p.code!=='string'||!/^PACK-[a-zA-Z0-9_-]{1,128}$/.test(p.code)||typeof p.quantity!=='string'||!/^[1-9][0-9]{0,13}$/.test(p.quantity))return fail('شناسه یا تعداد واقعی بسته نامعتبر است.',400);return {code:p.code,quantity:p.quantity};});
 if(new Set(observed.map(p=>p.code)).size!==observed.length)return fail('بسته تکراری است.',400);
 return {order:parsePackingQuery(new URLSearchParams({order:v.order})).order!,manifestId:id(v.manifestId),observed,note:v.note.trim()};
}
export type StoredPackage={id:string;sequence:number;salesOrderLineId:string;itemId:string;batchId:string;locationId:string;quantity:string;initialQuantity:string;producedQuantity:string;producedReservationId:string|null};
export type StoredHold={id:string;referenceType:string;referenceId:string;itemId:string;batchId:string|null;locationId:string;quantity:string;isActive:boolean};
/** Exact physical observations and existing reservations. No newly invented product quantities. */
export function verifyObservedPackages(packages:StoredPackage[],observed:ObservedPackage[],holds:StoredHold[]){
 if(!packages.length||packages.length>MAX_PACKAGES||observed.length!==packages.length||new Set(packages.map(p=>p.id)).size!==packages.length||new Set(observed.map(p=>p.code)).size!==observed.length||new Set(holds.map(h=>h.id)).size!==holds.length)return fail('شواهد بسته‌ها ناقص یا تکراری است.');
 const used=new Set<string>();
 for(const [i,p] of packages.entries()){
  const qty=count(p.quantity),initial=count(p.initialQuantity),produced=count(p.producedQuantity);
  if(p.sequence!==i+1||qty===zero||initial+produced!==qty||!observed.some(o=>o.code==='PACK-'+p.id&&count(o.quantity)===qty))return fail('تعداد واقعی یا شناسه بسته با سند تطابق ندارد.');
  if(produced===zero){if(p.producedReservationId!==null)return fail('رزرو تکمیلی اضافی است.');continue;}
  const h=holds.find(h=>h.id===p.producedReservationId&&h.referenceId===p.id&&h.referenceType===PACKING_RESERVATION&&h.isActive&&h.itemId===p.itemId&&h.batchId===p.batchId&&h.locationId===p.locationId&&count(h.quantity)===produced);
  if(!h||used.has(h.id))return fail('رزرو تکمیلی بسته تغییر کرده است.');used.add(h.id);
 }
 if(used.size!==holds.length)return fail('رزرو تکمیلی اضافی یا ناسازگار است.');
 return [...used];
}
export function verifyCurrentAllocation(coverage:PackingCoverage,packages:StoredPackage[]){
 const allocated=allocatePackages(coverage,packages.map(p=>({lineId:p.salesOrderLineId,batchId:p.batchId,locationId:p.locationId,quantity:p.quantity})));
 if(allocated.some((p,i)=>p.itemId!==packages[i].itemId||count(p.initialQuantity)!==count(packages[i].initialQuantity)||count(p.producedQuantity)!==count(packages[i].producedQuantity)))return fail('تخصیص معتبر سفارش تغییر کرده است.');
 return allocated;
}
