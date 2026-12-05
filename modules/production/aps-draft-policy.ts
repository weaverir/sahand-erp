/** Explicit human locks for a read-only standard-rate draft. */
import { ApsError, parseApsQuery, parseDraftLocks, planKits, type DraftLock, type Kit, type Slot } from './aps-policy.ts';
import { parsePriorityNumbers } from './aps-comparison-policy.ts';
import type { ApsCapacity } from './aps-capacity-policy.ts';
import { summarizeApsOrders, type ApsOrderInput } from './aps-order-policy.ts';
export function parseDraftRequest(raw:unknown,now=new Date()){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new ApsError('درخواست پیش‌نمایش نامعتبر است.',400);
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==5||Object.keys(r).some(k=>!['scope','days','buffer','priority','locks'].includes(k))||(r.scope!=='orders'&&r.scope!=='reserved')||typeof r.days!=='number'||typeof r.buffer!=='number'||typeof r.priority!=='string')throw new ApsError('درخواست پیش‌نمایش نامعتبر است.',400);
  const query=parseApsQuery(new URLSearchParams({scope:String(r.scope),days:String(r.days),buffer:String(r.buffer)}),now);
  return {query,priority:parsePriorityNumbers(r.priority),locks:parseDraftLocks(r.locks)};
}
export function buildApsDraft(input:{kits:readonly Kit[];slots:readonly Slot[];now:Date;horizon:Date;buffer:number;verified?:ReadonlySet<string>;capacity:ApsCapacity;priority:readonly string[];locks:readonly DraftLock[];orders:readonly ApsOrderInput[]}){
  const {kits,slots,now,horizon,buffer,verified,capacity,orders}=input;
  const priority=parsePriorityNumbers(input.priority.join(','));
  if(priority.length!==input.priority.length||priority.some((n,i)=>n!==input.priority[i]))throw new ApsError('اولویت نامعتبر است.',400);
  const orderIds=priority.map(n=>{const hits=[...new Set(kits.filter(k=>k.orderNumber===n).map(k=>k.orderId))];if(hits.length!==1)throw new ApsError('شماره دستور اولویت‌دار نامعتبر است.',400);return hits[0];});
  const locks=parseDraftLocks(input.locks);
  const standard=planKits(kits,slots,now,horizon,buffer,verified,capacity,orderIds);
  const result=locks.length?planKits(kits,slots,now,horizon,buffer,verified,capacity,orderIds,locks):standard;
  const before=summarizeApsOrders(orders,standard.kits,verified),after=summarizeApsOrders(orders,result.kits,verified);
  // Only slots already verified by APS; no new eligibility or private HR data.
  const assignments=slots.map(s=>({assignmentId:s.id,orderId:s.orderId,stepId:s.stepId,machine:s.machine,operator:s.operator,start:s.start.toISOString(),end:s.end.toISOString()}));
  return {result,orderCoverage:after,before,assignments,locks,priority,asOf:now.toISOString(),horizon:horizon.toISOString(),mode:'READ_ONLY_DRAFT' as const};
}
export type ApsDraft=ReturnType<typeof buildApsDraft>;
