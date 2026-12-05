import { ApsError } from './aps-policy.ts';
import { parseDraftRequest, type ApsDraft } from './aps-draft-policy.ts';
import { buildBaselineEvidence } from './aps-baseline-policy.ts';
import { activeCapacity } from './aps-capacity-policy.ts';

export const DRAFT_APPROVAL_LIMIT=30;
export type DraftReviewRequest=ReturnType<typeof parseDraftRequest>;
export function parseDraftApproval(raw:unknown,now=new Date()){
  const bad=()=>{throw new ApsError('درخواست تصویب گروهی نامعتبر است.',400);};
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return bad();
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==8||Object.keys(r).some(k=>!['scope','days','buffer','priority','locks','orderIds','token','note'].includes(k)))return bad();
  if(!Array.isArray(r.orderIds)||r.orderIds.length<1||r.orderIds.length>DRAFT_APPROVAL_LIMIT||r.orderIds.some(x=>typeof x!=='string'||!/^[a-zA-Z0-9_-]{2,128}$/.test(x))||new Set(r.orderIds).size!==r.orderIds.length)return bad();
  if(typeof r.token!=='string'||!/^[a-f0-9]{64}$/.test(r.token)||typeof r.note!=='string'||r.note.trim().length<3||r.note.trim().length>1000)return bad();
  const draft=parseDraftRequest({scope:r.scope,days:r.days,buffer:r.buffer,priority:r.priority,locks:r.locks},now);
  return {...draft,orderIds:(r.orderIds as string[]).slice().sort(),token:r.token,note:r.note.trim()};
}
// Do not hash the moving snapshot clock, but bind all proposed operations, order coverage,
// priorities, locks and the calculation settings. Any change in reviewed output invalidates the token.
export function draftReviewPayload(draft:ApsDraft,request:DraftReviewRequest){
  return {version:1,scope:request.query.scope,days:request.query.days,buffer:request.query.buffer,priority:draft.priority,locks:draft.locks,result:draft.result,orderCoverage:draft.orderCoverage,before:draft.before};
}
export function prepareDraftBatch(draft:ApsDraft,command:ReturnType<typeof parseDraftApproval>,active:readonly {workOrderId:string;evidence:unknown}[]){
  const selected=new Set(command.orderIds);
  // Never leave a manual lock in an uncommitted order when finalizing a draft.
  for(const lock of draft.locks){const kit=draft.result.kits.find(k=>k.id===lock.kitId);if(!kit||!selected.has(kit.orderId))throw new ApsError('تمام دستورهای دارای قفل دستی باید در تصویب انتخاب شوند.',409);}
  const scope=command.query.scope;if(scope!=='orders'&&scope!=='reserved')throw new ApsError('دامنه تصویب نامعتبر است.',400);
  const evidence=command.orderIds.map(id=>buildBaselineEvidence(id,{...draft.result,orderCoverage:draft.orderCoverage},scope,command.query.days,command.query.buffer,command.query.now));
  // Existing evidence validation enforces global caps, unique orders and resource conflicts.
  activeCapacity([...active,...evidence.map(e=>({workOrderId:e.orderId,evidence:e}))]);
  return evidence;
}
