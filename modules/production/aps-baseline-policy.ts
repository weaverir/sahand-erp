import { ApsError, type planKits } from './aps-policy.ts';
import type { summarizeApsOrders } from './aps-order-policy.ts';
export const APS_APPROVE='production.aps.approve';
export const BASELINE_LIMIT=200, OPERATION_LIMIT=6000;
const invalid=(s='شواهد برنامه مصوب نامعتبر است.',status=422):never=>{throw new ApsError(s,status);};
function record(x:unknown):Record<string,unknown>{if(!x||typeof x!=='object'||Array.isArray(x))return invalid();return x as Record<string,unknown>;}
function id(x:unknown):string{if(typeof x!=='string'||!/^[a-zA-Z0-9_-]{2,128}$/.test(x))return invalid('شناسه نامعتبر است.',400);return x;}
function note(x:unknown):string{if(typeof x!=='string'||x.trim().length<3||x.trim().length>1000)return invalid('شرح تصمیم باید بین ۳ تا ۱۰۰۰ نویسه باشد.',400);return x.trim();}
function instant(x:unknown):number{if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x))return invalid();const n=Date.parse(x);if(!Number.isFinite(n)||new Date(n).toISOString()!==x)return invalid();return n;}
function integer(x:unknown,min:number,max:number):number{if(typeof x!=='number'||!Number.isSafeInteger(x)||x<min||x>max)return invalid();return x;}
type BaselineCommand =
  | {action:'REVOKE';baselineId:string;note:string}
  | {action:'APPROVE';orderId:string;scope:'orders'|'reserved';days:number;buffer:number;token:string;note:string};
