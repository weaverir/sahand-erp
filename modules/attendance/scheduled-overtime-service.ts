import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { checkPermission } from "@/modules/permissions/access-control";
import { previewMonthlyWorkFromDatabase } from "./monthly-work-db";
import { decideScheduledOvertime, type ScheduledOvertimeRow } from "./scheduled-overtime-policy";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";
import { evaluateHrAttendanceEditWindow } from "./attendance-hr-edit-window";

export class OvertimeError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}
export type OvertimeScope = { periodId: string; employeeUserId: string; workDate: string };
export type OvertimeActor = { userId: string; assignmentId: string | null };
export type OvertimeInput = OvertimeScope & { revision: number; evidenceKey: string; action: "APPROVE" | "REJECT"; approvedMinutes: number; reason: string; previousDecisionId?: string };
const id = /^[a-zA-Z0-9_-]{1,128}$/;
export function parseOvertimeScope(value: Record<string, unknown>): OvertimeScope {
  const { periodId, employeeUserId, workDate } = value;
  if (typeof periodId !== "string" || !id.test(periodId) || typeof employeeUserId !== "string" || !id.test(employeeUserId) ||
      typeof workDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) throw new OvertimeError("شناسه یا تاریخ نامعتبر است.", 400);
  const date = new Date(`${workDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== workDate) throw new OvertimeError("تاریخ نامعتبر است.", 400);
  return { periodId, employeeUserId, workDate };
}
export function parseOvertimeInput(value: unknown): OvertimeInput {
  if (!value || typeof value !== "object" || Array.isArray(value) || !["action,approvedMinutes,employeeUserId,evidenceKey,periodId,reason,revision,workDate", "action,approvedMinutes,employeeUserId,evidenceKey,periodId,previousDecisionId,reason,revision,workDate"].includes(Object.keys(value).sort().join(","))) throw new OvertimeError("درخواست نامعتبر است.", 400);
  const body = value as Record<string,unknown>;
  const { revision, evidenceKey, action, approvedMinutes, reason, previousDecisionId } = body;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1 || revision >= 2147483647 ||
      typeof evidenceKey !== "string" || !/^[a-f0-9]{64}$/.test(evidenceKey) || (action !== "APPROVE" && action !== "REJECT") ||
      typeof approvedMinutes !== "number" || !Number.isSafeInteger(approvedMinutes) || approvedMinutes < 0 || approvedMinutes > 35791 ||
      (previousDecisionId !== undefined && (typeof previousDecisionId !== "string" || !id.test(previousDecisionId))) ||
      typeof reason !== "string" || reason.trim().length < 5 || reason.length > 2000) throw new OvertimeError("مقادیر تصمیم نامعتبر است.", 400);
  return { ...parseOvertimeScope(body), revision, evidenceKey, action, approvedMinutes, reason: reason.trim(), ...(typeof previousDecisionId === "string" ? {previousDecisionId} : {}) };
}

// Recheck the actual role and explicit ALL grant inside the decision transaction.
// System administrators cannot use a technical bypass to decide overtime.
export async function requireReviewer(tx: Prisma.TransactionClient, actor: OvertimeActor, scope: Pick<OvertimeScope,"employeeUserId">, now: Date) {
  if (actor.userId === scope.employeeUserId) throw new OvertimeError("تأیید کارکرد شخصی مجاز نیست.",403);
  await requireHrReviewer(tx,actor,now);
}
export async function requireHrReviewer(tx: Prisma.TransactionClient, actor: OvertimeActor, now: Date) {
  if (!id.test(actor.userId)) throw new OvertimeError("مجوز کافی ندارید.",403);
  const key = "attendance.attendance.update";
  const grant = await checkPermission({userId:actor.userId,permission:key,...(actor.assignmentId ? {assignmentId:actor.assignmentId} : {})},tx);
  if (!grant.allowed || grant.isSystemAdmin || !grant.scopes.includes("ALL") || !await tx.permission.findUnique({where:{key},select:{id:true}})) throw new OvertimeError("مجوز کافی ندارید.",403);
  const active = {isActive:true,OR:[{expiresAt:null},{expiresAt:{gt:now}}],role:{isActive:true,key:"hr_manager"}};
  const user = await tx.user.findFirst({where:{id:actor.userId,isActive:true,accessLevel:"ERP",isSystem:false},select:{
    roles:{where:active,select:{id:true}},employeeAssignments:{where:{id:actor.assignmentId ?? "",status:"ACTIVE",startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}]},select:{roles:{where:active,select:{id:true}}}},
  }});
  if (!user || (!user.roles.length && !user.employeeAssignments.some(a=>a.roles.length))) throw new OvertimeError("فقط مدیر منابع انسانی مجاز است.",403);
}
async function readBasis(tx: Prisma.TransactionClient, scope: OvertimeScope, now: Date) {
  const workDate = new Date(`${scope.workDate}T00:00:00Z`);
  const period = await tx.attendanceMonthlyPeriod.findUnique({where:{id:scope.periodId},select:{id:true,status:true,revision:true,startsAt:true,endsAt:true}});
  const employee = await tx.employeeProfile.findUnique({where:{userId:scope.employeeUserId},select:{hireDate:true,terminationDate:true}});
  if (!period || !employee) throw new OvertimeError("دوره یا کارمند یافت نشد.",404);
  const bounds = getTehranWorkDateBounds(workDate);
  if (bounds.startsAt < period.startsAt || bounds.endsAt > period.endsAt || workDate < employee.hireDate || (employee.terminationDate && workDate > employee.terminationDate)) throw new OvertimeError("تاریخ خارج از دوره یا سابقه استخدام است.");
  const result = await previewMonthlyWorkFromDatabase(scope.periodId,scope.employeeUserId,tx,now);
  const row: ScheduledOvertimeRow | undefined = "scheduledOvertimePreview" in result
    ? result.scheduledOvertimePreview?.rows.find(r=>r.workDate===scope.workDate)
    : undefined;
  if (!row) throw new OvertimeError("شواهد معتبر اضافه‌کاری یافت نشد.");
  const decision = await tx.scheduledOvertimeDecision.findFirst({where:{employeeUserId:scope.employeeUserId,workDate},orderBy:{periodRevision:"desc"}});
  const matching = decision && (row.status === "PENDING" || row.status === "ZERO_CAPACITY") && decision.periodId === period.id && decision.evidenceKey === row.evidence.evidenceKey && decision.candidateMilliseconds === row.evidence.candidateMilliseconds && decision.compensatedMilliseconds === row.evidence.compensatedMilliseconds && decision.excludedMilliseconds === row.evidence.excludedMilliseconds;
  return {workDate,period,row,decision,decisionState:decision ? matching ? "RECORDED" as const : "STALE" as const : "UNDECIDED" as const};
}
function canReplaceDecision(basis: Awaited<ReturnType<typeof readBasis>>) {
  return (!basis.decision && basis.row.status === "PENDING") || (basis.decision !== null && basis.decisionState === "STALE" && basis.decision.periodId === basis.period.id &&
    (basis.row.status === "PENDING" || basis.row.status === "ZERO_CAPACITY") && basis.decision.evidenceKey !== basis.row.evidence.evidenceKey && basis.decision.periodRevision < basis.period.revision);
}
export async function readScheduledOvertime(actor: OvertimeActor, scope: OvertimeScope) {
  return prisma.$transaction(async tx=>{
    const now = new Date();
    await requireReviewer(tx,actor,scope,now);
    const basis = await readBasis(tx,scope,now);
    const canDecide = canReplaceDecision(basis) && (basis.row.status === "PENDING" || basis.row.status === "ZERO_CAPACITY") &&
      ["OPEN","REOPENED","PENDING_REVIEW"].includes(basis.period.status) &&
      evaluateHrAttendanceEditWindow({workDate:basis.workDate,now}).allowed;
    return {previewOnly:true,scope,canDecide,periodStatus:basis.period.status,revision:basis.period.revision,row:basis.row,decision:basis.decision,decisionState:basis.decisionState};
  },{isolationLevel:"RepeatableRead",timeout:30000});
}
export async function saveScheduledOvertime(actor: OvertimeActor, input: OvertimeInput) {
  return prisma.$transaction(async tx=>{
    const now = new Date();
    await requireReviewer(tx,actor,input,now);
    // Same lock order as verified attendance: employee, then period.
    const users = await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "User" WHERE id = ${input.employeeUserId} FOR UPDATE`;
    if (users.length !== 1) throw new OvertimeError("کارمند یافت نشد.",404);
    const periods = await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "AttendanceMonthlyPeriod" WHERE id = ${input.periodId} FOR UPDATE`;
    if (periods.length !== 1) throw new OvertimeError("دوره یافت نشد.",404);
    const basis = await readBasis(tx,input,now);
    if (basis.period.revision !== input.revision) throw new OvertimeError("نسخه دوره تغییر کرده است؛ تازه‌سازی کنید.");
    if (!["OPEN","REOPENED","PENDING_REVIEW"].includes(basis.period.status)) throw new OvertimeError("وضعیت دوره اجازه ثبت تصمیم نمی‌دهد.");
    if (!evaluateHrAttendanceEditWindow({workDate:basis.workDate,now}).allowed) throw new OvertimeError("مهلت بررسی کارکرد پایان یافته است.");
    if (!canReplaceDecision(basis) || (basis.decision?.id ?? undefined) !== input.previousDecisionId) throw new OvertimeError("تصمیم قبلی یا شواهد تغییر کرده است؛ تازه‌سازی کنید.");
    if (basis.row.status !== "PENDING" && basis.row.status !== "ZERO_CAPACITY") throw new OvertimeError("اضافه‌کاری آماده تعیین تکلیف نیست.");
    const e = basis.row.evidence;
    if (e.scope.periodId !== input.periodId || e.scope.employeeUserId !== input.employeeUserId || e.scope.workDate !== input.workDate ||
      [e.candidateMilliseconds,e.compensatedMilliseconds,e.excludedMilliseconds].some(n=>n>2147483647)) throw new OvertimeError("شواهد اضافه‌کاری نامعتبر است.");
    let decision;
    try { decision = decideScheduledOvertime({current:basis.row,expectedEvidenceKey:input.evidenceKey,periodStatus:basis.period.status,reviewerUserId:actor.userId,action:input.action,approvedMinutes:input.approvedMinutes,reason:input.reason,decidedAt:now,...(basis.row.status === "ZERO_CAPACITY" ? {retirePreviousDecisionId:input.previousDecisionId} : {})}); }
    catch { throw new OvertimeError("مقدار یا شواهد تصمیم معتبر نیست؛ تازه‌سازی کنید."); }
    const saved = await tx.scheduledOvertimeDecision.create({data:{previousDecisionId:input.previousDecisionId??null,periodId:input.periodId,employeeUserId:input.employeeUserId,workDate:basis.workDate,reviewerUserId:actor.userId,evidenceKey:decision.evidenceKey,schemaVersion:1,periodRevision:input.revision,status:decision.status,compensatedMilliseconds:e.compensatedMilliseconds,candidateMilliseconds:e.candidateMilliseconds,excludedMilliseconds:e.excludedMilliseconds,approvedMinutes:decision.approvedMinutes,rejectedMilliseconds:decision.rejectedMilliseconds,reason:decision.reason,decidedAt:now}});
    const updated = await tx.attendanceMonthlyPeriod.updateMany({where:{id:input.periodId,revision:input.revision,status:basis.period.status},data:{revision:{increment:1},calculatedAt:null,...(basis.period.status==="PENDING_REVIEW" ? {status:"REOPENED" as const} : {})}});
    if (updated.count !== 1) throw new OvertimeError("دوره هم‌زمان تغییر کرده است.");
    await tx.auditLog.create({data:{actorUserId:actor.userId,action:"SCHEDULED_OVERTIME_DECIDED",entityType:"ScheduledOvertimeDecision",entityId:saved.id,details:{...decision,previousDecisionId:input.previousDecisionId ?? null,periodRevision:input.revision,candidateMilliseconds:e.candidateMilliseconds,compensatedMilliseconds:e.compensatedMilliseconds,excludedMilliseconds:e.excludedMilliseconds}}});
    return {decision:saved,revision:input.revision+1,payrollIntegrated:false};
  },{isolationLevel:"Serializable",timeout:30000});
}
