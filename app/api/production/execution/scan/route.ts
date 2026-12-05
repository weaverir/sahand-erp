import { NextRequest } from "next/server";
import { prisma } from "@/libs/prisma";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeRequest } from "@/modules/auth/auth.middleware";
import { KIT_QR_PATTERN, QR_PATTERN, type Unit } from "@/modules/production/execution-policy";
import { projectTransferCustody } from "@/modules/production/transfer-custody-policy";
import { exactTransfer } from "@/modules/production/routing-policy";

/** A physical pack keeps its KIT QR across all routing steps. STN QR is read-only legacy compatibility. */
export async function GET(request: NextRequest) {
  try {
    const { user } = await authorizeRequest(request, "production.work_order.view");
    const code = request.nextUrl.searchParams.get("code") ?? "";
    if (!QR_PATTERN.test(code) || request.nextUrl.searchParams.size !== 1) return errorResponse("کد QR معتبر نیست.", 400);
    return await prisma.$transaction(async tx => {
      const legacy = !KIT_QR_PATTERN.test(code)
        ? await tx.productionStationHandoff.findUnique({ where: { qrCode: code }, select: { kit: { select: { qrCode: true } } } })
        : null;
      const kit = await tx.materialIssueKit.findUnique({
        where: { qrCode: legacy?.kit.qrCode ?? code },
        select: {
          id: true, qrCode: true, sequence: true, status: true, receiverUserId: true,
          workOrderId: true, targetFinishedPieces: true,
          workOrder: { select: { status: true, orderNumber: true, routingVersion: {
            select: { steps: { orderBy: { sequence: "asc" }, select: { id: true, sequence: true, operationName: true, workCenterCode: true, inputUnit: true, outputUnit: true, incomingMultiplier: true } } },
          } } },
        },
      });
      if (!kit || kit.status !== "ACCEPTED") return errorResponse("پک تولیدی تحویل‌شده پیدا نشد.", 404);
      const handoffs = await tx.productionStationHandoff.findMany({
        where: { kitId: kit.id }, orderBy: { sequence: "desc" }, take: 1,
        select: {
          id: true, sequence: true, status: true, inputUnit: true, inputQuantity: true,
          outputUnit: true, goodQuantity: true, rejectedQuantity: true, notes: true, acceptedByUserId: true, offeredByUserId: true,
          routingStep: { select: { operationName: true, operatorReview: true, requiresQC: true } },
          assignment: { select: {
            operatorUserId: true, session: { select: { supervisorUserId: true } },
            machine: { select: { name: true, code: true } },
          } },
        },
      });
      const current = handoffs[0] ?? null;
      const isSupervisor = current ? current.assignment.session.supervisorUserId === user.id : kit.receiverUserId === user.id;
      const isOperator = current?.assignment.operatorUserId === user.id;
      const isSender = current?.offeredByUserId === user.id && current.status === "OFFERED";
      const now = new Date();
      const steps = kit.workOrder.routingVersion.steps;
      const currentIndex = current ? steps.findIndex(step => step.sequence === current.sequence) : -1;
      const index = currentIndex + 1;
      const routeValid = !current || currentIndex >= 0;
      const activeOrder = ["RELEASED", "IN_PROGRESS"].includes(kit.workOrder.status);
      const following = routeValid && activeOrder ? steps[index] ?? null : null;
      const peerAssignment = current?.status === "SUBMITTED" && current.routingStep.operatorReview && !current.routingStep.requiresQC && following && !isOperator
        ? await tx.productionMachineAssignment.findFirst({ where: { operatorUserId: user.id, OR: [{routingStepId: following.id}, {routingStepId: null, machine: {managedAssignments:false}}], session: { workOrderId: kit.workOrderId, startsAt: { lte: now }, endsAt: { gt: now } }, machine: { status: "ACTIVE", ...(following.workCenterCode ? { workCenterCode: following.workCenterCode } : {}) } }, select: { id: true } }) : null;
      if (!isSupervisor && !isOperator && !isSender && !peerAssignment) return errorResponse("این پک به حساب شما اختصاص ندارد.", 404);
      // Same snapshot as the scan; only existing authorized participants see material and custody evidence.
      const evidence = await tx.materialIssueKit.findUnique({
        where: { id: kit.id }, select: {
          issuedAt: true, acceptedAt: true, receiver: { select: { id: true, fullName: true } },
          lines: { orderBy: { lineNumber: "asc" }, take: 101, select: { id: true, itemId: true, quantity: true, item: { select: { sku: true, name: true, baseUnit: true } }, batch: { select: { batchNumber: true } } } },
          stationHandoffs: { orderBy: { sequence: "asc" }, take: 31, select: {
            id: true, sequence: true, routingStepId: true, status: true, acceptedByUserId: true, acceptedAt: true,
            offeredBy: { select: { id: true, fullName: true } },
            assignment: { select: { operator: { select: { id: true, fullName: true } }, session: { select: { supervisor: { select: { id: true, fullName: true } } } } } },
            materialReports: { orderBy: { revision: "desc" }, take: 1, select: {
              status: true, reportedByUserId: true, reviewedByUserId: true, reviewedAt: true,
              lines: { take: 101, select: { kitLineId: true, consumedQuantity: true, scrapQuantity: true, observedRemaining: true } },
            } },
          } },
          materialReturns: { orderBy: { revision: "desc" }, take: 1, select: { status: true } },
          finishedReceipts: { orderBy: { revision: "desc" }, take: 1, select: { status: true } },
        },
      });
      let custody: ReturnType<typeof projectTransferCustody> | null = null;
      try {
        if (evidence) {
          const person = (p: { id: string; fullName: string }) => ({ id: p.id, name: p.fullName });
          custody = projectTransferCustody({
            receiver: person(evidence.receiver), issuedAt: evidence.issuedAt, acceptedAt: evidence.acceptedAt, steps,
            materials: evidence.lines.map(l => ({ id: l.id, itemId: l.itemId, sku: l.item.sku, name: l.item.name, batch: l.batch.batchNumber, unit: l.item.baseUnit, quantity: l.quantity.toString() })),
            stages: evidence.stationHandoffs.map(h => {
              const r = h.materialReports[0];
              return { id: h.id, stepId: h.routingStepId, sequence: h.sequence, status: h.status, sender: person(h.offeredBy), operator: person(h.assignment.operator), supervisor: person(h.assignment.session.supervisor), acceptedBy: h.acceptedByUserId, acceptedAt: h.acceptedAt,
                report: r ? { status: r.status, reporter: r.reportedByUserId, reviewer: r.reviewedByUserId, reviewedAt: r.reviewedAt, lines: r.lines.map(l => ({ kitLineId: l.kitLineId, consumedQuantity: l.consumedQuantity.toString(), scrapQuantity: l.scrapQuantity.toString(), observedRemaining: l.observedRemaining.toString() })) } : null };
            }), returnState: evidence.materialReturns[0]?.status ?? null, receiptState: evidence.finishedReceipts[0]?.status ?? null,
          });
        }
      } catch { /* Missing or inconsistent historical evidence must not produce an invented balance. */ }
      // Existing authorized participants may see the QC gate, not inspector identity or notes.
      const qcStep = current ? await tx.routingStep.findFirst({ where: { stationHandoffs: { some: { id: current.id } } }, select: { independentQcRequired: true, qualityPlan: { select: { required: true } } } }) : null;
      const qcEvidence = current && qcStep?.qualityPlan ? await tx.productionQualityInspection.findFirst({ where: { handoffId: current.id }, orderBy: { revision: "desc" }, select: { released: true, proposedGood: true, proposedRejected: true } }) : null;
      const quality = qcStep && (qcStep.independentQcRequired || qcStep.qualityPlan) ? {
        state: qcEvidence ? (qcEvidence.released ? "RELEASED" : "HELD") : (qcStep.independentQcRequired || qcStep.qualityPlan?.required ? "PENDING" : "OPTIONAL"),
        goodQuantity: qcEvidence?.released ? qcEvidence.proposedGood.toString() : null,
        rejectedQuantity: qcEvidence?.released ? qcEvidence.proposedRejected.toString() : null,
      } : null;
      const canSend = activeOrder && routeValid && (!current ? isSupervisor : isOperator && current.acceptedByUserId === user.id);
      const ready = !current || current.status === "VERIFIED";
      let signed = true;
      if (current?.status === "VERIFIED") {
        const latestReport = await tx.productionMaterialReport.findFirst({
          where: { handoffId: current.id }, orderBy: { revision: "desc" }, select: { status: true },
        });
        signed = latestReport?.status === "VERIFIED";
      }
      let transferIssue: string | null = null;
      const candidate = canSend && ready && signed ? following : null;
      let nextInput: { quantity: string; unit: string } | null = null;
      if (candidate && !current && candidate.inputUnit === "PIECE") {
        nextInput = { quantity: String(kit.targetFinishedPieces), unit: "PIECE" };
      } else if (candidate && current?.status === "VERIFIED" && current.goodQuantity) {
        try {
          const quantity = candidate.inputUnit
            ? exactTransfer(current.goodQuantity.toString(), current.outputUnit as Unit, candidate.inputUnit,
              candidate.incomingMultiplier?.toString() ?? null)
            : current.goodQuantity.toString();
          nextInput = { quantity, unit: candidate.inputUnit ?? current.outputUnit };
        } catch (error) {
          transferIssue = error instanceof Error ? error.message : "قانون تبدیل واحد معتبر نیست.";
        }
      }
      if (candidate && current && !nextInput && !transferIssue) transferIssue = "خروجی معتبر برای انتقال ثبت نشده است.";
      const nextStep = transferIssue ? null : candidate;
      const assignments = nextStep ? await tx.productionMachineAssignment.findMany({
        where: {
          session: { workOrderId: kit.workOrderId, endsAt: { gt: now }, ...(!current ? { supervisorUserId: user.id } : { startsAt: { lte: now } }) },
          operatorUserId: { not: user.id },
          OR: [{routingStepId: nextStep.id}, {routingStepId: null, machine: {managedAssignments:false}}],
          operator: { isActive: true, accessLevel: "ERP" },
          machine: { status: "ACTIVE", ...(nextStep.workCenterCode ? { workCenterCode: nextStep.workCenterCode } : {}) },
        },
        select: { id: true, machine: { select: { name: true, code: true } }, operator: { select: { fullName: true } } },
        take: 30,
      }) : [];
      const payload = {
        kitId: kit.id, qrCode: kit.qrCode, sequence: kit.sequence,
        orderNumber: kit.workOrder.orderNumber, targetFinishedPieces: kit.targetFinishedPieces,
        isSupervisor, isOperator, isSender, canSend, peerAssignmentId: peerAssignment?.id ?? null,
        current: current ? {
          ...current, qrCode: kit.qrCode,
          inputQuantity: current.inputQuantity.toString(),
          goodQuantity: current.goodQuantity?.toString() ?? null,
          rejectedQuantity: current.rejectedQuantity?.toString() ?? null,
        } : null,
        nextStep: nextStep ? { ...nextStep, incomingMultiplier: nextStep.incomingMultiplier?.toString() ?? null } : null, assignments,
        nextInput, quality, custody,
        blockedReason: transferIssue ? transferIssue : !signed ? "گزارش مصرف و مانده ایستگاه قبلی هنوز تأیید نشده است." :
          !ready ? (current?.status === "OFFERED" ? "در انتظار اسکن و تأیید دریافت توسط اپراتور مقصد." : "ابتدا دریافت، خروجی و کنترل مرحله جاری را تکمیل کنید.") : null,
        completed: routeValid && ready && signed && index === steps.length,
      };
      const response = successResponse(payload);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }, { isolationLevel: "RepeatableRead", timeout: 20000 });
  } catch (error) { return authExceptionResponse(error, "استعلام QR پک تولید ممکن نشد."); }
}
