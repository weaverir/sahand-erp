"use client";
import { useActionState } from "react";
import { orderField, orderMuted, orderPanel, orderPrimary } from "@/components/orders/order-ui";
import { customerCatalogColorClasses } from "@/modules/sales/customer-classification-policy";
import { saveCategory, saveTag } from "./actions";

type State = { error: string; success?: string };
type Item = { id: string; name: string; description: string | null; colorKey: string; isActive: boolean; updatedAt: Date; usageCount: number };
const colors = [{ value: "slate", label: "خاکستری" }, { value: "blue", label: "آبی" }, { value: "violet", label: "بنفش" }, { value: "emerald", label: "سبز" }, { value: "amber", label: "کهربایی" }, { value: "rose", label: "صورتی" }];

function Feedback({ state }: { state: State }) {
  return <>{state.error && <p role="alert" className="rounded-lg border border-rose-500/40 p-2 text-xs">{state.error}</p>}{state.success && <p role="status" className="rounded-lg border border-emerald-500/30 p-2 text-xs text-emerald-700 group-data-[theme=dark]/theme:text-emerald-200">{state.success}</p>}</>;
}
function CatalogFields({ item }: { item?: Item }) {
  return <>
    {item && <><input type="hidden" name="id" value={item.id}/><input type="hidden" name="updatedAt" value={item.updatedAt.toISOString()}/></>}
    <label className="grid gap-1 text-xs font-medium">نام<input name="name" className={orderField} defaultValue={item?.name ?? ""} maxLength={100} required/></label>
    <label className="grid gap-1 text-xs font-medium">توضیحات<input name="description" className={orderField} defaultValue={item?.description ?? ""} maxLength={500}/></label>
    <label className="grid gap-1 text-xs font-medium">رنگ<select name="colorKey" className={orderField} defaultValue={item?.colorKey ?? "slate"}>{colors.map(color => <option key={color.value} value={color.value}>{color.label}</option>)}</select></label>
    {item && <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="isActive" defaultChecked={item.isActive} className="size-4 accent-blue-600"/> فعال باشد</label>}
  </>;
}
function CreateCategory() {
  const [state, action, pending] = useActionState(saveCategory, { error: "" });
  return <form action={action} className="grid gap-3 rounded-xl border border-[var(--ord-border)] p-3"><h3 className="font-bold">افزودن دسته‌بندی</h3><CatalogFields/><Feedback state={state}/><button className={orderPrimary} disabled={pending}>{pending ? "در حال ذخیره…" : "ثبت دسته"}</button></form>;
}
function CreateTag() {
  const [state, action, pending] = useActionState(saveTag, { error: "" });
  return <form action={action} className="grid gap-3 rounded-xl border border-[var(--ord-border)] p-3"><h3 className="font-bold">افزودن برچسب</h3><CatalogFields/><Feedback state={state}/><button className={orderPrimary} disabled={pending}>{pending ? "در حال ذخیره…" : "ثبت برچسب"}</button></form>;
}
function CategoryEditor({ item }: { item: Item }) {
  const [state, action, pending] = useActionState(saveCategory, { error: "" });
  return <form action={action} className="grid gap-2 rounded-xl border border-[var(--ord-border)] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className={`rounded-full border px-2 py-1 text-xs ${customerCatalogColorClasses(item.colorKey)}`}>{item.name}</span><span className={orderMuted}>{item.usageCount.toLocaleString("fa-IR")} مشتری</span></div><CatalogFields item={item}/><Feedback state={state}/><button className={orderPrimary} disabled={pending}>{pending ? "در حال ذخیره…" : "ذخیره تغییرات"}</button></form>;
}
function TagEditor({ item }: { item: Item }) {
  const [state, action, pending] = useActionState(saveTag, { error: "" });
  return <form action={action} className="grid gap-2 rounded-xl border border-[var(--ord-border)] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className={`rounded-full border px-2 py-1 text-xs ${customerCatalogColorClasses(item.colorKey)}`}>{item.name}</span><span className={orderMuted}>{item.usageCount.toLocaleString("fa-IR")} مشتری</span></div><CatalogFields item={item}/><Feedback state={state}/><button className={orderPrimary} disabled={pending}>{pending ? "در حال ذخیره…" : "ذخیره تغییرات"}</button></form>;
}

export default function CatalogManager({ categories, tags }: { categories: Item[]; tags: Item[] }) {
  return <div className="grid gap-5 xl:grid-cols-2">
    <section className={`${orderPanel} grid content-start gap-4`}><div><h2 className="text-lg font-bold">دسته‌بندی‌های مشتریان</h2><p className={orderMuted}>هر مشتری یک دسته‌بندی اصلی دارد. غیرفعال‌سازی، دسته‌بندی‌های قبلی را حذف نمی‌کند.</p></div><CreateCategory/>{categories.length ? <div className="grid gap-3">{categories.map(item => <CategoryEditor key={item.id} item={item}/>)}</div> : <p className={orderMuted}>هنوز دسته‌ای ثبت نشده است.</p>}</section>
    <section className={`${orderPanel} grid content-start gap-4`}><div><h2 className="text-lg font-bold">برچسب‌های مشتریان</h2><p className={orderMuted}>هر مشتری می‌تواند چند برچسب داشته باشد؛ حداکثر ۲۰ برچسب برای هر مشتری.</p></div><CreateTag/>{tags.length ? <div className="grid gap-3">{tags.map(item => <TagEditor key={item.id} item={item}/>)}</div> : <p className={orderMuted}>هنوز برچسبی ثبت نشده است.</p>}</section>
  </div>;
}
