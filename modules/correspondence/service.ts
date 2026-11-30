import "server-only";
import { checkPermission } from "@/modules/permissions/access-control";
import { referralActions, referralClassifier, referralPermission, destinationAllowed, directSendPermission, type ReferralDestination } from "./referral-scope";
import { prisma } from "@/libs/prisma";
import type { RunStage, WorkflowRun } from "./workflow-run-policy";
import { Prisma, EmployeeAssignmentStatus } from "@/generated/prisma/client";
import { assertNoOpenReferrals, assertParallelTargets, assertParallelVersion, parseParallelCommand, referralDeadlineState, nestedReferralPermission, MAX_REFERRAL_DEPTH, MAX_NESTED_LETTER_REFERRALS } from "./parallel-policy";
import { CorrespondencePolicyError, assertUrgentLetterQuota, getReportingChain, persianMonthKey, validateLetterDecision, validateReferralAction, type LetterDecision, type ReturnMode, isReturnMode, assertRecordedPath, returnCandidates, planReturn, returnPermission, MAX_ROUTE_DEPTH } from "./policy";

/** Retry serializable transactions when concurrent requests collide (Prisma P2034). */
async function withSerializationRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await work();
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== "P2034") throw error;
      if (attempt === 2) throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است؛ اطلاعات را تازه‌سازی و دوباره تلاش کنید.", 409);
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
export async function referralDirectory(tx: Prisma.TransactionClient, userId: string, actorId: string, senderUserId: string | null, now: Date, visitedUsers: ReadonlySet<string> = new Set(), directSend = false) {
  if (directSend) {
    const registered = await tx.permission.findFirst({ where: { key: directSendPermission, module: { isActive: true } }, select: { id: true } });
    const grant = await checkPermission({ userId, assignmentId: actorId, permission: directSendPermission }, tx);
    if (!registered || !grant.allowed || grant.isSystemAdmin || grant.activeAssignmentId !== actorId || !grant.scopes.includes("ALL")) return [];
  }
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
  const rules = await tx.correspondenceDestinationRule.findMany({ where: { assignmentId: actorId } });
  const byAction = new Map(rules.map(rule => [rule.action, rule]));
  return rows.filter(row => {
    const direction = classify(row.id);
    return direction !== null && allowed.has(direction) && !visitedUsers.has(row.userId)
      && (direction === "DIRECT_MANAGER" || destinationAllowed(byAction.get(direction), actorId, row))
      && (!directSend || destinationAllowed(byAction.get("direct_send"), actorId, row));
  });
}

