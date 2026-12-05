/** Isolated advisory continuation. Never returns approval evidence or changes physical custody. */
import { ApsError, planKits, type Kit, type Slot } from './aps-policy.ts';
import { activeCapacity, type ApsCapacity } from './aps-capacity-policy.ts';
import { analyzeDeviation, deviationPlans, type BaselineRow, type ProgressKit, type ProgressHandoff } from './aps-deviation-policy.ts';
import { OPERATION_LIMIT, validateIntervals } from './aps-baseline-policy.ts';
import { planWorkOrderKits } from './material-kit-plan.ts';
import type { ApsOrderInput } from './aps-order-policy.ts';
import { parseQuantity } from './execution-policy.ts';

type Block={start:Date;end:Date;machineId?:string;operatorId?:string};
type SignedReport={id:string;handoffId:string;revision:number;status:string;reportedByUserId:string;reviewedByUserId:string|null;reviewedAt:Date|null;createdAt:Date};
type OpenResource={machineId:string;operatorId:string};
type Input={baseline:BaselineRow;active:readonly {workOrderId:string;evidence:unknown}[];kits:readonly Kit[];orders:readonly ApsOrderInput[];history:readonly ProgressKit[];handoffs:readonly ProgressHandoff[];materialReports:readonly SignedReport[];slots:readonly Slot[];blocks:readonly Block[];openResources:readonly OpenResource[];standard:ReturnType<typeof planKits>;now:Date;horizon:Date;buffer:number;verified:ReadonlySet<string>};
const fail=(s:string):never=>{throw new ApsError(s,409);};
const valid=(d:Date)=>d instanceof Date&&Number.isFinite(+d);
export function buildWipRecovery(input:Input){
  const {baseline:b,active,kits,orders,history,handoffs,materialReports,slots,blocks,openResources,standard,now,horizon,buffer,verified}=input;
  activeCapacity(active);
  const original=active.find(x=>x.workOrderId===b.workOrderId);
  if(!original||JSON.stringify(original.evidence)!==JSON.stringify(b.evidence))return fail('نسخه مصوب دیگر فعال نیست یا تغییر کرده است.');
  const [plan]=deviationPlans([b],now);
  const order=orders.find(o=>o.id===b.workOrderId),own=kits.filter(k=>k.orderId===b.workOrderId);
  if(!order||!['RELEASED','IN_PROGRESS'].includes(order.status)||order.status!==b.workOrder.status||plan.orderChanged||order.legacyRuns!==0||!order.productActive||order.productUnit!=='PIECE'||!order.bomValid)return fail('وضعیت یا اطلاعات دستور برای ادامه معتبر نیست.');
  let expected:ReturnType<typeof planWorkOrderKits>;
  try{expected=planWorkOrderKits({workOrderId:order.id,orderNumber:order.orderNumber,status:order.status,plannedQuantity:order.plannedQuantity,bomStatus:order.bomStatus,materials:order.materials});}catch{return fail('طرح مواد و پک دستور معتبر نیست.');}
  if(expected.kits.length!==plan.groups.size||own.length!==plan.groups.size||history.length!==own.length||order.kits.length!==own.length||new Set(own.map(k=>k.id)).size!==own.length||new Set(history.map(k=>k.id)).size!==history.length||new Set(order.kits.map(k=>k.id)).size!==order.kits.length||history.some(h=>!plan.groups.has(h.id)))return fail('فهرست کامل پک‌ها یا سابقه آن‌ها با نسخه مصوب سازگار نیست.');
  const report=analyzeDeviation([b],history,handoffs,now).rows[0];
  const handoffIds=new Set(handoffs.map(h=>h.id));
  if(materialReports.length>6000||new Set(materialReports.map(r=>r.id)).size!==materialReports.length||new Set(materialReports.map(r=>JSON.stringify([r.handoffId,r.revision]))).size!==materialReports.length||materialReports.some(r=>!handoffIds.has(r.handoffId)||!Number.isSafeInteger(r.revision)||r.revision<1))return fail('شواهد گزارش مصرف مواد تکراری یا نامعتبر است.');
  const latest=new Map<string,SignedReport>();
  for(const r of materialReports)if(!latest.has(r.handoffId)||latest.get(r.handoffId)!.revision<r.revision)latest.set(r.handoffId,r);
  const remaining:Kit[]=[];
  const rows:{kitId:string;sequence:number;target:number;verifiedSteps:number;totalSteps:number;state:'COMPLETE_VERIFIED'|'CONTINUATION_CONDITIONAL'|'UNSTARTED';lastVerified:string|null;remainingSteps:number}[]=[];
  for(const k of own){
    const g=plan.groups.get(k.id),h=history.find(x=>x.id===k.id),p=report.packStates.find(x=>x.kitId===k.id),ok=order.kits.find(x=>x.id===k.id);
    if(!g||!h||!p||!ok||!h._count||h.status!==k.status||ok.status!==k.status||ok.target!==k.target||ok.sequence!==k.sequence||!expected.kits.some(e=>e.sequence===k.sequence&&e.targetFinishedPieces===k.target)||g[0].kitSequence!==k.sequence||g[0].target!==k.target||g.length!==k.steps.length||g.some((o,i)=>o.stepId!==k.steps[i].id||o.sequence!==k.steps[i].sequence)||!k.routeValid||k.productUnit!=='PIECE'||k.legacyRuns!==0||k.steps.some(s=>s.inputUnit!=='PIECE'||s.outputUnit!=='PIECE'||s.incomingMultiplier!==null||!s.workCenterCode||!s.qcReady))return fail('هویت پک یا مسیر عملیات نسبت به نسخه مصوب تغییر کرده است.');
    const actual=handoffs.filter(x=>x.kitId===k.id).sort((a,b)=>a.sequence-b.sequence);
    const ops=report.ops.filter(x=>x.kitId===k.id);
    if(p.state==='REVIEW'||p.state==='AWAITING_HANDOVER'||h._count.stationHandoffs!==actual.length||k.started!==(actual.length>0)||actual.some((a,i)=>a.sequence!==i+1||a.status!=='VERIFIED')||ops.slice(0,actual.length).some(o=>o.good!==k.target||o.verifiedAt===null)||ops.slice(actual.length).some(o=>o.good!==null)||actual.length!==p.verifiedSteps)return fail(`پک ${k.sequence}: انتقال باز، کسری خروجی یا مغایرت شواهد؛ ادامه نیازمند بررسی انسانی است.`);
    // Only loss-free, full-piece verified boundaries. No assumption about rework, scrap replacement or raw-material remainder.
    try{if(actual.some(a=>parseQuantity(a.input,'PIECE',false)!==BigInt(k.target)*BigInt(10000)||parseQuantity(a.rejected,'PIECE',false)!==BigInt(0)))return fail(`پک ${k.sequence}: مقدار واقعی یا ضایعات نیازمند بررسی است.`);}catch{return fail(`پک ${k.sequence}: مقدار واقعی نامعتبر یا دارای ضایعات است.`);}
    const done=actual.length===g.length;
    if(done){if(p.state!=='FINAL_VERIFIED'||p.finalGood!==k.target)return fail('خروجی نهایی کامل احراز نشده است.');}
    else if(k.received||h._count.finishedReceipts!==0||h._count.materialReturns!==0||(!actual.length&&p.state!=='UNSTARTED')||(actual.length>0&&(p.state!=='IN_PROGRESS'||k.status!=='ACCEPTED')))return fail(`پک ${k.sequence}: وضعیت فیزیکی یا سابقه انبار نیازمند بررسی است.`);
    if(!done&&actual.some((a,i)=>{const r=latest.get(a.id);return !r||r.status!=='VERIFIED'||r.reportedByUserId!==a.acceptedByUserId||!r.reviewedByUserId||r.reviewedByUserId===r.reportedByUserId||!r.reviewedAt||!valid(r.reviewedAt)||!valid(r.createdAt)||!a.submittedAt||r.createdAt<a.submittedAt||r.reviewedAt<r.createdAt||!a.verifiedAt||r.reviewedAt<a.verifiedAt||r.reviewedAt>now||(i+1<actual.length&&(!actual[i+1].acceptedAt||r.reviewedAt>actual[i+1].acceptedAt!));}))return fail(`پک ${k.sequence}: آخرین گزارش مصرف و مانده تمام ایستگاه‌های قبلی باید تأیید شده باشد.`);
    if(!done&&k.steps.slice(actual.length).some(s=>s.setupMinutes===null))return fail(`پک ${k.sequence}: زمان آماده‌سازی عملیات باقیمانده نامشخص است.`);
    const lastVerified=actual.at(-1)?.verifiedAt?.toISOString()??null;
    rows.push({kitId:k.id,sequence:k.sequence,target:k.target,verifiedSteps:actual.length,totalSteps:g.length,state:done?'COMPLETE_VERIFIED':actual.length?'CONTINUATION_CONDITIONAL':'UNSTARTED',lastVerified,remainingSteps:g.length-actual.length});
    if(!done){
      // Local hypothetical suffix only. Original kit and operation identities remain immutable.
      // Renumber solely for existing scheduler's route validation; exposed sequence restored below.
      const earliest=new Date(Math.max(+now,k.earliest?+k.earliest:+now,lastVerified?Date.parse(lastVerified):+now));
      remaining.push({...k,started:false,earliest,steps:k.steps.slice(actual.length).map((s,i)=>({...s,sequence:i+1}))});
    }
  }
  if(!rows.some(r=>r.verifiedSteps>0))return fail('این دستور سابقه عملیات تأییدشده ندارد؛ از پیش‌نمایش دستور شروع‌نشده استفاده کنید.');
  if(blocks.length>3000||openResources.length>3000||blocks.some(x=>!valid(x.start)||!valid(x.end)||x.start>=x.end||(!x.machineId&&!x.operatorId))||openResources.some(x=>!x.machineId||!x.operatorId))return fail('شواهد عدم دسترسی منابع نامعتبر یا بیش از سقف است.');
  const rest=activeCapacity(active.filter(x=>x.workOrderId!==b.workOrderId));
  const intervals=[...rest.intervals,...standard.operations.filter(o=>!plan.groups.has(o.kitId))];
  if(intervals.length>OPERATION_LIMIT)return fail('ظرفیت محافظت‌شده بیش از سقف است.');
  if(intervals.length)validateIntervals(intervals);
  const capacity:ApsCapacity={orderIds:rest.orderIds,intervals};
  const candidates=slots.filter(s=>s.orderId===b.workOrderId);
  const usable=candidates.filter(s=>!blocks.some(x=>(x.machineId===s.machineId||x.operatorId===s.operatorId)&&x.start<s.end&&x.end>s.start)&&!openResources.some(x=>x.machineId===s.machineId||x.operatorId===s.operatorId));
  const proposed=planKits(remaining,usable,now,horizon,buffer,verified,capacity);
  const operations=proposed.operations.map(o=>{const row=rows.find(r=>r.kitId===o.kitId)!;return {kitId:o.kitId,sequence:o.sequence+row.verifiedSteps,stepId:o.stepId,step:o.step,machineId:o.machineId,machine:o.machine,operator:o.operator,start:o.start,end:o.end,minutes:o.minutes};});
  const coverage=remaining.length>0&&proposed.kits.length===remaining.length&&proposed.kits.every(k=>!k.reason&&k.finish!==null&&k.operations.length===remaining.find(r=>r.id===k.id)?.steps.length&&k.operations.every(o=>o.setupMinutes!==null));
  const finish=coverage?new Date(Math.max(...proposed.kits.map(k=>Date.parse(k.finish!)))).toISOString():null;
  return {mode:'WIP_CONTINUATION_PREVIEW_ONLY' as const,baselineId:b.id,orderNumber:order.orderNumber,asOf:now.toISOString(),horizon:horizon.toISOString(),oldFinish:b.finishAt.toISOString(),finish,delayMinutes:finish?Math.ceil((Date.parse(finish)-+b.finishAt)/60000):null,completedPieces:rows.filter(r=>r.state==='COMPLETE_VERIFIED').reduce((n,r)=>n+r.target,0),remainingPieces:remaining.reduce((n,k)=>n+k.target,0),verifiedSteps:rows.reduce((n,r)=>n+r.verifiedSteps,0),remainingSteps:rows.reduce((n,r)=>n+r.remainingSteps,0),protectedOperations:intervals.length,excludedWindows:candidates.length-usable.length,rows:rows.sort((a,b)=>a.sequence-b.sequence).map(r=>({...r,proposedFinish:proposed.kits.find(k=>k.id===r.kitId)?.finish??null,reason:proposed.kits.find(k=>k.id===r.kitId)?.reason??null})),kits:proposed.kits.map(k=>({id:k.id,orderId:k.orderId,orderNumber:k.orderNumber,target:k.target,reason:k.reason,late:k.late})),operations};
}
