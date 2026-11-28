import "server-only";
import { checkPermission } from "@/modules/permissions/access-control";
import { referralActions, referralClassifier, referralPermission, type ReferralDestination } from "./referral-scope";
import { prisma } from "@/libs/prisma";
import { Prisma, EmployeeAssignmentStatus } from "@/generated/prisma/client";
import { assertNoOpenReferrals, assertParallelTargets, assertParallelVersion, parseParallelCommand, referralDeadlineState } from "./parallel-policy";
import { assertUrgentLetterQuota, getReportingChain, persianMonthKey, validateLetterDecision, validateReferralAction, type LetterDecision } from "./policy";

/** Retry serializable transactions when concurrent requests collide (Prisma P2034). */
async function withSerializationRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await work();
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== "P2034" || attempt === 2) throw error;
    }
  }
  throw new Error("Unreachable serialization retry state");
}

export class CorrespondenceError extends Error {
  constructor(message: string, public statusCode = 400) { super(message); }
}

const active = (now: Date) => ({
  status: EmployeeAssignmentStatus.ACTIVE,
  startDate: { lte: now },
  OR: [{ endDate: null }, { endDate: { gte: now } }],
  user: { isActive: true, accessLevel: "ERP" as const },
});

async function chain(tx: Prisma.TransactionClient, assignmentId: string, now: Date) {
  const assignments = await tx.employeeAssignment.findMany({
    where: active(now),
    select: { id: true, userId: true, managerAssignmentId: true },
  });
  const mapped = assignments.map(a => ({ ...a, active: true }));
  return getReportingChain(assignmentId, mapped);
}

/** The same exact assignment and policy gates both target lookup and mutations. */
async function referralDirectory(tx: Prisma.TransactionClient, userId: string, actorId: string, senderUserId: string, now: Date) {
  const rows = await tx.employeeAssignment.findMany({
    where: active(now),
    select: { id: true, userId: true, managerAssignmentId: true, organizationUnitId: true, responsibilityTitle: true, organizationUnit: { select: { name: true } }, user: { select: { fullName: true } } },
    orderBy: [{ organizationUnit: { name: "asc" } }, { id: "asc" }],
  });
  const classify = referralClassifier(actorId, senderUserId, rows.map(row => ({ ...row, active: true })));
  const allowed = new Set<ReferralDestination>(["DIRECT_MANAGER"]);
  for (const action of referralActions) {
    const grant = await checkPermission({ userId, assignmentId: actorId, permission: referralPermission(action) }, tx);
    // Unsupported scopes never broaden the destination set.
    if (grant.allowed && !grant.isSystemAdmin && grant.activeAssignmentId === actorId && grant.scopes.includes("ALL")) allowed.add(action);
  }
  return rows.filter(row => { const direction = classify(row.id); return direction !== null && allowed.has(direction); });
}