export async function createLetter(userId: string, input: { assignmentId: string; subject: string; body: string; priority: "NORMAL" | "URGENT"; returnMode?: ReturnMode; targetAssignmentId?: string; workflow?: unknown }) {
  const returnMode = input.returnMode === undefined ? "DIRECT" : input.returnMode;
  if (!isReturnMode(returnMode)) throw new CorrespondenceError("شیوه بازگشت نامعتبر است.");
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!subject || subject.length > 200 || !body || body.length > 20000) throw new CorrespondenceError("عنوان یا متن نامه نامعتبر است.");
  if (input.priority !== "NORMAL" && input.priority !== "URGENT") throw new CorrespondenceError("اولویت نامعتبر است.");
  const now = new Date();
  const month = persianMonthKey(now);
  return withSerializationRetry(() => prisma.$transaction(async tx => {
    const sender = await tx.employeeAssignment.findFirst({ where: { id: input.assignmentId, userId, ...active(now) } });
    if (!sender) throw new CorrespondenceError("مسئولیت فعال فرستنده پیدا نشد.", 403);
    let targetId: string;
    let workflowFields: { workflowPlan?: Prisma.InputJsonValue; workflowStep?: number; workflowDueAt?: Date | null } = {};
    if (input.workflow !== undefined) {
      if (input.targetAssignmentId !== undefined) throw new CorrespondenceError("مقصد گردش از الگو تعیین می‌شود.");
      const { prepareWorkflowRun } = await import("./workflow-run-service");
      const { deadlineFor } = await import("./workflow-run-policy");
      const run = await prepareWorkflowRun(tx,userId,sender.id,input.workflow,now);
      if (run.priority !== input.priority || run.returnMode !== returnMode) throw new CorrespondenceError("اولویت و شیوه بازگشت باید مطابق الگوی منتشرشده باشند.",409);
      targetId = run.stages[0].assignmentId;
      workflowFields = { workflowPlan: run, workflowStep: 0, workflowDueAt: deadlineFor(run.stages[0],now) };
    } else if (input.targetAssignmentId !== undefined) {
      const destinations = await referralDirectory(tx, userId, sender.id, null, now, new Set(), true);
      if (!destinations.some(row => row.id === input.targetAssignmentId)) throw new CorrespondenceError("مجوز ارسال مستقیم به این مسئولیت را ندارید.", 403);
      targetId = input.targetAssignmentId;
    } else {
      const hierarchy = await chain(tx, sender.id, now);
      if (!hierarchy.length) throw new CorrespondenceError("برای این مسئولیت مدیر مستقیم تعریف نشده است.");
      targetId = hierarchy[0].id;
    }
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
        currentReviewerAssignmentId: targetId, returnMode, routeStack: [sender.id, targetId], ...workflowFields,
        actions: { create: { actorUserId: userId, actorAssignmentId: sender.id, action: "SENT", toAssignmentId: targetId } },
      }, include: { actions: true },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export async function listExecutableWorkflows(userId: string, assignmentId: string) {
  const { availableWorkflowChoices } = await import("./workflow-run-service");
  return prisma.$transaction(tx=>availableWorkflowChoices(tx,userId,assignmentId,new Date()),{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}

/** Direct send uses the same destination policy as sequential and parallel referrals. */
export async function listDirectSendTargets(userId: string, assignmentId: string) {
  return prisma.$transaction(async tx => {
    const now = new Date();
    const actor = await tx.employeeAssignment.findFirst({ where: { id: assignmentId, userId, ...active(now) }, select: { id: true } });
    if (!actor) throw new CorrespondenceError("مسئولیت فعال فرستنده پیدا نشد.", 403);
    return referralDirectory(tx, userId, actor.id, null, now, new Set(), true);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function requireReturnGrant(tx: Prisma.TransactionClient, userId: string, assignmentId: string, permission: string) {
  const registered = await tx.permission.findFirst({ where: { key: permission, module: { isActive: true } }, select: { id: true } });
  if (!registered) throw new CorrespondenceError("مجوز این اقدام فعال نیست.", 403);
  const grant = await checkPermission({ userId, assignmentId, permission }, tx);
  if (!grant.allowed || grant.isSystemAdmin || grant.activeAssignmentId !== assignmentId || !grant.scopes.includes("ALL")) {
    throw new CorrespondenceError("مجوز صریح این اقدام برای انتصاب فعلی لازم است.", 403);
  }
}

/** Only actual recorded assignments are accepted. Never reconstruct from the live chart. */
async function recordedParticipants(tx: Prisma.TransactionClient, path: string[]) {
  const rows = await tx.employeeAssignment.findMany({ where: { id: { in: path } }, select: { id: true, userId: true } });
  if (rows.length !== path.length || new Set(rows.map(row => row.userId)).size !== path.length) throw new CorrespondenceError("هویت مسیر ثبت‌شده معتبر نیست.", 409);
  return rows;
}

async function assertWorkflowIdentities(tx: Prisma.TransactionClient, run: {senderAssignmentId:string;senderUserId:string;stages: {assignmentId:string;userId:string}[]}, path: string[]) {
  const expected = new Map<string,string>([[run.senderAssignmentId,run.senderUserId],...run.stages.map(stage=>[stage.assignmentId,stage.userId] as [string,string])]);
  const actual = await recordedParticipants(tx,path);
  if (actual.some(row=>expected.get(row.id)!==row.userId)) throw new CorrespondenceError("هویت ثبت‌شده گردش تغییر کرده است.",409);
}

/** A published parallel stage is attached to the recorded coordinator. Its members are
 * never appended to the main return stack. No manual referral may share this snapshot. */
async function checkWorkflowBranches(tx: Prisma.TransactionClient, letterId: string, run: WorkflowRun, step: number) {
  const stages = run.stages.slice(0, step + 1).filter(s => s.parallelRecipients && s.reviewGate!=="STANDARD");
  const rows = await tx.correspondenceReferral.findMany({where:{letterId,workflowRound:run.workflowRound??0},take:51});
  // Every other row must be a completed response from an earlier review round.
  // This also rejects unexpected future rounds, old pending work and truncated current reads.
  const historical = await tx.correspondenceReferral.count({where:{letterId,workflowRound:{lt:run.workflowRound??0},status:"REPLIED"}});
  if (historical>(run.workflowRound??0)*50 || await tx.correspondenceReferral.count({where:{letterId}})!==rows.length+historical) throw new CorrespondenceError("سوابق شاخه‌های دورهای قبلی یا فعلی معتبر نیست.",409);
  const expected = stages.flatMap(s => s.parallelRecipients!.map(p => ({...p,stage:s})));
  if (rows.length !== expected.length) throw new CorrespondenceError("سوابق گروه موازی معتبر نیست.",409);
  for (const p of expected) {
    const matches = rows.filter(r=>r.targetAssignmentId===p.assignmentId);
    const r=matches[0];
    if(matches.length!==1||!r||r.targetUserId!==p.userId||r.fromAssignmentId!==p.stage.assignmentId||r.fromUserId!==p.stage.userId||r.parentReferralId||r.kind!==p.stage.action||r.priority!==run.priority||(!["PENDING","REPLIED"].includes(r.status))||(p.stage!==run.stages[step]&&r.status!=="REPLIED")||(r.status==="REPLIED"&&(!r.response?.trim()||!r.repliedAt))) throw new CorrespondenceError("سوابق گروه موازی معتبر نیست.",409);
  }
  return rows;
}
async function nextWorkflowTargets(tx: Prisma.TransactionClient, run: WorkflowRun, step: number, coordinator: {id:string;userId:string}, next:RunStage|undefined, now:Date) {
  if(!next)return [];
  const {stageRecipients,WORKFLOW_STEP}=await import("./workflow-run-policy");
  const visited=new Set([run.senderUserId,...run.stages.slice(0,step+1).flatMap(s=>stageRecipients(s).map(p=>p.userId))]);
  if(next.parallelRecipients&&(next.assignmentId!==coordinator.id||next.userId!==coordinator.userId))throw new CorrespondenceError("مسئول گروه موازی معتبر نیست.",409);
  const permitted=await referralDirectory(tx,coordinator.userId,coordinator.id,run.senderUserId,now,visited);
  const targets=stageRecipients(next).map(p=>permitted.find(row=>row.id===p.assignmentId&&row.userId===p.userId));
  if(targets.some(t=>!t))throw new CorrespondenceError("گیرنده ثبت‌شده مرحله بعد فعال یا مجاز نیست.",409);
  for(const t of targets)if(t)await requireReturnGrant(tx,t.userId,t.id,WORKFLOW_STEP);
  return targets.flatMap(t=>t?[t]:[]);
}
async function openWorkflowBatch(tx: Prisma.TransactionClient, letterId: string, run:WorkflowRun, stage:RunStage|undefined, targets:Awaited<ReturnType<typeof nextWorkflowTargets>>, actor:{id:string;userId:string}, now:Date) {
  if(!stage?.parallelRecipients)return;
  const {deadlineFor}=await import("./workflow-run-policy");
  for(const t of targets){
    await tx.correspondenceReferral.create({data:{letterId,workflowRound:run.workflowRound??0,fromAssignmentId:stage.assignmentId,fromUserId:stage.userId,targetAssignmentId:t.id,targetUserId:t.userId,targetName:t.user.fullName,targetUnit:t.organizationUnit.name,note:stage.title,dueAt:deadlineFor(stage,now),kind:stage.action,priority:run.priority,status:"PENDING"}});
    await tx.correspondenceHistory.create({data:{letterId,actorUserId:actor.userId,actorAssignmentId:actor.id,fromAssignmentId:stage.assignmentId,toAssignmentId:t.id,action:"PARALLEL_REFERRED",note:stage.title}});
  }
}

async function routeUsers(tx: Prisma.TransactionClient, letter: { returnMode?: ReturnMode | null; routeStack: string[]; senderAssignmentId: string; currentReviewerAssignmentId: string | null }) {
  if (!letter.returnMode) return new Set<string>();
  if (!letter.currentReviewerAssignmentId) throw new CorrespondenceError("مسیر فعال معتبر نیست.", 409);
  assertRecordedPath(letter.routeStack, letter.senderAssignmentId, letter.currentReviewerAssignmentId);
  return new Set((await recordedParticipants(tx, letter.routeStack)).map(row => row.userId));
}

export async function listReturnOptions(userId: string, letterId: string) {
  return prisma.$transaction(async tx => {
    const now = new Date();
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId } });
    if (!letter || !letter.returnMode || letter.status !== "PENDING" || !letter.currentReviewerAssignmentId || letter.revisionPending || letter.responseDeliveredAt || letter.senderUserId === userId) throw new CorrespondenceError("پاسخ در این مرحله مجاز نیست.", 403);
    const actor = await tx.employeeAssignment.findFirst({ where: { id: letter.currentReviewerAssignmentId, userId, ...active(now) }, select: { id: true } });
    if (!actor) throw new CorrespondenceError("مسئولیت فعال معتبر نیست.", 403);
    if (letter.workflowPlan != null) {
      const { readWorkflowRun, validateRunPosition } = await import("./workflow-run-policy");
      const run = readWorkflowRun(letter.workflowPlan);
      if (validateRunPosition(run,letter)) throw new CorrespondenceError("ابتدا مراحل الزامی گردش را تکمیل کنید.",409);
      await assertWorkflowIdentities(tx,run,letter.routeStack);
      await checkWorkflowBranches(tx,letterId,run,letter.workflowStep);
    }
    await requireReturnGrant(tx, userId, actor.id, returnPermission(letter.returnMode));
    assertNoOpenReferrals(await tx.correspondenceReferral.count({ where: { letterId, status: "PENDING" } }));
    assertRecordedPath(letter.routeStack, letter.senderAssignmentId, actor.id);
    await recordedParticipants(tx, letter.routeStack);
    const ids = returnCandidates(letter.returnMode, letter.routeStack);
    const rows = await tx.employeeAssignment.findMany({ where: { id: { in: ids }, ...active(now) }, select: { id: true, responsibilityTitle: true, organizationUnit: { select: { name: true } }, user: { select: { fullName: true } } } });
    return ids.flatMap(id => rows.filter(row => row.id === id));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function decideLetter(userId: string, letterId: string, input: { assignmentId: string; decision: LetterDecision; note?: string; targetAssignmentId?: string; expectedVersion?: number; reviewOutcome?: "STANDARD" | "EXTRA_REVIEW" }) {
  if (!input.assignmentId || !["APPROVE_AND_FORWARD", "REJECT", "CLOSE_AT_TOP", "REFER", "REPLY_AND_CLOSE", "RETURN_RESPONSE", "CLOSE_AFTER_RESPONSE"].includes(input.decision)) throw new CorrespondenceError("درخواست نامعتبر است.");
  const note = (input.note ?? "").trim();
  if (note.length > 5000) throw new CorrespondenceError("توضیح بیش از حد طولانی است.");
  const now = new Date();
  return withSerializationRetry(() => prisma.$transaction(async tx => {
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId } });
    if (!letter) throw new CorrespondenceError("نامه پیدا نشد.", 404);
    if (letter.status !== "PENDING" || letter.currentReviewerAssignmentId !== input.assignmentId) throw new CorrespondenceError("نامه در کارتابل شما نیست.", 403);
    const reviewer = await tx.employeeAssignment.findFirst({ where: { id: input.assignmentId, userId, ...active(now) } });
    if (!reviewer) throw new CorrespondenceError("مسئولیت بررسی‌کننده معتبر نیست.", 403);
    if (letter.revisionPending) throw new CorrespondenceError("نامه در انتظار اصلاح فرستنده است.", 409);
    assertNoOpenReferrals(await tx.correspondenceReferral.count({ where: { letterId, status: "PENDING" } }));
    if (letter.workflowPlan != null) {
      const { readWorkflowRun, validateRunPosition, deadlineFor, WORKFLOW_STEP, resolveReviewOutcome } = await import("./workflow-run-policy");
      const run = readWorkflowRun(letter.workflowPlan);
      const stage = validateRunPosition(run,letter);
      await assertWorkflowIdentities(tx,run,letter.routeStack);
      await checkWorkflowBranches(tx,letterId,run,letter.workflowStep);
      if (input.expectedVersion !== letter.version) throw new CorrespondenceError("نسخه نامه تغییر کرده است.",409);
      if (stage) {
        if(stage.parallelRecipients)throw new CorrespondenceError("نتیجه گروه موازی فقط توسط اعضای همان گروه ثبت می‌شود.",409);
        if (stage.assignmentId !== reviewer.id || stage.userId !== userId || userId === letter.senderUserId) throw new CorrespondenceError("مسئول مرحله معتبر نیست.",403);
        if (input.targetAssignmentId !== undefined || !["APPROVE_AND_FORWARD","REJECT"].includes(input.decision) || !note) throw new CorrespondenceError("فقط ثبت نتیجه مرحله یا رد با توضیح مجاز است.",409);
        await requireReturnGrant(tx,userId,reviewer.id,WORKFLOW_STEP);
        const rejected = input.decision === "REJECT";
        const {plan,nextStep}=resolveReviewOutcome(run,letter.workflowStep,input.reviewOutcome,rejected);
        const next = rejected ? undefined : plan.stages[nextStep];
        const targets = await nextWorkflowTargets(tx,run,letter.workflowStep,{id:reviewer.id,userId},next,now);
        const updated = await tx.correspondenceLetter.updateMany({where:{id:letterId,status:"PENDING",version:letter.version,currentReviewerAssignmentId:reviewer.id},data:{
          status:rejected?"REJECTED":"PENDING",currentReviewerAssignmentId:rejected?null:next?.assignmentId??reviewer.id,
          workflowStep:nextStep,workflowDueAt:deadlineFor(next,now),
          ...(plan!==run?{workflowPlan:plan}:{}),
          ...(next&&!next.parallelRecipients?{routeStack:[...letter.routeStack,next.assignmentId]}:{}),version:{increment:1},
        }});
        if(updated.count!==1)throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است.",409);
        await tx.correspondenceHistory.create({data:{letterId,actorUserId:userId,actorAssignmentId:reviewer.id,fromAssignmentId:reviewer.id,toAssignmentId:next?.assignmentId??(rejected?null:reviewer.id),action:rejected?"REJECTED":next&&!next.parallelRecipients?"REFERRED":"WORKFLOW_STAGE_COMPLETED",note:input.reviewOutcome===undefined?note:`${input.reviewOutcome==="STANDARD"?"نتیجه: ادامه عادی":"نتیجه: بررسی تکمیلی الزامی"}\n${note}`}});
        await openWorkflowBatch(tx,letterId,plan,next,targets,{id:reviewer.id,userId},now);
        return tx.correspondenceLetter.findUnique({where:{id:letterId},include:{actions:{orderBy:{createdAt:"asc"}}}});
      }
      if (input.decision!=="RETURN_RESPONSE" && input.decision!=="CLOSE_AFTER_RESPONSE") throw new CorrespondenceError("مراحل گردش پایان یافته‌اند؛ فقط پاسخ یا اختتام مجاز است.",409);
    }
    if(input.reviewOutcome!==undefined)throw new CorrespondenceError("نتیجه شرطی فقط در مرحله بررسی تعیین‌شده مجاز است.",409);
    // Existing in-flight letters retain their original policy. New letters use a versioned recorded route.
    if (letter.returnMode) {
      if (input.expectedVersion !== letter.version) throw new CorrespondenceError("نسخه نامه تغییر کرده است.", 409);
      if (letter.senderUserId === userId) throw new CorrespondenceError("فرستنده نمی‌تواند بررسی‌کننده نامه خود باشد.", 403);
      assertRecordedPath(letter.routeStack, letter.senderAssignmentId, reviewer.id);
      if (input.decision === "REPLY_AND_CLOSE" || input.decision === "CLOSE_AT_TOP") throw new CorrespondenceError("پاسخ و مختومه کردن باید جداگانه انجام شوند.", 409);
      if (input.decision === "RETURN_RESPONSE" || input.decision === "CLOSE_AFTER_RESPONSE") {
        const closing = input.decision === "CLOSE_AFTER_RESPONSE";
        if (closing !== !!letter.responseDeliveredAt) throw new CorrespondenceError("این اقدام در مرحله فعلی مجاز نیست.", 409);
        if (!closing && !note) throw new CorrespondenceError("متن پاسخ الزامی است.");
        if (closing && input.targetAssignmentId !== undefined) throw new CorrespondenceError("مختومه کردن مقصد ندارد.");
        await requireReturnGrant(tx, userId, reviewer.id, closing ? "correspondence.close" : returnPermission(letter.returnMode));
        const plan = closing ? null : planReturn(letter.returnMode, letter.routeStack, input.targetAssignmentId);
        if (plan) {
          await recordedParticipants(tx, letter.routeStack);
          const receiver = await tx.employeeAssignment.findFirst({ where: { id: plan.target, ...active(now) }, select: { id: true, userId: true } });
          if (!receiver || (plan.final ? receiver.userId !== letter.senderUserId : receiver.userId === userId || receiver.userId === letter.senderUserId)) throw new CorrespondenceError("گیرنده ثبت‌شده فعال یا معتبر نیست؛ مسیر باید توسط مسئول مجاز بررسی شود.", 409);
        }
        const changed = await tx.correspondenceLetter.updateMany({ where: { id: letterId, status: "PENDING", currentReviewerAssignmentId: reviewer.id, version: letter.version }, data: closing ? { status: "CLOSED", currentReviewerAssignmentId: null, version: { increment: 1 } } : { returnStarted: true, routeStack: plan!.nextPath, currentReviewerAssignmentId: plan!.final ? reviewer.id : plan!.target, responseDeliveredAt: plan!.final ? now : null, version: { increment: 1 } } });
        if (changed.count !== 1) throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است.", 409);
        await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: reviewer.id, fromAssignmentId: reviewer.id, toAssignmentId: closing ? letter.senderAssignmentId : plan!.target, action: closing ? "CLOSED" : plan!.final ? "REPLIED" : "RETURNED", note: note || null } });
        return tx.correspondenceLetter.findUnique({ where: { id: letterId }, include: { actions: { orderBy: { createdAt: "asc" } } } });
      }
      if (letter.returnStarted || letter.responseDeliveredAt) throw new CorrespondenceError("پس از شروع پاسخ فقط ادامه بازگشت یا مختومه کردن مجاز است.", 409);
      if (input.targetAssignmentId !== undefined && input.decision !== "REFER") throw new CorrespondenceError("مقصد اضافی نامعتبر است.");
    } else if (input.decision === "RETURN_RESPONSE" || input.decision === "CLOSE_AFTER_RESPONSE") {
      throw new CorrespondenceError("این نامه با گردش قبلی ثبت شده است.", 409);
    }
    const target = input.decision === "REFER" && input.targetAssignmentId
      ? await tx.employeeAssignment.findFirst({ where: { id: input.targetAssignmentId, ...active(now) }, select: { id: true, userId: true } }) : null;
    validateReferralAction({ decision: input.decision, note, expectedVersion: input.expectedVersion,
      actualVersion: letter.version, actorUserId: userId, senderUserId: letter.senderUserId, targetUserId: target?.userId });
    if (input.decision === "REFER" && target) {
      const permitted = await referralDirectory(tx, userId, reviewer.id, letter.senderUserId, now, await routeUsers(tx, letter));
      if (!permitted.some(row => row.id === target.id)) throw new CorrespondenceError("مجوز ارجاع به این مسئولیت را ندارید.", 403);
    }
    const hierarchy = input.decision === "APPROVE_AND_FORWARD" || input.decision === "CLOSE_AT_TOP" ? await chain(tx, reviewer.id, now) : [];
    if (input.decision === "APPROVE_AND_FORWARD" && hierarchy[0]?.userId === letter.senderUserId) throw new CorrespondenceError("ارجاع به فرستنده در مسیر تأیید مجاز نیست.", 403);
    const next = input.decision === "REFER" ? target?.id ?? null : hierarchy[0]?.id ?? null;
    validateLetterDecision({ actorAssignmentId: reviewer.id, currentReviewerAssignmentId: letter.currentReviewerAssignmentId, decision: input.decision, nextManagerAssignmentId: next });
    const status = input.decision === "REJECT" ? "REJECTED" : (input.decision === "CLOSE_AT_TOP" || input.decision === "REPLY_AND_CLOSE") ? "CLOSED" : "PENDING";
    let routeStack: string[] | undefined;
    if (letter.returnMode && status === "PENDING") {
      if (!next || letter.routeStack.length >= MAX_ROUTE_DEPTH) throw new CorrespondenceError("مسیر بیش از حد طولانی یا نامعتبر است.", 409);
      const visited = await recordedParticipants(tx, letter.routeStack);
      const nextUserId = input.decision === "REFER" ? target?.userId : hierarchy[0]?.userId;
      if (!nextUserId || visited.some(row => row.id === next || row.userId === nextUserId)) throw new CorrespondenceError("ارجاع تکراری به مسیر قبلی مجاز نیست؛ از بازگشت پاسخ استفاده کنید.", 409);
      routeStack = [...letter.routeStack, next];
    }
    const updated = await tx.correspondenceLetter.updateMany({
      where: { id: letterId, status: "PENDING", currentReviewerAssignmentId: reviewer.id, version: letter.version },
      data: { status, currentReviewerAssignmentId: status === "PENDING" ? next : null, version: { increment: 1 }, ...(routeStack ? { routeStack } : {}) },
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
      senderAssignmentId: true, currentReviewerAssignmentId: true, createdAt: true, updatedAt: true, version: true, returnMode: true, returnStarted: true, responseDeliveredAt: true, revisionPending: true, workflowPlan: true, workflowStep: true, workflowDueAt: true,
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
    if (!letter || letter.status !== "PENDING" || !letter.currentReviewerAssignmentId || letter.revisionPending || letter.returnStarted || letter.responseDeliveredAt) throw new CorrespondenceError("نامه در کارتابل شما نیست.", 403);
    const reviewer = await tx.employeeAssignment.findFirst({ where: { id: letter.currentReviewerAssignmentId, userId, ...active(now) }, select: { id: true } });
    if (!reviewer || letter.senderUserId === userId) throw new CorrespondenceError("نامه در کارتابل شما نیست.", 403);
    if (letter.workflowPlan != null) throw new CorrespondenceError("مقصد مراحل از الگوی گردش تعیین می‌شود.",409);
    const permitted = await referralDirectory(tx, userId, reviewer.id, letter.senderUserId, now, await routeUsers(tx, letter));
    return permitted.map(({ id, responsibilityTitle, organizationUnit, user }) => ({ id, responsibilityTitle, organizationUnit, user }));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/** Verify the recorded branch, not a live chart reconstruction. Each delegation uses the recipient's own grant. */
async function nestedReferralContext(tx: Prisma.TransactionClient, userId: string, letter: { id: string; status: string; senderUserId: string; senderAssignmentId: string; currentReviewerAssignmentId: string | null; returnMode?: ReturnMode | null; routeStack: string[]; returnStarted: boolean; responseDeliveredAt: Date | null; revisionPending?: boolean }, parentReferralId: string, now: Date) {
  if (letter.status !== "PENDING" || letter.revisionPending || letter.returnStarted || letter.responseDeliveredAt) throw new CorrespondenceError("نامه برای پاراف جدید باز نیست.", 409);
  const parent = await tx.correspondenceReferral.findFirst({ where: { id: parentReferralId, letterId: letter.id, targetUserId: userId } });
  if (!parent) throw new CorrespondenceError("پاراف در کارتابل شما نیست.", 403);
  if (parent.status !== "PENDING") throw new CorrespondenceError("فقط پاراف باز قابل ارجاع است.", 409);
  const actor = await tx.employeeAssignment.findFirst({ where: { id: parent.targetAssignmentId, userId, ...active(now) }, select: { id: true } });
  if (!actor) throw new CorrespondenceError("مسئولیت فعال گیرنده معتبر نیست.", 403);
  await requireReturnGrant(tx, userId, actor.id, nestedReferralPermission);
  const visited = await routeUsers(tx, letter);
  visited.add(letter.senderUserId);
  const seenIds = new Set<string>();
  const branchUsers = new Set<string>();
  let cursor = parent;
  for (;;) {
    if (seenIds.has(cursor.id) || branchUsers.has(cursor.targetUserId) || cursor.status !== "PENDING" || seenIds.size >= MAX_REFERRAL_DEPTH) throw new CorrespondenceError("مسیر پاراف معتبر نیست یا سقف عمق مجاز رسیده است.", 409);
    seenIds.add(cursor.id);
    branchUsers.add(cursor.targetUserId);
    visited.add(cursor.targetUserId);
    visited.add(cursor.fromUserId);
    if (!cursor.parentReferralId) {
      if (cursor.fromAssignmentId !== letter.currentReviewerAssignmentId || branchUsers.has(cursor.fromUserId)) throw new CorrespondenceError("مسیر پاراف معتبر نیست.", 409);
      break;
    }
    const previous: typeof parent | null = await tx.correspondenceReferral.findFirst({ where: { id: cursor.parentReferralId, letterId: letter.id } });
    if (!previous || previous.targetAssignmentId !== cursor.fromAssignmentId || previous.targetUserId !== cursor.fromUserId) throw new CorrespondenceError("مسیر پاراف معتبر نیست.", 409);
    cursor = previous;
  }
  if (seenIds.size >= MAX_REFERRAL_DEPTH) throw new CorrespondenceError("حداکثر عمق پاراف رسیده است.", 409);
  assertNoOpenReferrals(await tx.correspondenceReferral.count({ where: { letterId: letter.id, parentReferralId: parent.id, status: "PENDING" } }));
  const total = await tx.correspondenceReferral.count({ where: { letterId: letter.id } });
  const permitted = total >= MAX_NESTED_LETTER_REFERRALS ? [] : await referralDirectory(tx, userId, actor.id, letter.senderUserId, now, visited);
  return { parent, actor, permitted, total };
}

export async function listNestedReferralTargets(userId: string, letterId: string, parentReferralId: string) {
  return prisma.$transaction(async tx => {
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId } });
    if (!letter) throw new CorrespondenceError("نامه در دسترس نیست.", 403);
    if (letter.workflowPlan != null) throw new CorrespondenceError("پاراف مستقل برای گردش ترتیبی فعال نیست.",409);
    const { permitted } = await nestedReferralContext(tx, userId, letter, parentReferralId, new Date());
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
    if (letter.revisionPending) throw new CorrespondenceError("نامه در انتظار اصلاح فرستنده است.", 409);
    if (letter.workflowPlan != null) {
      if(command.kind!=="WORKFLOW_APPROVE"&&command.kind!=="WORKFLOW_REJECT")throw new CorrespondenceError("فقط ثبت نتیجه الزامی گروه موازی مجاز است.",409);
      const {readWorkflowRun,validateRunPosition,deadlineFor,WORKFLOW_STEP}=await import("./workflow-run-policy");
      const run=readWorkflowRun(letter.workflowPlan), stage=validateRunPosition(run,letter);
      if(!stage?.parallelRecipients||letter.returnStarted||letter.responseDeliveredAt)throw new CorrespondenceError("گروه موازی فعالی وجود ندارد.",409);
      assertParallelVersion(command.expectedVersion,letter.version);
      await assertWorkflowIdentities(tx,run,letter.routeStack);
      const rows=await checkWorkflowBranches(tx,letterId,run,letter.workflowStep);
      const referral=rows.find(r=>r.id===command.referralId);
      if(!referral||referral.targetUserId!==userId||!stage.parallelRecipients.some(p=>p.assignmentId===referral.targetAssignmentId&&p.userId===userId))throw new CorrespondenceError("این مرحله در کارتابل شما نیست.",403);
      if(referral.status!=="PENDING")throw new CorrespondenceError("نتیجه این مرحله قبلاً ثبت شده است.",409);
      const actor=await tx.employeeAssignment.findFirst({where:{id:referral.targetAssignmentId,userId,...active(now)},select:{id:true}});
      if(!actor)throw new CorrespondenceError("مسئولیت فعال گیرنده معتبر نیست.",403);
      await requireReturnGrant(tx,userId,actor.id,WORKFLOW_STEP);
      const rejected=command.kind==="WORKFLOW_REJECT";
      const siblings=rows.filter(r=>r.status==="PENDING"&&r.id!==referral.id);
      const complete=!rejected&&!siblings.length;
      const next=complete?run.stages[letter.workflowStep+1]:undefined;
      // The final approval and activation share one transaction. Recheck the actual coordinator and all next destinations.
      let targets:Awaited<ReturnType<typeof nextWorkflowTargets>>=[];
      if(complete){
        const coordinator=await tx.employeeAssignment.findFirst({where:{id:stage.assignmentId,userId:stage.userId,...active(now)},select:{id:true}});
        if(!coordinator)throw new CorrespondenceError("مسئول ثبت‌شده گردش فعال نیست.",409);
        await requireReturnGrant(tx,stage.userId,stage.assignmentId,WORKFLOW_STEP);
        targets=await nextWorkflowTargets(tx,run,letter.workflowStep,{id:stage.assignmentId,userId:stage.userId},next,now);
      }
      const changed=await tx.correspondenceLetter.updateMany({where:{id:letterId,status:"PENDING",version:letter.version,currentReviewerAssignmentId:stage.assignmentId},data:{version:{increment:1},...(rejected?{status:"REJECTED",currentReviewerAssignmentId:null,workflowDueAt:null}:complete?{workflowStep:letter.workflowStep+1,workflowDueAt:deadlineFor(next,now),currentReviewerAssignmentId:next?.assignmentId??stage.assignmentId,...(next&&!next.parallelRecipients?{routeStack:[...letter.routeStack,next.assignmentId]}:{})}:{})}});
      if(changed.count!==1)throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است.",409);
      const replied=await tx.correspondenceReferral.updateMany({where:{id:referral.id,letterId,workflowRound:run.workflowRound??0,status:"PENDING",targetUserId:userId},data:{status:rejected?"REJECTED":"REPLIED",response:command.note,repliedAt:now}});
      if(replied.count!==1)throw new CorrespondenceError("مرحله هم‌زمان تغییر کرده است.",409);
      if(rejected&&siblings.length){
        const cancelled=await tx.correspondenceReferral.updateMany({where:{id:{in:siblings.map(r=>r.id)},letterId,workflowRound:run.workflowRound??0,status:"PENDING"},data:{status:"CANCELLED"}});
        if(cancelled.count!==siblings.length)throw new CorrespondenceError("گروه هم‌زمان تغییر کرده است.",409);
        // Only actual, newly cancelled branches receive durable, addressed evidence.
        for(const sibling of siblings){
          await tx.correspondenceHistory.create({data:{letterId,actorUserId:userId,actorAssignmentId:actor.id,fromAssignmentId:actor.id,toAssignmentId:sibling.targetAssignmentId,action:"REFERRAL_CANCELLED",note:`پاراف ${sibling.id} در دور ${(run.workflowRound??0)+1} به علت رد گروه لغو شد.`}});
        }
      }
      if(rejected){
        await tx.correspondenceHistory.create({data:{letterId,actorUserId:userId,actorAssignmentId:actor.id,fromAssignmentId:actor.id,toAssignmentId:stage.assignmentId,action:"WORKFLOW_GROUP_REJECTED",note:`گروه موازی دور ${(run.workflowRound??0)+1} رد شد.`}});
      }
      await tx.correspondenceHistory.create({data:{letterId,actorUserId:userId,actorAssignmentId:actor.id,fromAssignmentId:actor.id,toAssignmentId:rejected?null:stage.assignmentId,action:rejected?"REJECTED":"REFERRAL_REPLIED",note:command.note}});
      if(complete){
        await tx.correspondenceHistory.create({data:{letterId,actorUserId:userId,actorAssignmentId:actor.id,fromAssignmentId:stage.assignmentId,toAssignmentId:next?.assignmentId??stage.assignmentId,action:next&&!next.parallelRecipients?"REFERRED":"WORKFLOW_STAGE_COMPLETED",note:stage.title}});
        await openWorkflowBatch(tx,letterId,run,next,targets,{id:actor.id,userId},now);
      }
      return {version:letter.version+1};
    }
    if(command.kind==="WORKFLOW_APPROVE"||command.kind==="WORKFLOW_REJECT")throw new CorrespondenceError("این نامه دارای الگوی اجرایی نیست.",409);
    const advance = async () => {
      const updated = await tx.correspondenceLetter.updateMany({ where: { id: letterId, status: "PENDING", version: letter.version, currentReviewerAssignmentId: letter.currentReviewerAssignmentId }, data: { version: { increment: 1 } } });
      if (updated.count !== 1) throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است.", 409);
    };
    if (command.kind === "CREATE") {
      if (letter.returnStarted || letter.responseDeliveredAt) throw new CorrespondenceError("پس از شروع پاسخ پاراف جدید مجاز نیست.", 409);
      if (letter.currentReviewerAssignmentId !== command.assignmentId || letter.senderUserId === userId) throw new CorrespondenceError("فقط بررسی‌کننده فعلی می‌تواند پاراف ثبت کند.", 403);
      const actor = await tx.employeeAssignment.findFirst({ where: { id: command.assignmentId, userId, ...active(now) }, select: { id: true } });
      if (!actor) throw new CorrespondenceError("مسئولیت فعال معتبر نیست.", 403);
      assertParallelVersion(command.expectedVersion, letter.version);
      assertNoOpenReferrals(await tx.correspondenceReferral.count({ where: { letterId, status: "PENDING" } }));
      const targets = await tx.employeeAssignment.findMany({ where: { id: { in: command.targets.map(t => t.assignmentId) }, ...active(now) }, select: { id: true, userId: true, user: { select: { fullName: true } }, organizationUnit: { select: { name: true } } } });
      if (targets.length !== command.targets.length) throw new CorrespondenceError("یک یا چند گیرنده فعال نیستند.", 400);
      assertParallelTargets(userId, letter.senderUserId, targets);
      const permitted = new Set((await referralDirectory(tx, userId, actor.id, letter.senderUserId, now, await routeUsers(tx, letter))).map(row => row.id));
      if (targets.some(target => !permitted.has(target.id))) throw new CorrespondenceError("مجوز ارجاع به یک یا چند گیرنده را ندارید.", 403);
      await advance();
      for (const t of command.targets) {
        const target = targets.find(a => a.id === t.assignmentId);
        if (!target) throw new CorrespondenceError("گیرنده معتبر نیست.");
        await tx.correspondenceReferral.create({ data: { letterId, fromAssignmentId: actor.id, fromUserId: userId, targetAssignmentId: target.id, targetUserId: target.userId, targetName: target.user.fullName, targetUnit: target.organizationUnit.name, note: t.note, dueAt: t.dueAt ? new Date(t.dueAt) : null, kind: t.referralKind, priority: t.priority, status: t.referralKind === "INFORMATION" ? "INFORMATIONAL" : "PENDING" } });
        await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: actor.id, fromAssignmentId: actor.id, toAssignmentId: target.id, action: "PARALLEL_REFERRED", note: t.note } });
      }
    } else if (command.kind === "DELEGATE") {
      const { parent, actor, permitted, total } = await nestedReferralContext(tx, userId, letter, command.parentReferralId, now);
      assertParallelVersion(command.expectedVersion, letter.version);
      if (total + command.targets.length > MAX_NESTED_LETTER_REFERRALS) throw new CorrespondenceError("سقف تعداد پاراف‌های نامه رسیده است.", 409);
      const targets = command.targets.map(t => permitted.find(row => row.id === t.assignmentId));
      if (targets.some(t => !t)) throw new CorrespondenceError("مجوز ارجاع به یک یا چند گیرنده را ندارید.", 403);
      assertParallelTargets(userId, letter.senderUserId, targets.flatMap(t => t ? [t] : []));
      await advance();
      for (const t of command.targets) {
        const target = permitted.find(row => row.id === t.assignmentId);
        if (!target) throw new CorrespondenceError("گیرنده معتبر نیست.");
        await tx.correspondenceReferral.create({ data: { letterId, parentReferralId: parent.id, fromAssignmentId: actor.id, fromUserId: userId, targetAssignmentId: target.id, targetUserId: target.userId, targetName: target.user.fullName, targetUnit: target.organizationUnit.name, note: t.note, dueAt: t.dueAt ? new Date(t.dueAt) : null, kind: t.referralKind, priority: t.priority, status: t.referralKind === "INFORMATION" ? "INFORMATIONAL" : "PENDING" } });
        await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: actor.id, fromAssignmentId: actor.id, toAssignmentId: target.id, action: "PARALLEL_REFERRED", note: t.note } });
      }
    } else {
      const referral = await tx.correspondenceReferral.findFirst({ where: { id: command.referralId, letterId, targetUserId: userId } });
      if (!referral) throw new CorrespondenceError("پاراف در کارتابل شما نیست.", 403);
      const actor = await tx.employeeAssignment.findFirst({ where: { id: referral.targetAssignmentId, userId, ...active(now) }, select: { id: true } });
      if (!actor) throw new CorrespondenceError("مسئولیت فعال گیرنده معتبر نیست.", 403);
      if (referral.status !== "PENDING") throw new CorrespondenceError("این پاراف قبلاً پاسخ داده شده است.", 409);
      assertParallelVersion(command.expectedVersion, letter.version);
      if (command.kind === "REPLY") assertNoOpenReferrals(await tx.correspondenceReferral.count({ where: { letterId, parentReferralId: referral.id, status: "PENDING" } }));
      await advance();
      const changed = await tx.correspondenceReferral.updateMany({ where: { id: referral.id, letterId, targetUserId: userId, status: "PENDING" }, data: command.kind === "INTERIM_REPLY" ? { interimResponse: command.note, interimRepliedAt: now } : { status: "REPLIED", response: command.note, repliedAt: now } });
      if (changed.count !== 1) throw new CorrespondenceError("پاراف هم‌زمان تغییر کرده است.", 409);
      await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: actor.id, fromAssignmentId: actor.id, toAssignmentId: referral.fromAssignmentId, action: command.kind === "INTERIM_REPLY" ? "REFERRAL_INTERIM_REPLIED" : "REFERRAL_REPLIED", note: command.note } });
    }
    return { version: letter.version + 1 };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

