import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { COMPANY_PROFILE_VIEW,CompanyProfileError } from "@/modules/accounting/company-profile-policy";
import { readCompanyProfile } from "@/modules/accounting/company-profile-service";
import { orderTheme,orderHero } from "@/components/orders/order-ui";
import CompanyForm from "./form";
async function Workspace(){
 const user=await requirePagePermission(COMPANY_PROFILE_VIEW);
 let result:Awaited<ReturnType<typeof readCompanyProfile>>;
 try{result=await readCompanyProfile(user.id);}catch(error){if(error instanceof CompanyProfileError&&error.statusCode===403)redirect("/forbidden");throw error;}
 return <main dir="rtl" className={orderTheme}><header className={orderHero}><div><h1 className="text-2xl font-black">مشخصات حقوقی فروشنده</h1><p className="mt-2 text-sm text-blue-100">اطلاعات شرکت برای چاپ پیش‌فاکتور و فاکتور داخلی فروش</p></div></header><CompanyForm key={result.profile?.version??0} profile={result.profile} canEdit={result.canEdit}/></main>;
}
export default function Page(){return <Suspense fallback={<p>در حال دریافت اطلاعات…</p>}><Workspace/></Suspense>;}
