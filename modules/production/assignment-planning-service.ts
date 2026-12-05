import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { identifier, limitedText, plainObject } from "./execution-policy";
import { assessCandidate, MAX_MACHINES, rankCandidates, scheduleCovers, verifiedPresence } from "./assignment-planning-policy";

import { activeCapacity, activeCapacityQuery, assignmentCapacityConflict, type ApsCapacity } from "./aps-capacity-policy";
import { ApsError } from "./aps-policy";
import { productionHolidaySchedule } from "./production-holiday-schedule";

export class AssignmentPlanningError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "AssignmentPlanningError"; }
}
function fail(message: string, status = 409): never { throw new AssignmentPlanningError(message, status); }
function parse<T>(fn: () => T): T { try { return fn(); } catch (e) { fail(e instanceof Error ? e.message : "درخواست نامعتبر است.", 400); } }
async function transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let n = 0; n < 3; n++) {
    try { return await prisma.$transaction(fn, { isolationLevel: "Serializable", timeout: 30000 }); }
    catch (e) {
      if (e && typeof e === "object" && "code" in e) {
        if (e.code === "P2034") { if (n < 2) continue; fail("تداخل هم‌زمان؛ دوباره تلاش کنید."); }
        if (e.code === "P2002") fail("تخصیص یا صلاحیت هم‌زمان ثبت شده است.");
      }
      throw e;
    }
  }
  return fail("تراکنش انجام نشد.");
}
type Selection = { sessionId:string; machineId:string; routingStepId:string };
function selection(v: Record<string,unknown>): Selection {
  return { sessionId:identifier(v.sessionId), machineId:identifier(v.machineId), routingStepId:identifier(v.routingStepId) };
}
const employeeSelect = { id:true, fullName:true, isActive:true, accessLevel:true, employeeProfile:{select:{employmentStatus:true}} } as const;
async function context(tx: Prisma.TransactionClient, key: Selection) {
  const [session, machine, step] = await Promise.all([
    tx.productionShiftSession.findUnique({where:{id:key.sessionId},select:{id:true,workDate:true,workShiftId:true,startsAt:true,endsAt:true,workOrder:{select:{status:true,routingVersionId:true}}}}),
    tx.productionMachine.findUnique({where:{id:key.machineId},select:{id:true,status:true,managedAssignments:true,workCenterCode:true}}),
    tx.routingStep.findUnique({where:{id:key.routingStepId},select:{id:true,routingVersionId:true,workCenterCode:true}}),
  ]);
  if (!session || !machine || !step) fail("جلسه، دستگاه یا مرحله پیدا نشد.",404);
  return {session,machine,step};
}
type Context = Awaited<ReturnType<typeof context>>;
async function evaluate(tx: Prisma.TransactionClient, c: Context, operatorUserId: string, now: Date, excludeId?: string) {
  const {session,machine,step}=c;
  const live = session.startsAt <= now && now < session.endsAt;
  const day = session.workDate;
  const previousDay = new Date(+day - 86400000);
  const holiday=await productionHolidaySchedule(tx,operatorUserId,session);
  const [operator, membership, qualification, capacity, segments, bookings, records, access] = await Promise.all([
    tx.user.findUnique({where:{id:operatorUserId},select:employeeSelect}),
    tx.employeeAssignment.findFirst({where:{userId:operatorUserId,status:"ACTIVE",startDate:{lte:session.startsAt},OR:[{endDate:null},{endDate:{gte:session.endsAt}}]},select:{id:true}}),
    tx.productionOperatorQualification.findUnique({where:{machineId_operatorUserId_routingStepId:{machineId:machine.id,operatorUserId,routingStepId:step.id}},select:{enabled:true}}),
    tx.productionOperatorCapacity.findUnique({where:{operatorUserId},select:{maxMachines:true}}),
    holiday===null ? tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:operatorUserId,status:"APPROVED"},workDate:day,workShiftId:session.workShiftId,startsAt:{lt:session.endsAt},endsAt:{gt:session.startsAt}},select:{startsAt:true,endsAt:true},take:101}) : Promise.resolve(holiday.segments),
    tx.productionMachineAssignment.findMany({where:{...(excludeId?{id:{not:excludeId}}:{}),OR:[{machineId:machine.id},{operatorUserId}],session:{startsAt:{lt:session.endsAt},endsAt:{gt:session.startsAt}}},select:{sessionId:true,routingStepId:true,machineId:true,operatorUserId:true},take:101}),
    live ? tx.attendanceRecord.findMany({where:{employeeAssignment:{userId:operatorUserId},workDate:{gte:previousDay,lte:day}},select:{status:true,workDate:true,events:{orderBy:[{occurredAt:"asc"},{createdAt:"asc"},{id:"asc"}],take:1001,select:{eventType:true,occurredAt:true,source:true,geofencePassed:true,verifications:{select:{verificationType:true,status:true,provider:true,details:true}}}}},take:21}) : Promise.resolve([]),
    checkPermission({userId:operatorUserId,permission:"production.work_order.view"},tx),
  ]);
  if (segments.length>100 || bookings.length>100 || records.length>20) fail("اطلاعات بیش از سقف بررسی است؛ بررسی دستی لازم است.");
  const allowMatchOnly = process.env.ATTENDANCE_FACE_MATCH_ONLY_ENABLED === "true";
  const present=live && verifiedPresence(records,now,allowMatchOnly) && records.some(r=>+r.workDate===+day && verifiedPresence([r],now,allowMatchOnly));
  return {operatorUserId,fullName:operator?.fullName ?? "نامشخص",qualified:qualification?.enabled===true,live,present,exceptionalShiftId:holiday?.exceptionalShiftId??null,
    ...assessCandidate({sessionId:session.id,machineId:machine.id,operatorUserId,machineActive:machine.status==="ACTIVE",machineManaged:machine.managedAssignments,
      orderActive:["RELEASED","IN_PROGRESS"].includes(session.workOrder.status),stepMatches:step.routingVersionId===session.workOrder.routingVersionId && (!step.workCenterCode||step.workCenterCode===machine.workCenterCode),
      operatorActive:operator?.isActive===true&&operator.accessLevel==="ERP"&&(!operator.employeeProfile||operator.employeeProfile.employmentStatus==="ACTIVE")&&!!membership&&access.allowed,qualified:qualification?.enabled===true,scheduleCovered:scheduleCovers(segments,session.startsAt,session.endsAt,now),sessionEnded:now>=session.endsAt,live,present,maxMachines:capacity?.maxMachines??1,bookings})};
}
async function candidates(tx:Prisma.TransactionClient,c:Context,now:Date,excludeId?:string,capacity?:ApsCapacity) {
  const rows=await tx.productionOperatorQualification.findMany({where:{machineId:c.machine.id,routingStepId:c.step.id,enabled:true},select:{operatorUserId:true},orderBy:{operatorUserId:"asc"},take:61});
  if(rows.length>60) fail("بیش از ۶۰ اپراتور دارای صلاحیت هستند؛ تخصیص دستی انجام دهید.");
  return Promise.all(rows.map(async r=>withCapacity(await evaluate(tx,c,r.operatorUserId,now,excludeId),c,capacity,excludeId)));
}
async function loadCapacity(tx:Prisma.TransactionClient){
  try{return activeCapacity(await tx.productionApsBaseline.findMany(activeCapacityQuery));}
  catch(e){if(e instanceof ApsError)fail(e.message);throw e;}
}
function withCapacity(result:Awaited<ReturnType<typeof evaluate>>,c:Context,capacity?:ApsCapacity,replaceId?:string){
  if(!capacity)return result;
  try{
    if(assignmentCapacityConflict(capacity,{machineId:c.machine.id,operatorId:result.operatorUserId,start:c.session.startsAt,end:c.session.endsAt,replaceId}))return {...result,eligible:false,reasons:[...result.reasons,"ظرفیت در نسخه مصوب APS ثبت شده است؛ ابتدا برنامه مصوب را تعیین تکلیف کنید."]};
    return result;
  }catch(e){if(e instanceof ApsError)fail(e.message);throw e;}
}
export async function previewAssignments(raw:unknown) {
  const key=parse(()=>selection(plainObject(raw,["sessionId","machineId","routingStepId"])));
  return transaction(async tx=>{
    const c=await context(tx,key);const rows=await candidates(tx,c,new Date(),undefined,await loadCapacity(tx));
    return {managed:c.machine.managedAssignments,candidates:rows,recommendedOperatorUserId:rankCandidates(rows)[0]?.operatorUserId??null};
  });
}
export async function configureAssignment(raw:unknown,actor:string) {
  const v=parse(()=>plainObject(raw,["action","operatorUserId","machineId","routingStepId","enabled","maxMachines","reason"]));
  const operatorUserId=parse(()=>identifier(v.operatorUserId));
  const reason=parse(()=>limitedText(v.reason,500,true));
  if(actor===operatorUserId) fail("تأیید صلاحیت یا ظرفیت خود مجاز نیست.",403);
  if(v.action==="CAPACITY") {
    parse(()=>plainObject(v,["action","operatorUserId","maxMachines","reason"]));
    const maxMachines=v.maxMachines;
    if(typeof maxMachines!=="number"||!Number.isInteger(maxMachines)||maxMachines<1||maxMachines>MAX_MACHINES) fail("ظرفیت باید عدد صحیح ۱ تا ۸ باشد.",400);
    return transaction(async tx=>{
      if(!await tx.user.findUnique({where:{id:operatorUserId},select:{id:true}})) fail("اپراتور یافت نشد.",404);
      const before=await tx.productionOperatorCapacity.findUnique({where:{operatorUserId},select:{maxMachines:true}});
      const row=await tx.productionOperatorCapacity.upsert({where:{operatorUserId},create:{operatorUserId,maxMachines},update:{maxMachines}});
      await tx.auditLog.create({data:{actorUserId:actor,action:"PRODUCTION_OPERATOR_CAPACITY_CHANGED",entityType:"ProductionOperatorCapacity",entityId:operatorUserId,details:{before:before?.maxMachines??1,after:maxMachines,reason}}});
      return row;
    });
  }
  if(v.action!=="QUALIFICATION") fail("نوع تنظیم نامعتبر است.",400);
  parse(()=>plainObject(v,["action","operatorUserId","machineId","routingStepId","enabled","reason"]));
  const machineId=parse(()=>identifier(v.machineId));const routingStepId=parse(()=>identifier(v.routingStepId));const enabled=v.enabled;
  if(typeof enabled!=="boolean") fail("وضعیت صلاحیت نامعتبر است.",400);
  return transaction(async tx=>{
    const [machine,step,operator]=await Promise.all([tx.productionMachine.findUnique({where:{id:machineId}}),tx.routingStep.findUnique({where:{id:routingStepId},select:{workCenterCode:true,routingVersion:{select:{status:true}}}}),tx.user.findUnique({where:{id:operatorUserId},select:employeeSelect})]);
    if(!machine||!step||!operator) fail("دستگاه، عملیات یا اپراتور یافت نشد.",404);
    if(enabled && (!operator.isActive||operator.accessLevel!=="ERP"||!["APPROVED","OBSOLETE"].includes(step.routingVersion.status)||(step.workCenterCode&&step.workCenterCode!==machine.workCenterCode))) fail("اپراتور یا عملیات برای این دستگاه معتبر نیست.");
    const key={machineId,operatorUserId,routingStepId};
    const before=await tx.productionOperatorQualification.findUnique({where:{machineId_operatorUserId_routingStepId:key}});
    if(!enabled&&!before) fail("صلاحیتی برای لغو وجود ندارد.",404);
    if(enabled&&!machine.managedAssignments){
      const legacy=await tx.productionMachineAssignment.count({where:{machineId,routingStepId:null,OR:[{session:{endsAt:{gt:new Date()}}},{handoffs:{some:{status:"OFFERED"}}}]}});
      if(legacy) fail("ابتدا جلسات تخصیص قدیمی و تحویل‌های در انتظار این دستگاه تعیین تکلیف شوند.");
      await tx.productionMachine.update({where:{id:machineId},data:{managedAssignments:true}});
    }
    const row=await tx.productionOperatorQualification.upsert({where:{machineId_operatorUserId_routingStepId:key},create:{...key,enabled},update:{enabled}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"PRODUCTION_OPERATOR_QUALIFICATION_CHANGED",entityType:"ProductionOperatorQualification",entityId:row.id,details:{...key,before:before?.enabled??null,after:enabled,reason}}});
    return row;
  });
}
export async function allocateManaged(raw:unknown,actor:string) {
  const v=parse(()=>plainObject(raw,["sessionId","machineId","routingStepId","mode","operatorUserId","replaceAssignmentId","expectedOperatorUserId","reason"]));
  const key=parse(()=>selection(v));const mode=v.mode;
  if(mode!=="MANUAL"&&mode!=="SUGGESTED"&&mode!=="AUTO") fail("نوع تخصیص نامعتبر است.",400);
  const operatorUserId=mode==="AUTO"?null:parse(()=>identifier(v.operatorUserId));
  if(mode==="AUTO"&&v.operatorUserId!==undefined) fail("انتخاب خودکار نباید اپراتور تحمیلی داشته باشد.",400);
  const replaceId=v.replaceAssignmentId===undefined?null:parse(()=>identifier(v.replaceAssignmentId));
  const expected=replaceId?parse(()=>identifier(v.expectedOperatorUserId)):null;
  if(!replaceId&&v.expectedOperatorUserId!==undefined) fail("شناسه اپراتور قبلی بدون تخصیص معتبر نیست.",400);
  const reason=replaceId?parse(()=>limitedText(v.reason,500,true)):null;
  if(replaceId&&mode!=="MANUAL") fail("تغییر اپراتور فقط دستی و با علت مجاز است.",400);
  return transaction(async tx=>{
    const c=await context(tx,key);const now=new Date();
    const old=replaceId?await tx.productionMachineAssignment.findUnique({where:{id:replaceId},select:{id:true,sessionId:true,machineId:true,routingStepId:true,operatorUserId:true,_count:{select:{handoffs:true,downtimes:true}}}}):null;
    if(replaceId&&(!old||old.sessionId!==key.sessionId||old.machineId!==key.machineId||old.routingStepId!==key.routingStepId||old.operatorUserId!==expected||old.operatorUserId===operatorUserId||old._count.handoffs||old._count.downtimes)) fail("فقط تخصیص هوشمندِ بدون سابقه تحویل یا توقف و با اپراتور قبلی صحیح قابل تغییر است.");
    const capacity=await loadCapacity(tx);
    let chosen: Awaited<ReturnType<typeof evaluate>> | undefined;
    if(mode==="MANUAL"&&operatorUserId) chosen=withCapacity(await evaluate(tx,c,operatorUserId,now,replaceId??undefined),c,capacity,replaceId??undefined);
    else {
      const ranked=rankCandidates(await candidates(tx,c,now,undefined,capacity));
      chosen=ranked[0];
      if(!chosen) fail("اپراتور واجد شرایط پیدا نشد.");
      if(mode==="SUGGESTED"&&chosen.operatorUserId!==operatorUserId) fail("پیشنهاد تغییر کرده؛ دوباره استعلام بگیرید.");
    }
    if(!chosen?.eligible) fail(chosen?.reasons.join(" ")||"اپراتور واجد شرایط نیست.");
    const data={...key,operatorUserId:chosen.operatorUserId,allocationMode:mode} as const;
    const result=old?await tx.productionMachineAssignment.update({where:{id:old.id},data:{operatorUserId:chosen.operatorUserId},select:{id:true,operatorUserId:true}}):await tx.productionMachineAssignment.create({data:{...data,assignedByUserId:actor},select:{id:true,operatorUserId:true}});
    await tx.auditLog.create({data:{actorUserId:actor,action:old?"PRODUCTION_OPERATOR_REASSIGNED":"PRODUCTION_MACHINE_ASSIGNED",entityType:"ProductionMachineAssignment",entityId:result.id,details:{...data,previousOperatorUserId:old?.operatorUserId??null,reason,live:chosen.live,presenceVerified:chosen.present,exceptionalShiftId:chosen.exceptionalShiftId,usedMachines:chosen.usedMachines,maxMachines:chosen.maxMachines}}});
    return result;
  });
}
/** Called inside the existing custody transaction. Historical legacy assignments are untouched. */
export async function requireManagedCustody(tx:Prisma.TransactionClient, assignmentId:string, routingStepId:string) {
  const a=await tx.productionMachineAssignment.findUnique({where:{id:assignmentId},select:{id:true,sessionId:true,machineId:true,operatorUserId:true,routingStepId:true,machine:{select:{managedAssignments:true}}}});
  if(!a) fail("تخصیص مقصد یافت نشد.",404);
  if(!a.routingStepId) {
    if(a.machine.managedAssignments) fail("دستگاه به تخصیص هوشمند معتبر نیاز دارد.");
    const session=await tx.productionShiftSession.findUnique({where:{id:a.sessionId},select:{workDate:true,startsAt:true,endsAt:true}});
    if(!session) fail("جلسه شیفت یافت نشد.",404);
    const holiday=await productionHolidaySchedule(tx,a.operatorUserId,session);
    if(holiday!==null&&!holiday.exceptionalShiftId)fail("شیفت استثنایی الزامی معتبر برای تحویل پک وجود ندارد.");
    return;
  }
  if(a.routingStepId!==routingStepId) fail("تخصیص برای این عملیات نیست.");
  const c=await context(tx,{sessionId:a.sessionId,machineId:a.machineId,routingStepId});
  const now=new Date();
  if(now<c.session.startsAt||now>=c.session.endsAt) fail("جلسه شیفت جاری نیست.");
  const result=await evaluate(tx,c,a.operatorUserId,now,a.id);
  if(!result.eligible) fail(result.reasons.join(" "));
}

