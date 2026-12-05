import 'server-only';
import type {Prisma} from '@/generated/prisma/client';
import {checkPermission} from '@/modules/permissions/access-control';
import {activeRate,ApsError,approvedWindows} from '../production/aps-policy';
import {activeCapacity,type ApsCapacity} from '../production/aps-capacity-policy';
import type {readPreReleasePlanInTransaction} from './production-release-service';
import type {TechnicalRate} from './pre-release-assessment-policy';
import {forecastPreReleaseSchedule,PRE_RELEASE_DAYS,type VirtualResource,type Occupied} from './pre-release-schedule-policy';
import {getTehranWorkDateBounds} from '../attendance/tehran-work-date-bounds';
import {tehranDay} from '../warehouse/supply-forecast-policy';
type Plan=Extract<Awaited<ReturnType<typeof readPreReleasePlanInTransaction>>,{kind:'assessment'}>;
const bound=(n:number,max:number)=>{if(n>max)throw new ApsError('شواهد زمان‌بندی پیش از آزادسازی بیش از سقف است.');};
/** Called only by authorized assessment reader, in its existing repeatable-read transaction. */
export async function readPreReleaseSchedule(tx:Prisma.TransactionClient,p:Plan,readyDay:string|null,rates:readonly TechnicalRate[],baselines:readonly {workOrderId:string;evidence:unknown}[],capacity:ApsCapacity,now:Date){
 const base={now,start:p.start,requested:p.requested,readyDay,capacity};
 const empty=(priorUnresolved:number)=>forecastPreReleaseSchedule({...base,priorUnresolved,lines:[],resources:[],occupied:[]});
 if(!readyDay)return empty(0);
 const horizon=new Date(+now+PRE_RELEASE_DAYS*86400000);
 const existing=await tx.workOrder.findMany({where:{status:{in:['PLANNED','RELEASED','IN_PROGRESS','PAUSED']}},select:{id:true,status:true},take:301});bound(existing.length,300);
 // No new promise while previous demand lacks an entirely future approved plan.
 const priorUnresolved=existing.filter(o=>{const b=baselines.find(x=>x.workOrderId===o.id);return o.status!=='RELEASED'||!b||activeCapacity([b]).intervals.some(x=>Date.parse(x.start)<=+now);}).length;
 if(priorUnresolved)return empty(priorUnresolved);
 const steps=[...new Set(p.orders.flatMap(o=>o.routeSteps.map(s=>s.id)))];
 const [routeRows,qs,bookings,downtimes]=await Promise.all([
  tx.routingStep.findMany({where:{id:{in:steps}},select:{id:true,setupTimeMinutes:true},take:601}),
  tx.productionOperatorQualification.findMany({where:{enabled:true,routingStepId:{in:steps},machine:{status:'ACTIVE',managedAssignments:true},operator:{isActive:true,accessLevel:'ERP'}},select:{operatorUserId:true,machineId:true,routingStepId:true,machine:{select:{name:true,status:true,managedAssignments:true,workCenterCode:true}},operator:{select:{fullName:true,isActive:true,accessLevel:true,employeeProfile:{select:{employmentStatus:true}}}}},take:601}),
  tx.productionMachineAssignment.findMany({where:{session:{startsAt:{lt:horizon},endsAt:{gt:now}}},select:{machineId:true,operatorUserId:true,session:{select:{startsAt:true,endsAt:true}}},take:501}),
  tx.productionMachineDowntime.findMany({where:{startsAt:{lt:horizon},endsAt:{gt:now}},select:{startsAt:true,endsAt:true,assignment:{select:{machineId:true}}},take:501}),
 ]);bound(routeRows.length,600);bound(qs.length,600);bound(bookings.length,500);bound(downtimes.length,500);
 const lines=p.orders.map(o=>({id:o.lineId,number:o.orderNumber,product:o.name,quantity:o.quantity,targets:p.plans.find(k=>k.workOrderId===o.lineId)!.kits.map(k=>k.targetFinishedPieces),steps:o.routeSteps.map(s=>({id:s.id,sequence:s.sequence,name:s.operationName,inputUnit:s.inputUnit,outputUnit:s.outputUnit,incomingMultiplier:s.incomingMultiplier,workCenterCode:s.workCenterCode,setupMinutes:routeRows.find(r=>r.id===s.id)?.setupTimeMinutes?.toString()??null,qcReady:!s.independentQcRequired||s.qualityPlan?.required===true}))}));
 const operators=[...new Set(qs.map(q=>q.operatorUserId))];bound(operators.length,80);
 const [memberships,segments,leaves,holidays,grants,capacities]=await Promise.all([
  tx.employeeAssignment.findMany({where:{userId:{in:operators},status:'ACTIVE',startDate:{lte:horizon},OR:[{endDate:null},{endDate:{gte:now}}]},select:{userId:true,startDate:true,endDate:true},take:3001}),
  tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:{in:operators},status:'APPROVED'},startsAt:{lt:horizon},endsAt:{gt:now}},select:{scheduleId:true,schedule:{select:{employeeUserId:true}},workDate:true,startsAt:true,endsAt:true},take:3001}),
  tx.leaveRequest.findMany({where:{employeeUserId:{in:operators},status:'APPROVED',startAt:{lt:horizon},endAt:{gt:now}},select:{employeeUserId:true,startAt:true,endAt:true},take:3001}),
  tx.holidayCalendarDay.findMany({where:{calendar:{isActive:true},date:{gte:new Date(tehranDay(now)+'T00:00:00Z'),lte:new Date(tehranDay(horizon)+'T00:00:00Z')}},select:{date:true,isHoliday:true,isWorkingDayOverride:true},take:101}),
  Promise.all(operators.map(async id=>({id,allowed:(await checkPermission({userId:id,permission:'production.work_order.view'},tx)).allowed}))),
  tx.productionOperatorCapacity.findMany({where:{operatorUserId:{in:operators}},select:{operatorUserId:true,maxMachines:true}}),
 ]);for(const r of [memberships,segments,leaves])bound(r.length,3000);bound(holidays.length,100);
 const occupied:Occupied[]=[...bookings.map(b=>({machineId:b.machineId,operatorId:b.operatorUserId,start:b.session.startsAt,end:b.session.endsAt})),...downtimes.map(d=>({machineId:d.assignment.machineId,start:d.startsAt,end:d.endsAt})),...leaves.map(l=>({operatorId:l.employeeUserId,start:l.startAt,end:l.endAt}))];
 const resources:VirtualResource[]=[];
 for(const q of qs){const op=q.operatorUserId,step=lines.flatMap(l=>l.steps).find(s=>s.id===q.routingStepId),rate=activeRate(rates,q.machineId,q.routingStepId,now),max=capacities.find(c=>c.operatorUserId===op)?.maxMachines??1;
  if(!step||!rate||!step.workCenterCode||q.machine.workCenterCode!==step.workCenterCode||q.machine.status!=='ACTIVE'||!q.machine.managedAssignments||!q.operator.isActive||q.operator.accessLevel!=='ERP'||q.operator.employeeProfile?.employmentStatus!=='ACTIVE'||!grants.some(g=>g.id===op&&g.allowed)||!Number.isInteger(max)||max<1||max>8)continue;
  const own=segments.filter(s=>s.schedule.employeeUserId===op);
  // Duplicate or overlapping approved schedules are ambiguous. Do not repair them by merging.
  const sorted=own.slice().sort((a,b)=>+a.startsAt-+b.startsAt);if(sorted.some((s,i)=>!Number.isFinite(+s.startsAt)||!Number.isFinite(+s.endsAt)||s.startsAt>=s.endsAt||i>0&&s.startsAt<sorted[i-1].endsAt))continue;
  const windows=own.filter(s=>{const d=getTehranWorkDateBounds(s.workDate),h=holidays.filter(h=>+h.date===+s.workDate);return h.length<=1&&h[0]?.isHoliday!==true&&h[0]?.isWorkingDayOverride!==false&&(s.workDate.getUTCDay()!==5||h[0]?.isWorkingDayOverride===true)&&s.startsAt>=d.startsAt&&s.endsAt<=d.endsAt&&s.startsAt>=now&&memberships.some(m=>m.userId===op&&m.startDate<=s.startsAt&&(!m.endDate||m.endDate>=s.endsAt));}).map(s=>({start:s.startsAt,end:s.endsAt}));
  const approved=approvedWindows(windows,now,horizon);if(approved.length)resources.push({stepId:q.routingStepId,machineId:q.machineId,machine:q.machine.name,operatorId:op,operator:q.operator.fullName,rate:rate.rate,standardId:rate.id,version:rate.version,windows:approved});
 }
 return forecastPreReleaseSchedule({...base,priorUnresolved,lines,resources,occupied});
}
