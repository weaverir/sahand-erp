import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseSupplierWrite, parseSupplierFilters } from "@/modules/warehouse/supplier-policy";
import { createSupplier, listSuppliers, SupplierServiceError } from "@/modules/warehouse/supplier-service";

export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.goods_receipt.create");
    const parsed = parseSupplierFilters(request.nextUrl.searchParams);
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const response = successResponse(await listSuppliers(parsed.value));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return authExceptionResponse(error, "دریافت تأمین‌کنندگان ناموفق بود.");
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "warehouse.goods_receipt.create");
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 4096) return errorResponse("درخواست بیش از حد بزرگ است.", 413);
    let input: unknown;
    try { input = JSON.parse(raw) as unknown; } catch { return errorResponse("فرمت JSON معتبر نیست.", 400); }
    const parsed = parseSupplierWrite(input, "create");
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const response = successResponse(await createSupplier(parsed.value, user.id), 201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof SupplierServiceError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "ثبت تأمین‌کننده ناموفق بود.");
  }
}
