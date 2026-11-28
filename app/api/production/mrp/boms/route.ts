import { NextRequest } from "next/server";

import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import {
  assertSameOriginRequest,
  authorizeGlobalRequest,
} from "@/modules/auth/auth.middleware";
import { parseDraftBom } from "@/modules/mrp/bom-draft-policy";
import {
  BomInputError,
  createDraftBom,
  listBoms,
} from "@/modules/mrp/bom-draft-service";


const MAX_BODY_BYTES = 10000;

/** Existing globally-scoped ERP permissions; no new role grant or migration. */
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "items.items.view");
    await authorizeGlobalRequest(request, "production.work_order.view");
    const params = request.nextUrl.searchParams;
    const page = Number(params.get("page") ?? "1");
    const limit = Number(params.get("limit") ?? "20");
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000 ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      return errorResponse("صفحه یا تعداد ردیف معتبر نیست.", 400);
    }
    const result = await listBoms(page, limit);
    const response = successResponse(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return authExceptionResponse(error, "دریافت BOMها انجام نشد.");
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    await authorizeGlobalRequest(request, "items.items.view");
    const { user } = await authorizeGlobalRequest(request, "production.work_order.create");
    const length = Number(request.headers.get("content-length") ?? "0");
    if (!Number.isFinite(length) || length > MAX_BODY_BYTES) {
      return errorResponse("درخواست بیش از حد مجاز است.", 413);
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return errorResponse("درخواست بیش از حد مجاز است.", 413);
    }
    let body: unknown;
    try { body = JSON.parse(raw) as unknown; }
    catch { return errorResponse("JSON معتبر نیست.", 400); }
    const parsed = parseDraftBom(body);
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const saved = await createDraftBom(parsed.value, user.id);
    const response = successResponse(saved, 201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof BomInputError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "ثبت پیش‌نویس BOM انجام نشد.");
  }
}
