import { ApsError, type Slot, type planKits } from './aps-policy.ts';
import type { ApsCapacity } from './aps-capacity-policy.ts';

export type ResourceCandidate = {
  orderId:string; orderNumber:string; due:Date|null; sequence:number; stepId:string; step:string;
  sessionId:string; start:Date; end:Date; machineId:string; machine:string; operatorId:string; operator:string;
  slots:readonly Slot[];
};
export type ResourceBooking = {machineId:string;operatorId:string;start:Date;end:Date};
const overlap=(a:ResourceBooking,b:ResourceBooking)=>a.start<b.end&&b.start<a.end&&(a.machineId===b.machineId||a.operatorId===b.operatorId);
const group=(c:ResourceCandidate)=>JSON.stringify([c.sessionId,c.stepId]);
const score=(c:ResourceCandidate)=>c.slots.reduce((sum,s)=>sum+(+s.end-+s.start)/3600000*Number(s.rate),0);
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
/** Conservative whole-session suggestions; no actual assignment is created. */
export function selectResourceSuggestions(candidates:readonly ResourceCandidate[],bookings:readonly ResourceBooking[],capacity:ApsCapacity,existing:readonly Slot[]){
  if(candidates.length>1500||bookings.length>500)throw new ApsError('شواهد پیشنهاد منابع بیش از سقف است.');
  const valid=(r:ResourceBooking)=>Number.isFinite(+r.start)&&Number.isFinite(+r.end)&&r.start<r.end;
  if(bookings.some(b=>!valid(b))||candidates.some(c=>!valid(c)||!c.slots.length||!Number.isFinite(score(c))||score(c)<=0||c.slots.some(s=>!Number.isFinite(+s.start)||!Number.isFinite(+s.end)||s.start>=s.end||s.start<c.start||s.end>c.end||s.machineId!==c.machineId||s.operatorId!==c.operatorId||s.orderId!==c.orderId||s.sessionId!==c.sessionId||s.stepId!==c.stepId)))throw new ApsError('شواهد پیشنهاد منابع نامعتبر است.');
  const occupied:ResourceBooking[]=[...bookings,...capacity.intervals.map(o=>({machineId:o.machineId,operatorId:o.operatorId,start:new Date(o.start),end:new Date(o.end)}))];
  const selected:ResourceCandidate[]=[];
  const groups=new Set(existing.map(s=>JSON.stringify([s.sessionId,s.stepId])));
  const ordered=[...candidates].sort((a,b)=>(a.due?+a.due:Infinity)-(b.due?+b.due:Infinity)||cmp(a.orderNumber,b.orderNumber)||+a.start-+b.start||a.sequence-b.sequence||cmp(a.sessionId,b.sessionId)||cmp(a.stepId,b.stepId)||score(b)-score(a)||cmp(a.machineId,b.machineId)||cmp(a.operatorId,b.operatorId));
  for(const c of ordered){
    if(capacity.orderIds.has(c.orderId)||groups.has(group(c))||occupied.some(b=>overlap(c,b)))continue;
    selected.push(c);groups.add(group(c));occupied.push(c);
  }
  return selected;
}
export function resourceBlockers(result:ReturnType<typeof planKits>){
  const counts=new Map<string,number>();
  for(const k of result.kits){if(!k.reason)continue;const key=k.reason==='NO_SLOT'?`NO_SLOT: ${k.blockedStep??'—'}`:k.reason;counts.set(key,(counts.get(key)??0)+1);}
  return [...counts].map(([reason,count])=>({reason,count})).sort((a,b)=>b.count-a.count||cmp(a.reason,b.reason));
}
