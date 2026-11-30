import 'server-only';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError,APS_VIEW,type Rate } from './aps-policy';
import { productionHolidaySchedule } from './production-holiday-schedule';
import { assessBaselineHealth,healthOperations,type HealthEvidence } from './aps-health-policy';
const LIMIT=6000, OPERATOR_LIMIT=80;
export async function readApsHealth(actor:string,baselineId:string){
  return prisma.$transaction(async tx=>{
    for(const permission of ['production.work_order.view',APS_VIEW]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))throw new ApsError('مجوز سراسری برنامه‌ریزی لازم است.',403);}
    const baseline=await tx.productionApsBaseline.findUnique({where:{id:baselineId},select:{workOrderId:true,revokedAt:true,evidence:true}});
    if(!baseline)throw new ApsError('نسخه یافت نشد.',404);
    if(baseline.revokedAt)throw new ApsError('نسخه ابطال شده؛ فقط سوابق تاریخی قابل مشاهده است.',409);
    const now=new Date(),operations=healthOperations(baseline.evidence,baseline.workOrderId);
    const future=operations.filter(op=>Date.parse(op.start)>+now);
    const empty:HealthEvidence={assignments:[],qualifications:[],memberships:[],segments:[],operatorGrants:new Set<string>(),rates:[],kits:[],downtimes:[]};
    if(!future.length)return assessBaselineHealth(baseline.workOrderId,operations,empty,now);
    const ids=(values:readonly string[])=>[...new Set(values)];
    const operators=ids(future.map(o=>o.operatorId)),machines=ids(future.map(o=>o.machineId)),steps=ids(future.map(o=>o.stepId));
    if(operators.length>OPERATOR_LIMIT)throw new ApsError('تعداد اپراتورها بیش از سقف بررسی است.');
    const [assignments,qualifications,rates,kits,operatorGrants]=await Promise.all([
      tx.productionMachineAssignment.findMany({where:{id:{in:ids(future.map(o=>o.assignmentId))}},select:{id:true,sessionId:true,machineId:true,operatorUserId:true,routingStepId:true,allocationMode:true,session:{select:{workOrderId:true,workDate:true,workShiftId:true,startsAt:true,endsAt:true,workOrder:{select:{status:true,routingVersionId:true}}}},machine:{select:{status:true,managedAssignments:true,workCenterCode:true}},operator:{select:{isActive:true,accessLevel:true,employeeProfile:{select:{employmentStatus:true}}}},routingStep:{select:{routingVersionId:true,workCenterCode:true,outputUnit:true}}},take:LIMIT+1}),
      tx.productionOperatorQualification.findMany({where:{enabled:true,operatorUserId:{in:operators},machineId:{in:machines},routingStepId:{in:steps}},select:{operatorUserId:true,machineId:true,routingStepId:true},take:LIMIT+1}),
      tx.productionOperationStandard.findMany({where:{machineId:{in:machines},routingStepId:{in:steps},status:{in:['ACTIVE','RETIRED']},activatedAt:{lte:now}},select:{id:true,machineId:true,routingStepId:true,status:true,outputUnit:true,goodPerHour:true,version:true,activatedAt:true,createdByUserId:true,approvedByUserId:true},take:LIMIT+1}),
      tx.materialIssueKit.findMany({where:{id:{in:ids(future.map(o=>o.kitId))}},select:{id:true,workOrderId:true,sequence:true,targetFinishedPieces:true,status:true,acceptedAt:true},take:LIMIT+1}),
      Promise.all(operators.map(async id=>({id,allowed:(await checkPermission({userId:id,permission:'production.work_order.view'},tx)).allowed}))),
    ]);
    // Clip by the original session windows, not just the operation: ambiguous overlapping HR segments remain detectable.
    const start=new Date(Math.min(...future.map(o=>Date.parse(o.start)),...assignments.map(a=>+a.session.startsAt)));
    const end=new Date(Math.max(...future.map(o=>Date.parse(o.end)),...assignments.map(a=>+a.session.endsAt)));
    const [memberships,segments,downtimes]=await Promise.all([
      tx.employeeAssignment.findMany({where:{userId:{in:operators},status:'ACTIVE',startDate:{lte:end},OR:[{endDate:null},{endDate:{gte:start}}]},select:{userId:true,startDate:true,endDate:true},take:LIMIT+1}),
      tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:{in:operators},status:'APPROVED'},startsAt:{lt:end},endsAt:{gt:start}},select:{schedule:{select:{employeeUserId:true}},workDate:true,workShiftId:true,startsAt:true,endsAt:true},take:LIMIT+1}),
      tx.productionMachineDowntime.findMany({where:{assignment:{machineId:{in:machines}},status:{in:['REPORTED','CONFIRMED']},startsAt:{lt:end},endsAt:{gt:start}},select:{assignment:{select:{machineId:true}},startsAt:true,endsAt:true},take:LIMIT+1}),
    ]);
    if([assignments,qualifications,rates,kits,memberships,segments,downtimes].some(r=>r.length>LIMIT))throw new ApsError('شواهد بیش از سقف بررسی است؛ نتیجه ناقص منتشر نمی‌شود.');
    const holidayWindowsByAssignment=new Map<string,readonly {startsAt:Date;endsAt:Date}[]>();
    const holidayCache=new Map<string,Awaited<ReturnType<typeof productionHolidaySchedule>>>();
    for(const a of assignments){
      const key=JSON.stringify([a.operatorUserId,a.session.workDate,a.session.startsAt,a.session.endsAt]);
      if(!holidayCache.has(key))holidayCache.set(key,await productionHolidaySchedule(tx,a.operatorUserId,a.session));
      const holiday=holidayCache.get(key);
      if(holiday)holidayWindowsByAssignment.set(a.id,holiday.segments);
    }
    const rateRows:Rate[]=rates.map(r=>({id:r.id,machineId:r.machineId,stepId:r.routingStepId,status:r.status,unit:r.outputUnit,rate:r.goodPerHour.toString(),version:r.version,activated:r.activatedAt,creator:r.createdByUserId,approver:r.approvedByUserId}));
    return assessBaselineHealth(baseline.workOrderId,operations,{assignments,qualifications,memberships,segments,holidayWindowsByAssignment,downtimes,kits,rates:rateRows,operatorGrants:new Set(operatorGrants.filter(g=>g.allowed).map(g=>g.id))},now);
  },{isolationLevel:'RepeatableRead',timeout:30000});
}