export function parseBaselineCommand(raw:unknown):BaselineCommand{
  const r=record(raw);
  if(r.action==='REVOKE'){
    if(Object.keys(r).some(k=>!['action','baselineId','note'].includes(k)))return invalid('فیلد نامعتبر است.',400);
    return {action:'REVOKE' as const,baselineId:id(r.baselineId),note:note(r.note)};
  }
  if(r.action!=='APPROVE'||Object.keys(r).some(k=>!['action','orderId','scope','days','buffer','token','note'].includes(k))||(r.scope!=='orders'&&r.scope!=='reserved')||typeof r.token!=='string'||!/^[a-f0-9]{64}$/.test(r.token))return invalid('درخواست نامعتبر است.',400);
  if(typeof r.days!=='number'||!Number.isInteger(r.days)||r.days<1||r.days>14||typeof r.buffer!=='number'||!Number.isInteger(r.buffer)||r.buffer<0||r.buffer>120)return invalid('بازه نامعتبر است.',400);
  return {action:'APPROVE' as const,orderId:id(r.orderId),scope:r.scope,days:r.days,buffer:r.buffer,token:r.token,note:note(r.note)};
}
type Scenario=ReturnType<typeof planKits>&{orderCoverage?:ReturnType<typeof summarizeApsOrders>};
export type BaselineInterval={kitId:string;stepId:string;machineId:string;operatorId:string;start:string;end:string};
export function validateIntervals(rows:unknown):BaselineInterval[]{
  if(!Array.isArray(rows)||rows.length===0||rows.length>OPERATION_LIMIT)return invalid();
  const seen=new Set<string>();
  const parsed=rows.map(x=>{const r=record(x);const a={kitId:id(r.kitId),stepId:id(r.stepId),machineId:id(r.machineId),operatorId:id(r.operatorId),start:new Date(instant(r.start)).toISOString(),end:new Date(instant(r.end)).toISOString()};const key=JSON.stringify([a.kitId,a.stepId]);if(a.start>=a.end||seen.has(key))return invalid();seen.add(key);return a;});
  // Check resources separately, including different operations of one kit.
  for(const field of ['machineId','operatorId'] as const){const last=new Map<string,string>();for(const r of parsed.slice().sort((a,b)=>a.start.localeCompare(b.start))){if((last.get(r[field])??'')>r.start)return invalid('تداخل داخلی برنامه.');last.set(r[field],r.end);}}
  return parsed;
}
export function buildBaselineEvidence(orderId:string,data:Scenario,scope:'orders'|'reserved',days:number,buffer:number,now:Date){
  const o=data.orderCoverage?.find(r=>r.id===orderId);
  if(!o||o.state==='BLOCKED'||!o.first||!o.finish||!o.expectedKits||o.reasons.length||o.counts.scheduled!==o.expectedKits||!['RELEASED','IN_PROGRESS'].includes(o.status)||(o.state==='CONDITIONAL_SCENARIO'&&scope!=='reserved'))return invalid('پوشش کامل دستور تولید احراز نشده است.',409);
  if(instant(o.first)<=+now||instant(o.finish)<=instant(o.first))return invalid('زمان شروع باید در آینده باشد؛ پیش‌نمایش را تازه کنید.',409);
  const kits=data.kits.filter(k=>k.orderId===o.id);
  if(kits.length!==o.expectedKits||kits.some(k=>k.reason||!k.finish||!k.operations.length||!['ACCEPTED','PREPARED'].includes(k.status)||(k.status==='PREPARED'&&scope!=='reserved')))return invalid();
  const operations=kits.flatMap(k=>k.operations.map(op=>({...op,materialStatus:k.status,kitSequence:k.sequence}))).sort((a,b)=>a.start.localeCompare(b.start)||a.kitId.localeCompare(b.kitId)||a.sequence-b.sequence);
  const intervals=validateIntervals(operations);
  if(intervals.reduce((a,r)=>a<r.start?a:r.start,intervals[0].start)!==o.first||intervals.reduce((a,r)=>a>r.end?a:r.end,intervals[0].end)!==o.finish)return invalid();
  for(const k of kits){let last='';for(const [i,op] of k.operations.entries()){if(op.kitId!==k.id||op.sequence!==i+1||op.start<last||op.setupMinutes===null||op.target!==k.target||op.bufferMinutes!==buffer||integer(op.minutes,1,20160)*60000!==instant(op.end)-instant(op.start))return invalid();last=op.end;}if(last!==k.finish)return invalid();}
  return {version:1,scope,days,buffer,orderId:o.id,orderNumber:o.orderNumber,plannedQuantity:o.plannedQuantity,state:o.state,expectedKits:o.expectedKits,first:o.first,finish:o.finish,late:o.late,operations};
}
export function assertBaselineAvailable(orderId:string,operations:unknown,existing:readonly {workOrderId:string;evidence:unknown}[]){
  if(existing.length>=BASELINE_LIMIT)return invalid('تعداد نسخه‌های فعال بیش از سقف است.');
  const wanted=validateIntervals(operations);let count=wanted.length;
  for(const old of existing){if(old.workOrderId===orderId)return invalid('این دستور نسخه مصوب فعال دارد؛ ابتدا آن را ابطال کنید.',409);
    const prior=validateIntervals(record(old.evidence).operations);count+=prior.length;if(count>OPERATION_LIMIT)return invalid('تعداد عملیات مصوب بیش از سقف است.');
    if(wanted.some(a=>prior.some(b=>(a.machineId===b.machineId||a.operatorId===b.operatorId)&&a.start<b.end&&b.start<a.end)))return invalid('تداخل دستگاه یا اپراتور با نسخه مصوب دیگر؛ ابتدا برنامه قبلی تعیین تکلیف شود.',409);
  }
}
export function baselineDetails(evidence:unknown){
  const r=record(evidence);if(r.version!==1||(r.scope!=='orders'&&r.scope!=='reserved')||(r.state!=='COMPLETE_SCENARIO'&&r.state!=='CONDITIONAL_SCENARIO'))return invalid();
  const intervals=validateIntervals(r.operations);
  const rows=r.operations as unknown[];
  return {state:r.state,scope:r.scope,days:integer(r.days,1,14),buffer:integer(r.buffer,0,120),operations:intervals.map((op,i)=>{const raw=record(rows[i]);if(typeof raw.machine!=='string'||typeof raw.operator!=='string'||typeof raw.step!=='string'||!['PREPARED','ACCEPTED'].includes(String(raw.materialStatus)))return invalid();return {...op,machine:raw.machine,operator:raw.operator,step:raw.step,kitSequence:integer(raw.kitSequence,1,100),sequence:integer(raw.sequence,1,30),target:integer(raw.target,1,100),materialStatus:String(raw.materialStatus)};})};
}
export function parseBaselineDetailQuery(p:URLSearchParams){if([...p.keys()].some(k=>k!=='baselineId')||p.getAll('baselineId').length!==1)return invalid('فیلتر نامعتبر است.',400);return id(p.get('baselineId'));}
