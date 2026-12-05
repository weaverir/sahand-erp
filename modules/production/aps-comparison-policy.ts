/** Read-only comparisons from one verified APS snapshot. No new resource eligibility. */
import { ApsError, planKits, type Kit, type Slot } from './aps-policy.ts';
import type { ApsCapacity } from './aps-capacity-policy.ts';
import { summarizeApsOrders, type ApsOrderInput } from './aps-order-policy.ts';
import { parseQuantity } from './execution-policy.ts';
export type CapacityBounds={min:string|null;max:string|null};
import type { AdaptiveResult } from './aps-adaptive-policy.ts';
export type ScenarioKey='DUE'|'PRIORITY'|'MIN'|'MAX'|'ADAPTIVE';
export function parsePriorityNumbers(value:string):string[]{
  if(typeof value!=='string'||value.length>2400)throw new ApsError('فهرست اولویت بیش از سقف است.',400);
  if(!value.trim())return [];
  const list=value.split(/[,،]/).map(s=>s.trim());
  if(list.length>30||list.some(s=>!s||s.length>64||/[\x00-\x1f\x7f]/.test(s))||new Set(list).size!==list.length)throw new ApsError('حداکثر ۳۰ شماره دستور متمایز با ویرگول وارد کنید.',400);
  return list;
}
type Result=ReturnType<typeof planKits>;
export function compareApsScenarios(input:{kits:readonly Kit[];slots:readonly Slot[];now:Date;horizon:Date;buffer:number;verified?:ReadonlySet<string>;capacity:ApsCapacity;bounds:ReadonlyMap<string,CapacityBounds>;priorityNumbers:readonly string[];orders:readonly ApsOrderInput[];standard:Result;adaptive?:AdaptiveResult}){
  const {kits,slots,now,horizon,buffer,verified,capacity,bounds,orders,standard}=input;
  const numbers=parsePriorityNumbers(input.priorityNumbers.join(','));
  if(numbers.length!==input.priorityNumbers.length||numbers.some((n,i)=>n!==input.priorityNumbers[i]))throw new ApsError('فهرست اولویت نامعتبر است.',400);
  const choices=[...new Map(kits.map(k=>[k.orderId,{id:k.orderId,number:k.orderNumber,product:k.product}])).values()].sort((a,b)=>a.number.localeCompare(b.number));
  const priority=numbers.map(n=>{const hits=choices.filter(o=>o.number===n);if(hits.length!==1)throw new ApsError('شماره دستور اولویت‌دار در پک‌های فعال یافت نشد: '+n,400);return hits[0].id;});
  const summarize=(key:ScenarioKey,result:Result)=>{
    const orderCoverage=summarizeApsOrders(orders,result.kits,verified);
    const complete=orderCoverage.filter(o=>o.finish!==null);
    return {key,...result,orderCoverage,metrics:{completeOrders:complete.length,lateOrders:complete.filter(o=>o.late===true).length,unresolvedOrders:orderCoverage.length-complete.length,plannedPieces:result.kits.reduce((n,k)=>n+(k.reason?0:k.target),0),lateKits:result.kits.filter(k=>k.late===true).length,resourceMinutes:result.operations.reduce((n,o)=>n+o.minutes,0)}};
  };
  const run=(s:readonly Slot[])=>planKits(kits,s,now,horizon,buffer,verified,capacity,priority);
  const scenarios=[summarize('DUE',standard),summarize('PRIORITY',run(slots))];
  const missing=new Set<string>();
  for(const s of slots){const b=bounds.get(s.standardId);try{if(!b?.min||!b.max||parseQuantity(b.min,'METER')>parseQuantity(s.rate,'METER')||parseQuantity(b.max,'METER')<parseQuantity(s.rate,'METER'))missing.add(s.standardId);}catch{missing.add(s.standardId);}}
  // Refuse to manufacture an optimistic/conservative rate or silently mix assumptions.
  if(slots.length&&missing.size===0){
    scenarios.push(summarize('MIN',run(slots.map(s=>({...s,rate:bounds.get(s.standardId)!.min!})))));
    scenarios.push(summarize('MAX',run(slots.map(s=>({...s,rate:bounds.get(s.standardId)!.max!})))));
  }
  if(input.adaptive?.usable){
    const rates=new Map(input.adaptive.rows.map(r=>[r.standardId,r.suggested]));
    scenarios.push(summarize('ADAPTIVE',run(slots.map(s=>({...s,rate:rates.get(s.standardId)??s.rate})))));
  }
  return {scenarios,choices,priorityNumbers:numbers,missingRangeCount:missing.size,hasSlots:slots.length>0,...(input.adaptive?{adaptive:input.adaptive}:{})};
}
