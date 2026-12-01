import type { NextRequest } from "next/server";
import { prisma } from "@/libs/prisma";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseLocationCoordinates } from "@/modules/attendance/location-config-policy";

const headers = { "Cache-Control": "no-store, private" };
const fail = (error: string, status: number) => Response.json({ success: false, error }, { status, headers });
const select = { id: true, code: true, name: true, status: true, latitude: true, longitude: true, geofenceRadiusMeters: true, geofenceEnabled: true, updatedAt: true } as const;

export async function POST(request: NextRequest) {
  try {
    if (request.nextUrl.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname)) return fail("HTTPS معتبر لازم است.",403);
    assertSameOriginRequest(request);
    const actor = await authorizeGlobalRequest(request, "organization.locations.manage");
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("اطلاعات معتبر نیست.",400);
    const b = body as Record<string, unknown>;
    if (Object.keys(b).some(k => !["id", "revision", "code", "name", "latitude", "longitude", "radius"].includes(k))) return fail("فیلد غیرمجاز.",400);
    const coords = parseLocationCoordinates(b);
    if (!coords) return fail("مختصات معتبر و شعاع صحیح ۱ تا ۵۰ متر الزامی است.",400);
    const id = b.id;
    if (id !== null && (typeof id !== "string" || !id || id.length > 128 || typeof b.revision !== "string")) return fail("شناسه یا نسخه محل نامعتبر است.",400);
    if (id === null && (typeof b.code !== "string" || !/^[A-Za-z0-9_-]{2,50}$/.test(b.code) || typeof b.name !== "string" || b.name.trim().length < 2 || b.name.trim().length > 150)) return fail("نام و کد محل معتبر الزامی است.",400);
    const result = await prisma.$transaction(async tx => {
      const existing = typeof id === "string" ? await tx.organizationLocation.findUnique({ where: { id }, select }) : null;
      if (typeof id === "string" && (!existing || existing.status !== "ACTIVE" || existing.updatedAt.toISOString() !== b.revision)) return null;
      const saved = existing ? await tx.organizationLocation.update({ where: { id: existing.id }, data: coords, select }) : await tx.organizationLocation.create({ data: { code: (b.code as string).toUpperCase(), name: (b.name as string).trim(), locationType: "WORKPLACE", ...coords }, select });
      const audit = (l: typeof saved) => ({ code: l.code, name: l.name, latitude: l.latitude?.toString() ?? null, longitude: l.longitude?.toString() ?? null, geofenceRadiusMeters: l.geofenceRadiusMeters, geofenceEnabled: l.geofenceEnabled });
      await tx.organizationAuditLog.create({ data: { actorUserId: actor.user.id, entityType: "OrganizationLocation", entityId: saved.id, action: existing ? "ATTENDANCE_GEOFENCE_UPDATED" : "ATTENDANCE_GEOFENCE_CREATED", ...(existing ? { beforeData: audit(existing) } : {}), afterData: audit(saved) } });
      return { ...saved, latitude: saved.latitude?.toString() ?? null, longitude: saved.longitude?.toString() ?? null, updatedAt: saved.updatedAt.toISOString() };
    }, { isolationLevel: "Serializable" });
    if (!result) return fail("محل غیرفعال است، وجود ندارد یا تغییر کرده؛ صفحه را تازه‌سازی کنید.",409);
    return Response.json({ success: true, data: result }, { status: id === null ? 201 : 200, headers });
  } catch (e) {
    if (e && typeof e === "object" && "statusCode" in e && typeof e.statusCode === "number" && [400,401,403].includes(e.statusCode)) return fail(e instanceof Error ? e.message : "دسترسی مجاز نیست.", e.statusCode);
    if (e && typeof e === "object" && "code" in e && (e.code === "P2002" || e.code === "P2034")) return fail("کد تکراری یا تغییر همزمان؛ صفحه را تازه‌سازی کنید.",409);
    return fail("ذخیره محدوده انجام نشد.",500);
  }
}
