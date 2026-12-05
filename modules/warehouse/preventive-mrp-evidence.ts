/** Bridges immutable release/kit evidence to the advisory forecast. No Prisma or writes.
 * The future reader must load ALL approved releases for one item/location and one transaction,
 * including releases without ProductionSupplyRequest. It must not pass a truncated snapshot.
 */
import {compareNeeds} from '../sales/production-release-policy.ts';
import {calculatePreventiveSupplyProgress,type SupplySource,type StockSupplySource,type SupplyOrder,type SupplyBalance,type SupplyHold,type SupplyMovement} from './production-supply-progress-policy.ts';
import {parseStockDecimal as qty,formatStockDecimal as fmt} from './stock-availability-policy.ts';
import {forecastPreventiveSupply,type PreventiveProfile,type ConditionalReceipt,type NetDemand} from './preventive-mrp-policy.ts';
import {projectMaterialReadiness} from './conditional-supply-policy.ts';
import type {MaterialTiming} from './aps-material-timing.ts';
export type ReleasedDemandEvidence={source:SupplySource|StockSupplySource;orders:SupplyOrder[];movements:SupplyMovement[]};
export type PreventiveEvidence={profile:PreventiveProfile;today:string;horizonDays:number;balances:SupplyBalance[];holds:SupplyHold[];releases:ReleasedDemandEvidence[];receipts:ConditionalReceipt[];complete:boolean;timing?:MaterialTiming};
export function forecastFromReleaseEvidence(e:PreventiveEvidence){
  if(e.complete!==true||e.releases.length>300||e.balances.length>5000||e.holds.length>5000)throw new Error('شواهد کامل و معتبر برای پیش‌بینی در دسترس نیست.');
  const p=e.profile,seenSources=new Set<string>(),seenOrders=new Set<string>(),seenKits=new Set<string>(),seenMovements=new Set<string>();
  if(e.balances.some(b=>b.itemId!==p.itemId)||e.holds.some(h=>h.itemId!==p.itemId)||new Set(e.holds.map(h=>h.id)).size!==e.holds.length)throw new Error('موجودی یا رزرو خارج از دامنه یا تکراری است.');
  const free=compareNeeds([{itemId:p.itemId,sku:p.itemId,name:p.itemId,unit:p.unit,required:'0'}],e.balances,e.holds)[0].free;
  const demands:NetDemand[]=[];
  const reservedByDay=new Map<string,bigint>(),scheduledByDay=new Map<string,bigint>();
  let reservedRecorded=BigInt(0),reservedFallback=BigInt(0),reservedOverdue=BigInt(0);
  const zero=BigInt(0);
  const add=(m:Map<string,bigint>,day:string,q:bigint)=>m.set(day,(m.get(day)??zero)+q);
  let covered=BigInt(0),issued=BigInt(0),remaining=BigInt(0),required=BigInt(0);
  for(const entry of e.releases){
    const s=entry.source;
    const orderId='stockWorkOrderId' in s?s.stockWorkOrderId:s.salesOrderId;
    if('stockWorkOrderId' in s&&'salesOrderId' in s)throw new Error('منشأ دوگانه تقاضا نامعتبر است.');
    if(s.itemId!==p.itemId||s.locationId!==p.locationId||s.unit!==p.unit||seenSources.has(orderId))throw new Error('دامنه یا هویت سند تأیید تولید ناسازگار است.');
    seenSources.add(orderId);
    for(const o of entry.orders){if(seenOrders.has(o.id))throw new Error('دستور تولید تکراری است.');seenOrders.add(o.id);for(const k of o.kits){if(seenKits.has(k.id))throw new Error('کیت تکراری در چند سفارش است.');seenKits.add(k.id);}}
    for(const m of entry.movements){if(seenMovements.has(m.id))throw new Error('حواله تکراری در چند سفارش است.');seenMovements.add(m.id);}
    const r=calculatePreventiveSupplyProgress(s,entry.orders,e.balances,e.holds,entry.movements);
    if(r.free!==free)throw new Error('موجودی آزاد بین سفارش‌ها متفاوت است.');
    required+=qty(r.required);covered+=qty(r.reserved);issued+=qty(r.issued);remaining+=qty(r.outstanding);
    // Per-kit timing is derived only after the existing exact BOM/hold/issue reconciliation.
    // Free stock already excludes the holds: reserved demand is shown separately, never subtracted again.
    const byNumber=new Map(entry.orders.map(o=>[o.orderNumber,o]));
    if(byNumber.size!==entry.orders.length)throw new Error('شماره دستور تولید تکراری است.');
    const netByDay=new Map<string,bigint>();
    for(const d of r.detail){
      const o=byNumber.get(d.workOrder);if(!o)throw new Error('مرجع دستور تولید نامعتبر است.');
      const k=o.kits.find(k=>k.sequence===d.sequence&&k.status!=='CANCELLED');
      const recorded=k?e.timing?.days.get(k.id):undefined;
      const held=qty(d.reserved),net=qty(d.outstanding);
      if(held>zero){const day=recorded??s.requiredBy,clamped=day<e.today?e.today:day;add(reservedByDay,clamped,held);if(recorded){reservedRecorded+=held;add(scheduledByDay,clamped,held);}else reservedFallback+=held;if(day<e.today)reservedOverdue+=held;}
      // A later recorded start never postpones the conservative procurement deadline.
      if(net>zero)add(netByDay,recorded&&recorded<s.requiredBy?recorded:s.requiredBy,net);
    }
    for(const [day,q] of [...netByDay].sort(([a],[b])=>a.localeCompare(b)))demands.push({id:`d${demands.length+1}`,orderId,day,outstanding:fmt(q)});
  }
  if(required!==covered+issued+remaining)throw new Error('مانده تقاضا با شواهد مصرف و رزرو سازگار نیست.');
  const forecast=forecastPreventiveSupply({profile:p,today:e.today,horizonDays:e.horizonDays,freeVerified:free,demands,receipts:e.receipts});
  if(reservedRecorded+reservedFallback!==covered||demands.reduce((a,d)=>a+qty(d.outstanding),zero)!==remaining)throw new Error('زمان‌بندی مواد با مقادیر تطبیق ندارد.');
  const timing={reservedRecorded:fmt(reservedRecorded),reservedFallback:fmt(reservedFallback),reservedOverdue:fmt(reservedOverdue),reservedOutsideHorizon:fmt([...reservedByDay].filter(([d])=>d>forecast.end).reduce((a,[,q])=>a+q,zero)),invalid:e.timing?.invalidSnapshot===true||e.releases.some(r=>r.orders.some(o=>e.timing?.invalidOrders.has(o.id))),rows:forecast.rows.map(r=>({day:r.day,reserved:fmt(reservedByDay.get(r.day)??zero),recorded:fmt(scheduledByDay.get(r.day)??zero),unreserved:r.demand}))};
  const readiness=projectMaterialReadiness({today:e.today,end:forecast.end,freeVerified:free,bufferDays:p.bufferDays,earliestReceipt:forecast.earliestReceipt,suggestedQuantity:forecast.suggestedQuantity,orderIds:[...seenSources],demands,timingInvalid:timing.invalid});
  return {...forecast,timing,readiness,evidence:{freeVerified:free,required:fmt(required),reserved:fmt(covered),issued:fmt(issued),outstanding:fmt(remaining),releaseCount:seenSources.size,demandCount:demands.length}};
}
