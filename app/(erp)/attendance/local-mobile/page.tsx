import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { AUTH_COOKIE_NAMES } from "@/modules/auth/auth.cookies";
import { getAuthenticatedUser } from "@/modules/auth/auth.service";
import { checkPermission } from "@/modules/permissions/access-control";
import { prisma } from "@/libs/prisma";
import { effectiveGeofenceRadius, validGpsCoordinates } from "@/modules/attendance/mobile-geofence-policy";
import LocalMobileAttendance from "@/components/attendance/local-mobile-attendance";

export default async function AttendanceMobilePage() {
  const token = (await cookies()).get(AUTH_COOKIE_NAMES.access)?.value;
  if (!token) redirect("/");
  const user = await getAuthenticatedUser(token).catch(() => null);
  if (!user) redirect("/");
  const [punch, hr] = await Promise.all([
    checkPermission({ userId: user.id, permission: "attendance.attendance.create" }),
    checkPermission({ userId: user.id, permission: "hr.personnel.update" }),
  ]);
  const diagnosticsEnabled = process.env.LOCAL_FACE_DIAGNOSTICS === "true" && hr.allowed && hr.scopes.includes("ALL");
  if (!punch.allowed && !diagnosticsEnabled) redirect("/forbidden");
  const now = new Date();
  const [assignment, profile] = punch.allowed ? await Promise.all([
    punch.activeAssignmentId ? prisma.employeeAssignment.findFirst({ where: { id: punch.activeAssignmentId, userId: user.id, status: "ACTIVE", startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] }, include: { location: true, organizationUnit: { include: { location: true } } } }) : null,
    prisma.faceIdentityProfile.findUnique({ where: { userId: user.id }, select: { isActive: true, consentAcceptedAt: true, consentVersion: true, referenceImageMimeType: true } }),
  ]) : [null, null];
  const location = assignment?.location ?? assignment?.organizationUnit.location;
  const ready = !!location && location.status === "ACTIVE" && location.geofenceEnabled && location.latitude !== null && location.longitude !== null && validGpsCoordinates(Number(location.latitude), Number(location.longitude)) && location.geofenceRadiusMeters > 0;
  const readiness = { assignment: !!assignment, locationName: location?.name ?? null, radius: ready && location ? effectiveGeofenceRadius(location.geofenceRadiusMeters) : null, face: !!profile?.isActive && !!profile.consentAcceptedAt && profile.consentVersion === "attendance-face-v1" && profile.referenceImageMimeType === "image/jpeg" };
  return <LocalMobileAttendance readiness={readiness} diagnosticsEnabled={diagnosticsEnabled} operationalEnabled={process.env.ATTENDANCE_FACE_MATCH_ONLY_ENABLED === "true"} canPunch={punch.allowed} />;
}
