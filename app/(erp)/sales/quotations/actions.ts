"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError } from "@/modules/sales/quotation-pricing-policy";
import { createQuotationDraft } from "@/modules/sales/quotation-draft-service";
import { updateQuotationDraft, issueQuotation, searchQuotationOptions } from "@/modules/sales/quotation-document-service";
export async function saveQuotationDraft(_prev:{error:string},form:FormData):Promise<{error:string}> {
  const user=await requirePagePermission(QUOTE_VIEW);
  let id:string;
  try {
    const values=form.getAll("payload");
    if(values.length!==1||typeof values[0]!=="string"||values[0].length>30000)throw new QuotationError("فرم ثبت نامعتبر است.");
    let raw:unknown;
    try {raw=JSON.parse(values[0]);} catch {throw new QuotationError("فرم ثبت نامعتبر است.");}
    const result=await createQuotationDraft(user.id,raw);id=result.id;
  } catch(error) {return {error:error instanceof QuotationError?error.message:"ثبت پیش‌نویس ناموفق بود."};}
  revalidatePath("/sales/quotations");
  redirect(`/sales/quotations/${id}`);
}

export async function saveEditedQuotation(_prev:{error:string},form:FormData):Promise<{error:string}> {
  const user=await requirePagePermission(QUOTE_VIEW);
  let id:string;
  try {
    const values=form.getAll("payload"), revisions=form.getAll("revision");
    if(values.length!==1||typeof values[0]!=="string"||values[0].length>30000||revisions.length!==1)throw new QuotationError("فرم ویرایش نامعتبر است.");
    let raw:unknown;
    try{raw=JSON.parse(values[0]);}catch{throw new QuotationError("فرم ویرایش نامعتبر است.");}
    const result=await updateQuotationDraft(user.id,raw,revisions[0]);id=result.id;
  }catch(error){return{error:error instanceof QuotationError?error.message:"ویرایش پیش‌نویس ناموفق بود."};}
  revalidatePath("/sales/quotations");
  redirect(`/sales/quotations/${id}`);
}
export async function issueSavedQuotation(_prev:{error:string},form:FormData):Promise<{error:string}> {
  const user=await requirePagePermission(QUOTE_VIEW);
  let id:string;
  try{
    const ids=form.getAll("id"),revisions=form.getAll("revision");
    if(ids.length!==1||revisions.length!==1||form.getAll("confirm").length!==1||form.get("confirm")!=="yes")throw new QuotationError("تأیید صریح صدور لازم است.");
    const result=await issueQuotation(user.id,ids[0],revisions[0]);id=result.id;
  }catch(error){return{error:error instanceof QuotationError?error.message:"صدور پیش‌فاکتور ناموفق بود."};}
  revalidatePath("/sales/quotations");
  revalidatePath("/sales/quotations/issued");
  redirect(`/sales/quotations/${id}`);
}
export async function findQuotationOptions(kind:unknown,query:unknown):Promise<{error:string;options:{code:string;name:string}[]}> {
  const user=await requirePagePermission(QUOTE_VIEW);
  try{return{error:"",options:await searchQuotationOptions(user.id,kind,query)};}
  catch(error){return{error:error instanceof QuotationError?error.message:"جست‌وجو ناموفق بود.",options:[]};}
}
