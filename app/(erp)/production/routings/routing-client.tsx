"use client";

import { CountDistribution, productionTheme } from "@/components/production/production-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardList, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";

type Unit = "PIECE" | "METER" | "KILOGRAM" | "GRAM" | "LITER" | "BOX" | "ROLL" | "SET";
type Step = { operationCode: string; operationName: string; workCenterCode: string; inputUnit: Unit; outputUnit: Unit;
  incomingMultiplier: string; requiresQC: boolean; operatorReview: boolean; instructions: string };
type VersionStep = { id: string; sequence: number; operationCode: string; operationName: string; workCenterCode: string | null; inputUnit: Unit | null; outputUnit: Unit | null; incomingMultiplier: string | null; requiresQC: boolean; operatorReview: boolean; instructions: string | null };
type Version = { id: string; productProfileId: string; versionNumber: number; status: "DRAFT" | "APPROVED" | "OBSOLETE";
  notes: string | null; createdByUserId: string | null; approvedByUserId: string | null;
  approvedAt: string | null; createdAt: string; steps: VersionStep[];
  productProfile: { item: { sku: string; name: string } } };
type Profile = { id: string; item: { id: string; name: string; sku: string; baseUnit: Unit; isActive: boolean } };
type Overview = { products: Profile[]; versions: Version[]; truncated: { products: boolean; versions: boolean } };
type Envelope<T> = { success: boolean; data: T; error?: string };
const unitLabels: Record<Unit, string> = { PIECE: "عدد", METER: "متر", KILOGRAM: "کیلوگرم", GRAM: "گرم", LITER: "لیتر", BOX: "بسته", ROLL: "رول", SET: "ست" };
const units = Object.keys(unitLabels) as Unit[];
const inputClass = "w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const panel = "p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm";
const primary = "rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 min-h-11 max-w-full transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";
const makeStep = (): Step => ({ operationCode: "", operationName: "", workCenterCode: "", inputUnit: "PIECE", outputUnit: "PIECE",
  incomingMultiplier: "", requiresQC: false, operatorReview: true, instructions: "" });

async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch(path, { method, cache: "no-store", credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined });
  const json = await response.json() as Envelope<T>;
  if (!response.ok || !json.success) throw new Error(json.error ?? "ارتباط با سرور ناموفق بود.");
  return json.data;
}

