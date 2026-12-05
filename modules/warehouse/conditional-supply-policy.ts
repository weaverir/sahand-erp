/** Advisory-only coverage projection. No material reservation, receipt or APS execution. */
import {parseStockDecimal as qty,formatStockDecimal as fmt} from './stock-availability-policy.ts';
import {validDay} from './supply-forecast-policy.ts';
import type {NetDemand} from './preventive-mrp-policy.ts';
const zero=BigInt(0);
const id=(s:string)=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
function shift(day:string,n:number){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);const result=d.toISOString().slice(0,10);if(!validDay(result))throw new Error('Invalid readiness date');return result;}
export type MaterialReadinessState='COVERED'|'FREE_STOCK'|'CONDITIONAL_PURCHASE'|'UNKNOWN';
export type MaterialReadiness={orderId:string;state:MaterialReadinessState;readyDay:string|null;outstanding:string;reason:'NONE'|'SHARED_FREE_STOCK'|'ASSUMED_PURCHASE'|'OUTSIDE_HORIZON'|'NO_LEAD_TIER'|'TIMING_REVIEW'};
export type ReadinessInput={today:string;end:string;freeVerified:string;bufferDays:number;earliestReceipt:string|null;suggestedQuantity:string;orderIds:readonly string[];demands:readonly NetDemand[];timingInvalid:boolean};
/** Same-day demand competes as a group: no arbitrary preference by ID. A single hypothetical
 * purchase of the existing gross recommendation is assumed placed today. Its date is not a PO.
 * Date-only arrivals cannot cover demand on that day; the configured buffer is additional margin.
 */
