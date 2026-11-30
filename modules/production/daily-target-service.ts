import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { DailyTargetError, TARGET_VIEW, TARGET_MANAGE, parseTargetCommand, plannedTargetBasis, exceptionalTargetSegments, targetQuantity, workDay } from "./daily-target-policy";

import { productionHolidaySchedule } from "./production-holiday-schedule";

const LIMIT = 500;
const fail = (message: string, status = 409): never => { throw new DailyTargetError(message, status); };
async function grants(tx: Prisma.TransactionClient, actor: string, write = false) {
  const [production, view, manage] = await Promise.all(["production.work_order.view", TARGET_VIEW, TARGET_MANAGE].map(permission => checkPermission({userId: actor, permission}, tx)));
  const all = (g: typeof view) => g.allowed && g.scopes.includes("ALL");
  if (!all(production) || !all(view) || (write && !all(manage))) fail("مجوز سراسری اهداف تولید لازم است.", 403);
  return all(manage);
}
const assignmentSelect = {
  id: true, operatorUserId: true, machineId: true, routingStepId: true, sessionId: true, allocationMode: true,
  operator: { select: { fullName: true, isActive: true, accessLevel: true, employeeProfile: {select: {employmentStatus: true}} } },
  machine: { select: { name: true, status: true, managedAssignments: true, workCenterCode: true } },
  routingStep: { select: { operationName: true, outputUnit: true, routingVersionId: true, workCenterCode: true, routingVersion: {select: {status: true}} } },
  session: { select: { workDate: true, workShiftId: true, startsAt: true, endsAt: true, workOrder: {select: {status: true, routingVersionId: true, orderNumber: true}} } },
} as const;
type Assignment = Prisma.ProductionMachineAssignmentGetPayload<{select: typeof assignmentSelect}>;
function eligible(a: Assignment, actor: string, now: Date) {
  const s = a.session, r = a.routingStep;
  return a.operatorUserId !== actor && a.allocationMode !== "LEGACY" && !!r?.outputUnit && !!a.routingStepId && r.routingVersion.status === "APPROVED" && r.routingVersionId === s.workOrder.routingVersionId && (!r.workCenterCode || r.workCenterCode === a.machine.workCenterCode) && a.machine.status === "ACTIVE" && a.machine.managedAssignments && a.operator.isActive && a.operator.accessLevel === "ERP" && (!a.operator.employeeProfile || a.operator.employeeProfile.employmentStatus === "ACTIVE") && ["RELEASED", "IN_PROGRESS"].includes(s.workOrder.status) && +s.startsAt > +now && +s.endsAt > +s.startsAt && s.workDate.toISOString().slice(0,10) >= workDay(now) && s.workDate.toISOString().slice(0,10) <= workDay(new Date(+now + 90 * 86400000));
}
const targetSelect = { id:true, assignmentId:true, revision:true, operatorUserId:true, machineId:true, routingStepId:true, sessionId:true, workShiftId:true, workDate:true, startsAt:true, endsAt:true, outputUnit:true, quantity:true, plannedMinutes:true, segments:true, note:true, createdAt:true, createdByUserId:true, operatorName:true, machineName:true, operationName:true } as const;
type Target = Prisma.ProductionDailyTargetGetPayload<{select: typeof targetSelect}>;
function serialize(t: Target) { return {...t, workDate:t.workDate.toISOString().slice(0,10), startsAt:t.startsAt.toISOString(), endsAt:t.endsAt.toISOString(), createdAt:t.createdAt.toISOString(), quantity:t.quantity.toString()}; }
function sameAssignment(t: Target, a: Assignment) {
  return t.operatorUserId === a.operatorUserId && t.machineId === a.machineId && t.routingStepId === a.routingStepId && t.sessionId === a.sessionId && t.workShiftId === a.session.workShiftId && +t.workDate === +a.session.workDate && +t.startsAt === +a.session.startsAt && +t.endsAt === +a.session.endsAt && t.outputUnit === a.routingStep?.outputUnit;
}
export async function readDailyTargets(actor: string, day: Date) {
  return prisma.$transaction(async tx => {
    const canManage = await grants(tx, actor), now = new Date();
    const [assignments, history] = await Promise.all([
      tx.productionMachineAssignment.findMany({where:{session:{workDate:day}, allocationMode:{not:"LEGACY"}}, select:assignmentSelect, orderBy:[{session:{startsAt:"asc"}},{id:"asc"}],take:LIMIT+1}),
      tx.productionDailyTarget.findMany({where:{workDate:day},select:targetSelect,orderBy:[{revision:"desc"},{id:"desc"}],take:LIMIT+1}),
    ]);
    if (assignments.length > LIMIT || history.length > LIMIT) fail("حجم اطلاعات روز بیش از سقف گزارش است.", 422);
    // Latest revision may have been recorded on a different day if a session was rescheduled.
    // Fetch globally for the displayed assignment IDs so optimistic revisions cannot be guessed.
    const latest = assignments.length ? await tx.productionDailyTarget.findMany({where:{assignmentId:{in:assignments.map(a=>a.id)}},orderBy:[{revision:"desc"},{id:"desc"}],select:targetSelect,take:3001}) : [];
    if(latest.length > 3000) fail("حجم نسخه‌ها بیش از سقف گزارش است.",422);
    const current = new Map<string,Target>();
    for(const t of latest) if(!current.has(t.assignmentId)) current.set(t.assignmentId,t);
    const rows = assignments.map(a=>{
      const t=current.get(a.id), matches=!!t&&sameAssignment(t,a);
      return {assignmentId:a.id,operatorName:a.operator.fullName,machineName:a.machine.name,operationName:a.routingStep?.operationName??"نامشخص",orderNumber:a.session.workOrder.orderNumber,outputUnit:a.routingStep?.outputUnit??null,startsAt:a.session.startsAt.toISOString(),endsAt:a.session.endsAt.toISOString(),revision:t?.revision??0,quantity:matches?t!.quantity.toString():null,plannedMinutes:matches?t!.plannedMinutes:null,stale:!!t&&!matches,canEdit:canManage&&eligible(a,actor,now)&&(!t||+t.startsAt>+now)};
    });
    return {canManage,rows,history:history.map(serialize)};
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
export async function setDailyTarget(actor: string, raw: unknown) {
  const input = parseTargetCommand(raw);
  // All authorization, current assignment, approved HR window, revision, insert and audit are one transaction.
  try {
    return await prisma.$transaction(async tx=>{
      await grants(tx,actor,true);
      const now=new Date();
      const a=await tx.productionMachineAssignment.findUnique({where:{id:input.assignmentId},select:assignmentSelect});
      if (!a) return fail("تخصیص اپراتور پیدا نشد.",404);
      if (a.operatorUserId===actor) return fail("تعیین هدف برای خود مجاز نیست.",403);
      if (!eligible(a,actor,now) || !a.routingStep || !a.routingStepId || !a.routingStep.outputUnit) return fail("فقط تخصیص معتبر و شروع‌نشده قابل هدف‌گذاری است.");
      const s=a.session, outputUnit=a.routingStep.outputUnit, quantity=targetQuantity(input.quantity,outputUnit);
      const holiday = await productionHolidaySchedule(tx,a.operatorUserId,s);
      const [previous, membership, qualification, overlaps, segments] = await Promise.all([
        tx.productionDailyTarget.findFirst({where:{assignmentId:a.id},orderBy:{revision:"desc"},select:targetSelect}),
        tx.employeeAssignment.findFirst({where:{userId:a.operatorUserId,status:"ACTIVE",startDate:{lte:s.startsAt},OR:[{endDate:null},{endDate:{gte:s.endsAt}}]},select:{id:true}}),
        tx.productionOperatorQualification.findUnique({where:{machineId_operatorUserId_routingStepId:{machineId:a.machineId,operatorUserId:a.operatorUserId,routingStepId:a.routingStepId}},select:{enabled:true}}),
        tx.productionMachineAssignment.findFirst({where:{id:{not:a.id},operatorUserId:a.operatorUserId,session:{startsAt:{lt:s.endsAt},endsAt:{gt:s.startsAt}}},select:{id:true}}),
        holiday ? Promise.resolve(exceptionalTargetSegments(holiday)) : tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:a.operatorUserId,status:"APPROVED"},workDate:s.workDate,workShiftId:s.workShiftId,startsAt:{lt:s.endsAt},endsAt:{gt:s.startsAt}},select:{id:true,scheduleId:true,requiredMinutes:true,startsAt:true,endsAt:true},take:101}),
      ]);
      if ((previous?.revision??0)!==input.expectedRevision || (previous&&+previous.startsAt<=+now)) return fail("نسخه هدف تغییر کرده یا شیفت قبلی شروع شده است؛ فهرست را تازه کنید.");
      if (!membership || !qualification?.enabled) return fail("عضویت یا صلاحیت فعلی اپراتور معتبر نیست.");
      if (overlaps) return fail("تخصیص هم‌زمان اپراتور دارد؛ هدف تک‌تخصیصی قابل ثبت نیست.");
      const basis=plannedTargetBasis(s,segments);
      if (+new Date()>=+s.startsAt || (previous&&+new Date()>=+previous.startsAt)) return fail("شیفت شروع شده؛ ثبت یا تغییر هدف مجاز نیست.");
      const created=await tx.productionDailyTarget.create({data:{assignmentId:a.id,revision:input.expectedRevision+1,operatorUserId:a.operatorUserId,machineId:a.machineId,routingStepId:a.routingStepId,sessionId:a.sessionId,workShiftId:s.workShiftId,workDate:s.workDate,startsAt:s.startsAt,endsAt:s.endsAt,outputUnit,quantity,plannedMinutes:basis.minutes,segments:basis.segments,note:input.note,createdByUserId:actor,operatorName:a.operator.fullName,machineName:a.machine.name,operationName:a.routingStep.operationName},select:targetSelect});
      await tx.auditLog.create({data:{actorUserId:actor,action:"PRODUCTION_DAILY_TARGET_RECORDED",entityType:"ProductionDailyTarget",entityId:created.id,details:{assignmentId:a.id,operatorUserId:a.operatorUserId,revision:created.revision,previousId:previous?.id??null,quantity,outputUnit,plannedMinutes:basis.minutes,exceptionalShiftId:holiday?.exceptionalShiftId??null,workDate:s.workDate.toISOString().slice(0,10),note:input.note}}});
      return serialize(created);
    },{isolationLevel:"Serializable",timeout:20000});
  } catch(e) {
    if(e&&typeof e==="object"&&"code" in e&&(e.code==="P2002"||e.code==="P2034")) return fail("ثبت هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.");
    throw e;
  }
}
