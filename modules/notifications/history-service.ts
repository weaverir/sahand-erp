import 'server-only';
import { createHash } from 'node:crypto';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { TASK_PERMISSIONS } from '@/modules/tasks/policy';
import { NOTIFICATION_PERMISSIONS, NotificationError } from './policy';
import { HISTORY_LIMIT, HISTORY_PATHS, LETTER_ACTION_LABELS, TASK_ACTION_LABELS, parseHistoryRead, type HistoryCategory, type HistoryCursor, type HistoryItem, type HistoryPage, type HistoryQuery } from './history-policy';

type Evidence = Omit<HistoryItem,'read'>;
// The existing business event tables are the durable source. We do not append to
// business transactions, run a delivery worker, or claim to reconstruct old ACLs.
function project(category:HistoryCategory,id:string,title:string,at:Date):Evidence {
  return {id,category,key:createHash('sha256').update(JSON.stringify(['history-v1',category,id])).digest('hex'),title,at:at.toISOString(),href:HISTORY_PATHS[category]};
}
async function grant(tx:Prisma.TransactionClient,actor:string,permission:string){
  const p=await checkPermission({userId:actor,permission},tx);
  return p.allowed&&!p.isSystemAdmin&&p.scopes.some(s=>s==='ALL'||s==='OWN');
}
async function authorize(tx:Prisma.TransactionClient,actor:string,category:HistoryCategory){
  const user=await tx.user.findFirst({where:{id:actor,isActive:true,accessLevel:'ERP'},select:{id:true}});
  if(!user)throw new NotificationError('حساب فعال ERP لازم است.',403);
  const key=NOTIFICATION_PERMISSIONS[category];
  const registered=await tx.permission.findMany({where:{key,module:{isActive:true}},select:{key:true}});
  if(!registered.some(p=>p.key===key)||!await grant(tx,actor,key))throw new NotificationError('مجوز دریافت تاریخچه این بخش فعال نیست.',403);
  if(category==='tasks'&&!await grant(tx,actor,TASK_PERMISSIONS.view))throw new NotificationError('مجوز مشاهده وظایف لازم است.',403);
}
function before(cursor:HistoryCursor|null){
  return cursor?{OR:[{createdAt:{lt:new Date(cursor.at)}},{createdAt:new Date(cursor.at),id:{lt:cursor.id}}]}:{};
}
function decidedBefore(cursor:HistoryCursor|null){
  return cursor?{OR:[{decidedAt:{lt:new Date(cursor.at)}},{decidedAt:new Date(cursor.at),id:{lt:cursor.id}}]}:{};
}
async function readEvidence(tx:Prisma.TransactionClient,actor:string,query:HistoryQuery,exactId?:string):Promise<Evidence[]> {
  const {category,cursor}=query;
  await authorize(tx,actor,category);
  const take=exactId?1:HISTORY_LIMIT+1;
  const identity=exactId?{id:exactId}:{};
  if(category==='letters'){
    const now=new Date();
    const assignments=await tx.employeeAssignment.findMany({where:{userId:actor,status:'ACTIVE',startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}]},select:{id:true}});
    const ids=assignments.map(a=>a.id);
    const access:Prisma.CorrespondenceHistoryWhereInput={OR:[
      {toAssignmentId:{in:ids},action:{in:['SENT','FORWARDED','REFERRED','PARALLEL_REFERRED','REFERRAL_REPLIED','REFERRAL_INTERIM_REPLIED','RETURNED','REVISION_REQUESTED','REVISION_SUBMITTED','WORKFLOW_STAGE_COMPLETED','REFERRAL_CANCELLED','WORKFLOW_GROUP_REJECTED']}},
      {letter:{senderUserId:actor},action:{in:['REPLIED','REJECTED','CLOSED']}},
    ]};
    const rows=await tx.correspondenceHistory.findMany({where:{...identity,actorUserId:{not:actor},AND:[access,before(cursor)]},select:{id:true,action:true,createdAt:true,letter:{select:{subject:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],take});
    return rows.map(r=>project(category,r.id,`${LETTER_ACTION_LABELS[r.action]} — ${r.letter.subject.slice(0,120)}`,r.createdAt));
  }
  if(category==='tasks'){
    // Read permission follows the original participant-only task view, not global oversight.
    const access:Prisma.OfficeTaskEventWhereInput={OR:[
      {task:{targetUserId:actor,creatorUserId:{not:actor}},action:{in:['CREATE','RETURN','APPROVE','CANCEL']}},
      {task:{creatorUserId:actor,targetUserId:{not:actor}},action:{in:['PROGRESS','SUBMIT']}},
    ]};
    const rows=await tx.officeTaskEvent.findMany({where:{...identity,actorUserId:{not:actor},AND:[access,before(cursor)]},select:{id:true,action:true,createdAt:true,task:{select:{title:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],take});
    return rows.map(r=>project(category,r.id,`${TASK_ACTION_LABELS[r.action]} — ${r.task.title.slice(0,120)}`,r.createdAt));
  }
  // Personal leave GET already authorizes the employee's own requests. No reasons,
  // reviewer names, duration, ledger details or HR oversight data are projected.
  const rows=await tx.leaveApprovalStep.findMany({where:{...identity,leaveRequest:{employeeUserId:actor},reviewerUserId:{not:actor},decision:{in:['APPROVED','REJECTED']},decidedAt:{not:null},AND:[decidedBefore(cursor)]},select:{id:true,decision:true,stepOrder:true,decidedAt:true},orderBy:[{decidedAt:'desc'},{id:'desc'}],take});
  return rows.flatMap(r=>r.decidedAt&&r.decision?[project(category,r.id,`مرحله ${r.stepOrder.toLocaleString('fa-IR')} درخواست مرخصی شما ${r.decision==='APPROVED'?'تأیید':'رد'} شد`,r.decidedAt)]:[]);
}
export async function readNotificationHistory(actor:string,query:HistoryQuery):Promise<HistoryPage>{
  return prisma.$transaction(async tx=>{
    const evidence=await readEvidence(tx,actor,query);
    const page=evidence.slice(0,HISTORY_LIMIT);
    const receipts=page.length?await tx.notificationReceipt.findMany({where:{userId:actor,eventKey:{in:page.map(i=>i.key)}},select:{eventKey:true}}):[];
    const read=new Set(receipts.map(r=>r.eventKey));
    const last=page.at(-1);
    return {category:query.category,items:page.map(i=>({...i,read:read.has(i.key)})),next:evidence.length>HISTORY_LIMIT&&last?{at:last.at,id:last.id}:null};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
export async function markHistoryRead(actor:string,raw:unknown){
  const {category,id}=parseHistoryRead(raw);
  return prisma.$transaction(async tx=>{
    const [event]=await readEvidence(tx,actor,{category,cursor:null},id);
    if(!event||event.id!==id)throw new NotificationError('رویداد در تاریخچه مجاز شما نیست.',404);
    await tx.notificationReceipt.createMany({data:[{userId:actor,eventKey:event.key}],skipDuplicates:true});
    return {id,key:event.key,read:true as const};
  },{isolationLevel:'Serializable',timeout:15000});
}