export function projectMaterialReadiness(input:ReadinessInput):MaterialReadiness[]{
 const {today,end,bufferDays}=input;
 if(!validDay(today)||!validDay(end)||end<today||!Number.isInteger(bufferDays)||bufferDays<0||bufferDays>90||input.orderIds.length>300||input.demands.length>10000)throw new Error('Invalid readiness evidence');
 const free=qty(input.freeVerified),purchase=qty(input.suggestedQuantity),orders=new Set(input.orderIds),seen=new Set<string>();
 if(orders.size!==input.orderIds.length||input.orderIds.some(x=>!id(x)))throw new Error('Duplicate/invalid order');
 if(input.earliestReceipt!==null&&(!validDay(input.earliestReceipt)||input.earliestReceipt<=today||purchase<=zero))throw new Error('Invalid hypothetical receipt');
 const ready=input.earliestReceipt===null?null:shift(input.earliestReceipt,bufferDays+1);
 const byDay=new Map<string,{orderId:string;q:bigint}[]>(),out=new Map<string,bigint>(),result=new Map<string,MaterialReadiness>();
 for(const orderId of orders){out.set(orderId,zero);result.set(orderId,{orderId,state:'COVERED',readyDay:today,outstanding:'0',reason:'NONE'});}
 for(const d of input.demands){if(!id(d.id)||seen.has(d.id)||!orders.has(d.orderId)||!validDay(d.day))throw new Error('Invalid demand identity');seen.add(d.id);const q=qty(d.outstanding);if(q===zero)continue;const day=d.day<today?today:d.day;const arr=byDay.get(day)??[];arr.push({orderId:d.orderId,q});byDay.set(day,arr);out.set(d.orderId,out.get(d.orderId)!+q);}
 let cumulative=zero;
 const rank:Record<MaterialReadinessState,number>={COVERED:0,FREE_STOCK:1,CONDITIONAL_PURCHASE:2,UNKNOWN:3};
 for(const [day,rows] of [...byDay].sort(([a],[b])=>a.localeCompare(b))){
  cumulative+=rows.reduce((s,r)=>s+r.q,zero);
  let state:MaterialReadinessState='FREE_STOCK',readyDay:string|null=today,reason:MaterialReadiness['reason']='SHARED_FREE_STOCK';
  if(day>end){state='UNKNOWN';readyDay=null;reason='OUTSIDE_HORIZON';}
  else if(cumulative>free){if(ready!==null&&ready<=end&&cumulative<=free+purchase){state='CONDITIONAL_PURCHASE';readyDay=ready;reason='ASSUMED_PURCHASE';}else{state='UNKNOWN';readyDay=null;reason=ready!==null&&ready>end?'OUTSIDE_HORIZON':'NO_LEAD_TIER';}}
  for(const r of rows){const prev=result.get(r.orderId)!;if(rank[state]>rank[prev.state])result.set(r.orderId,{...prev,state,readyDay,reason});}
 }
 return [...result.values()].map(r=>({...r,outstanding:fmt(out.get(r.orderId)!),...(input.timingInvalid?{state:'UNKNOWN' as const,readyDay:null,reason:'TIMING_REVIEW' as const}:{})})).sort((a,b)=>a.orderId.localeCompare(b.orderId));
}
export type DemandOrigin='SALES'|'STOCK_PRODUCTION';
export type SupplyWorkOrderLink={workOrderId:string;salesOrderId:string;stockWorkOrderId?:never}|{workOrderId:string;stockWorkOrderId:string;salesOrderId?:never};
export type OrderMaterialInput={origin?:DemandOrigin;orderId:string;orderNumber:string;requiredBy:string;materials:readonly {itemId:string;locationId:string;sku:string}[]};
export type MaterialProjection={itemId:string;locationId:string;rows:readonly MaterialReadiness[]|null};
export type OrderReadinessState=MaterialReadinessState;
type OrderMaterialDetail=OrderMaterialInput['materials'][number]&{state:MaterialReadinessState;readyDay:string|null;outstanding:string|null;reason:MaterialReadiness['reason']|'MISSING_PROFILE'|'MISSING_EVIDENCE'};
export function combineOrderReadiness(orders:readonly OrderMaterialInput[],materials:readonly MaterialProjection[]){
 const key=(a:string,b:string)=>JSON.stringify([a,b]);
 const map=new Map(materials.map(m=>[key(m.itemId,m.locationId),m]));
 if(map.size!==materials.length||new Set(orders.map(o=>o.orderId)).size!==orders.length)throw new Error('Duplicate readiness input');
 return orders.map(o=>{
  if(!id(o.orderId)||!validDay(o.requiredBy)||!o.materials.length||new Set(o.materials.map(m=>key(m.itemId,m.locationId))).size!==o.materials.length)throw new Error('Invalid order materials');
  const detail=o.materials.map((m):OrderMaterialDetail=>{const p=map.get(key(m.itemId,m.locationId));const r=p?.rows?.find(r=>r.orderId===o.orderId);return {...m,state:r?.state??'UNKNOWN' as const,readyDay:r?.readyDay??null,outstanding:r?.outstanding??null,reason:r?.reason??(p?'MISSING_EVIDENCE':'MISSING_PROFILE')};});
  const unknown=detail.some(m=>m.state==='UNKNOWN'||m.readyDay===null);
  const state:OrderReadinessState=unknown?'UNKNOWN':detail.some(m=>m.state==='CONDITIONAL_PURCHASE')?'CONDITIONAL_PURCHASE':detail.some(m=>m.state==='FREE_STOCK')?'FREE_STOCK':'COVERED';
  const readyDay=unknown?null:detail.reduce((max,m)=>m.readyDay!>max?m.readyDay!:max,'');
  return {origin:o.origin??'SALES' as const,orderId:o.orderId,orderNumber:o.orderNumber,requiredBy:o.requiredBy,state,readyDay,late:readyDay!==null&&readyDay>o.requiredBy,detail};
 }).sort((a,b)=>a.requiredBy.localeCompare(b.requiredBy)||a.orderNumber.localeCompare(b.orderNumber)||a.orderId.localeCompare(b.orderId));
}