export async function createLetter(userId: string, input: { assignmentId: string; subject: string; body: string; priority: "NORMAL" | "URGENT" }) {
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!subject || subject.length > 200 || !body || body.length > 20000) throw new CorrespondenceError("عنوان یا متن نامه نامعتبر است.");
  if (input.priority !== "NORMAL" && input.priority !== "URGENT") throw new CorrespondenceError("اولویت نامعتبر است.");
  const now = new Date();
  const month = persianMonthKey(now);
  return withSerializationRetry(() => prisma.$transaction(async tx => {
    const sender = await tx.employeeAssignment.findFirst({ where: { id: input.assignmentId, userId, ...active(now) } });
    if (!sender) throw new CorrespondenceError("مسئولیت فعال فرستنده پیدا نشد.", 403);
    const hierarchy = await chain(tx, sender.id, now);
    if (!hierarchy.length) throw new CorrespondenceError("برای این مسئولیت مدیر مستقیم تعریف نشده است.");
    if (input.priority === "URGENT") {
      await tx.correspondenceMonthlyQuota.upsert({
        where: { userId_persianMonth: { userId, persianMonth: month } },
        create: { userId, persianMonth: month, urgentUsed: 0 }, update: {},
      });
      const changed = await tx.correspondenceMonthlyQuota.updateMany({
        where: { userId, persianMonth: month, urgentUsed: { lt: 2 } },
        data: { urgentUsed: { increment: 1 } },
      });
      if (changed.count !== 1) {
        assertUrgentLetterQuota({ priority: "URGENT", urgentSentInPersianMonth: 2 });
      }
    }
    return tx.correspondenceLetter.create({
      data: { senderUserId: userId, senderAssignmentId: sender.id, subject, body, priority: input.priority, persianMonth: month,
        currentReviewerAssignmentId: hierarchy[0].id,
        actions: { create: { actorUserId: userId, actorAssignmentId: sender.id, action: "SENT", toAssignmentId: hierarchy[0].id } },
      }, include: { actions: true },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export async function decideLetter(userId: string, letterId: string, input: { assignmentId: string; decision: LetterDecision; note?: string; targetAssignmentId?: string; expectedVersion?: number }) {
  if (!input.assignmentId || !["APPROVE_AND_FORWARD", "REJECT", "CLOSE_AT_TOP", "REFER", "REPLY_AND_CLOSE"].includes(input.decision)) throw new CorrespondenceError("درخواست نامعتبر است.");
  const note = (input.note ?? "").trim();
  if (note.length > 5000) throw new CorrespondenceError("توضیح بیش از حد طولانی است.");
  const now = new Date();
  return withSerializationRetry(() => prisma.$transaction(async tx => {
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId } });
    if (!letter) throw new CorrespondenceError("نامه پیدا نشد.", 404);
    if (letter.status !== "PENDING" || letter.currentReviewerAssignmentId !== input.assignmentId) throw new CorrespondenceError("نامه در کارتابل شما نیست.", 403);
    const reviewer = await tx.employeeAssignment.findFirst({ where: { id: input.assignmentId, userId, ...active(now) } });
    if (!reviewer) throw new CorrespondenceError("مسئولیت بررسی‌کننده معتبر نیست.", 403);
    assertNoOpenReferrals(await tx.correspondenceReferral.count({ where: { letterId, status: "PENDING" } }));
    const target = input.decision === "REFER" && input.targetAssignmentId
      ? await tx.employeeAssignment.findFirst({ where: { id: input.targetAssignmentId, ...active(now) }, select: { id: true, userId: true } }) : null;
    validateReferralAction({ decision: input.decision, note, expectedVersion: input.expectedVersion,
      actualVersion: letter.version, actorUserId: userId, senderUserId: letter.senderUserId, targetUserId: target?.userId });
    if (input.decision === "REFER" && target) {
      const permitted = await referralDirectory(tx, userId, reviewer.id, letter.senderUserId, now);
      if (!permitted.some(row => row.id === target.id)) throw new CorrespondenceError("مجوز ارجاع به این مسئولیت را ندارید.", 403);
    }
    const hierarchy = input.decision === "APPROVE_AND_FORWARD" || input.decision === "CLOSE_AT_TOP" ? await chain(tx, reviewer.id, now) : [];
    if (input.decision === "APPROVE_AND_FORWARD" && hierarchy[0]?.userId === letter.senderUserId) throw new CorrespondenceError("ارجاع به فرستنده در مسیر تأیید مجاز نیست.", 403);
    const next = input.decision === "REFER" ? target?.id ?? null : hierarchy[0]?.id ?? null;
    validateLetterDecision({ actorAssignmentId: reviewer.id, currentReviewerAssignmentId: letter.currentReviewerAssignmentId, decision: input.decision, nextManagerAssignmentId: next });
    const status = input.decision === "REJECT" ? "REJECTED" : (input.decision === "CLOSE_AT_TOP" || input.decision === "REPLY_AND_CLOSE") ? "CLOSED" : "PENDING";
    const updated = await tx.correspondenceLetter.updateMany({
      where: { id: letterId, status: "PENDING", currentReviewerAssignmentId: reviewer.id, version: letter.version },
      data: { status, currentReviewerAssignmentId: status === "PENDING" ? next : null, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است؛ دوباره تلاش کنید.", 409);
    await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: reviewer.id,
      action: input.decision === "REFER" ? "REFERRED" : input.decision === "REPLY_AND_CLOSE" ? "REPLIED" : input.decision === "REJECT" ? "REJECTED" : input.decision === "CLOSE_AT_TOP" ? "CLOSED" : "FORWARDED",
      fromAssignmentId: reviewer.id, toAssignmentId: status === "PENDING" ? next : input.decision === "REPLY_AND_CLOSE" ? letter.senderAssignmentId : null, note: note || null } });
    return tx.correspondenceLetter.findUnique({ where: { id: letterId }, include: { actions: { orderBy: { createdAt: "asc" } } } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export async function listLetters(userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true, accessLevel: "ERP" }, select: { id: true } });
  if (!user) throw new CorrespondenceError("حساب کاربری فعال نیست.", 403);
  const assignments = await prisma.employeeAssignment.findMany({
    where: { userId }, select: { id: true },
  });
  const ids = assignments.map(a => a.id);
  const letters = await prisma.correspondenceLetter.findMany({
    where: { OR: [
      { senderUserId: userId },
      { referrals: { some: { targetUserId: userId } } },
      { currentReviewerAssignmentId: { in: ids } },
      { actions: { some: { OR: [
        { actorAssignmentId: { in: ids } },
        { toAssignmentId: { in: ids } },
      ] } } },
    ] },
    orderBy: { createdAt: "desc" }, take: 100,
    select: { id: true, subject: true, priority: true, status: true, senderUserId: true,
      senderAssignmentId: true, currentReviewerAssignmentId: true, createdAt: true, updatedAt: true, version: true,
      referrals: { select: { id: true, targetAssignmentId: true, targetUserId: true, status: true, dueAt: true } } },
  });
  const now = new Date();
  return letters.map(letter => ({ ...letter, referrals: letter.referrals.map(r => ({ ...r, deadlineState: referralDeadlineState(r, now) })) }));
}

/** Access is limited to sender and reviewers with a recorded assignment action. */
export async function getLetterDetail(userId: string, letterId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, isActive: true, accessLevel: "ERP" }, select: { id: true } });
  if (!user) throw new CorrespondenceError("حساب کاربری فعال نیست.", 403);
  const letter = await prisma.correspondenceLetter.findUnique({
    where: { id: letterId },
    include: { actions: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] }, referrals: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  });
  if (!letter) throw new CorrespondenceError("نامه پیدا نشد.", 404);
  const relatedAssignmentIds = new Set<string>([letter.senderAssignmentId]);
  if (letter.currentReviewerAssignmentId) relatedAssignmentIds.add(letter.currentReviewerAssignmentId);
  for (const action of letter.actions) {
    relatedAssignmentIds.add(action.actorAssignmentId);
    if (action.toAssignmentId) relatedAssignmentIds.add(action.toAssignmentId);
  }
  const owner = await prisma.employeeAssignment.findFirst({
    where: { id: { in: [...relatedAssignmentIds] }, userId }, select: { id: true },
  });
  if (letter.senderUserId !== userId && !owner && !letter.referrals.some(r => r.targetUserId === userId)) {
    throw new CorrespondenceError("اجازه مشاهده این نامه را ندارید.", 403);
  }
  const now = new Date();
  return { ...letter, referrals: letter.referrals.map(r => ({ ...r, deadlineState: referralDeadlineState(r, now) })) };
}

/** Directory is exposed only to the current active reviewer of an open letter. */
export async function listReferralTargets(userId: string, letterId: string) {
  return prisma.$transaction(async tx => {
    const now = new Date();
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId } });
    if (!letter || letter.status !== "PENDING" || !letter.currentReviewerAssignmentId) throw new CorrespondenceError("نامه در کارتابل شما نیست.", 403);
    const reviewer = await tx.employeeAssignment.findFirst({ where: { id: letter.currentReviewerAssignmentId, userId, ...active(now) }, select: { id: true } });
    if (!reviewer || letter.senderUserId === userId) throw new CorrespondenceError("نامه در کارتابل شما نیست.", 403);
    const permitted = await referralDirectory(tx, userId, reviewer.id, letter.senderUserId, now);
    return permitted.map(({ id, responsibilityTitle, organizationUnit, user }) => ({ id, responsibilityTitle, organizationUnit, user }));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/** Parallel branches share the letter CAS but retain independent responses. */
export async function actOnParallelReferrals(userId: string, letterId: string, raw: unknown) {
  return withSerializationRetry(() => prisma.$transaction(async tx => {
    const now = new Date();
    const command = parseParallelCommand(raw, now);
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId } });
    if (!letter || letter.status !== "PENDING") throw new CorrespondenceError("نامه باز در دسترس نیست.", 403);
    const advance = async () => {
      const updated = await tx.correspondenceLetter.updateMany({ where: { id: letterId, status: "PENDING", version: letter.version, currentReviewerAssignmentId: letter.currentReviewerAssignmentId }, data: { version: { increment: 1 } } });
      if (updated.count !== 1) throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است.", 409);
    };
    if (command.kind === "CREATE") {
      if (letter.currentReviewerAssignmentId !== command.assignmentId || letter.senderUserId === userId) throw new CorrespondenceError("فقط بررسی‌کننده فعلی می‌تواند پاراف ثبت کند.", 403);
      const actor = await tx.employeeAssignment.findFirst({ where: { id: command.assignmentId, userId, ...active(now) }, select: { id: true } });
      if (!actor) throw new CorrespondenceError("مسئولیت فعال معتبر نیست.", 403);
      assertParallelVersion(command.expectedVersion, letter.version);
      assertNoOpenReferrals(await tx.correspondenceReferral.count({ where: { letterId, status: "PENDING" } }));
      const targets = await tx.employeeAssignment.findMany({ where: { id: { in: command.targets.map(t => t.assignmentId) }, ...active(now) }, select: { id: true, userId: true, user: { select: { fullName: true } }, organizationUnit: { select: { name: true } } } });
      if (targets.length !== command.targets.length) throw new CorrespondenceError("یک یا چند گیرنده فعال نیستند.", 400);
      assertParallelTargets(userId, letter.senderUserId, targets);
      const permitted = new Set((await referralDirectory(tx, userId, actor.id, letter.senderUserId, now)).map(row => row.id));
      if (targets.some(target => !permitted.has(target.id))) throw new CorrespondenceError("مجوز ارجاع به یک یا چند گیرنده را ندارید.", 403);
      await advance();
      for (const t of command.targets) {
        const target = targets.find(a => a.id === t.assignmentId);
        if (!target) throw new CorrespondenceError("گیرنده معتبر نیست.");
        await tx.correspondenceReferral.create({ data: { letterId, fromAssignmentId: actor.id, fromUserId: userId, targetAssignmentId: target.id, targetUserId: target.userId, targetName: target.user.fullName, targetUnit: target.organizationUnit.name, note: t.note, dueAt: t.dueAt ? new Date(t.dueAt) : null, kind: t.referralKind, priority: t.priority, status: t.referralKind === "INFORMATION" ? "INFORMATIONAL" : "PENDING" } });
        await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: actor.id, fromAssignmentId: actor.id, toAssignmentId: target.id, action: "PARALLEL_REFERRED", note: t.note } });
      }
    } else {
      const referral = await tx.correspondenceReferral.findFirst({ where: { id: command.referralId, letterId, targetUserId: userId } });
      if (!referral) throw new CorrespondenceError("پاراف در کارتابل شما نیست.", 403);
      const actor = await tx.employeeAssignment.findFirst({ where: { id: referral.targetAssignmentId, userId, ...active(now) }, select: { id: true } });
      if (!actor) throw new CorrespondenceError("مسئولیت فعال گیرنده معتبر نیست.", 403);
      if (referral.status !== "PENDING") throw new CorrespondenceError("این پاراف قبلاً پاسخ داده شده است.", 409);
      assertParallelVersion(command.expectedVersion, letter.version);
      await advance();
      const changed = await tx.correspondenceReferral.updateMany({ where: { id: referral.id, letterId, targetUserId: userId, status: "PENDING" }, data: command.kind === "INTERIM_REPLY" ? { interimResponse: command.note, interimRepliedAt: now } : { status: "REPLIED", response: command.note, repliedAt: now } });
      if (changed.count !== 1) throw new CorrespondenceError("پاراف هم‌زمان تغییر کرده است.", 409);
      await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: actor.id, fromAssignmentId: actor.id, toAssignmentId: referral.fromAssignmentId, action: command.kind === "INTERIM_REPLY" ? "REFERRAL_INTERIM_REPLIED" : "REFERRAL_REPLIED", note: command.note } });
    }
    return { version: letter.version + 1 };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}
