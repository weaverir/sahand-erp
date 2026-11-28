/** Approved APS capacity is a planning commitment, not permission to execute. */
import { ApsError } from './aps-policy.ts';
import { BASELINE_LIMIT, OPERATION_LIMIT, validateIntervals } from './aps-baseline-policy.ts';

export const activeCapacityQuery = {where:{revokedAt:null},take:BASELINE_LIMIT+1,select:{workOrderId:true,evidence:true}} as const;
export type CapacityInterval = ReturnType<typeof validateIntervals>[number] & {assignmentId:string};
export type ApsCapacity = {orderIds:ReadonlySet<string>;intervals:readonly CapacityInterval[]};
function invalid():never { throw new ApsError('شواهد ظرفیت مصوب نامعتبر است؛ ابتدا نسخه‌های فعال را بررسی کنید.',409); }
function record(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))return invalid();
  return value as Record<string,unknown>;
}
function identity(value:unknown):string{
  if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{2,128}$/.test(value))return invalid();
  return value;
}
export function activeCapacity(rows:readonly {workOrderId:string;evidence:unknown}[]):ApsCapacity {
  if(rows.length>BASELINE_LIMIT)return invalid();
  const orderIds=new Set<string>();
  const intervals:CapacityInterval[]=[];
  for(const row of rows){
    const orderId=identity(row.workOrderId),e=record(row.evidence);
    if(e.version!==1||e.orderId!==orderId||orderIds.has(orderId)||!Array.isArray(e.operations))return invalid();
    if(intervals.length+e.operations.length>OPERATION_LIMIT)return invalid();
    orderIds.add(orderId);
    const parsed=validateIntervals(e.operations);
    for(const [i,op] of parsed.entries())intervals.push({...op,assignmentId:identity(record(e.operations[i]).assignmentId)});
  }
  // Validate globally, not only per baseline: corrupted overlapping records fail closed.
  if(intervals.length)validateIntervals(intervals);
  return {orderIds,intervals};
}
export function assignmentCapacityConflict(capacity:ApsCapacity,request:{machineId:string;operatorId:string;start:Date;end:Date;replaceId?:string}):boolean {
  if(!Number.isFinite(+request.start)||!Number.isFinite(+request.end)||request.start>=request.end)return invalid();
  return capacity.intervals.some(op=>
    (request.replaceId!==undefined&&op.assignmentId===request.replaceId)||
    ((op.machineId===request.machineId||op.operatorId===request.operatorId)&&+request.start<Date.parse(op.end)&&Date.parse(op.start)<+request.end));
}
