import { NextRequest } from "next/server";

import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import {
  assertSameOriginRequest,
  authorizeGlobalRequest,
} from "@/modules/auth/auth.middleware";
import { previewMrpFromDatabase } from "@/modules/mrp/mrp-prisma-preview";
import type { MrpOrderLine } from "@/modules/mrp/mrp-preview";


const MAX_BODY_BYTES = 8192;
const MAX_LINES = 20;

function validOrderLines(body: unknown): MrpOrderLine[] | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const entries = (body as Record<string, unknown>).orderLines;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_LINES) return null;

  const output: MrpOrderLine[] = [];
  for (const value of entries) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    if (typeof row.itemId !== "string" ||
        row.itemId.length < 1 || row.itemId.length > 128 ||
        typeof row.quantity !== "string" ||
        !/^[0-9]{1,12}(?:\.[0-9]{1,4})?$/.test(row.quantity) ||
        !/[1-9]/.test(row.quantity) ||
        row.quantity.length > 32) {
      return null;
    }
    // The core engine independently validates positive quantities & precision.
    output.push({ itemId: row.itemId, quantity: row.quantity });
  }
  return output;
}

/** For logged-in, globally authorised ERP staff only. Not a public CRM API. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    await authorizeGlobalRequest(request, "warehouse.stock.view");
    await authorizeGlobalRequest(request, "production.work_order.view");

    const declaredBytes = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_BYTES) {
      return errorResponse("حجم درخواست بیش از حد مجاز است.", 413);
    }

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return errorResponse("حجم درخواست بیش از حد مجاز است.", 413);
    }
    let body: unknown;
    try {
      body = JSON.parse(raw) as unknown;
    } catch {
      return errorResponse("فرمت JSON معتبر نیست.", 400);
    }
    const lines = validOrderLines(body);
    if (!lines) {
      return errorResponse("شناسه کالا یا تعداد درخواست نامعتبر است.", 400);
    }

    const result = await previewMrpFromDatabase(lines);
    const response = successResponse(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    // Core input errors (unknown/inactive item, invalid units) must NOT be
    // converted into 500. They are not DB errors and are safe to classify.
    if (error instanceof Error && (
      error.message.startsWith("Unknown ordered item:") ||
      error.message.startsWith("Non-integer order quantity") ||
      error.message.startsWith("Order quantity must be positive") ||
      error.message.startsWith("order.quantity:")
    )) {
      return errorResponse("کالا یا مقدار سفارش با داده‌های ERP سازگار نیست.", 422);
    }
    return authExceptionResponse(error, "محاسبه پیش‌نمایش نیاز مواد انجام نشد.");
  }
}
