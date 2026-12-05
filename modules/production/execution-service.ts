import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { activeCapacity, activeCapacityQuery, assignmentCapacityConflict } from "./aps-capacity-policy";
import { ApsError } from "./aps-policy";
import { checkApsCustody, type CustodyRequest } from "./aps-custody-policy";
import { productionHolidaySchedule } from "./production-holiday-schedule";
import { AssignmentPlanningError, requireManagedCustody } from "./assignment-planning-service";
import { requireQualityRelease } from "./quality-inspection-service";
import { ProductionQcError } from "./quality-inspection-policy";
import { canOfferStation, canPeerReview } from "./operator-transfer-policy";
import { exactTransfer, assertRoutingUnits } from "./routing-policy";
import type { Unit } from "./execution-policy";
import {
  identifier, parseMachine, parseSession, parseAssignment, parseDowntime, parseHandoff,
  parseQrAction, parseSubmit, parseSupervisorReview, productiveTime, plainObject,
} from "./execution-policy";

export class ExecutionError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "ExecutionError"; }
}
const TX = { isolationLevel: "Serializable" as const, timeout: 20000 };
function fail(message: string, statusCode = 409): never { throw new ExecutionError(message, statusCode); }
async function guardManaged(tx: Prisma.TransactionClient, assignmentId: string, routingStepId: string) {
  try { await requireManagedCustody(tx, assignmentId, routingStepId); }
  catch (error) { if (error instanceof AssignmentPlanningError) fail(error.message, error.statusCode); throw error; }
}
async function guardApsCustody(tx: Prisma.TransactionClient, request: CustodyRequest) {
  try {
    const rows = await tx.productionApsBaseline.findMany({ ...activeCapacityQuery, select: { ...activeCapacityQuery.select, id: true } });
    const decision = checkApsCustody(rows, request);
    if (decision.checkOpen && await tx.productionStationHandoff.findFirst({
      where: { status: "ACCEPTED", assignment: { OR: [{ machineId: request.machineId }, { operatorUserId: request.operatorId }] } },
      select: { id: true },
    })) fail("عملیات پذیرفته‌شده دیگری روی دستگاه یا اپراتور هنوز گزارش خروجی ندارد؛ ابتدا وضعیت اجرای واقعی را بررسی کنید.");
    return decision.approved;
  } catch (error) { if (error instanceof ApsError) fail(error.message, 409); throw error; }
}
async function guardQuality(tx: Prisma.TransactionClient, id: string, review: {goodQuantity:string;rejectedQuantity:string}, actor:string) {
  try { await requireQualityRelease(tx,id,review,actor); }
  catch(error) { if(error instanceof ProductionQcError) fail(error.message,error.statusCode); throw error; }
}
function code(error: unknown, key: string) { return !!error && typeof error === "object" && "code" in error && error.code === key; }
async function serializable<T>(action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  // Kept local to the transaction to prevent uncommitted custody or inventory writes.
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await prisma.$transaction(action, TX); }
    catch (error) {
      if (code(error, "P2002")) fail("این دستگاه، اپراتور، شیفت یا مرحله قبلاً ثبت شده است.");
      if (code(error, "P2034")) { if (attempt < 2) continue; fail("تداخل هم‌زمان در ثبت اطلاعات؛ دوباره تلاش کنید."); }
      throw error;
    }
  }
  throw new ExecutionError("ثبت تراکنش ممکن نشد.");
}
// Note: all DTO identifiers and dates come from trusted Prisma selectors; never serialize passwords or HR documents.
export async function getExecutionOverview() {
  const [machines, sessions, handoffs, workOrders, shifts, employees, kits] = await Promise.all([
    prisma.productionMachine.findMany({ orderBy: { code: "asc" }, take: 250 }),
    prisma.productionShiftSession.findMany({ take: 80, orderBy: [{ workDate: "desc" }, { createdAt: "desc" }], include: {
      workOrder: { select: { orderNumber: true, id: true } }, workShift: { select: { name: true, code: true } },
      supervisor: { select: { fullName: true } }, assignments: { include: {
        machine: { select: { code: true, name: true, workCenterCode: true } }, operator: { select: { fullName: true } },
        downtimes: { orderBy: { startsAt: "asc" } },
      } },
    } }),
    prisma.productionStationHandoff.findMany({ take: 120, orderBy: { createdAt: "desc" }, include: {
      kit: { select: { qrCode: true, sequence: true, workOrder: { select: { orderNumber: true } } } },
      routingStep: { select: { operationCode: true, operationName: true, sequence: true } },
      assignment: { include: { machine: { select: { name: true, code: true } }, operator: { select: { fullName: true } } } },
    } }),
    prisma.workOrder.findMany({ where: { status: { in: ["RELEASED", "IN_PROGRESS"] } }, select: {
      id: true, orderNumber: true, routingVersionId: true,
      routingVersion: { select: { steps: { orderBy: { sequence: "asc" }, select: { id: true, sequence: true, operationName: true, workCenterCode: true } } } },
    }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.workShift.findMany({ where: { isActive: true }, select: { id: true, name: true, code: true, version: true }, orderBy: { name: "asc" }, take: 200 }),
    prisma.user.findMany({ where: { isActive: true, accessLevel: "ERP", employeeAssignments: { some: { status: "ACTIVE" } } }, select: { id: true, fullName: true, username: true }, orderBy: { fullName: "asc" }, take: 300 }),
    prisma.materialIssueKit.findMany({ where: { status: "ACCEPTED" }, select: { id: true, sequence: true, qrCode: true, receiverUserId: true, workOrderId: true, workOrder: { select: { orderNumber: true } } }, orderBy: { createdAt: "desc" }, take: 160 }),
  ]);
  return {
    machines,
    sessions: sessions.map(s => ({ ...s, workDate: s.workDate.toISOString().slice(0,10), startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(),
      createdAt: s.createdAt.toISOString(), assignments: s.assignments.map(a => ({ ...a, createdAt: a.createdAt.toISOString(),
        productiveTime: productiveTime(s.startsAt, s.endsAt, a.downtimes),
        downtimes: a.downtimes.map(d => ({ ...d, startsAt: d.startsAt.toISOString(), endsAt: d.endsAt.toISOString(), createdAt: d.createdAt.toISOString(), decidedAt: d.decidedAt?.toISOString() ?? null })),
      })) })),
    handoffs: handoffs.map(h => ({ ...h, inputQuantity: h.inputQuantity.toString(), goodQuantity: h.goodQuantity?.toString() ?? null,
      rejectedQuantity: h.rejectedQuantity?.toString() ?? null, createdAt: h.createdAt.toISOString(),
      acceptedAt: h.acceptedAt?.toISOString() ?? null, submittedAt: h.submittedAt?.toISOString() ?? null, verifiedAt: h.verifiedAt?.toISOString() ?? null })),
    workOrders, shifts, employees, kits,
  };
}
export async function addMachine(raw: unknown, actor: string) {
  const input = parseMachine(raw);
  return serializable(async tx => {
    const machine = await tx.productionMachine.create({ data: input, select: { id: true, code: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCTION_MACHINE_CREATED", entityType: "ProductionMachine", entityId: machine.id, details: { code: machine.code } } });
    return machine;
  });
}
export async function setMachineStatus(id: string, raw: unknown, actor: string) {
  identifier(id);
  const obj = plainObject(raw, ["status"]);
  if (!["ACTIVE", "MAINTENANCE", "INACTIVE"].includes(String(obj.status))) fail("وضعیت دستگاه معتبر نیست.", 400);
  const status = obj.status as "ACTIVE" | "MAINTENANCE" | "INACTIVE";
  return serializable(async tx => {
    const current = await tx.productionMachine.findUnique({ where: { id }, select: { status: true } });
    if (!current) fail("دستگاه پیدا نشد.", 404);
    if (status !== "MAINTENANCE" && await tx.productionMaintenanceTicket.findFirst({ where: { machineId: id, status: { not: "CLOSED" } }, select: { id: true } })) fail("پرونده تعمیرات باز است؛ آزادسازی فقط پس از تأیید مستقل تعمیرات مجاز است.");
    const result = await tx.productionMachine.update({ where: { id }, data: { status }, select: { id: true, status: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCTION_MACHINE_STATUS_CHANGED", entityType: "ProductionMachine", entityId: id, details: { previous: current.status, status } } });
    return result;
  });
}
export async function addShiftSession(raw: unknown, actor: string) {
  const input = parseSession(raw);
  const receiverGrant = await checkPermission({ userId: input.supervisorUserId, permission: "production.work_order.view" });
  if (!receiverGrant.allowed) fail("مسئول شیفت مجوز تولید ندارد.");
  return serializable(async tx => {
    const [order, shift, supervisor] = await Promise.all([
      tx.workOrder.findUnique({ where: { id: input.workOrderId }, select: { status: true } }),
      tx.workShift.findUnique({ where: { id: input.workShiftId }, select: { isActive: true } }),
      tx.user.findUnique({ where: { id: input.supervisorUserId }, select: { isActive: true, accessLevel: true, employeeAssignments: { where: { status: "ACTIVE" }, take: 1, select: { id: true } } } }),
    ]);
    if (!order || !["RELEASED", "IN_PROGRESS"].includes(order.status)) fail("دستور تولید هنوز آزاد نشده است.");
    if (!shift?.isActive) fail("قالب شیفت فعال نیست.");
    if (!supervisor?.isActive || supervisor.accessLevel !== "ERP" || !supervisor.employeeAssignments.length) fail("مسئول شیفت پرونده سازمانی فعال ندارد.");
    const holiday=await productionHolidaySchedule(tx,input.supervisorUserId,input);
    const supervisorSchedule = holiday===null ? await tx.employeeShiftSchedule.findFirst({ where: {
      employeeUserId: input.supervisorUserId, status: "APPROVED", segments: { some: {
        workDate: input.workDate, workShiftId: input.workShiftId,
        startsAt: { lt: input.endsAt }, endsAt: { gt: input.startsAt },
      } },
    }, select: { id: true } }) : holiday.exceptionalShiftId;
    if (!supervisorSchedule) fail("مسئول شیفت برنامه هفتگی معتبر یا شیفت استثنایی الزامی مصوب پوشش‌دهنده جلسه ندارد.");
    const session = await tx.productionShiftSession.create({ data: { ...input, createdByUserId: actor }, select: { id: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCTION_SHIFT_SESSION_CREATED", entityType: "ProductionShiftSession", entityId: session.id, details: { workOrderId: input.workOrderId, supervisorUserId: input.supervisorUserId, workShiftId: input.workShiftId, workDate: input.workDate.toISOString(), exceptionalShiftId:holiday?.exceptionalShiftId??null } } });
    return session;
  });
}
export async function addOperatorAssignment(raw: unknown, actor: string) {
  const input = parseAssignment(raw);
  return serializable(async tx => {
    const [session, machine, operator] = await Promise.all([
      tx.productionShiftSession.findUnique({ where: { id: input.sessionId }, select: { id: true, workDate: true, workShiftId: true, startsAt: true, endsAt: true, workOrder: { select: { status: true } } } }),
      tx.productionMachine.findUnique({ where: { id: input.machineId }, select: { id: true, status: true, managedAssignments: true } }),
      tx.user.findUnique({ where: { id: input.operatorUserId }, select: { isActive: true, accessLevel: true, employeeAssignments: { where: { status: "ACTIVE" }, take: 1, select: { id: true } } } }),
    ]);
    if (!session || !["RELEASED", "IN_PROGRESS"].includes(session.workOrder.status)) fail("جلسه شیفت یا دستور ساخت معتبر نیست.");
    if (!machine || machine.status !== "ACTIVE") fail("دستگاه فعال نیست.");
    if (machine.managedAssignments) fail("برای این دستگاه از صفحه تخصیص هوشمند استفاده کنید.");
    if (!operator?.isActive || operator.accessLevel !== "ERP" || !operator.employeeAssignments.length) fail("اپراتور عضو فعال سازمان نیست.");
    const holiday=await productionHolidaySchedule(tx,input.operatorUserId,session);
    const approved = holiday===null ? await tx.employeeShiftSchedule.findFirst({ where: { employeeUserId: input.operatorUserId, status: "APPROVED", segments: { some: {
      workDate: session.workDate, workShiftId: session.workShiftId, startsAt: { lt: session.endsAt }, endsAt: { gt: session.startsAt },
    } } }, select: { id: true } }) : holiday.exceptionalShiftId;
    if (!approved) fail("اپراتور برنامه هفتگی معتبر یا شیفت استثنایی الزامی مصوب پوشش‌دهنده جلسه ندارد.");
    // A machine and an operator cannot be booked into two overlapping production sessions.
    const overlap = await tx.productionMachineAssignment.count({ where: {
      OR: [{ machineId: input.machineId }, { operatorUserId: input.operatorUserId }],
      session: { startsAt: { lt: session.endsAt }, endsAt: { gt: session.startsAt } },
    } });
    if (overlap) fail("این دستگاه یا اپراتور در شیفت تولید هم‌زمان دیگری تخصیص یافته است.");
    try {
      const capacity=activeCapacity(await tx.productionApsBaseline.findMany(activeCapacityQuery));
      if(assignmentCapacityConflict(capacity,{machineId:input.machineId,operatorId:input.operatorUserId,start:session.startsAt,end:session.endsAt}))fail("ظرفیت در نسخه مصوب APS ثبت شده است؛ ابتدا برنامه مصوب را تعیین تکلیف کنید.");
    } catch(e) { if(e instanceof ApsError)fail(e.message);throw e; }
    const assignment = await tx.productionMachineAssignment.create({ data: { ...input, assignedByUserId: actor }, select: { id: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCTION_MACHINE_ASSIGNED", entityType: "ProductionMachineAssignment", entityId: assignment.id, details: {...input,exceptionalShiftId:holiday?.exceptionalShiftId??null} } });
    return assignment;
  });
}
export async function reportMachineDowntime(raw: unknown, actor: string) {
  const input = parseDowntime(raw);
  return serializable(async tx => {
    const assignment = await tx.productionMachineAssignment.findUnique({ where: { id: input.assignmentId }, select: {
      operatorUserId: true, session: { select: { supervisorUserId: true, startsAt: true, endsAt: true } },
    } });
    if (!assignment) fail("تخصیص دستگاه پیدا نشد.", 404);
    if (actor !== assignment.operatorUserId && actor !== assignment.session.supervisorUserId) fail("فقط اپراتور یا مسئول این شیفت می‌تواند توقف ثبت کند.", 403);
    if (input.startsAt < assignment.session.startsAt || input.endsAt > assignment.session.endsAt) fail("زمان توقف خارج از بازه شیفت است.");
    const conflicting = await tx.productionMachineDowntime.count({ where: {
      assignmentId: input.assignmentId, status: { in: ["REPORTED", "CONFIRMED"] },
      startsAt: { lt: input.endsAt }, endsAt: { gt: input.startsAt },
    } });
    if (conflicting) fail("برای این دستگاه توقف هم‌پوشان قبلاً ثبت شده است.");
    const result = await tx.productionMachineDowntime.create({ data: { ...input, reportedByUserId: actor }, select: { id: true, status: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "MACHINE_DOWNTIME_REPORTED", entityType: "ProductionMachineDowntime", entityId: result.id, details: { reason: input.reason, assignmentId: input.assignmentId } } });
    return result;
  });
}
export async function decideMachineDowntime(id: string, raw: unknown, actor: string) {
  identifier(id);
  const obj = plainObject(raw, ["decision"]);
  if (obj.decision !== "CONFIRMED" && obj.decision !== "REJECTED") fail("تصمیم توقف معتبر نیست.", 400);
  return serializable(async tx => {
    const current = await tx.productionMachineDowntime.findUnique({ where: { id }, select: { status: true, reportedByUserId: true } });
    if (!current) fail("گزارش توقف پیدا نشد.", 404);
    if (current.status !== "REPORTED") fail("توقف قبلاً تعیین تکلیف شده است.");
    if (current.reportedByUserId === actor) fail("گزارش‌دهنده نمی‌تواند توقف خود را تأیید کند.");
    const decision = obj.decision as "CONFIRMED" | "REJECTED";
    const changed = await tx.productionMachineDowntime.updateMany({ where: { id, status: "REPORTED" }, data: { status: decision, decidedByUserId: actor, decidedAt: new Date() } });
    if (changed.count !== 1) fail("توقف هم‌زمان تعیین تکلیف شد.");
    await tx.auditLog.create({ data: { actorUserId: actor, action: "MACHINE_DOWNTIME_DECIDED", entityType: "ProductionMachineDowntime", entityId: id, details: { decision } } });
    return { id, status: decision };
  });
}
export async function offerStationHandoff(raw: unknown, actor: string) {
  const { qrCode, ...input } = parseHandoff(raw);
  return serializable(async tx => {
    const [kit, step, assignment] = await Promise.all([
      tx.materialIssueKit.findUnique({ where: { id: input.kitId }, select: { status: true, qrCode: true, workOrderId: true, receiverUserId: true, sequence: true, targetFinishedPieces: true, workOrder: { select: { status: true, routingVersionId: true } } } }),
      tx.routingStep.findUnique({ where: { id: input.routingStepId }, select: { id: true, sequence: true, workCenterCode: true, routingVersionId: true, inputUnit: true, outputUnit: true, incomingMultiplier: true, independentQcRequired:true, qualityPlan:{select:{required:true}} } }),
      tx.productionMachineAssignment.findUnique({ where: { id: input.assignmentId }, select: { machineId: true, sessionId: true, operatorUserId: true, operator: { select: { isActive: true, accessLevel: true } }, machine: { select: { workCenterCode: true, status: true } }, session: { select: { workOrderId: true, supervisorUserId: true, startsAt: true, endsAt: true } } } }),
    ]);
    if (!kit || kit.status !== "ACCEPTED" || !["RELEASED", "IN_PROGRESS"].includes(kit.workOrder.status)) fail("فقط کیت پذیرفته‌شده با دستور فعال به ایستگاه تحویل می‌شود.");
    if (!step || step.routingVersionId !== kit.workOrder.routingVersionId) fail("مرحله با مسیر تولید این سفارش سازگار نیست.");
    if (step.independentQcRequired && !step.qualityPlan?.required) fail("طرح کنترل کیفیت اجباری این مرحله تعریف نشده است.");
    if (!assignment || assignment.session.workOrderId !== kit.workOrderId) fail("تخصیص دستگاه با دستور تولید مطابقت ندارد.", 403);
    if (step.workCenterCode && step.workCenterCode !== assignment.machine.workCenterCode) fail("دستگاه در مرکز کاری این مرحله نیست.");
    if (assignment.machine.status !== "ACTIVE") fail("دستگاه فعال نیست.");
    const steps = await tx.routingStep.findMany({ where: { routingVersionId: kit.workOrder.routingVersionId }, orderBy: { sequence: "asc" }, select: { id: true, sequence: true, outputUnit: true } });
    const previousStepIndex = steps.findIndex(s => s.id === step.id);
    if (previousStepIndex < 0) fail("مرحله تولید در مسیر تأییدشده وجود ندارد.");
    try { assertRoutingUnits({ inputUnit: step.inputUnit, outputUnit: step.outputUnit }, input); }
    catch (error) { fail(error instanceof Error ? error.message : "واحد عملیات نامعتبر است.", 400); }
    if (previousStepIndex === 0 && step.inputUnit === "PIECE" && input.inputQuantity !== String(kit.targetFinishedPieces)) {
      fail("ورودی اولین مرحله با واحد عدد باید با تعداد هدف همان پک برابر باشد.", 400);
    }
    const previous = await tx.productionStationHandoff.findMany({ where: { kitId: input.kitId }, orderBy: { sequence: "asc" }, select: { id: true, sequence: true, routingStepId: true, status: true, outputUnit: true, goodQuantity: true, acceptedByUserId: true, assignment: { select: { operatorUserId: true } } } });
    if (previous.length !== previousStepIndex || previous.some((p, i) => p.sequence !== steps[i].sequence || p.routingStepId !== steps[i].id || p.status !== "VERIFIED")) fail("مرحله قبلی هنوز تأیید نشده یا ترتیب مسیر ناقص است.");
    const source = previous[previous.length - 1];
    if (!canOfferStation({ actor, kitReceiver: kit.receiverUserId, destinationSupervisor: assignment.session.supervisorUserId,
      destinationOperator: assignment.operatorUserId, previous: source ? { acceptedByUserId: source.acceptedByUserId, operatorUserId: source.assignment.operatorUserId } : null })) {
      fail("تحویل اول با مسئول دریافت انبار و انتقال‌های بعدی فقط با اپراتور تحویل‌گیرنده قبلی است.", 403);
    }
    const now = new Date();
    if (!assignment.operator.isActive || assignment.operator.accessLevel !== "ERP" || assignment.session.endsAt <= now || (previousStepIndex > 0 && assignment.session.startsAt > now)) fail("اپراتور مقصد باید در جلسه شیفت فعال تخصیص یافته باشد.", 403);
    if (previousStepIndex > 0 && qrCode !== kit.qrCode) fail("برای ارسال پک باید QR اصلی همان پک را اسکن کنید.", 403);
    if (previousStepIndex === 0 && qrCode !== null && qrCode !== kit.qrCode) fail("QR متعلق به این پک نیست.", 403);
    if (previousStepIndex > 0) {
      // Custody cannot progress to the next station before each upstream material
      // balance is independently verified. Existing historical handoffs can be
      // backfilled by their original operator, without modifying stock movements.
      const reports = await tx.productionMaterialReport.findMany({
        where: { handoffId: { in: previous.map(p => p.id) } },
        orderBy: { revision: "desc" }, select: { handoffId: true, status: true },
      });
      const latest = new Map<string, string>();
      for (const report of reports) if (!latest.has(report.handoffId)) latest.set(report.handoffId, report.status);
      const signedIds = new Set(Array.from(latest).filter(([, status]) => status === "VERIFIED").map(([handoffId]) => handoffId));
      if (previous.some(p => !signedIds.has(p.id))) fail("گزارش مصرف و مانده مراحل قبلی باید پیش از تحویل QR به ایستگاه بعد تأیید شود.");
      const last = previous[previous.length - 1];
      if (!last.goodQuantity) fail("خروجی سالم مرحله قبلی تأیید نشده است.");
      const preceding = steps[previousStepIndex - 1];
      if (preceding.outputUnit !== null && preceding.outputUnit !== last.outputUnit) fail("خروجی مرحله قبلی با واحد مسیر مصوب مغایرت دارد.");
      let expected: string;
      try {
        expected = step.inputUnit !== null
          ? exactTransfer(last.goodQuantity.toString(), last.outputUnit as Unit, step.inputUnit, step.incomingMultiplier?.toString() ?? null)
          : (last.outputUnit === input.inputUnit ? last.goodQuantity.toString() : "");
      } catch (error) { fail(error instanceof Error ? error.message : "تبدیل واحد معتبر نیست.", 400); }
      if (!expected || input.inputQuantity !== expected || (step.inputUnit === null && last.outputUnit !== input.inputUnit)) {
        fail("مقدار و واحد تحویل باید مطابق خروجی تأییدشده و ضریب تعریف‌شده در مسیر محصول باشد.", 400);
      }
    }
    await guardManaged(tx, input.assignmentId, step.id);
    const approved = await guardApsCustody(tx, {orderId:kit.workOrderId,kitId:input.kitId,stepId:step.id,assignmentId:input.assignmentId,machineId:assignment.machineId,operatorId:assignment.operatorUserId,sessionId:assignment.sessionId,sessionStart:assignment.session.startsAt,sessionEnd:assignment.session.endsAt,kitSequence:kit.sequence,target:kit.targetFinishedPieces,now:new Date(),action:"OFFER"});
    const handoff = await tx.productionStationHandoff.create({ data: {
      ...input, inputQuantity: input.inputQuantity, sequence: step.sequence, qrCode: `STN-${randomUUID()}`, offeredByUserId: actor,
    }, select: { id: true, qrCode: true, status: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "STATION_HANDOFF_OFFERED", entityType: "ProductionStationHandoff", entityId: handoff.id, details: { kitId: input.kitId, stepId: step.id, assignmentId: input.assignmentId, recipientUserId: assignment.operatorUserId, previousHandoffId: source?.id ?? null, inputQuantity: input.inputQuantity, inputUnit: input.inputUnit, ...(approved ? { apsBaseline: approved } : {}) } } });
    return handoff;
  });
}
export async function acceptStationHandoff(id: string, raw: unknown, actor: string) {
  identifier(id);
  const qrCode = parseQrAction(raw);
  return serializable(async tx => {
    const handoff = await tx.productionStationHandoff.findUnique({ where: { id }, select: { status: true, qrCode: true, offeredByUserId: true, assignmentId: true, routingStepId: true, kitId: true, kit: { select: { qrCode: true, status: true, workOrderId: true, sequence: true, targetFinishedPieces: true, workOrder: { select: { status: true } } } }, assignment: { select: { machineId: true, sessionId: true, operatorUserId: true, operator: { select: { isActive: true, accessLevel: true } }, machine: { select: { status: true } }, session: { select: { workOrderId: true, startsAt: true, endsAt: true } } } } } });
    if (!handoff || (handoff.qrCode !== qrCode && handoff.kit.qrCode !== qrCode) || handoff.assignment.operatorUserId !== actor) fail("این QR برای شما و این دستگاه صادر نشده است.", 403);
    if (handoff.kit.status !== "ACCEPTED" || !["RELEASED", "IN_PROGRESS"].includes(handoff.kit.workOrder.status) || handoff.assignment.session.workOrderId !== handoff.kit.workOrderId || handoff.assignment.machine.status !== "ACTIVE") fail("پک، دستور تولید یا دستگاه مقصد فعال نیست.");
    if (handoff.status !== "OFFERED") fail("این مرحله قبلاً تحویل گرفته شده است.");
    if (handoff.offeredByUserId === actor) fail("تحویل‌دهنده و تحویل‌گیرنده باید متفاوت باشند.");
    await guardManaged(tx, handoff.assignmentId, handoff.routingStepId);
    const acceptedAt = new Date();
    if (!handoff.assignment.operator.isActive || handoff.assignment.operator.accessLevel !== "ERP" || handoff.assignment.session.startsAt > acceptedAt || handoff.assignment.session.endsAt <= acceptedAt) fail("تحویل فقط به اپراتور فعال در جلسه شیفت جاری مجاز است.", 403);
    const approved = await guardApsCustody(tx, {orderId:handoff.kit.workOrderId,kitId:handoff.kitId,stepId:handoff.routingStepId,assignmentId:handoff.assignmentId,machineId:handoff.assignment.machineId,operatorId:handoff.assignment.operatorUserId,sessionId:handoff.assignment.sessionId,sessionStart:handoff.assignment.session.startsAt,sessionEnd:handoff.assignment.session.endsAt,kitSequence:handoff.kit.sequence,target:handoff.kit.targetFinishedPieces,now:acceptedAt,action:"ACCEPT"});
    const changed = await tx.productionStationHandoff.updateMany({ where: { id, status: "OFFERED" }, data: { status: "ACCEPTED", acceptedByUserId: actor, acceptedAt } });
    if (changed.count !== 1) fail("این مرحله هم‌زمان تحویل گرفته شد.");
    await tx.auditLog.create({ data: { actorUserId: actor, action: "STATION_HANDOFF_ACCEPTED", entityType: "ProductionStationHandoff", entityId: id, details: { qrVerified: true, ...(approved ? { apsBaseline: approved } : {}) } } });
    return { id, status: "ACCEPTED" as const };
  });
}
export async function submitStationHandoff(id: string, raw: unknown, actor: string) {
  identifier(id);
  return serializable(async tx => {
    const handoff = await tx.productionStationHandoff.findUnique({ where: { id }, select: { qrCode: true, status: true, inputUnit: true, outputUnit: true, inputQuantity: true, acceptedByUserId: true, kit: { select: { qrCode: true } } } });
    if (!handoff || handoff.status !== "ACCEPTED" || handoff.acceptedByUserId !== actor) fail("فقط اپراتور دریافت‌کننده می‌تواند کار این ایستگاه را تکمیل کند.", 403);
    const input = parseSubmit(raw, handoff.outputUnit, handoff.inputUnit, handoff.inputQuantity.toString());
    if (input.qrCode !== handoff.qrCode && input.qrCode !== handoff.kit.qrCode) fail("QR ارسال‌شده متعلق به این پک نیست.", 403);
    const updated = await tx.productionStationHandoff.updateMany({ where: { id, status: "ACCEPTED", acceptedByUserId: actor }, data: { status: "SUBMITTED", submittedByUserId: actor, submittedAt: new Date(), goodQuantity: input.goodQuantity, rejectedQuantity: input.rejectedQuantity, notes: input.notes } });
    if (updated.count !== 1) fail("مرحله هم‌زمان تکمیل شده است.");
    await tx.auditLog.create({ data: { actorUserId: actor, action: "STATION_HANDOFF_SUBMITTED", entityType: "ProductionStationHandoff", entityId: id, details: { goodQuantity: input.goodQuantity, rejectedQuantity: input.rejectedQuantity, unit: handoff.outputUnit } } });
    return { id, status: "SUBMITTED" as const };
  });
}
export async function verifyStationHandoff(id: string, raw: unknown, actor: string) {
  identifier(id);
  return serializable(async tx => {
    const handoff = await tx.productionStationHandoff.findUnique({ where: { id }, select: { status: true, offeredByUserId: true, submittedByUserId: true, goodQuantity: true, rejectedQuantity: true, inputQuantity: true, inputUnit: true, outputUnit: true, assignment: { select: { session: { select: { supervisorUserId: true } } } } } });
    if (!handoff || handoff.status !== "SUBMITTED" || handoff.assignment.session.supervisorUserId !== actor) fail("فقط مسئول شیفت این مرحله می‌تواند دریافت و صحت خروجی را تأیید کند.", 403);
    if (!handoff.goodQuantity || handoff.goodQuantity.lte(0)) fail("مقدار خروجی سالم ثبت نشده است.");
    if (handoff.submittedByUserId === actor) fail("اپراتور نمی‌تواند خروجی خودش را تأیید کند.");
    const review = parseSupervisorReview(raw, handoff.outputUnit, handoff.inputUnit, handoff.inputQuantity.toString(), handoff.goodQuantity.toString(), (handoff.rejectedQuantity ?? 0).toString());
    await guardQuality(tx,id,review,actor);
    const updated = await tx.productionStationHandoff.updateMany({ where: { id, status: "SUBMITTED" }, data: { status: "VERIFIED", verifiedByUserId: actor, verifiedAt: new Date(), goodQuantity: review.goodQuantity, rejectedQuantity: review.rejectedQuantity } });
    if (updated.count !== 1) fail("تأیید تکراری یا هم‌زمان مسدود شد.");
    await tx.auditLog.create({ data: { actorUserId: actor, action: "STATION_HANDOFF_VERIFIED", entityType: "ProductionStationHandoff", entityId: id, details: { notes: review.notes, corrected: review.corrected, before: { goodQuantity: handoff.goodQuantity.toString(), rejectedQuantity: handoff.rejectedQuantity?.toString() ?? "0" }, after: { goodQuantity: review.goodQuantity, rejectedQuantity: review.rejectedQuantity } } } });
    return { id, status: "VERIFIED" as const };
  });
}

/** Receiving station verifies the physical output before sender offers custody.
 * Does not accept custody or bypass the independently signed material report. */
export async function peerVerifyStationHandoff(id: string, raw: unknown, actor: string) {
  identifier(id);
  const body = plainObject(raw, ["qrCode", "assignmentId", "goodQuantity", "rejectedQuantity"]);
  const qrCode = parseQrAction({ qrCode: body.qrCode });
  const assignmentId = identifier(body.assignmentId);
  return serializable(async tx => {
    const handoff = await tx.productionStationHandoff.findUnique({ where: { id }, select: {
      status: true, kitId: true, sequence: true, acceptedByUserId: true, submittedByUserId: true,
      goodQuantity: true, rejectedQuantity: true, inputQuantity: true, inputUnit: true, outputUnit: true,
      routingStep: { select: { operatorReview: true, requiresQC: true, routingVersionId: true } },
      kit: { select: { qrCode: true, status: true, workOrderId: true, workOrder: { select: { status: true, routingVersionId: true } } } },
    } });
    if (!handoff || handoff.status !== "SUBMITTED" || !handoff.submittedByUserId || handoff.submittedByUserId !== handoff.acceptedByUserId || handoff.kit.status !== "ACCEPTED" || handoff.kit.qrCode !== qrCode ||
      !["RELEASED", "IN_PROGRESS"].includes(handoff.kit.workOrder.status) || handoff.routingStep.routingVersionId !== handoff.kit.workOrder.routingVersionId) fail("مرحله قابل تأیید نیست.", 403);
    const [next, assignment, latest] = await Promise.all([
      tx.routingStep.findFirst({ where: { routingVersionId: handoff.kit.workOrder.routingVersionId, sequence: { gt: handoff.sequence } }, orderBy: { sequence: "asc" }, select: { id: true, workCenterCode: true } }),
      tx.productionMachineAssignment.findUnique({ where: { id: assignmentId }, select: { operatorUserId: true, machine: { select: { status: true, workCenterCode: true } }, session: { select: { workOrderId: true, startsAt: true, endsAt: true } } } }),
      tx.productionStationHandoff.findFirst({ where: { kitId: handoff.kitId }, orderBy: { sequence: "desc" }, select: { id: true } }),
    ]);
    const now = new Date();
    if (!next || !assignment || assignment.session.startsAt > now || assignment.session.endsAt <= now || latest?.id !== id || assignment.session.workOrderId !== handoff.kit.workOrderId || assignment.machine.status !== "ACTIVE" ||
      (next.workCenterCode && assignment.machine.workCenterCode !== next.workCenterCode) || actor === handoff.acceptedByUserId ||
      !canPeerReview({ ...handoff.routingStep, hasNext: true, actor, sourceOperator: handoff.submittedByUserId, destinationOperator: assignment.operatorUserId })) fail("فقط اپراتور مستقل و تخصیص‌یافته ایستگاه بعدی مجاز است.", 403);
    if (!handoff.goodQuantity || handoff.goodQuantity.lte(0) || typeof body.goodQuantity !== "string" || typeof body.rejectedQuantity !== "string") fail("شمارش فیزیکی خروجی لازم است.", 400);
    await guardManaged(tx, assignmentId, next.id);
    const review = parseSupervisorReview({ goodQuantity: body.goodQuantity, rejectedQuantity: body.rejectedQuantity, notes: "شمارش اپراتور مقصد" }, handoff.outputUnit, handoff.inputUnit, handoff.inputQuantity.toString(), handoff.goodQuantity.toString(), (handoff.rejectedQuantity ?? 0).toString());
    if (review.corrected) fail("مقدار شمارش با گزارش مبدأ مغایرت دارد؛ مسئول شیفت باید بررسی و اصلاح کند.");
    await guardQuality(tx,id,review,actor);
    const updated = await tx.productionStationHandoff.updateMany({ where: { id, status: "SUBMITTED" }, data: { status: "VERIFIED", verifiedByUserId: actor, verifiedAt: new Date() } });
    if (updated.count !== 1) fail("مرحله هم‌زمان تأیید شده است.");
    await tx.auditLog.create({ data: { actorUserId: actor, action: "STATION_HANDOFF_PEER_VERIFIED", entityType: "ProductionStationHandoff", entityId: id,
      details: { assignmentId, goodQuantity: review.goodQuantity, rejectedQuantity: review.rejectedQuantity, qrVerified: true } } });
    return { id, status: "VERIFIED" as const };
  });
}
