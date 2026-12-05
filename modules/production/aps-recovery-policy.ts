/** Single-order, read-only replacement preview. Never release a live baseline. */
import { ApsError, planKits, type Kit, type Slot } from './aps-policy.ts';
import { activeCapacity, type ApsCapacity } from './aps-capacity-policy.ts';
import { deviationPlans, type BaselineRow } from './aps-deviation-policy.ts';
import { OPERATION_LIMIT, validateIntervals } from './aps-baseline-policy.ts';
import { summarizeApsOrders, type ApsOrderInput } from './aps-order-policy.ts';

export function recoveryId(value:unknown){
  if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{2,128}$/.test(value))throw new ApsError('شناسه نسخه مصوب نامعتبر است.',400);
  return value;
}
type KitHistory={id:string;_count:{stationHandoffs:number;finishedReceipts:number;materialReturns:number}};
type Block={start:Date;end:Date;machineId?:string;operatorId?:string};
type Input={baseline:BaselineRow;active:readonly {workOrderId:string;evidence:unknown}[];kits:readonly Kit[];orders:readonly ApsOrderInput[];history:readonly KitHistory[];slots:readonly Slot[];blocks:readonly Block[];standard:ReturnType<typeof planKits>;now:Date;horizon:Date;buffer:number;verified:ReadonlySet<string>};
const fail=(message:string):never=>{throw new ApsError(message,409);};
export function buildRecovery(input:Input){
  const {baseline:b,active,kits,orders,history,slots,blocks,standard,now,horizon,buffer,verified}=input;
  const full=activeCapacity(active);
  const original=active.find(x=>x.workOrderId===b.workOrderId);
  if(!original||JSON.stringify(original.evidence)!==JSON.stringify(b.evidence))return fail('نسخه مصوب دیگر فعال نیست یا تغییر کرده است.');
  const [plan]=deviationPlans([b],now);
  const order=orders.find(o=>o.id===b.workOrderId),own=kits.filter(k=>k.orderId===b.workOrderId);
  if(!order||order.status!=='RELEASED'||b.workOrder.status!=='RELEASED'||plan.orderChanged||order.legacyRuns!==0||own.length!==plan.groups.size||history.length!==own.length||new Set(history.map(h=>h.id)).size!==history.length||history.some(h=>!own.some(k=>k.id===h.id)||h._count.stationHandoffs!==0||h._count.finishedReceipts!==0||h._count.materialReturns!==0)||own.some(k=>k.started||k.received||k.legacyRuns!==0))return fail('فقط دستور آزادشده بدون هیچ سابقه اجرا، دریافت یا برگشت مواد قابل بازبرنامه‌ریزی است؛ بررسی انسانی لازم است.');
  for(const k of own){const g=plan.groups.get(k.id);if(!g||g[0].kitSequence!==k.sequence||g[0].target!==k.target||g.length!==k.steps.length||g.some((o,i)=>o.stepId!==k.steps[i].id||o.sequence!==k.steps[i].sequence))return fail('هویت پک یا مسیر عملیات نسبت به نسخه مصوب تغییر کرده است.');}
  if(blocks.length>3000||blocks.some(x=>!Number.isFinite(+x.start)||!Number.isFinite(+x.end)||x.start>=x.end||(!x.machineId&&!x.operatorId)))return fail('شواهد عدم دسترسی منابع نامعتبر یا بیش از سقف است.');
  // Retain every other approved interval AND every other proposal in the ordinary scenario.
  const rest=activeCapacity(active.filter(x=>x.workOrderId!==b.workOrderId));
  const intervals=[...rest.intervals,...standard.operations.filter(o=>!plan.groups.has(o.kitId))];
  if(intervals.length>OPERATION_LIMIT)return fail('ظرفیت محافظت‌شده بیش از سقف بررسی است.');
  if(intervals.length)validateIntervals(intervals);
  const capacity:ApsCapacity={orderIds:rest.orderIds,intervals};
  const candidates=slots.filter(s=>s.orderId===b.workOrderId);
  // Conservatively exclude the entire candidate window when any verified leave/downtime overlaps.
  const usable=candidates.filter(s=>!blocks.some(x=>(x.machineId===s.machineId||x.operatorId===s.operatorId)&&x.start<s.end&&x.end>s.start));
  const proposed=planKits(own,usable,now,horizon,buffer,verified,capacity);
  const [coverage]=summarizeApsOrders([order],proposed.kits,verified);
  const oldOps=[...plan.groups.values()].flat();
  const changes=oldOps.map(o=>{
    const next=proposed.operations.find(p=>p.kitId===o.kitId&&p.stepId===o.stepId);
    return {kitId:o.kitId,sequence:o.kitSequence,stepId:o.stepId,step:o.step,oldMachine:o.machine,oldOperator:o.operator,oldStart:o.start,oldEnd:o.end,newMachine:next?.machine??null,newOperator:next?.operator??null,newStart:next?.start??null,newEnd:next?.end??null,changed:!!next&&(next.start!==o.start||next.end!==o.end||next.assignmentId!==o.assignmentId||next.machineId!==o.machineId||next.operatorId!==o.operatorId||next.standardId!==o.standardId||next.version!==o.version||next.rate!==o.rate)};
  });
  return {mode:'RECOVERY_PREVIEW_ONLY' as const,baselineId:b.id,orderNumber:order.orderNumber,asOf:now.toISOString(),horizon:horizon.toISOString(),oldFirst:b.firstAt.toISOString(),oldFinish:b.finishAt.toISOString(),coverage,delayMinutes:coverage.finish===null?null:Math.ceil((Date.parse(coverage.finish)-+b.finishAt)/60000),changed:changes.filter(c=>c.changed).length,protectedBaselines:full.orderIds.size-1,protectedOperations:intervals.length,excludedWindows:candidates.length-usable.length,changes,kits:proposed.kits.map(k=>({id:k.id,orderId:k.orderId,orderNumber:k.orderNumber,target:k.target,reason:k.reason,late:k.late})),operations:proposed.operations.map(o=>({kitId:o.kitId,step:o.step,machineId:o.machineId,machine:o.machine,start:o.start,end:o.end,minutes:o.minutes}))};
}
