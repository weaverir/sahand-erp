import { faceMatchEnabled, secureAttendanceRequest } from "@/libs/attendance/face-match-policy";

import { NextRequest } from "next/server";

import {
  AttendanceChallengeStatus,
  AttendanceEventType,
  AttendanceVerificationStatus,
  AttendanceVerificationType,
  Prisma,
} from "@/generated/prisma/client";

import { applyVerifiedLeaveReturn } from "@/modules/attendance/leave-early-return-service";
import { DailyShiftResolutionError, resolveDailyAttendanceShift } from "@/modules/attendance/daily-shift-resolver";
import { matchesAttendanceShiftSnapshot } from "@/modules/attendance/attendance-shift-snapshot";
import { decideAttendancePunch } from "@/modules/attendance/attendance-punch-policy";
import { prisma } from "@/libs/prisma";
import { decryptReferenceImage } from "@/libs/attendance/biometric-crypto";

import {
  FaceProviderUnavailableError,
  FaceVerificationRejectedError,
  verifyLiveFace,
} from "@/libs/attendance/face-verification";

import {
  errorResponse,
  successResponse,
} from "@/libs/api-response";

import {
  assertSameOriginRequest,
  authorizeRequest,
  RequestOriginError,
} from "@/modules/auth/auth.middleware";

import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";

import {
  calculateDistanceMeters,
  getApiError,
  getRequestIp,
  getWorkDate,
  isPlainObject,
  safeHexEqual,
  sha256,
} from "@/modules/attendance/attendance-utils";

import {
  calculateAttendance,
  type AttendancePunch,
} from "@/modules/attendance/attendance-calculator";

import { MAX_GPS_ACCURACY_METERS, effectiveGeofenceRadius, freshGps, geofenceAllows, validGpsAccuracy, validGpsCoordinates } from "@/modules/attendance/mobile-geofence-policy";
import { assertAttendanceIntervalWritable } from "@/modules/attendance/monthly-period-write-guard";
import { ClosedMonthlyPeriodError } from "@/modules/attendance/monthly-period-lock-policy";
import { getTehranWorkDateBounds } from "@/modules/attendance/tehran-work-date-bounds";

class VerifyError extends Error {
  constructor(
    message: string,
    public statusCode = 400
  ) {
    super(message);
    this.name = "VerifyError";
  }
}

type VerifyBody = {
  nonce: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  gpsTimestamp: number;
  liveSessionToken: string;
};

function parseBody(value: unknown): VerifyBody {
  if (!isPlainObject(value)) {
    throw new VerifyError("اطلاعات درخواست معتبر نیست.");
  }

  const {
    nonce,
    latitude,
    longitude,
    accuracyMeters,
    gpsTimestamp,
    liveSessionToken,
  } = value;

  if (
    typeof nonce !== "string" ||
    nonce.length < 30 ||
    nonce.length > 100
  ) {
    throw new VerifyError("چالش امنیتی معتبر نیست.");
  }

  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new VerifyError("مختصات GPS معتبر نیست.");
  }

  if (
    !validGpsAccuracy(accuracyMeters)
  ) {
    throw new VerifyError(
      `دقت GPS کافی نیست؛ خطای موقعیت باید حداکثر ${MAX_GPS_ACCURACY_METERS} متر باشد.`,
      422
    );
  }

  if (typeof gpsTimestamp !== "number" || !freshGps(gpsTimestamp, Date.now())) {
    throw new VerifyError("زمان موقعیت GPS تازه و معتبر نیست.", 422);
  }

  if (
    typeof liveSessionToken !== "string" ||
    liveSessionToken.length < 20 ||
    liveSessionToken.length > 5000
  ) {
    throw new VerifyError(
      "توکن نشست زنده چهره معتبر نیست."
    );
  }

  return {
    nonce,
    latitude,
    longitude,
    accuracyMeters,
    gpsTimestamp,
    liveSessionToken,
  };
}

async function failChallenge(
  id: string,
  reason: string
) {
  await prisma.attendanceChallenge.updateMany({
    where: {
      id,
      status: AttendanceChallengeStatus.OPEN,
      consumedAt: null,
    },
    data: {
      status: AttendanceChallengeStatus.FAILED,
      failedAt: new Date(),
      failureReason: reason.slice(0, 200),
    },
  });
}

