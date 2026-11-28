import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseDraftBom } from "@/modules/mrp/bom-draft-policy";
import { BomInputError } from "@/modules/mrp/bom-draft-service";
import { updateExistingDraft, archiveExistingDraft } from "@/modules/mrp/bom-draft-edit-service";

const MAX_BODY_BYTES = 12000;
type Context = { params: Promise<{ id: string }> };
function validId(id: string) { return /^[a-zA-Z0-9_-]{1,128}$/.test(id); }

async function readBody(request: NextRequest) {
  const declaredSize = request.headers.get("content-length");
  if (declaredSize && (!Number.isSafeInteger(Number(declaredSize)) || Number(declaredSize) > MAX_BODY_BYTES)) {
    throw new BomInputError("درخواست بزرگ‌تر از حد مجاز است.", 413);
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    throw new BomInputError("درخواست بزرگ‌تر از حد مجاز است.", 413);
  }
  try { return JSON.parse(text) as unknown; }
  catch { throw new BomInputError("JSON معتبر نیست.", 400); }
}

export async function PATCH(request: NextRequest, context: Context) {
  try {
    assertSameOriginRequest(request);
    await authorizeGlobalRequest(request, "items.items.view");
    const { user } = await authorizeGlobalRequest(request, "production.work_order.create");
    const { id } = await context.params;
    if (!validId(id)) return errorResponse("شناسه BOM معتبر نیست.", 400);
    const body = await readBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return errorResponse("داده معتبر نیست.", 400);
    const { expectedUpdatedAt, ...input } = body as Record<string, unknown>;
    if (typeof expectedUpdatedAt !== "string") return errorResponse("نسخه ویرایشی معتبر نیست.", 400);
    const parsed = parseDraftBom(input);
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const result = await updateExistingDraft(id, parsed.value, expectedUpdatedAt, user.id);
    const response = successResponse(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof BomInputError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "ویرایش BOM انجام نشد.");
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  try {
    assertSameOriginRequest(request);
    await authorizeGlobalRequest(request, "items.items.view");
    const { user } = await authorizeGlobalRequest(request, "production.work_order.create");
    const { id } = await context.params;
    if (!validId(id)) return errorResponse("شناسه BOM معتبر نیست.", 400);
    const body = await readBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((key) => key !== "expectedUpdatedAt") ||
        typeof (body as Record<string, unknown>).expectedUpdatedAt !== "string") {
      return errorResponse("نسخه بایگانی معتبر نیست.", 400);
    }
    const result = await archiveExistingDraft(
      id,
      (body as { expectedUpdatedAt: string }).expectedUpdatedAt,
      user.id,
    );
    const response = successResponse(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof BomInputError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "بایگانی BOM انجام نشد.");
  }
}
