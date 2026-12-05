import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError, APS_VIEW } from './aps-policy';
import { APS_APPROVE } from './aps-baseline-policy';
import { activeCapacityQuery } from './aps-capacity-policy';
import { readApsInTransaction } from './aps-service';
import type { ApsDraft } from './aps-draft-policy';
import { draftReviewPayload, parseDraftApproval, prepareDraftBatch, type DraftReviewRequest } from './aps-draft-approval-policy';
export function draftReviewToken(draft:ApsDraft,request:DraftReviewRequest){return createHash('sha256').update(JSON.stringify(draftReviewPayload(draft,request))).digest('hex');}
export async function approveApsDraft(actor:string,raw:unknown){
  const command=parseDraftApproval(raw);
  try{return await prisma.$transaction(async tx=>{
    for(const permission of ['production.work_order.view',APS_VIEW,APS_APPROVE]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))throw new ApsError('مجوز سراسری تصویب برنامه لازم است.',403);}
    // Same transaction, same reader and same eligibility rules as read-only draft.
    const data=await readApsInTransaction(tx,actor,command.query,undefined,{priority:command.priority,locks:command.locks});
    const draft=data.draft;
    if(!draft||draftReviewToken(draft,command)!==command.token)throw new ApsError('پیش‌نمایش تغییر کرده است؛ دوباره محاسبه و بررسی کنید.',409);
    const active=await tx.productionApsBaseline.findMany(activeCapacityQuery);
    const evidence=prepareDraftBatch(draft,command,active);
    const approvedAt=new Date();if(evidence.some(e=>Date.parse(e.first)<=+approvedAt))throw new ApsError('زمان شروع گذشته است؛ محاسبه مجدد لازم است.',409);
    const batchId=randomUUID();const records:{id:string;orderId:string}[]=[];
    for(const e of evidence){
      const token=createHash('sha256').update(JSON.stringify(e)).digest('hex');
      const r=await tx.productionApsBaseline.create({data:{workOrderId:e.orderId,approvedByUserId:actor,approvedAt,note:command.note,token,firstAt:new Date(e.first),finishAt:new Date(e.finish),evidence:e},select:{id:true}});
      await tx.auditLog.create({data:{actorUserId:actor,action:'APS_BASELINE_APPROVED',entityType:'ProductionApsBaseline',entityId:r.id,details:{workOrderId:e.orderId,token,note:command.note,first:e.first,finish:e.finish,scope:e.scope,conditional:e.state==='CONDITIONAL_SCENARIO',operations:e.operations.length,batchId,draftToken:command.token}}});
      records.push({id:r.id,orderId:e.orderId});
    }
    return {batchId,records,action:'APPROVE_DRAFT' as const};
  },{isolationLevel:'Serializable',timeout:45000});}catch(e){if(e&&typeof e==='object'&&'code' in e&&(e.code==='P2034'||e.code==='P2002'))throw new ApsError('ثبت هم‌زمان؛ برنامه را دوباره بررسی کنید.',409);throw e;}
}
