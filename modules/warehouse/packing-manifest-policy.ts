import { PackingReadinessError, parsePackingQuery } from './packing-readiness-policy.ts';
import { parseStockDecimal, formatStockDecimal } from './stock-availability-policy.ts';
export const PACKING_MANIFEST_VIEW='warehouse.packing.view';
export const PACKING_MANIFEST_MANAGE='warehouse.packing.manage';
export const PACKING_RESERVATION='PACKING_PACKAGE';
export const MAX_PACKAGES=40;
export const MAX_NEW_PACKAGE_PIECES=100;
/** New manifests use packs of at most 100. Old stored manifests retain their original quantities. */
export function defaultPackageSplit(quantity:string):string[]|null{
 if(!/^[1-9][0-9]{0,13}$/.test(quantity))return null;
 const n=Number(quantity);if(n>MAX_PACKAGES*MAX_NEW_PACKAGE_PIECES)return null;
 const full=Math.floor(n/MAX_NEW_PACKAGE_PIECES),tail=n%MAX_NEW_PACKAGE_PIECES;
 return [...Array.from({length:full},()=>String(MAX_NEW_PACKAGE_PIECES)),...(tail?[String(tail)]:[])];
}
export function isNewPackageQuantity(v:unknown):v is string{return typeof v==='string'&&/^[1-9][0-9]{0,2}$/.test(v)&&Number(v)<=MAX_NEW_PACKAGE_PIECES;}
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
const zero=BigInt(0), scale=BigInt(10000);
function count(raw:string,positive=false){let v:bigint;try{v=parseStockDecimal(raw);}catch{return fail('مقدار بسته نامعتبر است.');}if(v%scale!==zero||(positive&&v===zero))return fail('مقدار بسته باید شمارشی باشد.');return v;}
function exact(raw:unknown,keys:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('بدنه نامعتبر است.',400);const o=raw as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail('فیلد نامعتبر است.',400);return o;}
function id(v:unknown){if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(v))return fail('شناسه نامعتبر است.',400);return v;}
function note(v:unknown){if(typeof v!=='string'||v.trim().length<3||v.trim().length>500||/[\x00-\x1f\x7f]/.test(v))return fail('شرح باید بین ۳ و ۵۰۰ نویسه باشد.',400);return v.trim();}
export type RequestedPackage={lineId:string;batchId:string;locationId:string;quantity:string};
export type PackingCommand={action:'CREATE';order:string;packages:RequestedPackage[];note:string}|{action:'CANCEL';order:string;manifestId:string;note:string};
export function parsePackingCommand(raw:unknown):PackingCommand{
 const action=raw&&typeof raw==='object'&&'action' in raw?raw.action:null;
 if(action!=='CREATE'&&action!=='CANCEL')return fail('عملیات نامعتبر است.',400);
 const v=exact(raw,action==='CREATE'?['action','order','packages','note']:['action','order','manifestId','note']);
 if(typeof v.order!=='string')return fail('شماره سفارش نامعتبر است.',400);
 const order=parsePackingQuery(new URLSearchParams({order:v.order})).order!;
 if(action==='CANCEL')return {action,order,manifestId:id(v.manifestId),note:note(v.note)};
 if(!Array.isArray(v.packages)||v.packages.length<1||v.packages.length>MAX_PACKAGES)return fail('تعداد بسته باید بین ۱ تا ۴۰ باشد.',400);
 const packages=v.packages.map(raw=>{const p=exact(raw,['lineId','batchId','locationId','quantity']);if(!isNewPackageQuantity(p.quantity))return fail('تعداد هر بسته جدید باید بین ۱ تا ۱۰۰ عدد باشد.',400);return {lineId:id(p.lineId),batchId:id(p.batchId),locationId:id(p.locationId),quantity:p.quantity};});
 return {action,order,packages,note:note(v.note)};
}
export type PackingCoverage={status:string;rows:{lineId:string;itemId:string;requested:string;initialReserved:string;plannedProduction:string;reasons:string[];candidates:{batchId:string;locationId:string;reserved:string;producedFree:string;proposed:string}[]}[]};
export type AllocatedPackage=RequestedPackage&{itemId:string;initialQuantity:string;producedQuantity:string};
const key=(line:string,batch:string,location:string)=>JSON.stringify([line,batch,location]);
/** A full-order partition of the current trusted snapshot; never substitutes a different batch. */
export function allocatePackages(coverage:PackingCoverage,packages:RequestedPackage[]):AllocatedPackage[]{
 if(coverage.status!=='COVERED_FOR_REVIEW'||coverage.rows.length<1||coverage.rows.length>10||packages.length<1||packages.length>MAX_PACKAGES)return fail('پوشش کامل معتبر یا تعداد بسته کافی نیست.');
 const positions=new Map<string,{itemId:string;reserved:bigint;produced:bigint}>();const lines=new Set<string>();
 for(const row of coverage.rows){if(lines.has(row.lineId)||row.reasons.length)return fail('ردیف سفارش نامعتبر است.');lines.add(row.lineId);let held=zero,produced=zero;
  for(const c of row.candidates){const k=key(row.lineId,c.batchId,c.locationId);if(positions.has(k))return fail('بچ تکراری در پوشش.');const q=count(c.proposed),h=count(c.reserved),p=count(c.producedFree);const initial=h<q?h:q,manufactured=q-initial;if(manufactured>p)return fail('پوشش نامعتبر است.');positions.set(k,{itemId:row.itemId,reserved:initial,produced:manufactured});held+=initial;produced+=manufactured;}
  if(held!==count(row.initialReserved)||produced!==count(row.plannedProduction)||held+produced!==count(row.requested,true))return fail('پوشش ردیف با سفارش تطابق ندارد.');
 }
 const result=packages.map(p=>{const pos=positions.get(key(p.lineId,p.batchId,p.locationId));const qty=count(p.quantity,true);if(!pos||qty>pos.reserved+pos.produced)return fail('بسته از پوشش معتبر بیشتر است یا بچ متعلق به سفارش نیست.');const initial=qty<pos.reserved?qty:pos.reserved,produced=qty-initial;pos.reserved-=initial;pos.produced-=produced;return {...p,itemId:pos.itemId,initialQuantity:formatStockDecimal(initial),producedQuantity:formatStockDecimal(produced)};});
 if([...positions.values()].some(p=>p.reserved!==zero||p.produced!==zero))return fail('همه مقادیر سفارش باید دقیقاً بین بسته‌ها تقسیم شوند.');return result;
}
