"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { STOCK_REQUEST_GRANTS, StockProductionRequestError } from "@/modules/sales/stock-production-request-policy";
import { createStockProductionRequest, reviewStockProductionRequest, searchStockRequestProducts } from "@/modules/sales/stock-production-request-service";
export async function findStockRequestProducts(query:unknown):Promise<{error:string;options:{sku:string;name:string}[]}>{
  const user=await requirePagePermission(STOCK_REQUEST_GRANTS.sales.view);
  try{return {error:"",options:await searchStockRequestProducts(user.id,query)};}
  catch(error){return {error:error instanceof StockProductionRequestError?error.message:"جست‌وجو در دسترس نیست.",options:[]};}
}
function fields(form:FormData,keys:string[]){
  return Object.fromEntries(keys.map(key=>{const values=form.getAll(key);if(values.length!==1||typeof values[0]!=="string") throw new StockProductionRequestError("فرم درخواست معتبر نیست.");return [key,values[0]];}));
}
export async function submitStockRequest(_previous:{error:string},form:FormData):Promise<{error:string}>{
  const user=await requirePagePermission(STOCK_REQUEST_GRANTS.sales.view);
  try{await createStockProductionRequest(user.id,fields(form,["id","sku","quantity","requestedDate","reason"]));}
  catch(error){return {error:error instanceof StockProductionRequestError?error.message:"ثبت درخواست ناموفق بود."};}
  revalidatePath("/sales/stock-requests");revalidatePath("/production/stock-requests");redirect("/sales/stock-requests");
}
export async function decideStockRequest(_previous:{error:string},form:FormData):Promise<{error:string}>{
  const user=await requirePagePermission(STOCK_REQUEST_GRANTS.production.view);
  try{await reviewStockProductionRequest(user.id,fields(form,["id","version","action","reason"]));}
  catch(error){return {error:error instanceof StockProductionRequestError?error.message:"ثبت تصمیم ناموفق بود."};}
  revalidatePath("/sales/stock-requests");revalidatePath("/production/stock-requests");redirect("/production/stock-requests");
}