/** Internal transaction helper: a human-confirmed APS resource, never an AUTO choice. */
export async function registerReviewedApsResource(tx:Prisma.TransactionClient,actor:string,row:{sessionId:string;stepId:string;machineId:string;operatorId:string;start:string;end:string},batchId:string,note:string){
  const key={sessionId:row.sessionId,machineId:row.machineId,routingStepId:row.stepId};
  const c=await context(tx,key),now=new Date();
  if(c.session.startsAt<=now||c.session.startsAt.toISOString()!==row.start||c.session.endsAt.toISOString()!==row.end)fail('جلسه تغییر کرده یا شروع شده است.');
  const [existing,leave,capacity]=await Promise.all([
    tx.productionMachineAssignment.findFirst({where:{sessionId:key.sessionId,routingStepId:key.routingStepId},select:{id:true}}),
    tx.leaveRequest.findFirst({where:{employeeUserId:row.operatorId,status:'APPROVED',startAt:{lt:c.session.endsAt},endAt:{gt:c.session.startsAt}},select:{id:true}}),
    loadCapacity(tx),
  ]);
  if(existing||leave)fail('مرحله قبلاً تخصیص یافته یا اپراتور مرخصی دارد.');
  const chosen=withCapacity(await evaluate(tx,c,row.operatorId,now),c,capacity);
  if(!chosen.eligible||chosen.usedMachines!==0||c.session.startsAt<=new Date())fail(chosen.reasons.join(' ')||'منبع دیگر آزاد نیست یا جلسه شروع شده است.');
  const data={...key,operatorUserId:row.operatorId,allocationMode:'MANUAL' as const};
  const result=await tx.productionMachineAssignment.create({data:{...data,assignedByUserId:actor},select:{id:true,operatorUserId:true}});
  await tx.auditLog.create({data:{actorUserId:actor,action:'PRODUCTION_MACHINE_ASSIGNED',entityType:'ProductionMachineAssignment',entityId:result.id,details:{...data,source:'APS_RESOURCE_REVIEW',batchId,reason:note,previousOperatorUserId:null,live:false,presenceVerified:false,exceptionalShiftId:chosen.exceptionalShiftId,usedMachines:chosen.usedMachines,maxMachines:chosen.maxMachines}}});
  return result;
}
