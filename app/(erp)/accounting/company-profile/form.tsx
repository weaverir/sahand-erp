"use client";
import { useActionState } from "react";
import { orderPanel,orderField,orderPrimary,orderMuted } from "@/components/orders/order-ui";
import { saveCompany } from "./actions";
type Profile={nationalId:string;economicCode:string;registrationNumber:string;phone:string|null;address:string|null;postalCode:string|null;version:number};
const fields=[{key:"nationalId",label:"شناسه ملی شرکت",max:40,required:true},{key:"economicCode",label:"شماره اقتصادی",max:40,required:true},{key:"registrationNumber",label:"شماره ثبت شرکت",max:40,required:true},{key:"phone",label:"تلفن",max:60,required:false},{key:"postalCode",label:"کد پستی",max:40,required:false},{key:"address",label:"نشانی",max:1000,required:false}] as const;
export default function CompanyForm({profile,canEdit}:{profile:Profile|null;canEdit:boolean}){
 const [state,action,pending]=useActionState(saveCompany,{error:""});
 return <form action={action} className={`${orderPanel} grid gap-4`}><h2 className="font-bold">شرکت سهند پیشرو ارتباطات کیان</h2><p className={orderMuted}>اطلاعات اسناد جدید از این تنظیمات گرفته می‌شود؛ تغییر این بخش اسناد مالی قبلی را تغییر نمی‌دهد.</p>{!profile&&<p role="status" className="text-sm text-amber-700">مشخصات حقوقی شرکت هنوز ثبت نشده است.</p>}<input type="hidden" name="version" value={profile?.version??0}/><fieldset disabled={pending||!canEdit} className="grid gap-3 sm:grid-cols-2">{fields.map(f=><label key={f.key} className="grid gap-1 text-sm font-medium">{f.label}{f.required?" *":""}<input name={f.key} className={orderField} defaultValue={profile?.[f.key]??""} maxLength={f.max} required={f.required}/></label>)}</fieldset>{state.error&&<p role="alert" className="text-red-600">{state.error}</p>}{canEdit&&<button className={`${orderPrimary} justify-self-start`} disabled={pending}>{pending?"در حال ذخیره…":"ذخیره مشخصات شرکت"}</button>}</form>;
}
