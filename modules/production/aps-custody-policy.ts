/** Admission to a new station operation, not a completion or machine-control gate. */
import { activeCapacity } from './aps-capacity-policy.ts';
import { healthOperations } from './aps-health-policy.ts';
import { ApsError } from './aps-policy.ts';

type BaselineRow={id:string;workOrderId:string;evidence:unknown};
export type CustodyRequest={orderId:string;kitId:string;stepId:string;assignmentId:string;machineId:string;operatorId:string;sessionId:string;sessionStart:Date;sessionEnd:Date;kitSequence:number;target:number;now:Date;action:'OFFER'|'ACCEPT'};
function conflict(message:string):never {throw new ApsError(message,409);}
export function checkApsCustody(rows:readonly BaselineRow[],r:CustodyRequest){
  const capacity=activeCapacity(rows);
  const shares=(o:{machineId:string;operatorId:string})=>o.machineId===r.machineId||o.operatorId===r.operatorId;
  const related=capacity.intervals.filter(shares);
  const own=rows.find(row=>row.workOrderId===r.orderId);
  if(!own&&!related.length)return {approved:null,checkOpen:false};
  if(!Number.isFinite(+r.now)||!Number.isFinite(+r.sessionStart)||!Number.isFinite(+r.sessionEnd)||r.sessionStart>=r.sessionEnd) return conflict('بازه جلسه مقصد برای بررسی برنامه مصوب معتبر نیست.');
  if(own){
    const op=healthOperations(own.evidence,r.orderId).find(o=>o.kitId===r.kitId&&o.stepId===r.stepId);
    if(!op||op.assignmentId!==r.assignmentId||op.machineId!==r.machineId||op.operatorId!==r.operatorId||op.sessionId!==r.sessionId||op.kitSequence!==r.kitSequence||op.target!==r.target)return conflict('مقصد یا هویت کیت با برنامه مصوب APS مطابقت ندارد؛ با مسئول برنامه‌ریزی هماهنگ کنید.');
    const start=Date.parse(op.start),end=Date.parse(op.end);
    if(+r.sessionStart>start||end>+r.sessionEnd||+r.now<+r.sessionStart||+r.now>=+r.sessionEnd||+r.now>=end||(r.action==='ACCEPT'&&+r.now<start))return conflict('بازه پذیرش مصوب APS یا شیفت معتبر نیست؛ برنامه باید تعیین تکلیف شود.');
    return {approved:{baselineId:own.id,start:op.start,end:op.end},checkOpen:r.action==='ACCEPT'};
  }
  // Without an approved duration, do not assume unplanned work finishes before a
  // future commitment. Conservatively protect the remainder of this session.
  if(related.some(o=>Date.parse(o.start)<+r.sessionEnd&&Date.parse(o.end)>Math.max(+r.now,+r.sessionStart)))return conflict('دستگاه یا اپراتور در ادامه این شیفت ظرفیت مصوب APS دارد؛ مقصد یا جلسه دیگری انتخاب کنید.');
  return {approved:null,checkOpen:r.action==='ACCEPT'};
}
