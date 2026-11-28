import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { DailyTargetError } from "./daily-target-policy";
import { DAILY_PERFORMANCE_PERMISSIONS } from "./daily-performance-query";
import { approvedImpact, validImpactChoice, parseImpactCommand, IMPACT_MANAGE, IMPACT_REVIEW } from "./upstream-impact-policy";
import { loadImpactProofs } from "./upstream-impact-evidence";
import { ID } from "./execution-policy";
const fail=(m:string,s=409):never=>{throw new DailyTargetError(m,s);};
async function grants(tx:Prisma.TransactionClient,actor:string){
 const g=await Promise.all([...DAILY_PERFORMANCE_PERMISSIONS,IMPACT_MANAGE,IMPACT_REVIEW].map(permission=>checkPermission({userId:actor,permission},tx)));
 const all=(x:typeof g[number])=>x.allowed&&x.scopes.includes("ALL");
 if(g.slice(0,3).some(x=>!all(x)))return fail("مجوز سراسری مشاهده راندمان لازم است.",403);
 return {manage:all(g[3]),review:all(g[4])};
}
export async function readUpstreamImpacts(actor:string,assignmentId:string){
 if(!ID.test(assignmentId))return fail("شناسه تخصیص نامعتبر است.",400);
 return prisma.$transaction(async tx=>{
  const permission=await grants(tx,actor),now=new Date();
  const entries=await loadImpactProofs(tx,assignmentId,now);
  return entries.map(({proof:p,record:r})=>({handoffId:p.handoffId,sources:p.sources,maxCount:p.maxCount,downtimes:p.downtimes,revision:r?.revision??0,status:r?.status??null,stale:!!r&&r.sourceHash!==p.hash,approvedCurrent:!!approvedImpact(p,r,now),mode:r?.mode??null,quantity:r?.quantity.toString()??null,note:r?.note??null,decisionNote:r?.decisionNote??null,
    canPropose:permission.manage&&!p.operators.includes(actor)&&(!r||r.status!=="PROPOSED"),canReview:permission.review&&!p.operators.includes(actor)&&!!r&&r.status==="PROPOSED"&&r.proposedByUserId!==actor}));
 },{isolationLevel:"RepeatableRead",timeout:20000});
}
export async function writeUpstreamImpact(actor:string,raw:unknown){
 const input=parseImpactCommand(raw);
 try{return await prisma.$transaction(async tx=>{
  const g=await grants(tx,actor);
  if(input.action==="PROPOSE"?!g.manage:!g.review)return fail("مجوز ثبت یا تأیید اثر ضایعات لازم است.",403);
  const h=await tx.productionStationHandoff.findUnique({where:{id:input.handoffId},select:{assignmentId:true}});if(!h)return fail("ایستگاه پیدا نشد.",404);
  const now=new Date(),entry=(await loadImpactProofs(tx,h.assignmentId,now)).find(e=>e.proof.handoffId===input.handoffId);
  if(!entry)return fail("زنجیره تأییدشده یا هدف معتبر برای این اثر موجود نیست.");
  const {proof:p,record:r}=entry;
  if(p.operators.includes(actor))return fail("اپراتورهای زنجیره نمی‌توانند اثر را ثبت یا تأیید کنند.",403);
  if((r?.revision??0)!==input.expectedRevision)return fail("نسخه تغییر کرده است؛ تازه‌سازی کنید.");
  if(input.action==="PROPOSE"){
   if(r?.status==="PROPOSED"||!validImpactChoice(p,input.mode,input.quantity,input.downtimeId))return fail("اثر پیشنهادی معتبر نیست یا بررسی قبلی در انتظار است.");
   const created=await tx.productionUpstreamImpact.create({data:{handoffId:p.handoffId,assignmentId:p.assignmentId,targetId:p.targetId,sourceHash:p.hash,revision:input.expectedRevision+1,mode:input.mode,quantity:input.quantity,downtimeId:input.downtimeId,note:input.note,proposedByUserId:actor,proposedAt:now},select:{id:true,revision:true,status:true}});
   await tx.auditLog.create({data:{actorUserId:actor,action:"PRODUCTION_UPSTREAM_IMPACT_PROPOSED",entityType:"ProductionUpstreamImpact",entityId:created.id,details:{handoffId:p.handoffId,targetId:p.targetId,sourceHash:p.hash,sources:p.sources,mode:input.mode,quantity:input.quantity,downtimeId:input.downtimeId,revision:created.revision,note:input.note}}});return created;
  }
  if(!r||r.status!=="PROPOSED"||r.proposedByUserId===actor)return fail("تصمیم باید توسط شخص مستقل روی نسخه در انتظار انجام شود.",403);
  const status=input.action==="APPROVE"?"APPROVED":"REJECTED";
  if(status==="APPROVED"&&!approvedImpact(p,{...r,status,reviewedByUserId:actor,reviewedAt:now},now))return fail("شواهد تغییر کرده یا تأیید معتبر نیست؛ پیشنهاد را رد و دوباره ثبت کنید.");
  const updated=await tx.productionUpstreamImpact.updateMany({where:{id:r.id,status:"PROPOSED",revision:r.revision},data:{status,reviewedByUserId:actor,reviewedAt:now,decisionNote:input.note}});
  if(updated.count!==1)return fail("نسخه هم‌زمان تغییر کرده است.");
  await tx.auditLog.create({data:{actorUserId:actor,action:`PRODUCTION_UPSTREAM_IMPACT_${status}`,entityType:"ProductionUpstreamImpact",entityId:r.id,details:{handoffId:p.handoffId,revision:r.revision,sourceHash:r.sourceHash,note:input.note}}});return {id:r.id,revision:r.revision,status};
 },{isolationLevel:"Serializable",timeout:20000});}catch(e){if(e&&typeof e==="object"&&"code" in e&&["P2002","P2034"].includes(String(e.code)))return fail("تغییر هم‌زمان؛ فهرست را تازه کنید.");throw e;}
}
