"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { orderButton, orderField, orderMuted, orderPanel, orderPrimary } from "@/components/orders/order-ui";
import { saveCustomer } from "./actions";
type Initial = { id: string; code: string; name: string; nationalId: string | null; partyKind:string|null; economicCode:string|null; registrationNumber:string|null; phone: string | null; mobile: string | null; email: string | null; address: string | null; postalCode: string | null; description: string | null; paymentTermsDays: number; isActive: boolean; updatedAt: string };
export default function CustomerForm({ initial }: { initial?: Initial }) {
  const [state, action, pending] = useActionState(saveCustomer.bind(null, initial?.id ?? null), { error: "" });
  const [values, setValues] = useState({ code: initial?.code ?? "", name: initial?.name ?? "", nationalId: initial?.nationalId ?? "", partyKind:initial?.partyKind??"",economicCode:initial?.economicCode??"",registrationNumber:initial?.registrationNumber??"", phone: initial?.phone ?? "", mobile: initial?.mobile ?? "", email: initial?.email ?? "", address: initial?.address ?? "", postalCode: initial?.postalCode ?? "", description: initial?.description ?? "", paymentTermsDays: String(initial?.paymentTermsDays ?? 0), isActive: String(initial?.isActive ?? true) });
  const fields = [{ key: "code", label: "کد مشتری", max: 128, required: true }, { key: "name", label: "نام شخص / شرکت", max: 200, required: true }, { key: "nationalId", label: "کد ملی / شناسه ملی", max: 40 }, {key:"economicCode",label:"شماره اقتصادی",max:40}, {key:"registrationNumber",label:"شماره ثبت شرکت",max:40}, { key: "mobile", label: "موبایل", max: 60 }, { key: "phone", label: "تلفن", max: 60 }, { key: "email", label: "ایمیل", max: 254 }, { key: "postalCode", label: "کد پستی", max: 40 }, { key: "paymentTermsDays", label: "مهلت پرداخت (روز)", max: 5, required: true }] as const;
  const back = initial ? `/sales/customers/${encodeURIComponent(initial.id)}` : "/sales/customers";
  return <form action={action} className={`${orderPanel} grid gap-5`}>
    {initial && <input type="hidden" name="updatedAt" value={initial.updatedAt}/>}
    <div><h2 className="font-bold">اطلاعات پایه</h2><p className={orderMuted}>کد مشتری پس از ثبت ثابت می‌ماند تا ارتباط سفارش‌ها و CRM خارجی حفظ شود.</p></div>
    <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <label className="grid gap-1 text-sm font-medium">نوع حقوقی مشتری (برای اسناد مالی)<select name="partyKind" className={orderField} value={values.partyKind} onChange={e=>setValues(v=>({...v,partyKind:e.target.value,registrationNumber:e.target.value==="INDIVIDUAL"?"":v.registrationNumber}))}><option value="">تعیین نشده / سابقه قدیمی</option><option value="INDIVIDUAL">شخص حقیقی</option><option value="COMPANY">شخص حقوقی / شرکت</option></select></label>
      {fields.map(f => <label key={f.key} className="grid min-w-0 gap-1 text-sm font-medium">{f.label}<input className={orderField} name={f.key} value={values[f.key]} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} disabled={!!initial && f.key === "code"} readOnly={f.key==="registrationNumber"&&values.partyKind==="INDIVIDUAL"} required={"required" in f && f.required} maxLength={f.max} type={f.key === "email" ? "email" : "text"} inputMode={f.key === "paymentTermsDays" ? "numeric" : undefined}/></label>)}
      <label className="grid gap-1 text-sm font-medium">وضعیت<select className={orderField} name="isActive" value={values.isActive} onChange={e => setValues(v => ({ ...v, isActive: e.target.value }))}><option value="true">فعال</option><option value="false">غیرفعال</option></select></label>
      <label className="grid gap-1 text-sm font-medium sm:col-span-2 lg:col-span-3">آدرس<textarea className={orderField} name="address" rows={3} maxLength={1000} value={values.address} onChange={e => setValues(v => ({ ...v, address: e.target.value }))}/></label>
      <label className="grid gap-1 text-sm font-medium sm:col-span-2 lg:col-span-3">توضیحات<textarea className={orderField} name="description" rows={4} maxLength={4000} value={values.description} onChange={e => setValues(v => ({ ...v, description: e.target.value }))}/></label>
    </fieldset>
    <p className={orderMuted}>غیرفعال کردن مشتری، سوابق قبلی را حذف نمی‌کند و مطابق منطق فعلی سفارش، ثبت سفارش جدید برای مشتری غیرفعال مجاز نیست.</p>
    {state.error && <p role="alert" className="rounded-xl border border-rose-500/50 p-3 text-sm text-rose-800 group-data-[theme=dark]/theme:text-rose-200">{state.error}</p>}
    <div className="flex flex-wrap gap-2"><button className={orderPrimary} disabled={pending}>{pending ? "در حال ذخیره…" : "ذخیره مشتری"}</button><Link href={back} className={orderButton}>انصراف</Link></div>
  </form>;
}
