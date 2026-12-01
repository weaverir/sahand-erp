import { COMPANY_RADIUS_METERS, validGpsCoordinates } from "./mobile-geofence-policy";

export function parseLocationCoordinates(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const { latitude, longitude, radius } = v;
  if (typeof latitude !== "number" || typeof longitude !== "number" || !validGpsCoordinates(latitude, longitude) || typeof radius !== "number" || !Number.isInteger(radius) || radius < 1 || radius > COMPANY_RADIUS_METERS) return null;
  return { latitude, longitude, geofenceRadiusMeters: radius, geofenceEnabled: true as const };
}
