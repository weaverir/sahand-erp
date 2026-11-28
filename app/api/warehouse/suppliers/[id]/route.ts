import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseSupplierWrite } from "@/modules/warehouse/supplier-policy";
import { SupplierServiceError, updateSupplier } from "@/modules/warehouse/supplier-service";

type Context = { params: Promise<{ id: string }> };
export async function PATCH(request: NextRequest, context: Context) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "warehouse.goods_receipt.create");
    const { id } = await context.params;
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 4096) return errorResponse("درخواست بیش از حد بزرگ است.", 413);
    let input: unknown;
    try { input = JSON.parse(raw) as unknown; } catch { return errorResponse("فرمت JSON معتبر نیست.", 400); }
    if (!input || typeof input !== "object" || Array.isArray(input)) return errorResponse("ساختار درخواست نامعتبر است.", 400);
    const fields = input as Record<string, unknown>;
    if (typeof fields.expectedUpdatedAt !== "string") return errorResponse("نسخه اطلاعات الزامی است.", 400);
    const { expectedUpdatedAt, ...body } = fields;
    const parsed = parseSupplierWrite(body, "update");
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const response = successResponse(await updateSupplier(id, parsed.value, expectedUpdatedAt, user.id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof SupplierServiceError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "ویرایش تأمین‌کننده ناموفق بود.");
  }
}
