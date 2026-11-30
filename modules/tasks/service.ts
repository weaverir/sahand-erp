import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { TASK_PERMISSIONS as P, TaskError, parseTaskCommand, taskActions, taskTransition, isOverdue, type TaskAction } from './policy';

const active=(now:Date)=>({status:'ACTIVE' as const,startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}],user:{isActive:true,accessLevel:'ERP' as const}});
async function grant(tx:Prisma.TransactionClient,userId:string,permission:string,assignmentId?:string,global=false){
  const result=await checkPermission({userId,permission,assignmentId},tx);
  return result.allowed&&!result.isSystemAdmin&&(global?result.scopes.includes('ALL'):result.scopes.some(s=>s==='ALL'||s==='OWN'));
}
async function requireView(tx:Prisma.TransactionClient,userId:string){if(!await grant(tx,userId,P.view))throw new TaskError('مجوز مشاهده وظایف لازم است.',403);}
async function getAssignments(tx:Prisma.TransactionClient,userId:string,now:Date){
  return tx.employeeAssignment.findMany({where:{userId,...active(now)},select:{id:true,userId:true,user:{select:{fullName:true}},organizationUnit:{select:{name:true}}},orderBy:{id:'asc'}});
}
async function allowedActions(tx:Prisma.TransactionClient,userId:string,task:{creatorUserId:string;targetUserId:string;creatorAssignmentId:string;targetAssignmentId:string;status:import('./policy').TaskStatus},ids:Set<string>):Promise<TaskAction[]>{
  const creator=task.creatorUserId===userId&&ids.has(task.creatorAssignmentId);
  const target=task.targetUserId===userId&&ids.has(task.targetAssignmentId);
  const review=creator&&await grant(tx,userId,P.review,task.creatorAssignmentId);
  const update=target&&await grant(tx,userId,P.update,task.targetAssignmentId);
  return taskActions(task,userId,{review,update},{creator,target});
}
const taskSelect={id:true,title:true,description:true,priority:true,status:true,progress:true,version:true,creatorUserId:true,creatorAssignmentId:true,targetUserId:true,targetAssignmentId:true,creatorName:true,targetName:true,targetUnit:true,letterId:true,dueAt:true,createdAt:true,updatedAt:true} as const;
const eventSelect={id:true,actorName:true,action:true,status:true,progress:true,version:true,note:true,createdAt:true} as const;
export async function readTasks(userId:string,page:number,scope:'mine'|'oversight',taskId?:string){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireView(tx,userId);
    const oversight=await grant(tx,userId,P.oversight,undefined,true);
    if(scope==='oversight'&&!oversight)throw new TaskError('مجوز نظارت سراسری لازم است.',403);
    const mine:Prisma.OfficeTaskWhereInput={OR:[{creatorUserId:userId},{targetUserId:userId}]};
    const where:Prisma.OfficeTaskWhereInput=scope==='oversight'?{}:mine;
    const assignments=await getAssignments(tx,userId,now);const ids=new Set(assignments.map(a=>a.id));
    const createIds:string[]=[];
    if(scope==='mine')for(const a of assignments){if(await grant(tx,userId,P.create,a.id)&&await grant(tx,userId,P.review,a.id))createIds.push(a.id);}
    const targets=createIds.length?await tx.employeeAssignment.findMany({where:{...active(now),managerAssignmentId:{in:createIds},userId:{not:userId}},select:{id:true,managerAssignmentId:true,userId:true,user:{select:{fullName:true}},organizationUnit:{select:{name:true}},responsibilityTitle:true},orderBy:{id:'asc'},take:101}):[];
    const eligibleTargets=[];
    for(const t of targets.slice(0,100)){if(await grant(tx,t.userId,P.view)&&await grant(tx,t.userId,P.update,t.id))eligibleTargets.push({id:t.id,name:t.user.fullName,unit:t.organizationUnit.name,role:t.responsibilityTitle,managerAssignmentId:t.managerAssignmentId});}
    const letters=createIds.length?await tx.correspondenceLetter.findMany({where:{status:'PENDING',revisionPending:false,currentReviewerAssignmentId:{in:createIds}},select:{id:true,subject:true,currentReviewerAssignmentId:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:100}):[];
    const total=await tx.officeTask.count({where});
    const rows=await tx.officeTask.findMany({where,select:taskSelect,orderBy:[{status:'asc'},{dueAt:'asc'},{id:'asc'}],skip:(page-1)*30,take:30});
    const statusCounts=await tx.officeTask.groupBy({by:['status'],where,orderBy:{status:'asc'},_count:{_all:true}});
    const overdue=await tx.officeTask.count({where:{AND:[where,{status:{in:['OPEN','IN_PROGRESS']},dueAt:{lte:now}}]}});
    const detail=taskId?await tx.officeTask.findFirst({where:{AND:[where,{id:taskId}]},select:{...taskSelect,events:{select:eventSelect,orderBy:{version:'desc'},take:101}}}):null;
    if(taskId&&!detail)throw new TaskError('وظیفه در دسترس نیست.',404);
    return {scope,page,total,overdue,statusCounts:statusCounts.map(r=>({status:r.status,count:r._count._all})),oversight,targets:eligibleTargets,targetsLimited:targets.length>100,letters,rows:rows.map(r=>({...r,overdue:isOverdue(r,now),direction:r.creatorUserId===userId?'SENT':r.targetUserId===userId?'RECEIVED':'MONITORED'})),detail:detail?{...detail,events:detail.events.slice(0,100),historyLimited:detail.events.length>100,overdue:isOverdue(detail,now),actions:scope==='mine'?await allowedActions(tx,userId,detail,ids):[]}:null};
  },{isolationLevel:'RepeatableRead'});
}
export async function actTask(userId:string,raw:unknown){
  for(let attempt=0;attempt<3;attempt++){
    try{return await prisma.$transaction(async tx=>{
      const now=new Date();await requireView(tx,userId);const command=parseTaskCommand(raw,now);
      const assignments=await getAssignments(tx,userId,now);const ids=new Set(assignments.map(a=>a.id));
      if(command.action==='CREATE'){
        const target=await tx.employeeAssignment.findFirst({where:{id:command.targetAssignmentId,...active(now)},select:{id:true,userId:true,managerAssignmentId:true,user:{select:{fullName:true}},organizationUnit:{select:{name:true}}}});
        const creator=assignments.find(a=>a.id===target?.managerAssignmentId);
        if(!target||target.userId===userId||!creator||!await grant(tx,userId,P.create,creator.id)||!await grant(tx,userId,P.review,creator.id)||!await grant(tx,target.userId,P.view)||!await grant(tx,target.userId,P.update,target.id))throw new TaskError('گیرنده باید زیرمجموعه مستقیم فعال و دارای مجوز باشد.',403);
        const existing=await tx.officeTask.findUnique({where:{id:command.requestId},select:taskSelect});
        if(existing){if(existing.creatorUserId===userId&&existing.creatorAssignmentId===creator.id&&existing.targetAssignmentId===target.id&&existing.title===command.title&&existing.description===command.description&&existing.priority===command.priority&&+existing.dueAt===+command.dueAt&&existing.letterId===command.letterId)return {id:existing.id};throw new TaskError('شناسه درخواست قبلاً استفاده شده است.',409);}
        if(command.letterId){const letter=await tx.correspondenceLetter.findFirst({where:{id:command.letterId,status:'PENDING',revisionPending:false,currentReviewerAssignmentId:creator.id,OR:[{senderUserId:target.userId},{referrals:{some:{targetUserId:target.userId}}},{actions:{some:{OR:[{actorAssignmentId:target.id},{toAssignmentId:target.id}]}}}]},select:{id:true}});if(!letter)throw new TaskError('اتصال فقط به نامه باز تحت بررسی شما که گیرنده قبلاً در گردش آن بوده مجاز است.',403);}
        const task=await tx.officeTask.create({data:{id:command.requestId,title:command.title,description:command.description,priority:command.priority,dueAt:command.dueAt,letterId:command.letterId,creatorUserId:userId,creatorAssignmentId:creator.id,creatorName:creator.user.fullName,targetUserId:target.userId,targetAssignmentId:target.id,targetName:target.user.fullName,targetUnit:target.organizationUnit.name},select:{id:true}});
        await tx.officeTaskEvent.create({data:{taskId:task.id,actorUserId:userId,actorName:creator.user.fullName,action:'CREATE',status:'OPEN',progress:0,version:0,note:'صدور وظیفه'}});
        await tx.auditLog.create({data:{actorUserId:userId,action:'OFFICE_TASK_CREATE',entityType:'OfficeTask',entityId:task.id,details:{targetAssignmentId:target.id,letterId:command.letterId}}});return task;
      }
      const task=await tx.officeTask.findFirst({where:{id:command.taskId,OR:[{creatorUserId:userId},{targetUserId:userId}]},select:taskSelect});
      if(!task)throw new TaskError('وظیفه در دسترس نیست.',404);
      const actions=await allowedActions(tx,userId,task,ids);const next=taskTransition(task,command,actions);
      const updated=await tx.officeTask.updateMany({where:{id:task.id,version:task.version,status:task.status},data:{...next,version:{increment:1}}});
      if(updated.count!==1)throw new TaskError('وظیفه هم‌زمان تغییر کرده است.',409);
      const assignment=assignments.find(a=>a.id===(task.creatorUserId===userId?task.creatorAssignmentId:task.targetAssignmentId));
      if(!assignment)throw new TaskError('مسئولیت فعال پیدا نشد.',403);
      await tx.officeTaskEvent.create({data:{taskId:task.id,actorUserId:userId,actorName:assignment.user.fullName,action:command.action,...next,version:task.version+1,note:command.note}});
      await tx.auditLog.create({data:{actorUserId:userId,action:`OFFICE_TASK_${command.action}`,entityType:'OfficeTask',entityId:task.id,details:{from:task.status,to:next.status,version:task.version+1}}});
      return {id:task.id};
    },{isolationLevel:'Serializable'});}catch(e){const code=e&&typeof e==='object'&&'code' in e?e.code:null;if((code==='P2034'||code==='P2002')&&attempt<2)continue;if(code==='P2034'||code==='P2002')throw new TaskError('تداخل هم‌زمان؛ دوباره تلاش کنید.',409);throw e;}
  }
  throw new TaskError('تداخل هم‌زمان.',409);
}