/** A revision is an explicit pause, never a rejection or a final response. */
export async function reviseLetter(userId: string, letterId: string, raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new CorrespondenceError("درخواست اصلاح نامعتبر است.");
  const r = raw as Record<string, unknown>;
  const requesting = r.kind === "REQUEST";
  const submitting = r.kind === "RESUBMIT";
  const keys = requesting ? ["kind", "assignmentId", "expectedVersion", "note"] : ["kind", "assignmentId", "expectedVersion", "subject", "body"];
  if ((!requesting && !submitting) || Object.keys(r).length !== keys.length || keys.some(k => !Object.hasOwn(r, k)) || typeof r.assignmentId !== "string" || !r.assignmentId || typeof r.expectedVersion !== "number" || !Number.isSafeInteger(r.expectedVersion) || r.expectedVersion < 0) throw new CorrespondenceError("درخواست اصلاح نامعتبر است.");
  const assignmentId = r.assignmentId, expectedVersion = r.expectedVersion;
  const note = typeof r.note === "string" ? r.note.trim() : "";
  const subject = typeof r.subject === "string" ? r.subject.trim() : "";
  const body = typeof r.body === "string" ? r.body.trim() : "";
  if (requesting ? !note || note.length > 5000 : !subject || subject.length > 200 || !body || body.length > 20000) throw new CorrespondenceError("متن یا عنوان اصلاح نامعتبر است.");
  return withSerializationRetry(() => prisma.$transaction(async tx => {
    const now = new Date();
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId } });
    if (!letter || !letter.returnMode || letter.status !== "PENDING" || !letter.currentReviewerAssignmentId) throw new CorrespondenceError("نامه برای اصلاح در دسترس نیست.", 403);
    if (requesting ? letter.currentReviewerAssignmentId !== assignmentId || letter.senderUserId === userId : letter.senderUserId !== userId || letter.senderAssignmentId !== assignmentId) throw new CorrespondenceError("این اقدام در اختیار شما نیست.", 403);
    const actor = await tx.employeeAssignment.findFirst({ where: { id: assignmentId, userId, ...active(now) }, select: { id: true, userId: true } });
    if (!actor) throw new CorrespondenceError("انتصاب فعال معتبر نیست.", 403);
    if (letter.version !== expectedVersion || letter.returnStarted || letter.responseDeliveredAt || letter.revisionPending !== submitting) throw new CorrespondenceError("وضعیت یا نسخه نامه تغییر کرده است.", 409);
    assertRecordedPath(letter.routeStack, letter.senderAssignmentId, letter.currentReviewerAssignmentId);
    const participants = await recordedParticipants(tx, letter.routeStack);
    if (participants.find(row => row.id === letter.senderAssignmentId)?.userId !== letter.senderUserId) throw new CorrespondenceError("فرستنده ثبت‌شده معتبر نیست.", 409);
    // Manual referrals retain their existing revision restriction. Workflow branches are scoped to a review round.
    if (letter.workflowPlan == null && await tx.correspondenceReferral.count({ where: { letterId } })) throw new CorrespondenceError("اصلاح نامه دارای سابقه پاراف مستقل فعلاً مجاز نیست.", 409);
    let run: WorkflowRun | undefined;
    let restartedRun: WorkflowRun | undefined;
    let restartedDue: Date | null = null;
    if (letter.workflowPlan != null) {
      const { readWorkflowRun, validateRunPosition, deadlineFor, WORKFLOW_USE, WORKFLOW_STEP, MAX_WORKFLOW_ROUND } = await import("./workflow-run-policy");
      run = readWorkflowRun(letter.workflowPlan);
      const stage = validateRunPosition(run, letter);
      if (!stage || stage.parallelRecipients || (run.workflowRound??0)>=MAX_WORKFLOW_ROUND) throw new CorrespondenceError("اصلاح فقط در مرحله تک‌گیرنده باز و در محدوده تعداد دورهای مجاز ممکن است.",409);
      await checkWorkflowBranches(tx,letterId,run,letter.workflowStep);
      await assertWorkflowIdentities(tx, run, letter.routeStack);
      if (requesting) {
        if (stage.userId !== userId || stage.assignmentId !== actor.id) throw new CorrespondenceError("مسئول مرحله معتبر نیست.",403);
        await requireReturnGrant(tx,userId,actor.id,WORKFLOW_STEP);
      }
      // Check eligibility before pausing, and again before resuming. A changed manager never silently reroutes the letter.
      await requireReturnGrant(tx,run.senderUserId,run.senderAssignmentId,WORKFLOW_USE);
      const first = run.stages[0];
      const sender = await tx.employeeAssignment.findFirst({where:{id:run.senderAssignmentId,userId:run.senderUserId,...active(now)},select:{managerAssignmentId:true}});
      const firstReceiver = await tx.employeeAssignment.findFirst({where:{id:first.assignmentId,userId:first.userId,...active(now)},select:{id:true}});
      if (!sender || !firstReceiver) throw new CorrespondenceError("گیرنده یا فرستنده اولیه ثبت‌شده فعال یا معتبر نیست.",409);
      if (sender.managerAssignmentId !== first.assignmentId) {
        const allowed = await referralDirectory(tx,run.senderUserId,run.senderAssignmentId,null,now,new Set(),true);
        if (!allowed.some(row=>row.id===first.assignmentId && row.userId===first.userId)) throw new CorrespondenceError("مجوز ارسال به گیرنده اولیه کافی نیست.",403);
      }
      await requireReturnGrant(tx,first.userId,first.assignmentId,WORKFLOW_STEP);
      if (submitting) {
        // Retain the resolved assignments, published version and creation-time unit conditions.
        // A decision about the old text must be made anew; never carry a STANDARD skip forward.
        restartedRun = readWorkflowRun({...run,workflowRound:(run.workflowRound??0)+1,stages:run.stages.map(s=>s.reviewGate?{...s,reviewGate:"PENDING"}:s)});
        restartedDue = deadlineFor(restartedRun.stages[0],now);
      }
    }
    if (requesting) {
      await requireReturnGrant(tx, userId, actor.id, "correspondence.referral.request_revision");
      const firstReviewer = await tx.employeeAssignment.findFirst({ where: { id: letter.routeStack[1], ...active(now) }, select: { id: true, userId: true } });
      if (!firstReviewer || firstReviewer.userId === letter.senderUserId) throw new CorrespondenceError("گیرنده اولیه ثبت‌شده فعال یا معتبر نیست.", 409);
    }
    if (submitting && subject === letter.subject && body === letter.body) throw new CorrespondenceError("عنوان یا متن نامه را اصلاح کنید.", 400);
    const target = requesting ? letter.senderAssignmentId : letter.routeStack[1];
    const receiver = await tx.employeeAssignment.findFirst({ where: { id: target, ...active(now) }, select: { id: true, userId: true } });
    if (!receiver || receiver.userId === userId || (requesting && receiver.userId !== letter.senderUserId)) throw new CorrespondenceError("گیرنده ثبت‌شده فعال یا معتبر نیست.", 409);
    const changed = await tx.correspondenceLetter.updateMany({ where: { id: letterId, status: "PENDING", version: expectedVersion, revisionPending: submitting, currentReviewerAssignmentId: letter.currentReviewerAssignmentId }, data: requesting ? { revisionPending: true, ...(run ? { workflowDueAt: null } : {}), version: { increment: 1 } } : { revisionPending: false, subject, body, routeStack: [letter.senderAssignmentId, target], currentReviewerAssignmentId: target, ...(restartedRun ? { workflowPlan: restartedRun, workflowStep: 0, workflowDueAt: restartedDue } : {}), version: { increment: 1 } } });
    if (changed.count !== 1) throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است.", 409);
    await tx.correspondenceHistory.create({ data: { letterId, actorUserId: userId, actorAssignmentId: actor.id, fromAssignmentId: actor.id, toAssignmentId: target, action: requesting ? "REVISION_REQUESTED" : "REVISION_SUBMITTED", note: requesting ? note : null, revisionSnapshot: { subject: requesting ? letter.subject : subject, body: requesting ? letter.body : body, route: requesting ? letter.routeStack : [letter.senderAssignmentId, target], version: requesting ? expectedVersion : expectedVersion + 1, ...(run ? { workflow: requesting ? run : restartedRun!, workflowStep: requesting ? letter.workflowStep : 0, workflowDueAt: (requesting ? letter.workflowDueAt : restartedDue)?.toISOString() ?? null } : {}) } } });
    return { version: expectedVersion + 1 };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

/** Read-only oversight diagnostic. No action, reassignment, quota or history write. */
export type WorkflowHealth = {
  letterId: string; letterVersion: number; checkedAt: string;
  phase: "NOT_WORKFLOW" | "TERMINAL" | "INVALID" | "REVISION" | "STAGE" | "RETURN" | "CLOSE";
  stage: { index: number; total: number; title: string; parallel: boolean; pending: number } | null;
  deadline: { state: "NONE" | "UPCOMING" | "OVERDUE" | "INVALID"; dueAt: string | null };
  issues: { scope: "DATA" | "CURRENT" | "NEXT" | "RETURN" | "DEADLINE"; level: "BLOCKER" | "WARNING"; message: string; assignmentId?: string }[];
};
export async function inspectWorkflowHealth(letterId: string): Promise<WorkflowHealth> {
  return prisma.$transaction(tx => inspectWorkflowHealthInTransaction(tx, letterId, new Date()), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

async function inspectWorkflowHealthInTransaction(tx: Prisma.TransactionClient, letterId: string, now: Date): Promise<WorkflowHealth> {
    const letter = await tx.correspondenceLetter.findUnique({ where: { id: letterId }, select: { id:true, version:true, status:true, workflowPlan:true, workflowStep:true, workflowDueAt:true, senderAssignmentId:true, senderUserId:true, currentReviewerAssignmentId:true, routeStack:true, returnMode:true, priority:true, returnStarted:true, responseDeliveredAt:true, revisionPending:true } });
    if (!letter) throw new CorrespondenceError("نامه یافت نشد.", 404);
    const result: WorkflowHealth = { letterId, letterVersion: letter.version, checkedAt: now.toISOString(), phase: "NOT_WORKFLOW", stage: null, deadline: { state: "NONE", dueAt: null }, issues: [] };
    if (letter.workflowPlan == null) return result;
    if (letter.status !== "PENDING") { result.phase = "TERMINAL"; return result; }
    const { readWorkflowRun, validateRunPosition, WORKFLOW_STEP } = await import("./workflow-run-policy");
    const { WorkflowTemplateError } = await import("./workflow-template-policy");
    const { CorrespondencePolicyError } = await import("./policy");
    const add = (scope: WorkflowHealth["issues"][number]["scope"], message: string, assignmentId?: string, level: "BLOCKER" | "WARNING" = "BLOCKER") => {
      result.issues.push({ scope, level, message, ...(assignmentId ? { assignmentId } : {}) });
    };
    // Business failures are diagnostic findings; an unexpected database/runtime error must fail the request.
    const known = (error: unknown): error is Error => error instanceof CorrespondenceError || error instanceof WorkflowTemplateError || error instanceof CorrespondencePolicyError;
    const check = async (scope: "CURRENT" | "NEXT" | "RETURN", work: () => Promise<unknown>, assignmentId?: string) => {
      try { await work(); } catch (error) { if (!known(error)) throw error; add(scope, error.message, assignmentId); }
    };
    const requireActive = async (assignmentId: string, userId: string) => {
      const person = await tx.employeeAssignment.findFirst({ where: { id: assignmentId, userId, ...active(now) }, select: { id: true } });
      if (!person) throw new CorrespondenceError("انتصاب ثبت‌شده یا حساب کاربر فعال نیست.", 409);
    };
    let run: WorkflowRun, stage: RunStage | null, branches: Awaited<ReturnType<typeof checkWorkflowBranches>>;
    try {
      run = readWorkflowRun(letter.workflowPlan);
      stage = validateRunPosition(run, letter);
      await assertWorkflowIdentities(tx, run, letter.routeStack);
      branches = await checkWorkflowBranches(tx, letterId, run, letter.workflowStep);
      const pending = await tx.correspondenceReferral.count({ where: { letterId, status: "PENDING" } });
      if (pending !== branches.filter(b => b.status === "PENDING").length || (stage?.parallelRecipients ? pending === 0 : pending !== 0)) {
        throw new CorrespondenceError("وضعیت اصلاح یا شاخه‌های باز با مرحله ثبت‌شده سازگار نیست.", 409);
      }
    } catch (error) {
      if (!known(error)) throw error;
      result.phase = "INVALID";
      add("DATA", error.message);
      return result;
    }
    if (letter.revisionPending) {
      if (!stage || stage.parallelRecipients || letter.workflowDueAt != null) {
        result.phase = "INVALID";
        add("DATA", "وضعیت اصلاح با مسیر ثبت‌شده سازگار نیست.");
        return result;
      }
      result.phase = "REVISION";
      await check("CURRENT", async()=>{
        await requireActive(run.senderAssignmentId,run.senderUserId);
        await requireReturnGrant(tx,run.senderUserId,run.senderAssignmentId,"correspondence.referral.workflow_use");
      },run.senderAssignmentId);
      return result;
    }
    if (stage) {
      result.phase = "STAGE";
      const pending = stage.parallelRecipients ? branches.filter(b => b.status === "PENDING") : [];
      result.stage = { index: letter.workflowStep + 1, total: run.stages.length, title: stage.title, parallel: !!stage.parallelRecipients, pending: stage.parallelRecipients ? pending.length : 1 };
      const due = letter.workflowDueAt;
      if ((stage.dueHours === null) !== (due == null) || (due != null && !Number.isFinite(due.getTime()))) {
        result.deadline.state = "INVALID";
        add("DEADLINE", "مهلت ذخیره‌شده با تعریف مرحله سازگار نیست.", undefined, "WARNING");
      } else if (due) {
        result.deadline = { state: due <= now ? "OVERDUE" : "UPCOMING", dueAt: due.toISOString() };
        if (due <= now) add("DEADLINE", "مهلت مرحله گذشته است؛ این هشدار به معنای رد یا تأیید خودکار نیست.", undefined, "WARNING");
      }
      const actors = stage.parallelRecipients ? pending.map(b => ({ assignmentId: b.targetAssignmentId, userId: b.targetUserId })) : [stage];
      for (const actor of actors) await check("CURRENT", async () => {
        await requireActive(actor.assignmentId, actor.userId);
        await requireReturnGrant(tx, actor.userId, actor.assignmentId, WORKFLOW_STEP);
      }, actor.assignmentId);
      // The coordinator must remain eligible when the final parallel approval activates the next step.
      if (stage.parallelRecipients) await check("NEXT", async () => {
        await requireActive(stage.assignmentId, stage.userId);
        await requireReturnGrant(tx, stage.userId, stage.assignmentId, WORKFLOW_STEP);
      }, stage.assignmentId);
      const next=run.stages[letter.workflowStep+1];
      if(next?.reviewGate==="PENDING"){
        add("NEXT","نتیجه بررسی هنوز تعیین نشده؛ گروه تکمیلی فقط در صورت انتخاب آن فعال می‌شود.",undefined,"WARNING");
        try{await nextWorkflowTargets(tx,run,letter.workflowStep,{id:stage.assignmentId,userId:stage.userId},next,now);}catch(error){if(!known(error))throw error;add("NEXT",error.message,undefined,"WARNING");}
        await check("NEXT",async()=>{await nextWorkflowTargets(tx,run,letter.workflowStep,{id:stage.assignmentId,userId:stage.userId},run.stages[letter.workflowStep+2],now);});
      }else await check("NEXT", async () => {
        await nextWorkflowTargets(tx, run, letter.workflowStep, { id: stage.assignmentId, userId: stage.userId }, next, now);
      });
      return result;
    }
    result.phase = letter.responseDeliveredAt ? "CLOSE" : "RETURN";
    const reviewerId = letter.currentReviewerAssignmentId;
    const reviewer = run.stages.find(s => s.assignmentId === reviewerId);
    if (!reviewer) { result.phase = "INVALID"; add("DATA", "مسئول ثبت‌شده بازگشت معتبر نیست."); return result; }
    await check("CURRENT", async () => {
      await requireActive(reviewer.assignmentId, reviewer.userId);
      await requireReturnGrant(tx, reviewer.userId, reviewer.assignmentId, result.phase === "CLOSE" ? "correspondence.close" : returnPermission(run.returnMode));
    }, reviewer.assignmentId);
    if (result.phase === "RETURN") {
      const candidates = returnCandidates(run.returnMode, letter.routeStack);
      const available = await tx.employeeAssignment.findMany({ where: { id: { in: candidates }, ...active(now) }, select: { id: true, userId: true } });
      const unavailable = candidates.filter(id => !available.some(a => a.id === id));
      if (unavailable.length === candidates.length) add("RETURN", "هیچ گیرنده فعال در مسیر مجاز بازگشت وجود ندارد.");
      else for (const id of unavailable) add("RETURN", "این گیرنده بازگشت فعال نیست؛ مقصدهای مجاز دیگر ممکن است قابل استفاده باشند.", id, "WARNING");
    }
    return result;
}

// Internal bounded diagnostic for an already-authorized oversight feed. Share the
// caller's repeatable snapshot; do not open nested transactions or publish raw issues.
export const WORKFLOW_ALERT_SCAN_LIMIT = 10;
export async function scanWorkflowAlerts(tx: Prisma.TransactionClient, now: Date) {
  const rows = await tx.correspondenceLetter.findMany({
    where: { status: "PENDING", workflowPlan: { not: Prisma.AnyNull } },
    select: { id: true, subject: true, updatedAt: true },
    orderBy: [{ workflowDueAt: { sort: "asc", nulls: "last" } }, { updatedAt: "asc" }, { id: "asc" }],
    take: WORKFLOW_ALERT_SCAN_LIMIT + 1,
  });
  const alerts: { id: string; subject: string; updatedAt: Date; version: number; phase: WorkflowHealth["phase"]; blockers: WorkflowHealth["issues"]; overdue: boolean }[] = [];
  for (const row of rows.slice(0, WORKFLOW_ALERT_SCAN_LIMIT)) {
    const health = await inspectWorkflowHealthInTransaction(tx, row.id, now);
    if (health.phase === "NOT_WORKFLOW" || health.phase === "TERMINAL") continue;
    const blockers = health.issues.filter(issue => issue.level === "BLOCKER");
    const overdue = health.phase === "STAGE" && health.deadline.state === "OVERDUE";
    if (blockers.length || overdue) alerts.push({ ...row, version: health.letterVersion, phase: health.phase, blockers, overdue });
  }
  return { alerts, limited: rows.length > WORKFLOW_ALERT_SCAN_LIMIT };
}

/** Exception administration is independent of letter participation. Audit entries
 * deliberately do not create CorrespondenceHistory actors/recipients (which grant visibility). */
async function recoveryContext(tx:Prisma.TransactionClient,userId:string,letterId:string,now:Date) {
  const {WORKFLOW_RECOVER}=await import("./workflow-recovery-policy");
  const grant=await checkPermission({userId,permission:"correspondence.oversight.view"},tx);
  const actorId=grant.activeAssignmentId;
  if(!actorId||!grant.allowed||grant.isSystemAdmin||!grant.scopes.includes("ALL"))throw new CorrespondenceError("مجوز مستقل نظارت و رفع توقف لازم است.",403);
  const actor=await tx.employeeAssignment.findFirst({where:{id:actorId,userId,...active(now)},select:{id:true}});
  if(!actor)throw new CorrespondenceError("انتصاب فعال لازم است.",403);
  await requireReturnGrant(tx,userId,actorId,"correspondence.oversight.view");
  await requireReturnGrant(tx,userId,actorId,WORKFLOW_RECOVER);
  const letter=await tx.correspondenceLetter.findUnique({where:{id:letterId}});
  if(!letter)throw new CorrespondenceError("نامه یافت نشد.",404);
  if(letter.workflowPlan==null||letter.status!=="PENDING"||letter.revisionPending||letter.returnStarted||letter.responseDeliveredAt)throw new CorrespondenceError("رفع توقف فقط در مرحله الزامی باز ممکن است.",409);
  const {readWorkflowRun,validateRunPosition}=await import("./workflow-run-policy");
  const run=readWorkflowRun(letter.workflowPlan), stage=validateRunPosition(run,letter);
  if(!stage)throw new CorrespondenceError("مراحل الزامی پایان یافته‌اند.",409);
  await assertWorkflowIdentities(tx,run,letter.routeStack);
  const rows=await checkWorkflowBranches(tx,letterId,run,letter.workflowStep);
  const pending=rows.filter(r=>r.status==="PENDING");
  if(await tx.correspondenceReferral.count({where:{letterId,status:"PENDING"}})!==pending.length||(stage.parallelRecipients?!pending.length:pending.length!==0))throw new CorrespondenceError("سوابق مراحل باز معتبر نیست.",409);
  return {actorId,letter,run,stage,pending};
}
async function blockedNext(tx:Prisma.TransactionClient,run:WorkflowRun,step:number,stage:RunStage,now:Date) {
  const next=run.stages[step+1];
  if(!next||next.parallelRecipients)return false;
  try{await nextWorkflowTargets(tx,run,step,{id:stage.assignmentId,userId:stage.userId},next,now);return false;}
  catch(error){if(error instanceof CorrespondenceError)return true;throw error;}
}
async function recoveryCandidates(tx:Prisma.TransactionClient,run:WorkflowRun,step:number,stage:RunStage,now:Date) {
  const {stageRecipients,WORKFLOW_STEP}=await import("./workflow-run-policy");
  const coordinator=await tx.employeeAssignment.findFirst({where:{id:stage.assignmentId,userId:stage.userId,...active(now)},select:{id:true}});
  if(!coordinator)return [];
  await requireReturnGrant(tx,stage.userId,stage.assignmentId,WORKFLOW_STEP);
  if(!await blockedNext(tx,run,step,stage,now))return [];
  const used=new Set([run.senderUserId,...run.stages.flatMap(s=>stageRecipients(s).map(p=>p.userId))]);
  const candidates=await referralDirectory(tx,stage.userId,stage.assignmentId,run.senderUserId,now,used);
  if(candidates.length>2000)throw new CorrespondenceError("فهرست جایگزین بیش از ظرفیت است.",409);
  // The complete future route and grants are revalidated when saving.
  return candidates.map(p=>({id:p.id,name:p.user.fullName,unit:p.organizationUnit.name}));
}
export async function getWorkflowRecovery(userId:string,letterId:string) {
  return prisma.$transaction(async tx=>{
    const now=new Date();const {letter,run,stage,pending}=await recoveryContext(tx,userId,letterId,now);
    const due=letter.workflowDueAt;
    const canExtend=stage.dueHours!==null&&due!=null&&Number.isFinite(due.getTime())&&pending.every(r=>r.dueAt?.getTime()===due.getTime());
    const candidates=await recoveryCandidates(tx,run,letter.workflowStep,stage,now).catch(error=>{if((error instanceof CorrespondenceError&&error.statusCode===403)||error instanceof CorrespondencePolicyError)return [];throw error;});
    const audit=await tx.organizationAuditLog.findMany({where:{entityType:"CorrespondenceWorkflowRecovery",entityId:letterId},orderBy:[{createdAt:"desc"},{id:"desc"}],take:20,select:{id:true,action:true,createdAt:true,actorUserId:true,beforeData:true,afterData:true}});
    return {letterId,version:letter.version,canExtend,dueAt:due?.toISOString()??null,candidates,nextTitle:run.stages[letter.workflowStep+1]?.title??null,audit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}
export async function recoverWorkflow(userId:string,letterId:string,raw:unknown) {
  const {parseRecoveryCommand,replaceNextRecipient}=await import("./workflow-recovery-policy");
  const command=parseRecoveryCommand(raw);
  return withSerializationRetry(()=>prisma.$transaction(async tx=>{
    const now=new Date();const {actorId,letter,run,stage,pending}=await recoveryContext(tx,userId,letterId,now);
    if(letter.version!==command.expectedVersion)throw new CorrespondenceError("نسخه نامه تغییر کرده است؛ دوباره دریافت کنید.",409);
    const {WORKFLOW_STEP}=await import("./workflow-run-policy");
    const before={version:letter.version,step:letter.workflowStep,dueAt:letter.workflowDueAt?.toISOString()??null,plan:run};
    let plan=run,dueAt=letter.workflowDueAt;
    if(command.kind==="EXTEND_DEADLINE"){
      if(stage.dueHours===null||!dueAt||!Number.isFinite(dueAt.getTime())||pending.some(r=>r.dueAt?.getTime()!==dueAt!.getTime()))throw new CorrespondenceError("مهلت مرحله معتبر نیست.",409);
      // Extend from the later of now or the existing deadline, maximum 7 days per change.
      dueAt=new Date(Math.max(now.getTime(),dueAt.getTime())+command.hours*3600000);
    }else{
      const candidates=await recoveryCandidates(tx,run,letter.workflowStep,stage,now);
      if(!candidates.some(p=>p.id===command.assignmentId))throw new CorrespondenceError("مسیر فعلی قابل اقدام است یا جایگزین مجاز نیست.",409);
      const person=await tx.employeeAssignment.findFirst({where:{id:command.assignmentId,...active(now)},select:{id:true,userId:true}});
      if(!person)throw new CorrespondenceError("جایگزین فعال نیست.",409);
      plan=replaceNextRecipient(run,letter.workflowStep,{assignmentId:person.id,userId:person.userId});
      // Revalidate every future transition using the original actors and exact destination rules.
      for(let i=letter.workflowStep;i<plan.stages.length-1;i++){
        const from=plan.stages[i];
        await requireReturnGrant(tx,from.userId,from.assignmentId,WORKFLOW_STEP);
        await nextWorkflowTargets(tx,plan,i,{id:from.assignmentId,userId:from.userId},plan.stages[i+1],now);
      }
      const main=plan.stages.filter(s=>!s.parallelRecipients),last=main[main.length-1];
      for(const s of plan.returnMode==="DIRECT"?[last]:main)await requireReturnGrant(tx,s.userId,s.assignmentId,returnPermission(plan.returnMode));
      for(const s of plan.returnMode==="DIRECT"?[last]:plan.returnMode==="CHAIN"?[main[0]]:main)await requireReturnGrant(tx,s.userId,s.assignmentId,"correspondence.close");
    }
    const changed=await tx.correspondenceLetter.updateMany({where:{id:letterId,status:"PENDING",version:command.expectedVersion,currentReviewerAssignmentId:stage.assignmentId},data:{version:{increment:1},...(command.kind==="EXTEND_DEADLINE"?{workflowDueAt:dueAt}:{workflowPlan:plan})}});
    if(changed.count!==1)throw new CorrespondenceError("نامه هم‌زمان تغییر کرده است.",409);
    if(command.kind==="EXTEND_DEADLINE"&&pending.length){const updated=await tx.correspondenceReferral.updateMany({where:{letterId,workflowRound:run.workflowRound??0,status:"PENDING",id:{in:pending.map(r=>r.id)}},data:{dueAt}});if(updated.count!==pending.length)throw new CorrespondenceError("شاخه‌های باز هم‌زمان تغییر کرده‌اند.",409);}
    await tx.organizationAuditLog.create({data:{actorUserId:userId,entityType:"CorrespondenceWorkflowRecovery",entityId:letterId,action:command.kind,beforeData:before,afterData:{version:letter.version+1,step:letter.workflowStep,dueAt:dueAt?.toISOString()??null,plan,actorAssignmentId:actorId,reason:command.reason}}});
    return {letterId,version:letter.version+1};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable}));
}
