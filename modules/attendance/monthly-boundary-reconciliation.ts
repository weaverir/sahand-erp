import { normalizeWorkIntervals, type MinuteInterval } from "./monthly-work-policy";
import type { ScheduledPremiumRow } from "./scheduled-premium-policy";
import type { previewDailyDeficits } from "./daily-deficit-policy";

type Range = [number, number];
type Evidence = { paidPresence: readonly MinuteInterval[]; required: readonly MinuteInterval[] };
export type BoundaryReconciliation = {
  incomingDuty: number; outgoingDuty: number; incomingOutside: number; outgoingOutside: number;
  originDuty: number; civilDuty: number; verified: boolean; incomingResolved?:number; outgoingResolved?:number;
};
const duration = (ranges: readonly Range[]) => ranges.reduce((n, [a,b]) => n+b-a, 0);
const intersect = (a: readonly Range[], b: readonly Range[]): Range[] => a.flatMap(([s,e])=>b.flatMap(([t,u]):Range[]=>Math.max(s,t)<Math.min(e,u)?[[Math.max(s,t),Math.min(e,u)]]:[]));
const safe = (n:number) => Number.isSafeInteger(n)&&n>=0;

/** Bridge the two accounting bases using actual intervals, not their net difference.
 * Only scheduled in-duty presence can be reconciled automatically. Outside-duty
 * carry is explicitly withheld; never moves compensation or authorizes overtime. */
export function reconcileMonthlyBoundary(input:{startsAt:Date;endsAt:Date;dates:ReadonlySet<string>;
  deficits:ReturnType<typeof previewDailyDeficits>["rows"];scheduled:readonly ScheduledPremiumRow[];evidence:ReadonlyMap<string,Evidence>}):BoundaryReconciliation {
  const start=+input.startsAt,end=+input.endsAt;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)throw Error("Invalid period");
  const result:BoundaryReconciliation={incomingDuty:0,outgoingDuty:0,incomingOutside:0,outgoingOutside:0,originDuty:0,civilDuty:0,verified:true};
  const seen=new Set<string>(), origin=new Map<string,number>();
  const dates=[...input.dates].sort();
  if(!dates.length)throw Error("Missing period dates");
  for(const row of input.scheduled){
    if(seen.has(row.recordId))throw Error("Duplicate boundary record");seen.add(row.recordId);
    if(row.status!=="CALCULATED"||!row.slices){result.verified=false;continue;}
    const e=input.evidence.get(row.recordId);if(!e){result.verified=false;continue;}
    const paid=normalizeWorkIntervals(e.paidPresence,true), duty=normalizeWorkIntervals(e.required,false,true);
    const inside=intersect(paid,duty), clipped=intersect(inside,[[start,end]]), paidClipped=intersect(paid,[[start,end]]);
    const fullDuty=duration(inside), civilDuty=duration(clipped), fullOutside=duration(paid)-fullDuty, civilOutside=duration(paidClipped)-civilDuty;
    if(row.slices.some(s=>!input.dates.has(s.civilDate))||row.slices.reduce((n,s)=>n+s.inDutyPresence,0)!==civilDuty||row.slices.reduce((n,s)=>n+s.outsideDutyPresence,0)!==civilOutside){result.verified=false;continue;}
    result.civilDuty+=civilDuty;
    if(input.dates.has(row.workDate)){
      origin.set(row.workDate,(origin.get(row.workDate)??0)+fullDuty);
      result.outgoingDuty+=fullDuty-civilDuty;
      result.outgoingOutside+=fullOutside-civilOutside;
    }else{
      // Future-origin attendance inside this period cannot be treated as trusted carry.
      if(row.workDate>=dates[0])result.verified=false;
      result.incomingDuty+=civilDuty;result.incomingOutside+=civilOutside;
    }
  }
  const dayIds=new Set<string>();
  for(const d of input.deficits){
    if(dayIds.has(d.workDate)||!input.dates.has(d.workDate))throw Error("Invalid deficit scope");dayIds.add(d.workDate);
    if(!d.detail){result.verified=false;continue;}
    const actual=d.detail.milliseconds.inShiftPresence;
    if(!safe(actual)||actual!==(origin.get(d.workDate)??0))result.verified=false;
    result.originDuty+=actual;
  }
  if(dayIds.size!==input.dates.size||result.originDuty-result.outgoingDuty+result.incomingDuty!==result.civilDuty||!Object.entries(result).filter(([k])=>k!=="verified").every(([,v])=>typeof v==="number"&&safe(v)))result.verified=false;
  return result;
}
