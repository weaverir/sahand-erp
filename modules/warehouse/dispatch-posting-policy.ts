import { PackingReadinessError } from './packing-readiness-policy.ts';
import { parseDispatchQuery, type DispatchPosition } from './dispatch-plan-policy.ts';
import { MAX_PACKAGES } from './packing-manifest-policy.ts';
import { parseStockDecimal } from './stock-availability-policy.ts';
export const DISPATCH_POST='warehouse.packing.dispatch';
export const DISPATCH_REFERENCE='WarehouseOrderDispatch';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
export function parseDispatchCommand(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('بدنه حواله نامعتبر است.',400);
 const r=raw as Record<string,unknown>;const keys=['order','manifestId','observedCodes','physicallyDispatched','note'];
 if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k))||typeof r.order!=='string'||typeof r.manifestId!=='string'||! /^[a-zA-Z0-9_-]{1,128}$/.test(r.manifestId)||r.physicallyDispatched!==true||typeof r.note!=='string'||r.note.trim().length<3||r.note.trim().length>500||/[\x00-\x1f\x7f]/.test(r.note)||!Array.isArray(r.observedCodes)||r.observedCodes.length<1||r.observedCodes.length>MAX_PACKAGES)return fail('تأیید خروج واقعی، شناسه سند، کد بسته‌ها و شرح معتبر لازم است.',400);
 const observedCodes=r.observedCodes.map((v:unknown)=>{if(typeof v!=='string'||!/^PACK-[a-zA-Z0-9_-]{1,128}$/.test(v))return fail('کد بسته نامعتبر است.',400);return v;});
 if(new Set(observedCodes).size!==observedCodes.length)return fail('کد بسته تکراری است.',400);
 return {order:parseDispatchQuery(new URLSearchParams({order:r.order})).order,manifestId:r.manifestId,observedCodes,note:r.note.trim(),physicallyDispatched:true as const};
}
type Package={id:string;salesOrderLineId:string;itemId:string;batchId:string;locationId:string;quantity:string};
export function assertDispatchPackages(packages:Package[],positions:DispatchPosition[],observedCodes:string[]){
 if(!packages.length||packages.length>MAX_PACKAGES||positions.length<1||positions.length>MAX_PACKAGES||observedCodes.length!==packages.length||new Set(observedCodes).size!==observedCodes.length||new Set(packages.map(p=>p.id)).size!==packages.length||packages.some(p=>!p.id||!p.salesOrderLineId||!observedCodes.includes('PACK-'+p.id)))return fail('همه بسته‌های همین سند باید در خروج مشاهده شوند.');
 const used=new Set<string>(),holds=new Set<string>(),balances=new Set<string>();
 for(const pos of positions){if(!pos.balanceId||balances.has(pos.balanceId)||!pos.packageIds.length||!pos.reservationIds.length)return fail('موقعیت حواله نامعتبر است.');balances.add(pos.balanceId);let sum=BigInt(0);
 for(const id of pos.packageIds){const p=packages.find(p=>p.id===id);if(!p||used.has(id)||p.itemId!==pos.itemId||p.batchId!==pos.batchId||p.locationId!==pos.locationId)return fail('بسته با موقعیت حواله تطابق ندارد.');const n=parseStockDecimal(p.quantity);if(n<=BigInt(0)||n%BigInt(10000)!==BigInt(0))return fail('تعداد بسته نامعتبر است.');sum+=n;used.add(id);}
 if(sum!==parseStockDecimal(pos.quantity)||parseStockDecimal(pos.before)-sum!==parseStockDecimal(pos.after)||parseStockDecimal(pos.after)<parseStockDecimal(pos.otherReserved))return fail('مانده حواله نامعتبر است.');
 for(const id of pos.reservationIds){if(!id||holds.has(id))return fail('رزرو تکراری است.');holds.add(id);}}
 if(used.size!==packages.length)return fail('بسته‌ای از حواله جا افتاده است.');return [...holds].sort();
}
