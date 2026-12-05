"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { ProductRequestError, REQUEST_GRANTS } from "@/modules/sales/product-request-policy";
import { createProductRequest, reviewProductRequest } from "@/modules/sales/product-request-service";
function fields(form: FormData, keys: string[]) {
  return Object.fromEntries(keys.map(key=>{
    const values=form.getAll(key);
    if(values.length!==1 || typeof values[0]!=="string") throw new ProductRequestError("فرم درخواست معتبر نیست.");
    return [key,values[0]];
  }));
}
export async function submitProductRequest(_previous:{error:string},form:FormData):Promise<{error:string}> {
  const user=await requirePagePermission(REQUEST_GRANTS.sales.view);
  try { await createProductRequest(user.id,fields(form,["id","title","specification","targetSku"])); }
  catch(error) { return {error:error instanceof ProductRequestError?error.message:"ثبت درخواست ناموفق بود."}; }
  revalidatePath("/sales/product-requests"); revalidatePath("/production/product-requests");
  redirect("/sales/product-requests");
}
export async function decideProductRequest(_previous:{error:string},form:FormData):Promise<{error:string}> {
  const user=await requirePagePermission(REQUEST_GRANTS.production.view);
  try { await reviewProductRequest(user.id,fields(form,["id","version","action","reason","resolvedSku"])); }
  catch(error) { return {error:error instanceof ProductRequestError?error.message:"ثبت نتیجه ناموفق بود."}; }
  revalidatePath("/sales/product-requests"); revalidatePath("/production/product-requests");
  redirect("/production/product-requests");
}
