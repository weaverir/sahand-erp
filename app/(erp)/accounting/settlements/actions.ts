"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { SETTLEMENT_VIEW, SettlementError } from "@/modules/accounting/quotation-settlement-policy";
import { registerPayment, decideSettlement, saveChequeEvidence } from "@/modules/accounting/quotation-settlement-service";
export async function savePayment(_previous:{error:string},form:FormData):Promise<{error:string}> {
  const user=await requirePagePermission(SETTLEMENT_VIEW);
  let id:string;
  try{
    const keys=["id","quotationId","revision","version","method","amount","bank","reference","branch","receivedDate","dueDate","note","confirm"];
    const entries=keys.map(key=>{const values=form.getAll(key);if(values.length!==1||typeof values[0]!=="string"||values[0].length>1000)throw new SettlementError("فرم نامعتبر است.");return [key,values[0]] as const;});
    const {confirm,version,...rest}=Object.fromEntries(entries);
    if(confirm!=="yes"||!/^\d{1,7}$/.test(version))throw new SettlementError("تأیید صریح و نسخه معتبر لازم است.");
    id=(await registerPayment(user.id,{...rest,version:Number(version)})).id;
  }catch(error){return{error:error instanceof SettlementError?error.message:"ثبت پرداخت ناموفق بود."};}
  revalidatePath("/accounting/cheques");
  revalidatePath("/accounting/settlements");
  revalidatePath(`/sales/quotations/${id}`);
  revalidatePath(`/sales/quotations/${id}/invoice`);
  revalidatePath("/sales/orders");
  redirect(`/accounting/settlements/${id}`);
}

export async function saveDecision(_previous:{error:string},form:FormData):Promise<{error:string}> {
  const user=await requirePagePermission(SETTLEMENT_VIEW);
  let id:string;
  try{
    const keys=["quotationId","revision","version","action","paymentId","reason","confirm",...(form.get("action")==="TRANSFER"?["recipient"]:[])];
    const entries=keys.map(key=>{const values=form.getAll(key);if(values.length!==1||typeof values[0]!=="string"||values[0].length>1000)throw new SettlementError("فرم نامعتبر است.");return [key,values[0]] as const;});
    const {confirm,version,...rest}=Object.fromEntries(entries);
    if(confirm!=="yes"||!/^\d{1,7}$/.test(version))throw new SettlementError("تأیید صریح و نسخه معتبر لازم است.");
    id=(await decideSettlement(user.id,{...rest,version:Number(version)})).id;
  }catch(error){return {error:error instanceof SettlementError?error.message:"ثبت تصمیم ناموفق بود."};}
  revalidatePath("/accounting/cheques");
  revalidatePath("/accounting/settlements");
  revalidatePath(`/sales/quotations/${id}`);
  revalidatePath(`/sales/quotations/${id}/invoice`);
  revalidatePath("/sales/orders");
  redirect(`/accounting/settlements/${id}`);
}

export async function saveEvidence(_previous:{error:string},form:FormData):Promise<{error:string}>{
  const user=await requirePagePermission(SETTLEMENT_VIEW);
  let id:string;
  try{
    const keys=["quotationId","paymentId","revision","version","sayadId","issuerName","confirm"];
    const entries=keys.map(key=>{const values=form.getAll(key);if(values.length!==1||typeof values[0]!=="string"||values[0].length>1000)throw new SettlementError("فرم نامعتبر است.");return [key,values[0]] as const;});
    const {confirm,version,...rest}=Object.fromEntries(entries);
    if(confirm!=="yes"||!/^\d{1,7}$/.test(version))throw new SettlementError("تأیید صریح لازم است.");
    const images:{side:string;mime:string;content:Uint8Array}[]=[];
    for(const side of ["FRONT","BACK"]){const values=form.getAll(side);if(values.length===0)continue;if(values.length!==1||typeof values[0]==="string")throw new SettlementError("تصویر نامعتبر است.");const file=values[0];if(file.size){if(file.size>350*1024)throw new SettlementError("حداکثر حجم هر تصویر ۳۵۰ کیلوبایت است.");images.push({side,mime:file.type,content:new Uint8Array(await file.arrayBuffer())});}}
    id=(await saveChequeEvidence(user.id,{...rest,version:Number(version)},images)).id;
  }catch(error){return {error:error instanceof SettlementError?error.message:"ثبت مستندات ناموفق بود."};}
  revalidatePath("/accounting/cheques");
  redirect(`/accounting/settlements/${id}`);
}
