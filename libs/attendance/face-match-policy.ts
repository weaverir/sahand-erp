import type { NextRequest } from "next/server";
export function faceMatchEnabled() { return process.env.ATTENDANCE_FACE_MATCH_ONLY_ENABLED === "true"; }
export function secureAttendanceRequest(request: NextRequest) {
  return request.nextUrl.protocol === "https:" || (request.nextUrl.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname));
}
