"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { Check, Tag } from "lucide-react";
import { orderButton, orderField, orderMuted, orderPanel, orderPrimary } from "@/components/orders/order-ui";
import { customerCatalogColorClasses, MAX_CUSTOMER_TAGS } from "@/modules/sales/customer-classification-policy";
import { saveCustomerClassification } from "./actions";

type CatalogOption = { id: string; name: string; colorKey: string; isActive: boolean };
type Props = {
  id: string;
  revision: number;
  customerType: "UNSPECIFIED" | "INDIVIDUAL" | "COMPANY";
  categoryId: string | null;
  tagIds: string[];
  categories: CatalogOption[];
  tags: CatalogOption[];
};

export default function ClassificationForm({ id, revision, customerType, categoryId, tagIds, categories, tags }: Props) {
  const [state, action, pending] = useActionState(saveCustomerClassification.bind(null, id), { error: "" });
  const [type, setType] = useState(customerType);
  const [category, setCategory] = useState(categoryId ?? "");
  const [selectedTags, setSelectedTags] = useState(tagIds);
  const [reason, setReason] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const visibleTags = tags.filter(tag => selectedTags.includes(tag.id) || `${tag.name}`.toLocaleLowerCase().includes(tagSearch.trim().toLocaleLowerCase()));
  const changed = type !== customerType || category !== (categoryId ?? "") || selectedTags.length !== tagIds.length || selectedTags.some(id => !tagIds.includes(id));
  const invalid = selectedTags.length > MAX_CUSTOMER_TAGS;
  return <form action={action} className={`${orderPanel} grid gap-5`}>
    <input type="hidden" name="revision" value={revision}/>
    <input type="hidden" name="tagIds" value={JSON.stringify(selectedTags)}/>
    <fieldset disabled={pending} className="grid gap-5 lg:grid-cols-2">
      <label className="grid content-start gap-2 text-sm font-medium">نوع مشتری
        <select name="customerType" className={orderField} value={type} onChange={event => setType(event.target.value as Props["customerType"])}>
          <option value="UNSPECIFIED">نامشخص</option><option value="INDIVIDUAL">حقیقی</option><option value="COMPANY">حقوقی</option>
        </select>
        <span className={orderMuted}>مشتریان قبلی تا زمان تعیین نوع، در وضعیت «نامشخص» باقی می‌مانند.</span>
      </label>
      <label className="grid content-start gap-2 text-sm font-medium">دسته‌بندی اصلی
        <select name="categoryId" className={orderField} value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">بدون دسته‌بندی</option>
          {categories.map(item => <option key={item.id} value={item.id}>{item.name}{!item.isActive ? " (غیرفعال؛ فقط حفظ مقدار فعلی)" : ""}</option>)}
        </select>
        <span className={orderMuted}>هر مشتری در این نسخه یک دسته‌بندی اصلی دارد.</span>
      </label>
      <section className="grid gap-3 lg:col-span-2 rounded-2xl border border-[var(--ord-border)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><Tag size={18}/> برچسب‌ها</h2><span className={orderMuted}>{selectedTags.length} از {MAX_CUSTOMER_TAGS}</span></div>
        <input className={orderField} value={tagSearch} onChange={event => setTagSearch(event.target.value)} placeholder="جست‌وجوی برچسب" aria-label="جست‌وجوی برچسب"/>
        <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
          {visibleTags.length === 0 && <p className={orderMuted}>برچسبی پیدا نشد.</p>}
          {visibleTags.map(tag => {
            const checked = selectedTags.includes(tag.id);
            return <label key={tag.id} className={`flex min-w-0 items-center gap-2 rounded-xl border p-3 text-sm ${checked ? "border-[var(--ord-accent)] bg-[var(--ord-subtle)]" : "border-[var(--ord-border)]"}`}>
              <input type="checkbox" className="size-4 shrink-0 accent-blue-600" checked={checked} disabled={!checked && (!tag.isActive || selectedTags.length >= MAX_CUSTOMER_TAGS)} onChange={event => setSelectedTags(old => event.target.checked ? [...old, tag.id] : old.filter(id => id !== tag.id))}/>
              <span className={`min-w-0 rounded-full border px-2 py-1 text-xs ${customerCatalogColorClasses(tag.colorKey)}`}>{tag.name}</span>
              {!tag.isActive && <span className={orderMuted}>غیرفعال</span>}
            </label>;
          })}
        </div>
        <p className={orderMuted}>برچسب غیرفعال را می‌توان از مشتری حذف کرد، اما تخصیص جدید آن مجاز نیست.</p>
      </section>
      <label className="grid gap-1 text-sm font-medium lg:col-span-2">دلیل تغییر <textarea name="reason" rows={3} maxLength={300} required className={orderField} value={reason} onChange={event => setReason(event.target.value)} placeholder="مثلاً تغییر گروه مشتری بر اساس نوع همکاری"/></label>
    </fieldset>
    {invalid && <p role="alert" className="rounded-xl border border-amber-500/40 p-3 text-sm">تعداد برچسب‌ها بیش از حد مجاز است.</p>}
    {state.error && <p role="alert" className="rounded-xl border border-rose-500/40 p-3 text-sm">{state.error}</p>}
    {state.success && <p role="status" className="rounded-xl border border-emerald-500/30 p-3 text-sm text-emerald-700 group-data-[theme=dark]/theme:text-emerald-200">{state.success}</p>}
    <div className="flex flex-wrap gap-2"><button className={orderPrimary} disabled={pending || invalid || !changed || reason.trim().length < 3}>{pending ? "در حال ذخیره…" : <><Check size={16}/> ذخیره طبقه‌بندی</>}</button><Link href={`/sales/customers/${encodeURIComponent(id)}`} className={orderButton}>بازگشت به پرونده</Link></div>
  </form>;
}
