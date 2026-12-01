import "server-only";
import { localFaceRequest } from "./local-face-client";

export type FaceVerificationResult = {
  verified: boolean; livenessPassed: boolean; similarityScore: number;
  provider: string; verificationId: string; mode: "FACE_MATCH_ONLY"; reason?: string;
};
export class FaceProviderUnavailableError extends Error {
  statusCode = 503;
  constructor(message = "سرویس داخلی چهره در دسترس نیست.") { super(message); this.name = "FaceProviderUnavailableError"; }
}
export class FaceVerificationRejectedError extends Error {
  statusCode = 403;
  constructor(message = "تطبیق چهره تأیید نشد.") { super(message); this.name = "FaceVerificationRejectedError"; }
}
export async function verifyLiveFace(input: {
  challengeId: string; challengeNonce: string; userId: string;
  action: "CHECK_IN" | "CHECK_OUT"; liveSessionToken: string;
  referenceImage: Buffer; referenceImageMimeType: string;
}): Promise<FaceVerificationResult> {
  if (process.env.ATTENDANCE_FACE_MATCH_ONLY_ENABLED !== "true") throw new FaceProviderUnavailableError("ثبت تردد با تطبیق چهره فعال نشده است.");
  let result: FaceVerificationResult;
  try {
    result = await localFaceRequest<FaceVerificationResult>("/v1/verify", {
      challengeId: input.challengeId, challengeNonce: input.challengeNonce,
      subjectId: input.userId, action: input.action,
      liveSessionToken: input.liveSessionToken,
      referenceImageBase64: input.referenceImage.toString("base64"),
      referenceImageMimeType: input.referenceImageMimeType,
    });
  } catch { throw new FaceProviderUnavailableError(); }
  if (!result || result.provider !== "SAHAND_LOCAL_SFACE" || result.mode !== "FACE_MATCH_ONLY" || result.livenessPassed !== false ||
      !Number.isFinite(result.similarityScore) || result.similarityScore < 0 || result.similarityScore > 1 ||
      typeof result.verificationId !== "string" || !/^[a-f0-9]{32}$/.test(result.verificationId)) throw new FaceProviderUnavailableError("پاسخ سرویس داخلی نامعتبر است.");
  if (result.verified !== true || result.similarityScore < 0.65) throw new FaceVerificationRejectedError(result.reason === "REFERENCE_QUALITY" ? "کیفیت مرجع پرونده کافی نیست؛ به منابع انسانی مراجعه کنید." : result.reason === "FRAME_QUALITY" ? "کیفیت تصویر کافی نیست؛ نور و فاصله دوربین را بررسی کنید." : "چهره با مرجع پرونده مطابقت ندارد.");
  return result;
}
