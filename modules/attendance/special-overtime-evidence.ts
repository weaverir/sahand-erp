import { createHash } from "node:crypto";
import { normalizeWorkIntervals, type MinuteInterval } from "./monthly-work-policy";
import { classifyScheduledPremiumPresence, type ScheduledPremiumRow } from "./scheduled-premium-policy";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

const MINUTE = 60_000;
type Range = [number, number];
const total = (ranges: readonly Range[]) => ranges.reduce((sum,[a,b])=>sum+b-a,0);
const intersect = (left: readonly Range[], right: readonly Range[]): Range[] => left.flatMap(([a,b]) => right.flatMap(([c,d]): Range[] => Math.max(a,c)<Math.min(b,d)?[[Math.max(a,c),Math.min(b,d)]]:[]));
function subtract(left: readonly Range[], right: readonly Range[]): Range[] {
  return left.flatMap(([a,b])=>{
    const result: Range[]=[]; let cursor=a;
    for (const [s,e] of intersect([[a,b]],right)) {
      if (cursor<s) result.push([cursor,s]);
      cursor=Math.max(cursor,e);
    }
    if (cursor<b) result.push([cursor,b]);
    return result;
  });
}
const iso = (ranges: readonly Range[]): MinuteInterval[] => ranges.map(([a,b])=>({startAt:new Date(a).toISOString(),endAt:new Date(b).toISOString()}));
const id = /^[a-zA-Z0-9_-]{1,128}$/;
type Scope = {periodId:string; employeeUserId:string; recordId:string; employeeAssignmentId:string; workDate:string};
type Source = {source:string;sourceId:string|null;version:number|null};
export type SpecialOvertimeEvidence = {
  schemaVersion:1; scope:Scope; evidenceKey:string; civilDate:string;
  dayKind:"OFFICIAL_HOLIDAY"|"FRIDAY"|"REST_DAY"|"REGULAR";
  eligiblePaidIntervals:MinuteInterval[]; eligibleNetIntervals:MinuteInterval[]; eligibleNightNetIntervals:MinuteInterval[];
  candidateMilliseconds:number; maxWholeMinutes:number;
};
export type SpecialOvertimeRow = {recordId:string;workDate:string; status:"EVIDENCE_READY"|"NO_CANDIDATE"|"REVIEW_REQUIRED"|"NOT_ELAPSED"|"CARRY_REVIEW"; evidence:SpecialOvertimeEvidence[]|null};

/** Evidence only, not permission or a decision. Special civil-day surplus is
 * disjoint from ordinary compensation. A carry from another origin period is
 * withheld unless the caller explicitly enables incoming civil-period decisions. */
