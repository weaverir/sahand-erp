import 'server-only';
import {createHash} from 'node:crypto';
import {prisma} from '@/libs/prisma';
import type {Prisma} from '@/generated/prisma/client';
import {checkPermission} from '@/modules/permissions/access-control';
import {getLeaveReviewerContext,canReviewCurrentLeave} from '@/modules/attendance/leave-reviewer-context';
import {nextUndecidedStep} from '@/modules/attendance/leave-request-policy';
import {TASK_PERMISSIONS} from '@/modules/tasks/policy';
import {PURCHASE_BASE,PURCHASE_APPROVE} from '@/modules/warehouse/purchase-request-policy';
import {NOTIFICATION_PERMISSIONS,NOTIFICATION_PATHS,FEED_LIMIT,deadline,orderNotifications,parseRead,NotificationError,type NotificationCategory,type NotificationItem,type NotificationSnapshot} from './policy';

type UnreadItem=Omit<NotificationItem,'read'>;
const caption=(label:string,detail:string)=>`${label} — ${detail.slice(0,120)}`;
function item(category:NotificationCategory, identity:readonly (string|number)[], title:string, at:Date, urgent=false, overdue=false):UnreadItem{
  return {key:createHash('sha256').update(JSON.stringify(['current-work-v1',category,...identity])).digest('hex'),category,title,at:at.toISOString(),urgent,overdue,href:NOTIFICATION_PATHS[category]};
}
async function gather(tx:Prisma.TransactionClient,actor:string,now:Date){
  const user=await tx.user.findFirst({where:{id:actor,isActive:true,accessLevel:'ERP'},select:{id:true}});
  if(!user)throw new NotificationError('حساب فعال ERP لازم است.',403);
  const registered=await tx.permission.findMany({where:{key:{in:Object.values(NOTIFICATION_PERMISSIONS)},module:{isActive:true}},select:{key:true}});
  const keys=new Set(registered.map(p=>p.key));
  const enabled:NotificationCategory[]=[];
  const items:UnreadItem[]=[];
  let limited=false;
  async function grant(permission:string,global=false,assignmentId?:string){const p=await checkPermission({userId:actor,permission,assignmentId},tx);return p.allowed&&!p.isSystemAdmin&&(global?p.scopes.includes('ALL'):p.scopes.some(s=>s==='ALL'||s==='OWN'));}
  for(const category of Object.keys(NOTIFICATION_PERMISSIONS) as NotificationCategory[]){const key=NOTIFICATION_PERMISSIONS[category];if(keys.has(key)&&await grant(key,['sales','production','warehouse'].includes(category)))enabled.push(category);}
  function cap<T>(rows:T[],limit=FEED_LIMIT){if(rows.length>limit)limited=true;return rows.slice(0,limit);}
  const needsAssignments=enabled.includes('letters')||enabled.includes('tasks');
  const assignments=needsAssignments?await tx.employeeAssignment.findMany({where:{userId:actor,status:'ACTIVE',startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}]},select:{id:true}}):[];
  const ids=assignments.map(a=>a.id);
  if(enabled.includes('letters')&&ids.length){
    const letters=await tx.correspondenceLetter.findMany({where:{status:'PENDING',currentReviewerAssignmentId:{in:ids},referrals:{none:{status:'PENDING'}}},select:{id:true,subject:true,version:true,priority:true,updatedAt:true,currentReviewerAssignmentId:true},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
    for(const r of cap(letters))items.push(item('letters',['review',r.id,r.version,r.currentReviewerAssignmentId??''],caption('نامه آماده بررسی است',r.subject),r.updatedAt,r.priority==='URGENT'));
    const branches=await tx.correspondenceReferral.findMany({where:{targetUserId:actor,targetAssignmentId:{in:ids},status:{in:['PENDING','INFORMATIONAL']},letter:{status:'PENDING'}},select:{id:true,status:true,targetAssignmentId:true,priority:true,dueAt:true,createdAt:true,letter:{select:{subject:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
    for(const r of cap(branches)){const info=r.status==='INFORMATIONAL';const d=info?'NONE':deadline(r.dueAt,now);items.push(item('letters',['referral',r.id,r.targetAssignmentId,r.status,d],caption(info?'نامه جهت اطلاع':d==='OVERDUE'?'مهلت پاسخ پاراف گذشته است':d==='SOON'?'مهلت پاسخ پاراف نزدیک است':'پاراف در انتظار پاسخ است',r.letter.subject),r.createdAt,r.priority==='URGENT'||d!=='NONE',d==='OVERDUE'));}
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
  if(enabled.includes('sales')&&await grant('sales.sales_order.view',true)&&await grant('sales.sales_order.approve',true)){
    const rows=await tx.salesProductionReview.findMany({where:{stage:'SALES_PENDING',createdByUserId:{not:actor},salesOrder:{status:'DRAFT'}},select:{salesOrderId:true,revision:true,createdAt:true,salesOrder:{select:{orderNumber:true}}},orderBy:[{createdAt:'desc'},{salesOrderId:'asc'}],take:FEED_LIMIT+1});
    for(const r of cap(rows))items.push(item('sales',[r.salesOrderId,r.revision],caption('سفارش فروش در انتظار بررسی است',r.salesOrder.orderNumber),r.createdAt));
  }
  if(enabled.includes('production')&&await grant('production.work_order.view',true)&&await grant('production.sales_review.view',true)&&await grant('production.sales_review.approve',true)){
    const rows=await tx.salesProductionReview.findMany({where:{stage:'PRODUCTION_PENDING',createdByUserId:{not:actor},OR:[{salesActorId:null},{salesActorId:{not:actor}}],salesOrder:{status:'CONFIRMED'}},select:{salesOrderId:true,revision:true,createdAt:true,salesAt:true,salesOrder:{select:{orderNumber:true}}},orderBy:[{createdAt:'desc'},{salesOrderId:'asc'}],take:FEED_LIMIT+1});
    for(const r of cap(rows))items.push(item('production',[r.salesOrderId,r.revision],caption('سفارش در انتظار بررسی تولید است',r.salesOrder.orderNumber),r.salesAt??r.createdAt));
  }
  if(enabled.includes('warehouse')){
    let allowed=await grant(PURCHASE_APPROVE,true);for(const p of PURCHASE_BASE)if(!await grant(p,true))allowed=false;
    if(allowed){
      const rows=await tx.warehousePurchaseRequest.findMany({where:{status:'PENDING',requestedByUserId:{not:actor}},select:{id:true,revision:true,createdAt:true,itemSku:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:FEED_LIMIT+1});
      for(const r of cap(rows))items.push(item('warehouse',[r.id,r.revision],caption('درخواست خرید در انتظار بررسی است',r.itemSku),r.createdAt));
    }
  }
  return {items:orderNotifications(items),limited,enabled};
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
