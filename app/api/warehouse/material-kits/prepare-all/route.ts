import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { checkPermission } from "@/modules/permissions/access-control";
import { parseAutoKitRequest, autoPrepareWorkOrderKits } from "@/modules/warehouse/auto-kit-service";
import { MaterialKitError } from "@/modules/warehouse/material-kit-service";
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "warehouse.goods_receipt.create");
    await authorizeGlobalRequest(request, "production.work_order.view");
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 4096) return errorResponse("درخواست بزرگ‌تر از حد مجاز است.", 413);
    let parsed: unknown;
    try { parsed = JSON.parse(raw) as unknown; } catch { return errorResponse("JSON نامعتبر است.", 400); }
    let input: ReturnType<typeof parseAutoKitRequest>;
    try { input = parseAutoKitRequest(parsed); } catch (error) { return errorResponse(error instanceof Error ? error.message : "اطلاعات نامعتبر است.", 400); }
    const grant = await checkPermission({ userId: input.receiverUserId, permission: "production.work_order.view" });
    if (!grant.allowed) return errorResponse("تحویل‌گیرنده مجوز تولید ندارد.", 409);
    const result = await autoPrepareWorkOrderKits(input, user.id);
    const response = successResponse(result);
    response.headers.set("Cache-Control", "private, no-store"); return response;
  } catch (error) {
    if (error instanceof MaterialKitError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "آماده‌سازی خودکار کیت‌ها ناموفق بود.");
  }
}