export function buildSpecialOvertimeEvidence(input:{scope:Scope; source:Source; recordStatus:string; row:ScheduledPremiumRow;
  paidPresence:readonly MinuteInterval[]; netWork:readonly MinuteInterval[]; required:readonly MinuteInterval[];
  periodStartsAt:Date;periodEndsAt:Date;originInPeriod:boolean;hasConflict:boolean;historicalCivilDates?:ReadonlySet<string>;allowIncomingCarry?:boolean}):SpecialOvertimeRow {
  const {scope,row,source}=input;
  const base={recordId:row.recordId,workDate:row.workDate};
  const withheld=(status:"REVIEW_REQUIRED"|"NOT_ELAPSED"|"CARRY_REVIEW"):SpecialOvertimeRow=>({...base,status,evidence:null});
  if (input.hasConflict || row.status==="REVIEW_REQUIRED") return withheld("REVIEW_REQUIRED");
  if (row.status==="NOT_ELAPSED") return withheld("NOT_ELAPSED");
  try {
    if (!row.slices || scope.recordId!==row.recordId || scope.workDate!==row.workDate ||
        ![scope.periodId,scope.employeeUserId,scope.recordId,scope.employeeAssignmentId].every(x=>id.test(x)) ||
        !["COMPLETED","APPROVED"].includes(input.recordStatus) || !["WEEKLY","EMPLOYEE","UNIT","COMPANY","EXCEPTIONAL"].includes(source.source) ||
        !source.sourceId || !id.test(source.sourceId) || (source.source==="WEEKLY" ? !Number.isSafeInteger(source.version)||source.version!<1 : source.version!==null)) throw new Error("Invalid special overtime scope");
    const slices=new Map(row.slices.map(s=>[s.civilDate,s]));
    if (slices.size!==row.slices.length) throw new Error("Duplicate civil slice");
    const actual=classifyScheduledPremiumPresence({...input,classify:date=>{const s=slices.get(date);if(!s)throw new Error("Missing civil slice");return s.dayKind;}});
    if(actual.length!==slices.size || actual.some(s=>{const expected=slices.get(s.civilDate);return !expected||Object.entries(s).some(([k,v])=>expected[k as keyof typeof s]!==v);})) throw new Error("Inconsistent premium evidence");
    const paid=normalizeWorkIntervals(input.paidPresence,true), net=normalizeWorkIntervals(input.netWork,true), duty=normalizeWorkIntervals(input.required,false,true);
    // Pure in-duty carry has no overtime candidate. Any outside-duty carry
    // must still be explicitly reconciled, including regular civil days.
    const incoming = !input.originInPeriod;
    if (incoming && (!input.allowIncomingCarry || +getTehranWorkDateBounds(new Date(`${scope.workDate}T00:00:00Z`)).endsAt > +input.periodStartsAt)) return actual.some(s=>s.outsideDutyPresence>0) ? withheld("CARRY_REVIEW") : {...base,status:"NO_CANDIDATE",evidence:[]};
    const outside=subtract(paid,duty);
    const evidence:SpecialOvertimeEvidence[]=[];
    for(const s of actual){
      if((s.dayKind==="REGULAR"&&!incoming)||(s.outsideDutyPresence===0&&!input.historicalCivilDates?.has(s.civilDate)))continue;
      const bounds=getTehranWorkDateBounds(new Date(`${s.civilDate}T00:00:00Z`));
      const start=+bounds.startsAt,end=+bounds.endsAt;
      if(start<+input.periodStartsAt||end>+input.periodEndsAt)throw new Error("Partial civil date");
      const eligible=intersect(outside,[[start,end]]), work=intersect(net,eligible), night=intersect(work,[[start,start+360*MINUTE],[start+1320*MINUTE,end]]);
      if(total(eligible)!==s.outsideDutyPresence||total(night)!==s.nightOutsideDutyNetWork)throw new Error("Special capacity mismatch");
      const canonical=[1,scope.periodId,scope.employeeUserId,scope.recordId,scope.employeeAssignmentId,scope.workDate,input.recordStatus,source.source,source.sourceId,source.version,
        +input.periodStartsAt,+input.periodEndsAt,paid,net,duty,actual.map(v=>[v.civilDate,v.dayKind]),s.civilDate,eligible,work,night];
      evidence.push({schemaVersion:1,scope:{...scope},evidenceKey:createHash("sha256").update(JSON.stringify(canonical)).digest("hex"),civilDate:s.civilDate,dayKind:s.dayKind,
        eligiblePaidIntervals:iso(eligible),eligibleNetIntervals:iso(work),eligibleNightNetIntervals:iso(night),candidateMilliseconds:total(eligible),maxWholeMinutes:Math.floor(total(eligible)/MINUTE)});
    }
    return {...base,status:evidence.length?"EVIDENCE_READY":"NO_CANDIDATE",evidence};
  } catch {return withheld("REVIEW_REQUIRED");}
}

/** Validate a proposed exact interval selection against freshly rebuilt server
 * evidence. Not an approval, and not a way to reinterpret legacy quantities. */
export function validateSpecialOvertimeSelection(evidence:SpecialOvertimeEvidence,expectedKey:string,selection:readonly MinuteInterval[]) {
  if(evidence.schemaVersion!==1||! /^[a-f0-9]{64}$/.test(expectedKey)||evidence.evidenceKey!==expectedKey)throw new Error("Stale special overtime evidence");
  const allowed=normalizeWorkIntervals(evidence.eligiblePaidIntervals,true,true), chosen=normalizeWorkIntervals(selection,true,true);
  const net=normalizeWorkIntervals(evidence.eligibleNetIntervals,true,true),night=normalizeWorkIntervals(evidence.eligibleNightNetIntervals,true,true);
  if(total(allowed)!==evidence.candidateMilliseconds||evidence.maxWholeMinutes!==Math.floor(total(allowed)/MINUTE)||total(intersect(net,allowed))!==total(net)||total(intersect(night,net))!==total(night)||total(intersect(chosen,allowed))!==total(chosen))throw new Error("Invalid special overtime selection");
  return {selectedIntervals:iso(chosen),selectedMilliseconds:total(chosen),unselectedMilliseconds:total(allowed)-total(chosen),selectedNetMilliseconds:total(intersect(chosen,net)),selectedNightNetMilliseconds:total(intersect(chosen,night))};
}
