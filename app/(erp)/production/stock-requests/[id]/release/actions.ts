"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { StockProductionRequestError } from "@/modules/sales/stock-production-request-policy";
import { releaseStockProduction } from "@/modules/sales/stock-production-release-service";
export async function approveStockRelease(_previous:{error:string},form:FormData):Promise<{error:string}>{
  const user=await requirePagePermission("production.stock_production_request.approve");
  try{
    const fields=Object.fromEntries(["id","version","locationId","receiverId","start","end","note","mode"].map(key=>{
      const values=form.getAll(key);if(values.length!==1||typeof values[0]!=="string")throw new StockProductionRequestError("فرم آزادسازی معتبر نیست.");return [key,values[0]];
    }));
    await releaseStockProduction(user.id,fields);
  }catch(error){return {error:error instanceof StockProductionRequestError?error.message:"آزادسازی ناموفق بود؛ هیچ عملیات ناقصی ثبت نشد."};}
  revalidatePath("/warehouse/production-supply");revalidatePath("/production/stock-requests");revalidatePath("/sales/stock-requests");redirect("/production/stock-requests");
}