export default function RoutingClient({ currentUserId, canEdit, canApprove }: { currentUserId: string; canEdit: boolean; canApprove: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [productProfileId, setProductProfileId] = useState("");
  const [notes, setNotes] = useState("");
  const [steps, setSteps] = useState<Step[]>([makeStep()]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try { const result = await api<Overview>("/api/production/routings"); setData(result); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "بارگذاری مسیرها ناموفق بود."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const selectedProfile = data?.products.find(p => p.id === productProfileId);
  const versions = useMemo(() => data?.versions.filter(v => !filter || v.productProfileId === filter) ?? [], [data, filter]);
  const setStep = (index: number, patch: Partial<Step>) => setSteps(old => old.map((s, i) => i === index ? { ...s, ...patch } : s));
  async function create() {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (!productProfileId) throw new Error("محصول را انتخاب کن.");
      await api("/api/production/routings", "POST", { productProfileId, notes,
        steps: steps.map((s, i) => ({ ...s, operatorReview: i < steps.length - 1 && !s.requiresQC && s.operatorReview, incomingMultiplier: s.incomingMultiplier || null })) });
      setNotice("نسخه جدید مسیر به صورت پیش‌نویس ثبت شد؛ تأیید مستقل لازم است.");
      setSteps([makeStep()]); setNotes(""); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "ثبت مسیر ناموفق بود؛ پیش از ثبت دوباره فهرست را تازه کن."); }
    finally { setBusy(false); }
  }
  async function approve(id: string) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/production/routings/${id}/approve`, "POST");
      setNotice("نسخه تصویب شد؛ نسخه‌های قبلی فقط برای سفارش‌های تاریخی حفظ می‌شوند.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "تصویب ناموفق بود؛ وضعیت نسخه را بررسی کن."); }
    finally { setBusy(false); }
  }
  return <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
    <section className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
      <Link href="/production" className="inline-flex items-center gap-1 text-xs text-blue-100"><ArrowRight size={16}/> مرکز تولید</Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
        <h1 className="flex items-center gap-2 text-xl font-black leading-tight [overflow-wrap:anywhere]"><ClipboardList size={22}/> تعریف فرآیند تولید هر محصول</h1>
        <button type="button" onClick={() => void load()} disabled={busy || loading} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30"><RefreshCw size={15}/> به‌روزرسانی</button>
      </div>
      <p className="mt-3 text-sm leading-7 text-blue-100">برای هر محصول، ترتیب ایستگاه‌ها و واحدهای ورودی و خروجی از قبل تعریف می‌شود. انتقال فیزیکی تمام مراحل با یک QR ثابتِ پک انجام می‌شود. نسخه ثبت‌شده قابل ویرایش نیست؛ برای تغییر، نسخه تازه بساز و با حساب دیگری تأیید کن.</p>
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 p-3 text-sm text-red-200">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg border border-emerald-200 p-3 text-sm text-emerald-200">{notice}</p>}
      {data && (data.truncated.products || data.truncated.versions) && <p className="mt-3 text-xs text-amber-200">سقف نمایش فهرست پر شده است؛ برای مرور همه سوابق، گزارش صفحه‌بندی‌شده لازم است.</p>}
    </section>
    {data&&<CountDistribution title="نسخه‌های فرآیند محصول" description="تعداد نسخه‌های خوانده‌شده؛ نه درصد پیشرفت تولید." segments={[{label:"پیش‌نویس",count:data.versions.filter(r=>r.status==="DRAFT").length,tone:"amber"},{label:"مصوب",count:data.versions.filter(r=>r.status==="APPROVED").length,tone:"teal"},{label:"تاریخی",count:data.versions.filter(r=>r.status==="OBSOLETE").length,tone:"slate"}]}/>}
    {canEdit && <section className={panel}>
      <h2 className="font-bold leading-7 [overflow-wrap:anywhere]">تعریف نسخه جدید مسیر</h2>
      <div className="mt-4 grid gap-3 md:grid-cols-2 min-w-0">
        <label className="space-y-1 text-sm min-w-0 max-w-full">محصول
          <select className={inputClass} value={productProfileId} onChange={e => { setProductProfileId(e.target.value); setFilter(e.target.value); }}>
            <option value="">انتخاب محصول</option>
            {data?.products.filter(p => p.item.isActive).map(p => <option key={p.id} value={p.id}>{p.item.sku} — {p.item.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm min-w-0 max-w-full">توضیح نسخه
          <input className={inputClass} maxLength={800} value={notes} onChange={e => setNotes(e.target.value)} placeholder="مثلاً تغییر توالی مراحل تولید"/>
        </label>
      </div>
      {selectedProfile && <p className="mt-2 text-xs text-[var(--prd-muted)]">واحد پایه محصول: {unitLabels[selectedProfile.item.baseUnit]}. هر عملیات می‌تواند واحد متفاوت داشته باشد اما تبدیل باید صریحاً تعریف شود.</p>}
      <div className="mt-4 space-y-3 min-w-0">
        {steps.map((step, i) => <div key={i} className="rounded-xl border p-4 border-[var(--prd-border)] min-w-0">
          <div className="mb-3 flex items-center justify-between min-w-0"><h3 className="font-semibold">ایستگاه {i + 1}</h3>
            <button type="button" disabled={steps.length === 1 || busy} className="inline-flex items-center gap-1 text-xs text-red-600 group-data-[theme=dark]/theme:text-red-300 disabled:opacity-40" onClick={() => setSteps(old => old.filter((_, j) => j !== i))}><Trash2 size={14}/> حذف</button>
          </div>
          <div className="grid gap-3 md:grid-cols-3 min-w-0">
            <label className="space-y-1 text-xs min-w-0 max-w-full">کد عملیات<input className={inputClass} maxLength={40} value={step.operationCode} placeholder="CUT-01" onChange={e => setStep(i, { operationCode: e.target.value })}/></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">نام عملیات<input className={inputClass} maxLength={140} value={step.operationName} placeholder="برش کابل" onChange={e => setStep(i, { operationName: e.target.value })}/></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">کد مرکز کاری<input className={inputClass} maxLength={40} value={step.workCenterCode} placeholder="CUTTING" onChange={e => setStep(i, { workCenterCode: e.target.value })}/></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">واحد ورودی<select className={inputClass} value={step.inputUnit} onChange={e => setStep(i, { inputUnit: e.target.value as Unit })}>{units.map(u => <option key={u} value={u}>{unitLabels[u]}</option>)}</select></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">واحد خروجی<select className={inputClass} value={step.outputUnit} onChange={e => setStep(i, { outputUnit: e.target.value as Unit })}>{units.map(u => <option key={u} value={u}>{unitLabels[u]}</option>)}</select></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">نسبت ورودی به خروجی مرحله قبلی
              <input className={inputClass} disabled={i === 0} value={step.incomingMultiplier} placeholder={i === 0 ? "—" : "فقط برای تبدیل واحد؛ مثال: 0.5"} onChange={e => setStep(i, { incomingMultiplier: e.target.value })}/>
            </label>
          </div>
          {i > 0 && <p className="mt-2 text-xs text-[var(--prd-muted)]">اگر خروجی ایستگاه قبل {unitLabels[steps[i - 1].outputUnit]} و ورودی این مرحله {unitLabels[step.inputUnit]} است، ضریب دقیق «واحد ورودی این مرحله به ازای یک واحد خروجی سالم مرحله قبل» را وارد کن. برای واحد یکسان، خالی بگذار.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-4 min-w-0">
            <label className="flex items-center gap-2 text-xs min-w-0 max-w-full"><input type="checkbox" checked={step.requiresQC} onChange={e => setStep(i, { requiresQC: e.target.checked })}/> نیازمند کنترل کیفیت</label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">روش تأیید خروجی
              <select className={inputClass} disabled={step.requiresQC || i === steps.length - 1} value={step.requiresQC || i === steps.length - 1 || !step.operatorReview ? "supervisor" : "operator"} onChange={e => setStep(i, { operatorReview: e.target.value === "operator" })}>
                <option value="operator">اپراتور ایستگاه بعدی</option><option value="supervisor">مسئول شیفت</option>
              </select>
            </label>
            <label className="min-w-[190px] flex-1 space-y-1 text-xs min-w-0 max-w-full">دستورالعمل<input className={inputClass} maxLength={500} value={step.instructions} onChange={e => setStep(i, { instructions: e.target.value })}/></label>
          </div>
        </div>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 min-w-0">
        <button type="button" disabled={busy || steps.length >= 30} onClick={() => setSteps(old => [...old, makeStep()])} className="inline-flex items-center gap-1 rounded-xl border px-4 py-2.5 text-sm disabled:opacity-40 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]"><Plus size={16}/> افزودن ایستگاه</button>
        <button type="button" disabled={busy || !productProfileId} onClick={() => void create()} className={primary}>ثبت پیش‌نویس مسیر</button>
      </div>
    </section>}
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0"><h2 className="font-bold leading-7 [overflow-wrap:anywhere]">سوابق نسخه‌های فرآیند</h2>
        <select className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50" value={filter} onChange={e => setFilter(e.target.value)}><option value="">همه محصولات</option>
          {data?.products.map(p => <option key={p.id} value={p.id}>{p.item.sku} — {p.item.name}</option>)}
        </select></div>
      <div className="mt-4 space-y-3 min-w-0">
        {versions.map(v => <article key={v.id} className="rounded-xl border p-3 text-sm border-[var(--prd-border)] min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0"><div>
            <h3 className="font-semibold">{v.productProfile.item.sku} — {v.productProfile.item.name} / نسخه {v.versionNumber}</h3>
            <p className="mt-1 text-xs text-[var(--prd-muted)]">وضعیت: {v.status === "DRAFT" ? "پیش‌نویس" : v.status === "APPROVED" ? "مصوب" : "نسخه تاریخی"} — {v.notes ?? "بدون یادداشت"}</p>
          </div>
          {canApprove && v.status === "DRAFT" && v.createdByUserId !== currentUserId && <button type="button" disabled={busy} onClick={() => void approve(v.id)} className="inline-flex items-center gap-1 rounded-xl border border-emerald-600 px-3 py-2 text-xs font-semibold text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)]"><ShieldCheck size={16}/> تصویب مستقل</button>}
          </div>
          <div className="mt-3 overflow-x-auto min-w-0 max-w-full rounded-xl"><table className="w-full min-w-[650px] text-right text-xs border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5"><thead><tr className="border-b text-[var(--prd-muted)] border-[var(--prd-border)]"><th className="p-2">مرحله</th><th className="p-2">عملیات</th><th className="p-2">مرکز کاری</th><th className="p-2">ورودی</th><th className="p-2">خروجی</th><th className="p-2">نسبت تبدیل</th><th className="p-2">تأیید خروجی</th></tr></thead><tbody>
            {v.steps.map(s => <tr key={s.id} className="border-b border-[var(--prd-border)]"><td className="p-2">{s.sequence}</td><td className="p-2">{s.operationName}</td><td className="p-2">{s.workCenterCode ?? "—"}</td><td className="p-2">{s.inputUnit ? unitLabels[s.inputUnit] : "تعریف نشده"}</td><td className="p-2">{s.outputUnit ? unitLabels[s.outputUnit] : "تعریف نشده"}</td><td className="p-2">{s.incomingMultiplier ?? "—"}</td><td className="p-2">{s.operatorReview ? "اپراتور مقصد" : "مسئول شیفت"}</td></tr>)}
          </tbody></table></div>
          {v.createdByUserId === currentUserId && v.status === "DRAFT" && <p className="mt-2 text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">تأیید نسخه خودت مجاز نیست؛ حساب دیگری باید بررسی کند.</p>}
        </article>)}
        {!loading && versions.length === 0 && <p className="text-sm text-[var(--prd-muted)]">مسیر تولیدی در این فهرست وجود ندارد.</p>}
      </div>
    </section>
  </main>;
}
