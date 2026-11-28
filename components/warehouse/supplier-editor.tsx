"use client";

import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Plus, Pencil, X, Save } from "lucide-react";
import { useThemeStore } from "@/stores/theme.store";

export type SupplierRecord = {
  id: string;
  code: string;
  name: string;
  nationalId: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  isActive: boolean;
  updatedAt: string;
  createdAt: string;
};

type Props = {
  supplier?: SupplierRecord;
  onSaved: (supplier: SupplierRecord) => void | Promise<void>;
  label?: string;
  disabled?: boolean;
};
const inputClass = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 group-data-[theme=dark]/theme:border-white/20 group-data-[theme=dark]/theme:bg-[#202944] group-data-[theme=dark]/theme:text-white";
const fieldLabel = "mb-1 block text-xs font-semibold text-slate-700 group-data-[theme=dark]/theme:text-slate-200";
const empty = { code: "", name: "", nationalId: "", phone: "", email: "", address: "" };

function SupplierForm({ supplier, onSaved, onClose }: {
  supplier?: SupplierRecord;
  onSaved: Props["onSaved"];
  onClose: () => void;
}) {
  const theme = useThemeStore(state => state.theme);
  const [values, setValues] = useState(() => supplier ? {
    code: supplier.code, name: supplier.name, nationalId: supplier.nationalId ?? "",
    phone: supplier.phone ?? "", email: supplier.email ?? "", address: supplier.address ?? "",
  } : empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key: keyof typeof empty, value: string) => setValues(current => ({ ...current, [key]: value }));
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation(); // Modal may be opened from the receipt form; never submit its parent.
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(supplier ? `/api/warehouse/suppliers/${encodeURIComponent(supplier.id)}` : "/api/warehouse/suppliers", {
        method: supplier ? "PATCH" : "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, ...(supplier ? { expectedUpdatedAt: supplier.updatedAt } : {}) }),
      });
      const result = await response.json() as { success: boolean; data?: SupplierRecord; error?: string };
      if (!response.ok || !result.success || !result.data) throw new Error(result.error || "ذخیره تأمین‌کننده ناموفق بود.");
      await onSaved(result.data);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "خطا در ثبت تأمین‌کننده.");
    } finally { setBusy(false); }
  }
  const onCloseSafe = () => { if (!busy) onClose(); };
  return <div data-theme={theme} className="group/theme fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-3 backdrop-blur-sm" dir="rtl" onMouseDown={event => { if (event.target === event.currentTarget) onCloseSafe(); }}>
    <section role="dialog" aria-modal="true" aria-label={supplier ? "ویرایش تأمین‌کننده" : "تعریف تأمین‌کننده جدید"} onKeyDown={event => { if (event.key === "Escape") onCloseSafe(); }} className="my-auto w-full max-w-2xl rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div><h2 className="text-lg font-black text-slate-900 group-data-[theme=dark]/theme:text-white">{supplier ? "ویرایش اطلاعات تأمین‌کننده" : "افزودن تأمین‌کننده جدید"}</h2><p className="mt-1 text-xs text-slate-500 group-data-[theme=dark]/theme:text-slate-300">ثبت و ویرایش مستقیماً در بانک اطلاعاتی سهند انجام می‌شود.</p></div>
        <button type="button" onClick={onCloseSafe} disabled={busy} aria-label="بستن" className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40"><X size={20}/></button>
      </div>
      {error && <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label><span className={fieldLabel}>کد تأمین‌کننده *</span><input autoFocus required maxLength={64} dir="ltr" placeholder="SUP-001" className={inputClass} value={values.code} onChange={e => set("code", e.target.value)} disabled={busy}/></label>
          <label><span className={fieldLabel}>نام شخص یا شرکت *</span><input required maxLength={150} className={inputClass} placeholder="نام تأمین‌کننده" value={values.name} onChange={e => set("name", e.target.value)} disabled={busy}/></label>
          <label><span className={fieldLabel}>شناسه ملی / کد ملی</span><input maxLength={32} inputMode="numeric" className={inputClass} value={values.nationalId} onChange={e => set("nationalId", e.target.value)} disabled={busy}/></label>
          <label><span className={fieldLabel}>شماره تماس</span><input maxLength={40} dir="ltr" className={inputClass} value={values.phone} onChange={e => set("phone", e.target.value)} disabled={busy}/></label>
          <label className="sm:col-span-2"><span className={fieldLabel}>ایمیل</span><input type="email" maxLength={254} dir="ltr" className={inputClass} value={values.email} onChange={e => set("email", e.target.value)} disabled={busy}/></label>
          <label className="sm:col-span-2"><span className={fieldLabel}>نشانی</span><textarea rows={2} maxLength={500} className={inputClass} value={values.address} onChange={e => set("address", e.target.value)} disabled={busy}/></label>
        </div>
        {supplier && <p className="text-xs leading-6 text-amber-700">برای تأمین‌کننده‌ای که رسید انبار دارد، کد، نام و شناسه ملی برای حفظ سوابق قابل تغییر نیستند. اطلاعات تماس همچنان قابل ویرایش است.</p>}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 group-data-[theme=dark]/theme:border-white/10">
          <button type="button" disabled={busy} onClick={onCloseSafe} className="rounded-xl border border-slate-300 px-4 py-2 text-sm disabled:opacity-50">انصراف</button>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save size={16}/>{busy ? "در حال ذخیره..." : "ذخیره تأمین‌کننده"}</button>
        </div>
      </form>
    </section>
  </div>;
}

export default function SupplierEditor({ supplier, onSaved, disabled, label }: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" disabled={disabled} onClick={() => setOpen(true)} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-300 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40 group-data-[theme=dark]/theme:border-blue-400/30 group-data-[theme=dark]/theme:text-blue-200 group-data-[theme=dark]/theme:hover:bg-blue-500/10">
      {supplier ? <Pencil size={14}/> : <Plus size={14}/>} {label ?? (supplier ? "ویرایش" : "تأمین‌کننده جدید")}
    </button>
    {open && createPortal(<SupplierForm supplier={supplier} onSaved={onSaved} onClose={() => setOpen(false)} />, document.body)}
  </>;
}
