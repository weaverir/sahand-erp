/** Server and browser share limits. Browser coordinates/timestamps are untrusted evidence. */
export const COMPANY_RADIUS_METERS = 25;
export const MAX_GPS_AGE_MS = 10000;
export function effectiveGeofenceRadius(configured: number): number {
  if (!Number.isFinite(configured) || configured <= 0) throw new Error("محدوده حضور تنظیم نشده است.");
  return Math.min(COMPANY_RADIUS_METERS, configured);
}
export function freshGps(timestamp: unknown, now: number): boolean {
  return typeof timestamp === "number" && Number.isSafeInteger(timestamp) &&
    Number.isFinite(now) && timestamp <= now + 5000 && now - timestamp <= MAX_GPS_AGE_MS;
}
export function geofenceAllows(distance: number, accuracy: number, configured: number): boolean {
  return Number.isFinite(distance) && distance >= 0 && Number.isFinite(accuracy) && accuracy > 0 &&
    distance + accuracy <= effectiveGeofenceRadius(configured);
}
export function validGpsCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}
