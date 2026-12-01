import { redirect } from "next/navigation";
import { prisma } from "@/libs/prisma";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { checkPermission } from "@/modules/permissions/access-control";
import AttendanceLocations from "@/components/attendance/attendance-locations";

export default async function AttendanceLocationsPage() {
  const actor = await requirePagePermission("organization.locations.manage");
  const grant = await checkPermission({ userId: actor.id, permission: "organization.locations.manage" });
  if (!grant.allowed || !grant.scopes.includes("ALL")) redirect("/forbidden");
  const locations = await prisma.organizationLocation.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true, status: true, latitude: true, longitude: true, geofenceRadiusMeters: true, geofenceEnabled: true, updatedAt: true } });
  return <AttendanceLocations initial={locations.map(l => ({ ...l, latitude: l.latitude?.toString() ?? null, longitude: l.longitude?.toString() ?? null, updatedAt: l.updatedAt.toISOString() }))} />;
}
