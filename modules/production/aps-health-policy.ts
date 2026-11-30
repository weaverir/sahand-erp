/** A current resource check is not execution approval or a delivery promise. */
import { activeRate, approvedWindows, ApsError, type Rate } from './aps-policy.ts';
import { baselineDetails } from './aps-baseline-policy.ts';

function identity(value:unknown):string {
  if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{2,128}$/.test(value))throw new ApsError('شناسه شواهد برنامه نامعتبر است.',409);
  return value;
}
export function healthOperations(evidence:unknown,orderId:string){
  const detail=baselineDetails(evidence);
  const raw=evidence as {orderId?:unknown;operations:Record<string,unknown>[]};
  if(raw.orderId!==orderId)throw new ApsError('مرجع دستور نسخه نامعتبر است.',409);
  return detail.operations.map((op,i)=>{
    const row=raw.operations[i];
    if(typeof row.version!=='number'||!Number.isSafeInteger(row.version)||row.version<1||typeof row.rate!=='string'||!/^[0-9]+(?:\.[0-9]{1,4})?$/.test(row.rate))throw new ApsError('نرخ ثبت‌شده نامعتبر است.',409);
    return {...op,assignmentId:identity(row.assignmentId),sessionId:identity(row.sessionId),standardId:identity(row.standardId),version:row.version,rate:row.rate};
  });
}
type Operation=ReturnType<typeof healthOperations>[number];
export type HealthAssignment={id:string;sessionId:string;machineId:string;operatorUserId:string;routingStepId:string|null;allocationMode:string;
  session:{workOrderId:string;workDate:Date;workShiftId:string;startsAt:Date;endsAt:Date;workOrder:{status:string;routingVersionId:string}};
  machine:{status:string;managedAssignments:boolean;workCenterCode:string};
  operator:{isActive:boolean;accessLevel:string;employeeProfile:{employmentStatus:string}|null};
  routingStep:{routingVersionId:string;workCenterCode:string|null;outputUnit:string|null}|null};
export type HealthEvidence={assignments:readonly HealthAssignment[];qualifications:readonly {operatorUserId:string;machineId:string;routingStepId:string}[];
  memberships:readonly {userId:string;startDate:Date;endDate:Date|null}[];
  segments:readonly {schedule:{employeeUserId:string};workDate:Date;workShiftId:string|null;startsAt:Date;endsAt:Date}[];
  holidayWindowsByAssignment?:ReadonlyMap<string,readonly {startsAt:Date;endsAt:Date}[]>;
  operatorGrants:ReadonlySet<string>;rates:readonly Rate[];
  kits:readonly {id:string;workOrderId:string;sequence:number;targetFinishedPieces:number;status:string;acceptedAt:Date|null}[];
  downtimes:readonly {assignment:{machineId:string};startsAt:Date;endsAt:Date}[]};
export function assessBaselineHealth(orderId:string,operations:readonly Operation[],current:HealthEvidence,now:Date){
  if(!Number.isFinite(+now))throw new ApsError('زمان بررسی نامعتبر است.',409);
  const rows=operations.map(op=>{
    const start=new Date(op.start),end=new Date(op.end);
    const reasons:string[]=[];
    const phase=end<=now?'ELAPSED':start<=now?'CURRENT':'FUTURE';
    // A passed or currently running interval cannot establish execution or completion.
    if(phase!=='FUTURE')return {kitId:op.kitId,stepId:op.stepId,kitSequence:op.kitSequence,step:op.step,start:op.start,end:op.end,phase,reasons:['EXECUTION_REVIEW_REQUIRED']};
    const b=current.assignments.find(a=>a.id===op.assignmentId);
    if(!b||b.sessionId!==op.sessionId||b.machineId!==op.machineId||b.operatorUserId!==op.operatorId||b.routingStepId!==op.stepId||b.session.workOrderId!==orderId||b.allocationMode==='LEGACY')reasons.push('ASSIGNMENT_CHANGED');
    else{
      const s=b.session,r=b.routingStep;
      if(!['RELEASED','IN_PROGRESS'].includes(s.workOrder.status))reasons.push('ORDER_NOT_ACTIVE');
      if(!(s.startsAt<=start&&end<=s.endsAt&&s.startsAt<s.endsAt&&+s.endsAt-+s.startsAt<=16*3600000))reasons.push('SESSION_CHANGED');
      if(b.machine.status!=='ACTIVE'||!b.machine.managedAssignments)reasons.push('MACHINE_UNAVAILABLE');
      if(!r||r.routingVersionId!==s.workOrder.routingVersionId||r.outputUnit!=='PIECE'||!r.workCenterCode||r.workCenterCode!==b.machine.workCenterCode)reasons.push('ROUTING_CHANGED');
      if(!b.operator.isActive||b.operator.accessLevel!=='ERP'||(b.operator.employeeProfile!==null&&b.operator.employeeProfile.employmentStatus!=='ACTIVE')||!current.operatorGrants.has(op.operatorId)||!current.memberships.some(m=>m.userId===op.operatorId&&m.startDate<=start&&(!m.endDate||m.endDate>=end)))reasons.push('OPERATOR_UNAVAILABLE');
      if(!current.qualifications.some(q=>q.operatorUserId===op.operatorId&&q.machineId===op.machineId&&q.routingStepId===op.stepId))reasons.push('QUALIFICATION_MISSING');
      const segments=current.holidayWindowsByAssignment?.get(b.id)??current.segments.filter(x=>x.schedule.employeeUserId===op.operatorId&&+x.workDate===+s.workDate&&x.workShiftId===s.workShiftId&&x.startsAt<s.endsAt&&x.endsAt>s.startsAt);
      const windows=approvedWindows(segments.map(x=>({start:x.startsAt,end:x.endsAt})),s.startsAt,s.endsAt);
      if(!windows.some(w=>w.start<=start&&w.end>=end))reasons.push('HR_WINDOW_MISSING');
    }
    const rate=activeRate(current.rates,op.machineId,op.stepId,now);
    if(!rate||rate.id!==op.standardId||rate.version!==op.version||rate.rate!==op.rate)reasons.push('STANDARD_CHANGED');
    if(current.downtimes.some(d=>d.assignment.machineId===op.machineId&&d.startsAt<end&&d.endsAt>start))reasons.push('DOWNTIME_OVERLAP');
    const kit=current.kits.find(k=>k.id===op.kitId);
    if(!kit||kit.workOrderId!==orderId||kit.sequence!==op.kitSequence||kit.targetFinishedPieces!==op.target||!['PREPARED','ISSUED','ACCEPTED'].includes(kit.status))reasons.push('KIT_CHANGED');
    else if(kit.status!=='ACCEPTED'||!kit.acceptedAt||kit.acceptedAt>now)reasons.push('HANDOVER_UNVERIFIED');
    return {kitId:op.kitId,stepId:op.stepId,kitSequence:op.kitSequence,step:op.step,start:op.start,end:op.end,phase,reasons};
  });
  const future=rows.filter(r=>r.phase==='FUTURE'),risk=future.filter(r=>r.reasons.length>0).length,review=rows.length-future.length;
  return {asOf:now.toISOString(),state:risk?'RESOURCE_RISK':review?'EXECUTION_REVIEW_REQUIRED':'NO_DETECTED_RESOURCE_CHANGE',future:future.length,risk,review,rows};
}
