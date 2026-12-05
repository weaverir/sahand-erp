"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError } from "@/modules/sales/quotation-pricing-policy";
import { SettlementError } from "@/modules/accounting/quotation-settlement-policy";
import { issueFinalInvoice } from "@/modules/sales/final-invoice-service";
import { releaseInvoiceOrder } from "@/modules/sales/invoice-release-service";
import { DeskError } from "@/modules/sales/order-policy";
export async function issueInvoiceAction(_prev:{error:string},form:FormData):Promise<{error:string}>{
  const user=await requirePagePermission(QUOTE_VIEW);
  let id:string;
  try{
    const keys=["id","revision","version","confirm"];
    if(keys.some(k=>form.getAll(k).length!==1)||form.get("confirm")!=="yes")throw new QuotationError("تأیید صریح صدور لازم است.");
    const v=form.get("version");
    if(typeof v!=="string"||!/^[1-9]\d{0,8}$/.test(v))throw new QuotationError("نسخه نامعتبر است.");
    id=(await issueFinalInvoice(user.id,form.get("id"),form.get("revision"),Number(v))).id;
  }catch(error){return {error:error instanceof QuotationError||error instanceof SettlementError?error.message:"صدور فاکتور ناموفق بود."};}
  revalidatePath(`/sales/quotations/${id}`);
  redirect(`/sales/quotations/${id}/invoice`);
}

export async function releaseInvoiceAction(_prev:{error:string},form:FormData):Promise<{error:string}>{
  const user=await requirePagePermission(QUOTE_VIEW);
  let orderId:string;
  try{
    const keys=["id","revision","version","orderNumber","requestedDate","note","confirm"];
    if(keys.some(k=>form.getAll(k).length!==1)||form.get("confirm")!=="yes")throw new QuotationError("تأیید صریح ارسال لازم است.");
    const v=form.get("version");
    if(typeof v!=="string"||!/^[1-9]\d{0,8}$/.test(v))throw new QuotationError("نسخه نامعتبر است.");
    const result=await releaseInvoiceOrder(user.id,{id:form.get("id"),revision:form.get("revision"),version:Number(v),orderNumber:form.get("orderNumber"),requestedDate:form.get("requestedDate"),note:form.get("note")});
    orderId=result.id;
  }catch(error){return {error:error instanceof QuotationError||error instanceof SettlementError||error instanceof DeskError?error.message:"ارسال سفارش ناموفق بود."};}
  revalidatePath("/sales/orders");
  revalidatePath("/production/incoming-orders");
  revalidatePath("/sales/quotations/issued");
  redirect(`/sales/orders?stage=ALL&id=${encodeURIComponent(orderId)}`);
}
