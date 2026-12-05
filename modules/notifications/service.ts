import 'server-only';
import {createHash} from 'node:crypto';
import {prisma} from '@/libs/prisma';
import type {Prisma} from '@/generated/prisma/client';
import {checkPermission} from '@/modules/permissions/access-control';
import {getLeaveReviewerContext,canReviewCurrentLeave} from '@/modules/attendance/leave-reviewer-context';
import {readPersonalExceptionalShifts} from '@/modules/attendance/personal-exceptional-shifts';
import {nextUndecidedStep} from '@/modules/attendance/leave-request-policy';
import {readWorkflowRun,validateRunPosition,WORKFLOW_STEP} from '@/modules/correspondence/workflow-run-policy';
import {returnPermission} from '@/modules/correspondence/policy';
import {TASK_PERMISSIONS} from '@/modules/tasks/policy';
import {PURCHASE_BASE,PURCHASE_APPROVE} from '@/modules/warehouse/purchase-request-policy';
import {NOTIFICATION_PERMISSIONS,NOTIFICATION_PATHS,FEED_LIMIT,deadline,orderNotifications,parseRead,NotificationError,type NotificationCategory,type NotificationItem,type NotificationSnapshot} from './policy';

type UnreadItem=Omit<NotificationItem,'read'>;
// Select only the frozen route metadata; never project the plan, letter body, or review notes.
const workflowSelect={senderAssignmentId:true,senderUserId:true,returnMode:true,routeStack:true,returnStarted:true,responseDeliveredAt:true,workflowPlan:true,workflowStep:true,workflowDueAt:true,currentReviewerAssignmentId:true,priority:true} as const;
type WorkflowRow=Prisma.CorrespondenceLetterGetPayload<{select:typeof workflowSelect}>;
function workflowPosition(row:WorkflowRow){
  const run=readWorkflowRun(row.workflowPlan);
  return {run,stage:validateRunPosition(run,row)};
}
const caption=(label:string,detail:string)=>`${label} — ${detail.slice(0,120)}`;
function item(category:NotificationCategory, identity:readonly (string|number)[], title:string, at:Date, urgent=false, overdue=false):UnreadItem{
  return {key:createHash('sha256').update(JSON.stringify(['current-work-v1',category,...identity])).digest('hex'),category,title,at:at.toISOString(),urgent,overdue,href:NOTIFICATION_PATHS[category]};
}
async function gather(tx:Prisma.TransactionClient,actor:string,now:Date){
  const user=await tx.user.findFirst({where:{id:actor,isActive:true,accessLevel:'ERP'},select:{id:true}});
  if(!user)throw new NotificationError('حساب فعال ERP لازم است.',403);
  const registered=await tx.permission.findMany({where:{key:{in:[...new Set([...Object.values(NOTIFICATION_PERMISSIONS),'production.aps.view','production.aps.approve'])]},module:{isActive:true}},select:{key:true}});
  const keys=new Set(registered.map(p=>p.key));
  const enabled:NotificationCategory[]=[];
  const items:UnreadItem[]=[];
  let limited=false;
  async function grant(permission:string,global=false,assignmentId?:string){const p=await checkPermission({userId:actor,permission,assignmentId},tx);return p.allowed&&!p.isSystemAdmin&&(global?p.scopes.includes('ALL'):p.scopes.some(s=>s==='ALL'||s==='OWN'));}
  const workflowGrants=new Map<string,boolean>();
  async function exactWorkflowGrant(permission:string,assignmentId:string){
    const key=JSON.stringify([permission,assignmentId]);
    const previous=workflowGrants.get(key);if(previous!==undefined)return previous;
    const registered=await tx.permission.findFirst({where:{key:permission,module:{isActive:true}},select:{id:true}});
    const p=registered?await checkPermission({userId:actor,permission,assignmentId},tx):null;
    const allowed=!!p&&p.allowed&&!p.isSystemAdmin&&p.activeAssignmentId===assignmentId&&p.scopes.includes('ALL');
    workflowGrants.set(key,allowed);return allowed;
  }
  for(const category of Object.keys(NOTIFICATION_PERMISSIONS) as NotificationCategory[]){const key=NOTIFICATION_PERMISSIONS[category];if(category==='oversight'||category==='supply'||category==='planning'||category==='cheques')continue;if(keys.has(key)&&await grant(key,['sales','production','warehouse'].includes(category)))enabled.push(category);}
  // Oversight is opt-in, independent of personal correspondence and recovery.
  // Both grants must belong to the same active primary assignment.
  if(keys.has(NOTIFICATION_PERMISSIONS.oversight)){
    const oversight=await checkPermission({userId:actor,permission:'correspondence.oversight.view'},tx);
    const assignment=oversight.activeAssignmentId;
    if(assignment&&oversight.allowed&&!oversight.isSystemAdmin&&oversight.scopes.includes('ALL')&&await exactWorkflowGrant('correspondence.oversight.view',assignment)&&await exactWorkflowGrant(NOTIFICATION_PERMISSIONS.oversight,assignment)){
      enabled.push('oversight');
      const {scanWorkflowAlerts}=await import('@/modules/correspondence/service');
      const scan=await scanWorkflowAlerts(tx,now);
      limited=limited||scan.limited;
      for(const r of scan.alerts){
        const blocked=r.blockers.length>0;
        const scopes=[...new Set(r.blockers.map(b=>b.scope))].sort();
        // Hash internal details for receipt invalidation only; never project them.
        const signature=createHash('sha256').update(JSON.stringify(r.blockers.map(b=>JSON.stringify([b.scope,b.assignmentId??'',b.message])).sort())).digest('hex');
        const label=blocked?(scopes.includes('DATA')?'ناسازگاری اطلاعات گردش':scopes.includes('CURRENT')?'مانع اقدام فعلی گردش':scopes.includes('NEXT')?'مانع انتقال به مرحله بعد':'مانع بازگشت پاسخ'): 'مهلت گردش سازمانی گذشته است';
        items.push(item('oversight',[r.id,r.version,r.phase,signature,r.overdue?'overdue':'not-overdue'],caption(blocked&&r.overdue?`${label} (معوق)`:label,r.subject),r.updatedAt,true,r.overdue));
      }
    }
  }
  function cap<T>(rows:T[],limit=FEED_LIMIT){if(rows.length>limit)limited=true;return rows.slice(0,limit);}
  const needsAssignments=enabled.includes('letters')||enabled.includes('tasks');
  const assignments=needsAssignments?await tx.employeeAssignment.findMany({where:{userId:actor,status:'ACTIVE',startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}]},select:{id:true}}):[];
  const ids=assignments.map(a=>a.id);
  if(enabled.includes('letters')&&ids.length){
    const letters=await tx.correspondenceLetter.findMany({where:{status:'PENDING',revisionPending:false,currentReviewerAssignmentId:{in:ids},referrals:{none:{status:'PENDING'}}},select:{...workflowSelect,id:true,subject:true,version:true,updatedAt:true},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
    for(const r of cap(letters)){
      if(r.workflowPlan==null){items.push(item('letters',['review',r.id,r.version,r.currentReviewerAssignmentId??''],caption('نامه آماده بررسی است',r.subject),r.updatedAt,r.priority==='URGENT'));continue;}
      let position:ReturnType<typeof workflowPosition>;
      try{position=workflowPosition(r);}catch{limited=true;continue;}
      const {run,stage}=position;
      const assignment=r.currentReviewerAssignmentId;
      // A coordinator never receives a singleton action for a parallel stage.
      if(!assignment||stage?.parallelRecipients||r.senderUserId===actor||!run.stages.some(s=>s.assignmentId===assignment&&s.userId===actor)){limited=true;continue;}
      const phase=stage?'stage':r.responseDeliveredAt?'close':'return';
      const permission=stage?WORKFLOW_STEP:phase==='close'?'correspondence.close':returnPermission(run.returnMode);
      const allowed=await exactWorkflowGrant(permission,assignment);
      const d=stage?deadline(r.workflowDueAt,now):'NONE';
      const label=!allowed?'مجوز اقدام در گردش نامه فعال نیست':phase==='close'?'نامه در انتظار اختتام است':phase==='return'?'نامه در انتظار بازگشت پاسخ است':d==='OVERDUE'?'مهلت مرحله گردش گذشته است':d==='SOON'?'مهلت مرحله گردش نزدیک است':'مرحله گردش در انتظار بررسی است';
      items.push(item('letters',['workflow',r.id,run.workflowRound??0,r.workflowStep,phase,r.version,assignment,d,allowed?'allowed':'blocked'],caption(label,r.subject),r.updatedAt,r.priority==='URGENT'||d!=='NONE'||!allowed,d==='OVERDUE'));
    }
    const revisions=await tx.correspondenceLetter.findMany({where:{status:'PENDING',revisionPending:true,senderUserId:actor,senderAssignmentId:{in:ids}},select:{id:true,subject:true,version:true,priority:true,updatedAt:true},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
    for(const r of cap(revisions))items.push(item('letters',['revision',r.id,r.version],caption('نامه شما نیاز به اصلاح دارد',r.subject),r.updatedAt,r.priority==='URGENT'));
    const branches=await tx.correspondenceReferral.findMany({where:{targetUserId:actor,targetAssignmentId:{in:ids},status:{in:['PENDING','INFORMATIONAL']},letter:{status:'PENDING',revisionPending:false}},select:{id:true,status:true,targetAssignmentId:true,fromAssignmentId:true,fromUserId:true,workflowRound:true,parentReferralId:true,priority:true,dueAt:true,createdAt:true,letter:{select:{...workflowSelect,subject:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
    for(const r of cap(branches)){
      const info=r.status==='INFORMATIONAL';const d=info?'NONE':deadline(r.dueAt,now);
      if(r.letter.workflowPlan!=null){
        let position:ReturnType<typeof workflowPosition>;
        try{position=workflowPosition(r.letter);}catch{limited=true;continue;}
        const {run,stage}=position;
        if(info||r.workflowRound!==(run.workflowRound??0)||!stage?.parallelRecipients||r.parentReferralId!==null||stage.assignmentId!==r.fromAssignmentId||stage.userId!==r.fromUserId||!stage.parallelRecipients.some(p=>p.assignmentId===r.targetAssignmentId&&p.userId===actor)){limited=true;continue;}
        const allowed=await exactWorkflowGrant(WORKFLOW_STEP,r.targetAssignmentId);
        const label=!allowed?'مجوز اقدام در گروه موازی فعال نیست':d==='OVERDUE'?'مهلت بررسی موازی گذشته است':d==='SOON'?'مهلت بررسی موازی نزدیک است':'مرحله موازی در انتظار بررسی است';
        items.push(item('letters',['workflow-referral',r.id,r.workflowRound,r.targetAssignmentId,d,allowed?'allowed':'blocked'],caption(label,r.letter.subject),r.createdAt,r.priority==='URGENT'||d!=='NONE'||!allowed,d==='OVERDUE'));
        continue;
      }
      items.push(item('letters',['referral',r.id,r.targetAssignmentId,r.status,d],caption(info?'نامه جهت اطلاع':d==='OVERDUE'?'مهلت پاسخ پاراف گذشته است':d==='SOON'?'مهلت پاسخ پاراف نزدیک است':'پاراف در انتظار پاسخ است',r.letter.subject),r.createdAt,r.priority==='URGENT'||d!=='NONE',d==='OVERDUE'));
    }
  }
  if(enabled.includes('tasks')&&ids.length&&await grant(TASK_PERMISSIONS.view)){
    const execution:string[]=[],review:string[]=[];
    for(const id of ids){if(await grant(TASK_PERMISSIONS.update,false,id))execution.push(id);if(await grant(TASK_PERMISSIONS.review,false,id))review.push(id);}
    const tasks=await tx.officeTask.findMany({where:{OR:[{targetUserId:actor,targetAssignmentId:{in:execution},status:{in:['OPEN','IN_PROGRESS']}},{creatorUserId:actor,creatorAssignmentId:{in:review},status:'SUBMITTED'}]},select:{id:true,title:true,version:true,status:true,priority:true,dueAt:true,updatedAt:true,targetUserId:true,creatorUserId:true},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
    for(const t of cap(tasks)){if(t.creatorUserId===t.targetUserId)continue;const d=t.status==='SUBMITTED'?'NONE':deadline(t.dueAt,now);items.push(item('tasks',[t.id,t.version,t.status,d],caption(t.status==='SUBMITTED'?'نتیجه وظیفه در انتظار بررسی است':d==='OVERDUE'?'مهلت انجام وظیفه گذشته است':d==='SOON'?'مهلت انجام وظیفه نزدیک است':'وظیفه در انتظار اجرا است',t.title),t.updatedAt,t.priority==='URGENT'||d!=='NONE',d==='OVERDUE'));}
  }
  if(enabled.includes('leave')){
    const ctx=await getLeaveReviewerContext(tx,actor,now);
    if(ctx){
      const roles:Prisma.LeaveRequestWhereInput[]=[];
      if(ctx.roleKeys.has('hr_manager'))roles.push({approvalSteps:{some:{decision:null,requiredRole:'HR_MANAGER'}}});
      if(ctx.roleKeys.has('ceo')||ctx.roleKeys.has('ceo_deputy'))roles.push({approvalSteps:{some:{decision:null,requiredRole:'CEO_OR_DEPUTY'}}});
      if(ctx.reviewerAssignments.length)roles.push({employeeAssignment:{managerAssignmentId:{in:ctx.reviewerAssignments.map(a=>a.id)}},approvalSteps:{some:{decision:null,requiredRole:'SECTION_SUPERVISOR'}}});
      const units=ctx.reviewerAssignments.filter(a=>a.roleKeys.includes('production_manager')).map(a=>a.organizationUnitId);
      if(units.length)roles.push({employeeAssignment:{organizationUnitId:{in:units}},approvalSteps:{some:{decision:null,requiredRole:'PRODUCTION_MANAGER'}}});
      if(roles.length){
        const candidates=await tx.leaveRequest.findMany({where:{employeeUserId:{not:actor},status:{in:['PENDING','PARTIALLY_APPROVED']},OR:roles},select:{id:true,employeeUserId:true,status:true,updatedAt:true,employeeAssignment:{select:{managerAssignmentId:true,organizationUnitId:true}},approvalSteps:{select:{stepOrder:true,requiredRole:true,decision:true}}},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:201});
        const eligible=cap(candidates,200).filter(r=>canReviewCurrentLeave(actor,ctx,r));
        for(const r of cap(eligible)){const step=nextUndecidedStep(r.approvalSteps);if(step)items.push(item('leave',[r.id,step.stepOrder],'درخواست مرخصی در انتظار بررسی است',r.updatedAt));}
      }
    }
  }
  if(enabled.includes('shifts')){
    const personal=await readPersonalExceptionalShifts(tx,actor,now);
    limited=limited||personal.limited;
    for(const row of personal.shifts){
      const label=row.cancelledAt?'شیفت استثنایی شما لغو شد':row.mandatory?'شیفت استثنایی الزامی شما تصویب شد':'شیفت استثنایی اختیاری شما تصویب شد';
      items.push(item('shifts',[row.id,row.version],caption(label,row.title),new Date(row.cancelledAt??row.reviewedAt),!!row.cancelledAt||row.mandatory));
    }
  }
  if(enabled.includes('sales')&&await grant('sales.sales_order.view',true)&&await grant('sales.sales_order.approve',true)){
    const rows=await tx.salesProductionReview.findMany({where:{stage:'SALES_PENDING',createdByUserId:{not:actor},salesOrder:{status:'DRAFT'}},select:{salesOrderId:true,revision:true,createdAt:true,salesOrder:{select:{orderNumber:true}}},orderBy:[{createdAt:'desc'},{salesOrderId:'asc'}],take:FEED_LIMIT+1});
    for(const r of cap(rows))items.push(item('sales',[r.salesOrderId,r.revision],caption('سفارش فروش در انتظار بررسی است',r.salesOrder.orderNumber),r.createdAt));
  }
  if(enabled.includes('production')&&await grant('production.work_order.view',true)&&await grant('production.sales_review.view',true)&&await grant('production.sales_review.approve',true)){
    const rows=await tx.salesProductionReview.findMany({where:{stage:'PRODUCTION_PENDING',createdByUserId:{not:actor},OR:[{salesActorId:null},{salesActorId:{not:actor}}],salesOrder:{status:'CONFIRMED'}},select:{salesOrderId:true,revision:true,createdAt:true,salesAt:true,salesOrder:{select:{orderNumber:true}}},orderBy:[{createdAt:'desc'},{salesOrderId:'asc'}],take:FEED_LIMIT+1});
    for(const r of cap(rows))items.push(item('production',[r.salesOrderId,r.revision],caption('سفارش در انتظار بررسی تولید است',r.salesOrder.orderNumber),r.salesAt??r.createdAt));
  }
  if(enabled.includes('production')&&keys.has('production.aps.view')&&keys.has('production.aps.approve')&&await grant('production.work_order.view',true)&&await grant('production.aps.view',true)&&await grant('production.aps.approve',true)){
    enabled.push('planning');
    try{
      const {readPlanningAlerts}=await import('@/modules/production/aps-deviation-service');
      const alerts=await readPlanningAlerts(tx,actor,now);
      for(const r of cap(alerts))items.push(item('planning',['aps-deviation-v1',...r.identity],r.title.slice(0,240),r.at,r.urgent,r.overdue));
    }catch{limited=true;}
  }
  if(enabled.includes('warehouse')){
    let allowed=await grant(PURCHASE_APPROVE,true);for(const p of PURCHASE_BASE)if(!await grant(p,true))allowed=false;
    if(allowed){
      const rows=await tx.warehousePurchaseRequest.findMany({where:{status:'PENDING',requestedByUserId:{not:actor}},select:{id:true,revision:true,createdAt:true,itemSku:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
      for(const r of cap(rows))items.push(item('warehouse',[r.id,r.revision],caption('درخواست خرید در انتظار بررسی است',r.itemSku),r.createdAt));
    }
  }
  if(enabled.includes('warehouse')){
    try{
      const ctx=await getLeaveReviewerContext(tx,actor,now);
      if(ctx?.roleKeys.has('ceo')){
        const {preventiveSupplyAlerts}=await import('@/modules/warehouse/preventive-mrp-service');
        const scan=await preventiveSupplyAlerts(tx,actor,now);
        if(scan.allowed){enabled.push('supply');limited=limited||scan.limited;
          for(const r of scan.alerts)items.push(item('supply',['preventive-v2',...r.identity],r.title.slice(0,240),r.at,r.urgent,r.overdue));
        }
      }
    }catch{limited=true;}
  }
  if(keys.has(NOTIFICATION_PERMISSIONS.cheques)&&await grant(NOTIFICATION_PERMISSIONS.cheques,true)&&await grant('accounting.sales_settlement.view',true)&&await grant('accounting.cheque.view',true)){
    enabled.push('cheques');
    try{
      const {tehranToday,chequeDueStage}=await import('@/modules/accounting/quotation-settlement-policy');
      const today=tehranToday(now),until=new Date(Date.parse(today)+7*86400000);
      const rows=await tx.quotationPaymentEntry.findMany({where:{method:'CHEQUE',status:{in:['REGISTERED','TRANSFERRED']},dueDate:{lte:until}},select:{id:true,status:true,dueDate:true},orderBy:[{dueDate:'asc'},{id:'asc'}],take:FEED_LIMIT+1});
      const labels={OVERDUE:'چک سررسید گذشته و تعیین تکلیف نشده',TODAY:'سررسید چک امروز است',ONE:'سررسید چک فرداست',THREE:'سررسید چک تا سه روز آینده',SEVEN:'سررسید چک تا هفت روز آینده'};
      for(const r of cap(rows)){if(!r.dueDate){limited=true;continue;}const stage=chequeDueStage(r.dueDate.toISOString().slice(0,10),today);if(stage)items.push(item('cheques',[r.id,r.status,stage,r.dueDate.toISOString()],`${labels[stage]}${r.status==='TRANSFERRED'?' (واگذارشده)':''}`,r.dueDate,stage!=='SEVEN',stage==='OVERDUE'));}
    }catch{limited=true;}
  }
  // Match the client bound even when several independent sources are saturated.
  const ordered=orderNotifications(items);if(ordered.length>560)limited=true;
  return {items:ordered.slice(0,560),limited,enabled};
}
export async function readNotifications(actor:string):Promise<NotificationSnapshot>{
  return prisma.$transaction(async tx=>{
    const now=new Date();const data=await gather(tx,actor,now);
    const receipts=data.items.length?await tx.notificationReceipt.findMany({where:{userId:actor,eventKey:{in:data.items.map(i=>i.key)}},select:{eventKey:true}}):[];
    const read=new Set(receipts.map(r=>r.eventKey));const items=data.items.map(i=>({...i,read:read.has(i.key)}));
    return {...data,items,unreadCount:items.filter(i=>!i.read).length,checkedAt:now.toISOString()};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
export async function markNotificationRead(actor:string,raw:unknown){
  const key=parseRead(raw);
  return prisma.$transaction(async tx=>{
    const data=await gather(tx,actor,new Date());
    if(!data.items.some(i=>i.key===key))throw new NotificationError('اعلان در فهرست مجاز جاری نیست.',404);
    await tx.notificationReceipt.createMany({data:[{userId:actor,eventKey:key}],skipDuplicates:true});
    return {key,read:true as const};
  },{isolationLevel:'Serializable',timeout:15000});
}