function previousDate(workDate: Date): Date {
  const result = new Date(workDate);
  result.setUTCDate(result.getUTCDate() - 1);
  return result;
}

function handleError(error: unknown) {
  if (
    error instanceof VerifyError ||
    error instanceof ClosedMonthlyPeriodError ||
    error instanceof RequestOriginError ||
    error instanceof AuthError ||
    error instanceof PermissionDeniedError ||
    error instanceof FaceProviderUnavailableError ||
    error instanceof FaceVerificationRejectedError
  ) {
    return errorResponse(
      error.message,
      error.statusCode
    );
  }

  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2034" ||
      error.code === "P2002")
  ) {
    return errorResponse(
      "اطلاعات تردد هم‌زمان تغییر کرده است. دوباره تلاش کنید.",
      409
    );
  }

  const parsed = getApiError(error);

  console.error("[ATTENDANCE_VERIFY]", error instanceof Error ? error.name : "UnknownError");

  return errorResponse(
    parsed.message,
    parsed.statusCode
  );
}

export async function POST(
  request: NextRequest,
  context: {
    params: Promise<{ challengeId: string }>;
  }
) {
  let challengeId = "";
  let ownedChallenge = false;

  if (!faceMatchEnabled()) return Response.json({ error: "ثبت تردد با تطبیق چهره غیرفعال است." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  if (!secureAttendanceRequest(request)) return Response.json({ error: "اتصال HTTPS معتبر لازم است." }, { status: 403, headers: { "Cache-Control": "no-store, private" } });
  try {
    assertSameOriginRequest(request);

    challengeId =
      (await context.params).challengeId;

    if (
      !challengeId ||
      challengeId.length > 100
    ) {
      throw new VerifyError(
        "شناسه چالش معتبر نیست.",
        404
      );
    }

    const challenge =
      await prisma.attendanceChallenge.findUnique({
        where: { id: challengeId },
      });

    if (!challenge) {
      throw new VerifyError(
        "چالش پیدا نشد.",
        404
      );
    }

    const auth = await authorizeRequest(
      request,
      "attendance.attendance.create",
      challenge.employeeAssignmentId
    );

    if (challenge.userId !== auth.user.id) {
      throw new VerifyError(
        "چالش پیدا نشد.",
        404
      );
    }

    ownedChallenge = true;
    if (
      challenge.status !==
        AttendanceChallengeStatus.OPEN ||
      challenge.consumedAt
    ) {
      throw new VerifyError(
        "چالش قبلاً استفاده شده یا معتبر نیست.",
        409
      );
    }

    const now = new Date();

    if (challenge.expiresAt <= now) {
      await prisma.attendanceChallenge.updateMany({
        where: {
          id: challenge.id,
          status: AttendanceChallengeStatus.OPEN,
        },
        data: {
          status: AttendanceChallengeStatus.EXPIRED,
          failureReason: "CHALLENGE_EXPIRED",
        },
      });

      throw new VerifyError(
        "مهلت درخواست تمام شده است؛ دوباره شروع کنید.",
        410
      );
    }

    const body = parseBody(
      await request.json().catch(() => null)
    );

    if (
      !safeHexEqual(
        challenge.nonceHash,
        sha256(body.nonce)
      )
    ) {
      await failChallenge(
        challenge.id,
        "INVALID_NONCE"
      );

      throw new VerifyError(
        "اعتبار چالش امنیتی تأیید نشد.",
        403
      );
    }

    const assignment =
      await prisma.employeeAssignment.findFirst({
        where: {
          id: challenge.employeeAssignmentId,
          userId: auth.user.id,
          status: "ACTIVE",
          startDate: { lte: now },
          OR: [
            { endDate: null },
            { endDate: { gt: now } },
          ],
        },
        include: {
          location: true,
          organizationUnit: {
            include: {
              location: true,
            },
          },
        },
      });

    if (!assignment) {
      await failChallenge(
        challenge.id,
        "ASSIGNMENT_INACTIVE"
      );

      throw new VerifyError(
        "مسئولیت سازمانی فعال نیست.",
        403
      );
    }

    const location =
      assignment.location ??
      assignment.organizationUnit.location;

    if (
      !location ||
      location.status !== "ACTIVE" ||
      !location.geofenceEnabled ||
      location.latitude === null ||
      location.longitude === null ||
      !validGpsCoordinates(Number(location.latitude), Number(location.longitude)) ||
      location.geofenceRadiusMeters <= 0
    ) {
      await failChallenge(
        challenge.id,
        "LOCATION_NOT_CONFIGURED"
      );

      throw new VerifyError(
        "محدوده حضور معتبر پیکربندی نشده است.",
        409
      );
    }

    const distance = calculateDistanceMeters(
      body.latitude,
      body.longitude,
      Number(location.latitude),
      Number(location.longitude)
    );

    const radius = effectiveGeofenceRadius(location.geofenceRadiusMeters);
    if (!geofenceAllows(distance, body.accuracyMeters, radius)) {
      await failChallenge(
        challenge.id,
        "OUTSIDE_OR_UNCERTAIN_GEOFENCE"
      );

      throw new VerifyError(
        `خارج از محدوده مجاز؛ فاصله ${distance.toFixed(1)} متر و شعاع مجاز ${radius} متر است.`,
        403
      );
    }

    const faceProfile =
      await prisma.faceIdentityProfile.findUnique({
        where: {
          userId: auth.user.id,
        },
      });

    if (
      !faceProfile ||
      !faceProfile.isActive ||
      !faceProfile.consentAcceptedAt || faceProfile.consentVersion !== "attendance-face-v1" || faceProfile.referenceImageMimeType !== "image/jpeg"
    ) {
      throw new VerifyError(
        "تصویر مرجع یا رضایت ثبت‌شده برای احراز چهره وجود ندارد.",
        409
      );
    }

    let referenceImage: Buffer;

    try {
      referenceImage = decryptReferenceImage({
        encrypted:
          faceProfile.referenceImageEncrypted,
        iv: faceProfile.referenceImageIv,
        authTag:
          faceProfile.referenceImageAuthTag,
        keyVersion:
          faceProfile.encryptionKeyVersion,
      });
    } catch {
      throw new VerifyError(
        "بازیابی امن تصویر مرجع ممکن نیست.",
        503
      );
    }

    const face = await (async () => {
      try { return await verifyLiveFace({
      challengeId: challenge.id,
      challengeNonce: body.nonce,
      userId: auth.user.id,
      action: challenge.action,
      liveSessionToken:
        body.liveSessionToken,
      referenceImage,
      referenceImageMimeType:
        faceProfile.referenceImageMimeType,
      }); } finally { referenceImage.fill(0); }
    })();

    const today = getWorkDate(now);

    const eventType =
      challenge.action === "CHECK_IN"
        ? AttendanceEventType.CHECK_IN
        : AttendanceEventType.CHECK_OUT;

    const saved = await prisma.$transaction(
      async (tx) => {
        // Lock the employee, not merely one assignment.
        // All attendance requests for the same user
        // are serialized across organizational roles.
        const lockedUsers =
          await tx.$queryRaw<
            Array<{ id: string }>
          >`
            SELECT id
            FROM "User"
            WHERE id = ${auth.user.id}
            FOR UPDATE
          `;

        if (lockedUsers.length !== 1) {
          throw new VerifyError(
            "حساب کارمند یافت نشد.",
            404
          );
        }

        // Do not commit using a revoked/replaced reference or changed work location.
        const latestProfile = await tx.faceIdentityProfile.findUnique({ where: { userId: auth.user.id }, select: { id: true, updatedAt: true, isActive: true, consentAcceptedAt: true } });
        if (!latestProfile?.isActive || !latestProfile.consentAcceptedAt || latestProfile.id !== faceProfile.id || latestProfile.updatedAt.getTime() !== faceProfile.updatedAt.getTime()) {
          throw new VerifyError("مرجع چهره تغییر کرده است؛ دوباره تلاش کنید.", 409);
        }
        const currentAssignment = await tx.employeeAssignment.findFirst({ where: { id: assignment.id, userId: auth.user.id, status: "ACTIVE", startDate: { lte: new Date() }, OR: [{ endDate: null }, { endDate: { gt: new Date() } }] }, include: { location: true, organizationUnit: { include: { location: true } } } });
        const currentLocation = currentAssignment?.location ?? currentAssignment?.organizationUnit.location;
        if (!currentLocation || currentLocation.id !== location.id || currentLocation.updatedAt.getTime() !== location.updatedAt.getTime()) {
          throw new VerifyError("محل خدمت تغییر کرده است؛ دوباره تلاش کنید.", 409);
        }
        const consumed =
          await tx.attendanceChallenge.updateMany({
            where: {
              id: challenge.id,
              userId: auth.user.id,
              status:
                AttendanceChallengeStatus.OPEN,
              consumedAt: null,
              expiresAt: { gt: new Date() },
            },
            data: {
              status:
                AttendanceChallengeStatus.CONSUMED,
              consumedAt: now,
            },
          });

        if (consumed.count !== 1) {
          throw new VerifyError(
            "چالش قبلاً مصرف شده یا منقضی شده است.",
            409
          );
        }

        // Search across ALL assignments belonging
        // to this employee, including historical ones.
        // This allows a checkout after a role change.
        const candidateRecords =
          await tx.attendanceRecord.findMany({
            where: {
              employeeAssignment: {
                userId: auth.user.id,
              },
              workDate: {
                gte: previousDate(today),
                lte: today,
              },
            },
            include: {
              events: {
                orderBy: [
                  { occurredAt: "asc" },
                  { createdAt: "asc" },
                ],
                select: {
                  eventType: true,
                  occurredAt: true,
                },
              },
            },
            orderBy: {
              createdAt: "desc",
            },
          });

        // Checkout must keep its existing open record, even after midnight.
        // A check-in selects the real scheduled origin before the punch
        // state machine chooses an existing record or creates a new one.
        const resolved = challenge.action === "CHECK_IN"
          ? await resolveDailyAttendanceShift(tx, auth.user.id, assignment.id, today, now).catch((error: unknown) => {
              if (error instanceof DailyShiftResolutionError) throw new VerifyError(error.message, 409);
              throw error;
            })
          : null;
        const targetDate = resolved?.workDate ?? today;
        if (resolved) {
          const previousRecords = candidateRecords.filter(item => +item.workDate === +previousDate(today));
          const priorOrigin = +targetDate !== +today;
          // A prior record whose frozen overnight schedule still covers
          // this instant cannot silently be abandoned after a schedule edit.
          for (const item of previousRecords) {
            const coversNow = item.scheduledStartAt !== null && item.scheduledEndAt !== null &&
              item.scheduledStartAt <= now && now < item.scheduledEndAt;
            if (coversNow && !priorOrigin) {
              throw new VerifyError("برنامه ثبت‌شده شیفت شب با برنامه فعلی همخوان نیست؛ بررسی لازم است.", 409);
            }
            if (priorOrigin && (item.employeeAssignmentId !== assignment.id ||
                item.requiredMinutes !== resolved.snapshot.requiredMinutes ||
                item.scheduledStartAt?.getTime() !== resolved.snapshot.scheduledStartAt?.getTime() ||
                item.scheduledEndAt?.getTime() !== resolved.snapshot.scheduledEndAt?.getTime() ||
                item.shiftAssignmentId !== resolved.snapshot.shiftAssignmentId ||
                item.exceptionalShiftId !== resolved.snapshot.exceptionalShiftId ||
                (item.requiredShiftSnapshot != null && !matchesAttendanceShiftSnapshot(item.requiredShiftSnapshot, resolved.requiredShiftSnapshot)))) {
              throw new VerifyError("اطلاعات شیفت شب ثبت‌شده تغییر کرده است؛ بررسی لازم است.", 409);
            }
          }
          if (priorOrigin && candidateRecords.some(item => +item.workDate === +today)) {
            throw new VerifyError("برای روز جاری رکورد تردد وجود دارد؛ انتساب شیفت شب نیازمند بررسی است.", 409);
          }
        }

        const decision = decideAttendancePunch({
          action: challenge.action,
          today: targetDate,
          records: candidateRecords.map((candidate) => ({
            id: candidate.id,
            workDate: candidate.workDate,
            status: candidate.status,
            approvedAt: candidate.approvedAt,
            approvedByUserId: candidate.approvedByUserId,
            lastEventType: candidate.events.at(-1)?.eventType ?? null,
          })),
        });

        if (!decision.allowed) {
          throw new VerifyError(decision.message, 409);
        }

        let record: Prisma.AttendanceRecordGetPayload<object> | null =
          decision.recordId
            ? candidateRecords.find((item) => item.id === decision.recordId) ?? null
            : null;

        const recordDay = getTehranWorkDateBounds(record?.workDate ?? targetDate);
        const actualDay = getTehranWorkDateBounds(today);
        await assertAttendanceIntervalWritable(tx, recordDay.startsAt, actualDay.endsAt);

        let scheduleSource:
          | "APPROVED_WEEKLY_SCHEDULE"
          | "LEGACY_SHIFT"
          | "EXCEPTIONAL_SHIFT"
          | "NO_SHIFT"
          | "EXISTING_RECORD";

        if (record === null) {
          if (challenge.action === "CHECK_OUT") {
            throw new VerifyError(
              "رکورد ورود معتبر پیدا نشد.",
              409
            );
          }

          if (!resolved) throw new VerifyError("برنامه ثبت ورود مشخص نیست.", 409);
          scheduleSource = resolved.scheduleSource;

          record = await tx.attendanceRecord.create({
            data: {
              employeeAssignmentId: assignment.id,
              checkpointLocationId: location.id,
              workDate: targetDate,
              timeZone: "Asia/Tehran",
              ...resolved.snapshot,
              requiredShiftSnapshot: resolved.requiredShiftSnapshot,
              status: "OPEN",
            },
          });
        } else {
          scheduleSource = "EXISTING_RECORD";
        }

        if (record === null) {
          throw new VerifyError(
            "رکورد حضور و غیاب ایجاد یا بازیابی نشد.",
            500
          );
        }

        // Never modify an approved or otherwise locked record
        // through the employee's ordinary punch endpoint.
        if (
          record.approvedAt !== null ||
          record.approvedByUserId !== null ||
          (record.status !== "OPEN" && record.status !== "COMPLETED")
        ) {
          throw new VerifyError(
            "این رکورد حضور تأیید یا قفل شده است و فقط از مسیر اصلاحات مجاز قابل تغییر است.",
            409
          );
        }

        const latest =
          await tx.attendanceEvent.findFirst({
            where: {
              attendanceRecordId: record.id,
            },
            orderBy: [
              { occurredAt: "desc" },
              { createdAt: "desc" },
            ],
          });

        if (
          challenge.action === "CHECK_IN" &&
          latest &&
          latest.eventType !==
            AttendanceEventType.CHECK_OUT &&
          latest.eventType !==
            AttendanceEventType.AUTO_CHECK_OUT
        ) {
          throw new VerifyError(
            "ورود قبلی هنوز بسته نشده است.",
            409
          );
        }

        if (
          challenge.action === "CHECK_OUT" &&
          (!latest ||
            (latest.eventType !==
              AttendanceEventType.CHECK_IN &&
              latest.eventType !==
                AttendanceEventType.BREAK_END))
        ) {
          throw new VerifyError(
            "برای خروج، ورود باز معتبر لازم است.",
            409
          );
        }

        const event =
          await tx.attendanceEvent.create({
            data: {
              attendanceRecordId:
                record.id,
              eventType,
              occurredAt: now,
              latitude: body.latitude,
              longitude: body.longitude,
              accuracyMeters:
                body.accuracyMeters,
              distanceFromCheckpointMeters:
                distance,
              geofencePassed: true,
              source: "PWA",
              ipAddress:
                getRequestIp(request),
              userAgent:
                request.headers.get(
                  "user-agent"
                ),
              idempotencyKey:
                challenge.id,
              notes:
                `Face provider: ${face.provider}; ` +
                `verification: ${face.verificationId}; mode: FACE_MATCH_ONLY; liveness: NOT_PERFORMED`,
            },
          });

        await tx.attendanceVerification.createMany({
          data: [
            {
              attendanceEventId: event.id,
              verificationType:
                AttendanceVerificationType.GPS,
              status:
                AttendanceVerificationStatus.PASSED,
              provider:
                "BROWSER_GEOLOCATION",
              details: {
                distanceMeters: distance,
                accuracyMeters:
                  body.accuracyMeters,
                geofenceRadiusMeters:
                  radius,
                gpsTimestamp: body.gpsTimestamp,
              },
              verifiedAt: now,
            },
            {
              attendanceEventId: event.id,
              verificationType:
                AttendanceVerificationType.FACE,
              status:
                AttendanceVerificationStatus.PASSED,
              score:
                face.similarityScore,
              provider: face.provider,
              details: {
                verificationId: face.verificationId,
                mode: "FACE_MATCH_ONLY",
                livenessPerformed: false,
                scoreKind: "MINIMUM_RAW_COSINE_CLAMPED_0_1",
              },
              verifiedAt: now,
            },
          ],
        });

        const allEvents =
          await tx.attendanceEvent.findMany({
            where: {
              attendanceRecordId:
                record.id,
            },
            orderBy: [
              { occurredAt: "asc" },
              { createdAt: "asc" },
            ],
            select: {
              eventType: true,
              occurredAt: true,
            },
          });

        const punches: AttendancePunch[] =
          allEvents.map((item) => ({
            type: item.eventType,
            occurredAt: item.occurredAt,
          }));

        const calculation =
          calculateAttendance({
            punches,
            requiredMinutes:
              record.requiredMinutes,
            scheduledStartAt:
              record.scheduledStartAt,
            scheduledEndAt:
              record.scheduledEndAt,
          });

        const updatedRecord =
          await tx.attendanceRecord.update({
            where: {
              id: record.id,
            },
            data: {
              firstCheckInAt:
                calculation.firstCheckInAt,
              lastCheckOutAt:
                calculation.lastCheckOutAt,
              workedMinutes:
                calculation.workedMinutes,
              breakMinutes:
                calculation.breakMinutes,
              overtimeMinutes:
                calculation.overtimeMinutes,
              lateMinutes:
                calculation.lateMinutes,
              earlyLeaveMinutes:
                calculation.earlyLeaveMinutes,
              status:
                calculation.isComplete &&
                !calculation.requiresReview
                  ? "COMPLETED"
                  : "OPEN",
            },
          });

        const leaveReturn = await applyVerifiedLeaveReturn(tx, auth.user.id, event);
        return {
          event,
          leaveReturn,
          record: updatedRecord,
          calculation: {
            requiredMinutes:
              calculation.requiredMinutes,
            workedMinutes:
              calculation.workedMinutes,
            breakMinutes:
              calculation.breakMinutes,
            presenceMinutes: calculation.presenceMinutes,
            pendingMinutes: calculation.pendingMinutes,
            requiresAllocation: calculation.requiresAllocation,
            deficitMinutes:
              calculation.deficitMinutes,
            proposedOvertimeMinutes:
              calculation.overtimeMinutes,
            lateMinutes:
              calculation.lateMinutes,
            earlyLeaveMinutes:
              calculation.earlyLeaveMinutes,
            isComplete:
              calculation.isComplete,
            requiresReview:
              calculation.requiresReview,
            warnings:
              calculation.warnings,
          },
          scheduleSource,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5000,
        timeout: 15000,
      }
    );

    const response = successResponse({
      event: saved.event,
      leaveReturn: saved.leaveReturn,
      record: saved.record,
      calculation: saved.calculation,
      scheduleSource:
        saved.scheduleSource,
      message:
        challenge.action === "CHECK_IN"
          ? "ورود با موفقیت ثبت شد."
          : "خروج با موفقیت ثبت شد.",
    });

    response.headers.set(
      "Cache-Control",
      "no-store, private"
    );

    return response;
  } catch (error) {
    if (
      ownedChallenge && challengeId &&
      (error instanceof
        FaceVerificationRejectedError ||
        error instanceof VerifyError)
    ) {
      await failChallenge(
        challengeId,
        error.message
      ).catch(() => undefined);
    }

    return handleError(error);
  }
}

