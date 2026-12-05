import { ApsError, parseApsQuery, type Allocation } from './aps-policy.ts';
export const RESOURCE_BATCH_LIMIT=30;
export type ResourceReviewRow={orderId:string;sessionId:string;stepId:string;machineId:string;operatorId:string;start:string;end:string;used:boolean};
export type ResourceReview={suggestions:readonly ResourceReviewRow[];after:{operations:readonly Allocation[]};afterOrders:readonly unknown[]};
export type ResourceSettings={scope:'orders'|'reserved';days:number;buffer:number};
export function parseResourceApproval(raw:unknown,now=new Date()){
  const invalid=()=>{throw new ApsError('درخواست ثبت گروهی منابع نامعتبر است.',400);};
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==6||Object.keys(r).some(k=>!['scope','days','buffer','token','confirm','note'].includes(k))||r.confirm!==true||(r.scope!=='orders'&&r.scope!=='reserved')||typeof r.days!=='number'||typeof r.buffer!=='number'||typeof r.token!=='string'||!/^[a-f0-9]{64}$/.test(r.token)||typeof r.note!=='string'||!r.note.trim()||r.note.length>500)return invalid();
  const settings:ResourceSettings={scope:r.scope,days:r.days,buffer:r.buffer};
  const query=parseApsQuery(new URLSearchParams({scope:settings.scope,days:String(settings.days),buffer:String(settings.buffer)}),now);
  return {settings,query,token:r.token,note:r.note.trim()};
}
const identity=(s:ResourceReviewRow)=>`virtual:${s.sessionId}:${s.stepId}:${s.machineId}:${s.operatorId}`;
export function usedResourceRows(review:ResourceReview){
  const rows=review.suggestions.filter(s=>s.used);
  if(!rows.length||rows.length>RESOURCE_BATCH_LIMIT)throw new ApsError('بین ۱ تا ۳۰ پیشنهاد استفاده‌شده لازم است؛ افق را تغییر دهید.',409);
  const ids=new Set<string>(),groups=new Set<string>();
  for(const s of rows){
    const group=JSON.stringify([s.sessionId,s.stepId]);
    if(groups.has(group)||ids.has(identity(s))||![s.start,s.end].every(v=>Number.isFinite(Date.parse(v)))||Date.parse(s.start)>=Date.parse(s.end)||!review.after.operations.some(o=>o.assignmentId===identity(s)&&o.sessionId===s.sessionId&&o.stepId===s.stepId&&o.machineId===s.machineId&&o.operatorId===s.operatorId&&Date.parse(o.start)>=Date.parse(s.start)&&Date.parse(o.end)<=Date.parse(s.end)))throw new ApsError('شواهد پیشنهاد منابع ناسازگار است.',409);
    groups.add(group);ids.add(identity(s));
  }
  if(review.after.operations.some(o=>o.assignmentId.startsWith('virtual:')&&!ids.has(o.assignmentId)))throw new ApsError('پیشنهاد استفاده‌شده ناقص است.',409);
  return rows;
}
export function resourceReviewPayload(review:ResourceReview,settings:ResourceSettings){
  // Bind the exact reviewed resource identities and effects, not a moving clock.
  return {settings,rows:usedResourceRows(review),operations:review.after.operations,orders:review.afterOrders};
}
