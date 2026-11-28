import 'server-only';
import { createHash } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError, APS_VIEW, parseApsQuery } from './aps-policy';
import { APS_APPROVE, BASELINE_LIMIT, assertBaselineAvailable, buildBaselineEvidence, parseBaselineCommand, baselineDetails } from './aps-baseline-policy';
import { readApsInTransaction } from './aps-service';
export function baselineToken(evidence:ReturnType<typeof buildBaselineEvidence>){return createHash('sha256').update(JSON.stringify(evidence)).digest('hex');}
async function grants(tx:Prisma.TransactionClient,actor:string,write=false){
  for(const permission of ['production.work_order.view',APS_VIEW,...(write?[APS_APPROVE]:[])]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))throw new ApsError('مجوز سراسری برنامه مصوب لازم است.',403);}
}
const select={id:true,workOrderId:true,workOrder:{select:{orderNumber:true}},approvedAt:true,approvedBy:{select:{fullName:true}},note:true,token:true,firstAt:true,finishAt:true,revokedAt:true,revokedBy:{select:{fullName:true}},revokeNote:true} as const;
export async function listApsBaselines(actor:string){return prisma.$transaction(async tx=>{await grants(tx,actor);const [active,history]=await Promise.all([tx.productionApsBaseline.findMany({where:{revokedAt:null},orderBy:[{firstAt:'asc'},{id:'asc'}],take:BASELINE_LIMIT+1,select}),tx.productionApsBaseline.findMany({where:{revokedAt:{not:null}},orderBy:[{revokedAt:'desc'},{id:'desc'}],take:30,select})]);if(active.length>BASELINE_LIMIT)throw new ApsError('تعداد نسخه‌های فعال بیش از سقف است.');return {active,history};},{isolationLevel:'RepeatableRead',timeout:15000});}
export async function actApsBaseline(actor:string,raw:unknown){
  const command=parseBaselineCommand(raw);
  try{return await prisma.$transaction(async tx=>{
    await grants(tx,actor,true);
    if(command.action==='REVOKE'){
      const now=new Date();const r=await tx.productionApsBaseline.updateMany({where:{id:command.baselineId,revokedAt:null},data:{revokedAt:now,revokedByUserId:actor,revokeNote:command.note}});
      if(r.count!==1)throw new ApsError('نسخه فعال یافت نشد یا قبلاً ابطال شده است.',409);
      await tx.auditLog.create({data:{actorUserId:actor,action:'APS_BASELINE_REVOKED',entityType:'ProductionApsBaseline',entityId:command.baselineId,details:{note:command.note,revokedAt:now.toISOString()}}});return {id:command.baselineId,action:'REVOKE' as const};
    }
    const now=new Date();const query=parseApsQuery(new URLSearchParams({scope:command.scope,days:String(command.days),buffer:String(command.buffer)}),now);
    const data=await readApsInTransaction(tx,actor,query);
    const evidence=buildBaselineEvidence(command.orderId,data,command.scope,command.days,command.buffer,now);
    const token=baselineToken(evidence);if(token!==command.token)throw new ApsError('سناریو تغییر کرده است؛ پیش‌نمایش را دوباره محاسبه کنید.',409);
    const active=await tx.productionApsBaseline.findMany({where:{revokedAt:null},take:BASELINE_LIMIT+1,select:{workOrderId:true,evidence:true}});
    assertBaselineAvailable(command.orderId,evidence.operations,active);
    const approvedAt=new Date();if(+approvedAt>=Date.parse(evidence.first))throw new ApsError('زمان شروع گذشته است؛ محاسبه مجدد لازم است.',409);
    const r=await tx.productionApsBaseline.create({data:{workOrderId:command.orderId,approvedByUserId:actor,approvedAt,note:command.note,token,firstAt:new Date(evidence.first),finishAt:new Date(evidence.finish),evidence},select:{id:true}});
    await tx.auditLog.create({data:{actorUserId:actor,action:'APS_BASELINE_APPROVED',entityType:'ProductionApsBaseline',entityId:r.id,details:{workOrderId:command.orderId,token,note:command.note,first:evidence.first,finish:evidence.finish,scope:evidence.scope,conditional:evidence.state==='CONDITIONAL_SCENARIO',operations:evidence.operations.length}}});
    return {id:r.id,action:'APPROVE' as const};
  },{isolationLevel:'Serializable',timeout:45000});}catch(e){if(e&&typeof e==='object'&&'code' in e&&(e.code==='P2034'||e.code==='P2002'))throw new ApsError('ثبت هم‌زمان؛ برنامه را دوباره بررسی کنید.',409);throw e;}
}

export async function readApsBaselineDetail(actor:string,baselineId:string){return prisma.$transaction(async tx=>{await grants(tx,actor);const r=await tx.productionApsBaseline.findUnique({where:{id:baselineId},select:{evidence:true}});if(!r)throw new ApsError("نسخه یافت نشد.",404);return baselineDetails(r.evidence);},{isolationLevel:"RepeatableRead",timeout:15000});}
