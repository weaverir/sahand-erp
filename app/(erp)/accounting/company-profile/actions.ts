"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { COMPANY_PROFILE_VIEW,CompanyProfileError,companyFields } from "@/modules/accounting/company-profile-policy";
import { saveCompanyProfile } from "@/modules/accounting/company-profile-service";
export async function saveCompany(_previous:{error:string},form:FormData):Promise<{error:string}>{
 const user=await requirePagePermission(COMPANY_PROFILE_VIEW);
 try{const fields=Object.fromEntries([...companyFields,"version"].map(key=>{const values=form.getAll(key);if(values.length!==1||typeof values[0]!=="string")throw new CompanyProfileError("فرم نامعتبر است.");return [key,values[0]];}));await saveCompanyProfile(user.id,fields);}
 catch(error){return {error:error instanceof CompanyProfileError?error.message:"ذخیره اطلاعات شرکت ناموفق بود."};}
 revalidatePath("/accounting/company-profile");redirect("/accounting/company-profile");
}
