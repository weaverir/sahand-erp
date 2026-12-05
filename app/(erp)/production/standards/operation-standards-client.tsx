"use client";
import { CountDistribution, productionTheme } from "@/components/production/production-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, ClipboardCheck, RefreshCcw, ShieldCheck, TriangleAlert } from "lucide-react";

import { ResourceNav, ResourceSteps } from "@/components/production/resource-workspace";
import { matchesResourceSearch } from "@/modules/production/resource-workspace-view";

type Machine = { id: string; code: string; name: string; workCenterCode: string };
type Product = { sku: string; name: string };
type Step = { id: string; operationCode: string; operationName: string; workCenterCode: string | null; outputUnit: string | null; routingVersion: { versionNumber: number; productProfile: { item: Product } } };
type Standard = { id: string; machineId: string; routingStepId: string; version: number; status: "DRAFT" | "ACTIVE" | "RETIRED";
  outputUnit: string; goodPerHour: string; minGoodPerHour: string | null; maxGoodPerHour: string | null; notes: string | null; createdByUserId: string; approvedByUserId: string | null;
  activatedAt: string | null; createdAt: string; machine: { name: string; code: string }; routingStep: { operationName: string; operationCode: string; routingVersion: { productProfile: { item: Product } } } };
type Observation = { id: string; orderNumber: string; kitSequence: number; machineName: string; machineCode: string;
  operatorName: string; operationName: string; verifiedAt: string | null; outputUnit: string;
  minGoodPerHour: string | null; maxGoodPerHour: string | null; capacityBand: "BELOW" | "WITHIN" | "ABOVE" | null;
  standardId: string | null; standardVersion: number | null; reason: string | null;
  good: string | null; rejected: string | null; actualGoodPerHour: number | null;
  standardGoodPerHour: string | null; expectedGood: string | null; attainmentPercentage: number | null;
  elapsedMinutes: number | null; excludedMinutes: number | null; eligibleMinutes: number | null };
type Overview = { days: number; machines: Machine[]; steps: Step[]; standards: Standard[]; observations: Observation[];
  limits: Record<string, boolean>; note: string };
type Envelope<T> = { success: boolean; data: T; error?: string };
const panel = "p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm";
const input = "w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const primary = "rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 min-h-11 max-w-full transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";
const unitNames: Record<string, string> = { PIECE: "عدد", METER: "متر", KILOGRAM: "کیلوگرم", GRAM: "گرم", LITER: "لیتر", BOX: "بسته", ROLL: "رول", SET: "ست" };
async function api<T>(url: string, method = "GET", payload?: unknown): Promise<T> {
  const response = await fetch(url, { method, credentials: "same-origin", cache: "no-store",
    headers: payload === undefined ? undefined : { "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload) });
  const body = await response.json() as Envelope<T>;
  if (!response.ok || !body.success) throw new Error(body.error || "خطا در ارتباط با سرور.");
  return body.data;
}
export default function OperationStandardsClient({ currentUserId, canCreate, canApprove }: {
  currentUserId: string; canCreate: boolean; canApprove: boolean;
}) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [machineId, setMachineId] = useState("");
  const [routingStepId, setRoutingStepId] = useState("");
  const [outputUnit, setOutputUnit] = useState("PIECE");
  const [goodPerHour, setGoodPerHour] = useState("");
  const [minGoodPerHour, setMinGoodPerHour] = useState("");
  const [maxGoodPerHour, setMaxGoodPerHour] = useState("");
  const [reportMachine, setReportMachine] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [versionStatus,setVersionStatus]=useState("all");
  const [versionSearch,setVersionSearch]=useState("");
  const filteredVersions=overview?.standards.filter(s=>(!reportMachine||s.machineId===reportMachine)&&(versionStatus==="all"||s.status===versionStatus)&&matchesResourceSearch(versionSearch,s.machine.code,s.machine.name,s.routingStep.operationCode,s.routingStep.operationName,s.routingStep.routingVersion.productProfile.item.name,s.routingStep.routingVersion.productProfile.item.sku))??[];
  const load = useCallback(async () => {
    setLoading(true);
    try { setOverview(await api<Overview>(`/api/production/standards?days=${days}`)); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "اطلاعات استانداردها دریافت نشد."); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const machine = overview?.machines.find(m => m.id === machineId);
  const availableSteps = useMemo(() => overview?.steps.filter(s => !machine || s.workCenterCode === null || s.workCenterCode === machine.workCenterCode) ?? [], [overview, machine]);
  async function create() {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/production/standards", "POST", { machineId, routingStepId, outputUnit, goodPerHour, minGoodPerHour, maxGoodPerHour, notes });
      setNotice("پیش‌نویس استاندارد ثبت شد. فعال‌سازی فقط پس از تأیید مستقل انجام می‌شود.");
      setNotes(""); setMinGoodPerHour(""); setMaxGoodPerHour(""); setGoodPerHour(""); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "وضعیت ثبت نامشخص است؛ قبل از تلاش مجدد فهرست را تازه کنید."); }
    finally { setBusy(false); }
  }
  async function approve(id: string) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/production/standards/${id}/approve`, "POST");
      setNotice("استاندارد از زمان تأیید فعال شد. گزارش‌های قبل از آن بازنویسی نمی‌شوند.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "نتیجه تأیید نامشخص است؛ قبل از ثبت مجدد فهرست را بررسی کنید."); }
    finally { setBusy(false); }
  }
  return <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
    <section className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
      <Link href="/production" className="inline-flex items-center gap-1 text-xs text-blue-100"><ArrowRight size={15}/> مرکز تولید</Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
        <h1 className="flex items-center gap-2 text-xl font-black leading-tight [overflow-wrap:anywhere]"><BarChart3 size={23}/> ظرفیت ساعتی دستگاه‌ها</h1>
        <button onClick={() => void load()} disabled={busy || loading} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30"><RefreshCcw size={15}/> تازه‌سازی</button>
      </div>
      <p className="mt-3 text-sm leading-7 text-blue-100">استاندارد به یک دستگاه و یک مرحله مسیر ساخت وابسته است. هر نرخ تنها از زمان تأیید مستقل معتبر می‌شود؛ نرخ جدید، رکورد تاریخی را تغییر نمی‌دهد. خروجی این صفحه صرفاً <strong>شاخص فنی توصیفی</strong> است و مبنای حقوق، تنبیه یا رتبه‌بندی کارکنان نیست.</p>
      {error && <p role="alert" className="mt-3 rounded-xl border border-red-300 p-3 text-sm text-red-200">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl border border-emerald-200 p-3 text-sm text-emerald-200">{notice}</p>}
      {overview && Object.values(overview.limits).some(Boolean) && <p className="mt-3 flex items-center gap-2 text-xs text-amber-200"><TriangleAlert size={16}/> فهرست‌ها برای حفظ سرعت محدودند. این نما برای گزارش حسابرسی یا ارزیابی نهایی کامل نیست؛ در صورت تکمیل سقف سابقه استاندارد، محاسبه‌ها غیرفعال می‌شوند.</p>}
    </section>

    <ResourceNav active="standards"/>
    <ResourceSteps steps={["انتخاب دستگاه و عملیات محصول","ثبت حداقل، استاندارد و حداکثر","تصویب نسخه توسط فرد مستقل"]}/>
    {overview&&<CountDistribution title="نسخه‌های استاندارد" description="تعداد نسخه‌های موجود در گزارش؛ نه نرخ عملکرد اپراتورها." segments={[{label:"پیش‌نویس",count:overview.standards.filter(r=>r.status==="DRAFT").length,tone:"amber"},{label:"فعال",count:overview.standards.filter(r=>r.status==="ACTIVE").length,tone:"teal"},{label:"تاریخی",count:overview.standards.filter(r=>r.status==="RETIRED").length,tone:"slate"}]}/>}
    {canCreate && <details className={panel}>
      <summary className="min-h-11 cursor-pointer font-bold leading-7 [overflow-wrap:anywhere]"><ClipboardCheck className="inline ml-2" size={18}/> تعریف پیش‌نویس نرخ استاندارد</summary>
      <p className="my-2 text-xs text-[var(--prd-muted)]">نرخ خروجی سالم مورد انتظار در یک ساعت فعالیت مفید همین دستگاه و عملیات. واحد خروجی باید دقیقاً با واحد گزارش ایستگاه برابر باشد.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2 min-w-0">
        <label className="space-y-1 text-sm min-w-0 max-w-full"><span>دستگاه</span><select className={input} value={machineId} onChange={e => { setMachineId(e.target.value); setRoutingStepId(""); }}><option value="">انتخاب دستگاه</option>{overview?.machines.map(m => <option key={m.id} value={m.id}>{m.code} — {m.name} ({m.workCenterCode})</option>)}</select></label>
        <label className="space-y-1 text-sm min-w-0 max-w-full"><span>عملیات / مسیر ساخت</span><select className={input} value={routingStepId} disabled={!machineId} onChange={e => { setRoutingStepId(e.target.value); setOutputUnit(availableSteps.find(s => s.id === e.target.value)?.outputUnit ?? ""); }}><option value="">انتخاب عملیات</option>{availableSteps.map(s => <option key={s.id} value={s.id}>{s.routingVersion.productProfile.item.sku} — {s.routingVersion.productProfile.item.name} / {s.operationCode} — {s.operationName} / نسخه مسیر {s.routingVersion.versionNumber}</option>)}</select></label>
        <label className="space-y-1 text-sm min-w-0 max-w-full"><span>واحد خروجی سالم</span><select className={input} value={outputUnit} disabled><option value="">واحد تعریف نشده</option>{Object.entries(unitNames).map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>
        <label className="space-y-1 text-sm min-w-0 max-w-full"><span>ظرفیت استاندارد سالم در ساعت</span><input type="text" inputMode="decimal" className={input} value={goodPerHour} onChange={e => setGoodPerHour(e.target.value)} maxLength={16} placeholder="مثلاً 120 یا 12.5"/></label>
        <label className="space-y-1 text-sm min-w-0"><span>حداقل ظرفیت پایدار در ساعت</span><input type="text" inputMode="decimal" className={input} value={minGoodPerHour} onChange={e => setMinGoodPerHour(e.target.value)} maxLength={16} placeholder="600"/></label>
        <label className="space-y-1 text-sm min-w-0"><span>حداکثر ظرفیت مجاز در ساعت</span><input type="text" inputMode="decimal" className={input} value={maxGoodPerHour} onChange={e => setMaxGoodPerHour(e.target.value)} maxLength={16} placeholder="1200"/></label>
      </div>
      <p className="mt-2 text-xs text-[var(--prd-muted)]">حداقل ≤ استاندارد ≤ حداکثر. همه نرخ‌ها برای خروجی سالم در یک ساعت کار مفید و محصول/عملیات انتخاب‌شده هستند.</p>
      <label className="mt-3 block space-y-1 text-sm min-w-0 max-w-full"><span>یادداشت مبنای استاندارد</span><textarea className={input} rows={2} maxLength={600} value={notes} onChange={e => setNotes(e.target.value)} placeholder="روش زمان‌سنجی، شرایط کار و منبع تصویب"/></label>
      <button className={`${primary} mt-3`} onClick={() => void create()} disabled={busy || loading || !machineId || !routingStepId || !goodPerHour.trim() || !minGoodPerHour.trim() || !maxGoodPerHour.trim() || !outputUnit}>ذخیره پیش‌نویس</button>
    </details>}

    {overview && <section className={panel}>
      <h2 className="flex items-center gap-2 font-bold"><BarChart3 size={18}/> نمودار ظرفیت ساعتی دستگاه‌ها</h2>
      <p className="mt-2 text-xs leading-6 text-[var(--prd-muted)]">نرخ‌های مصوب به تفکیک دستگاه، محصول و عملیات. هر نمودار مقیاس مستقل دارد. نبود حد به معنی ظرفیت صفر نیست. فهرست نرخ‌ها محدود به نمای گزارش موجود است؛ نبود رکورد در این نما اثبات نبود استاندارد نیست.</p>
      <label className="mt-3 block space-y-1 text-sm"><span>فیلتر دستگاه (نمودار و فهرست نسخه‌ها)</span><select className={input} value={reportMachine} onChange={e => setReportMachine(e.target.value)}><option value="">همه دستگاه‌ها</option>{overview.machines.map(m => <option key={m.id} value={m.id}>{m.code} — {m.name}</option>)}</select></label>
      <div className="mt-4 grid gap-3 xl:grid-cols-2">
        {overview.standards.filter(s => s.status === "ACTIVE" && (!reportMachine || s.machineId === reportMachine)).map(s => {
          const ceiling = Number(s.maxGoodPerHour ?? s.goodPerHour);
          const bars = [{label:"حداقل", value:s.minGoodPerHour, color:"bg-slate-400"}, {label:"استاندارد", value:s.goodPerHour, color:"bg-blue-600"}, {label:"حداکثر", value:s.maxGoodPerHour, color:"bg-teal-600"}];
          return <div key={s.id} className="min-w-0 rounded-xl border border-[var(--prd-border)] p-3">
            <h3 className="text-sm font-bold">{s.machine.code} — {s.machine.name}</h3>
            <p className="text-xs text-[var(--prd-muted)]">{s.routingStep.routingVersion.productProfile.item.name} / {s.routingStep.operationName} — {unitNames[s.outputUnit] ?? s.outputUnit}/ساعت</p>
            {bars.map(b => <div key={b.label} className="mt-3"><div className="flex justify-between gap-2 text-xs"><span>{b.label}</span><strong>{b.value ?? "تعریف نشده"}</strong></div><div className="mt-1 h-2.5 rounded-full bg-[var(--prd-soft)] overflow-hidden">{b.value !== null && ceiling > 0 && <div className={`h-full rounded-full ${b.color}`} style={{width:`${Math.min(100, Number(b.value)/ceiling*100)}%`}}/>}</div></div>)}
          </div>;
        })}
        {!overview.standards.some(s => s.status === "ACTIVE" && (!reportMachine || s.machineId === reportMachine)) && <p className="text-sm text-[var(--prd-muted)]">در نمای فعلی نرخ مصوبی برای این انتخاب موجود نیست.</p>}
      </div>
      <p className="mt-3 text-xs text-[var(--prd-muted)]">برای تکمیل حدود نرخ‌های قدیمی، نسخه جدید استاندارد همان عملیات را ثبت و تصویب کنید.</p>
    </section>}

    <section className={panel}>
      <h2 className="flex items-center gap-2 font-bold leading-7 [overflow-wrap:anywhere]"><ShieldCheck size={18}/> نسخه‌ها و تصویب مستقل استاندارد</h2>
      <p className="mt-2 text-xs leading-6 text-[var(--prd-muted)]">نسخه‌های قبلی حذف یا ویرایش نمی‌شوند. تأیید نسخه تازه، نسخه قبلی را برای عملیات آینده بازنشسته می‌کند اما در گزارش‌های تاریخی معتبر نگه می‌دارد.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm">جست‌وجوی نسخه<input className={input} value={versionSearch} onChange={e=>setVersionSearch(e.target.value)} placeholder="دستگاه، محصول یا عملیات"/></label><label className="text-sm">وضعیت نسخه<select className={input} value={versionStatus} onChange={e=>setVersionStatus(e.target.value)}><option value="all">همه نسخه‌ها</option><option value="DRAFT">منتظر تصویب</option><option value="ACTIVE">فعال</option><option value="RETIRED">تاریخی</option></select></label></div>
      {overview&&!loading&&!error&&<p className="mt-2 text-xs text-[var(--prd-muted)]">{filteredVersions.length.toLocaleString("fa-IR")} از {overview.standards.length.toLocaleString("fa-IR")} نسخه دریافت‌شده</p>}
      <div className="mt-3 overflow-x-auto min-w-0 max-w-full rounded-xl"><table className="w-full min-w-[850px] text-right text-sm border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5"><thead><tr className="border-b text-xs text-[var(--prd-muted)] border-[var(--prd-border)]"><th className="p-2">دستگاه / عملیات</th><th className="p-2">نسخه</th><th className="p-2">نرخ استاندارد</th><th className="p-2">وضعیت</th><th className="p-2">تاریخ فعال‌سازی</th><th className="p-2">تصمیم</th></tr></thead><tbody>
        {filteredVersions.map(s => <tr key={s.id} className="border-b align-top border-[var(--prd-border)]"><td className="p-2"><strong>{s.machine.code} — {s.machine.name}</strong><p className="text-xs text-[var(--prd-muted)]">{s.routingStep.operationCode} / {s.routingStep.operationName} / {s.routingStep.routingVersion.productProfile.item.name}</p>{s.notes && <p className="mt-1 text-xs text-[var(--prd-muted)]">{s.notes}</p>}</td><td className="p-2">{s.version}</td><td className="p-2">{s.goodPerHour} {unitNames[s.outputUnit] ?? s.outputUnit}/ساعت<p className="text-xs text-[var(--prd-muted)]">حداقل: {s.minGoodPerHour ?? "نامشخص"} | حداکثر: {s.maxGoodPerHour ?? "نامشخص"}</p></td><td className="p-2">{s.status === "DRAFT" ? "پیش‌نویس" : s.status === "ACTIVE" ? "فعال" : "تاریخی"}</td><td className="p-2 text-xs">{s.activatedAt ? new Date(s.activatedAt).toLocaleString("fa-IR") : "—"}</td><td className="p-2">{canApprove && s.status === "DRAFT" && s.createdByUserId !== currentUserId ? <button disabled={busy || loading} className={primary} onClick={() => void approve(s.id)}>تأیید و فعال‌سازی</button> : <span className="text-xs text-[var(--prd-muted)]">{s.status === "DRAFT" && s.createdByUserId === currentUserId ? "نیازمند تأیید نفر دوم" : "—"}</span>}</td></tr>)}
      </tbody></table></div>
      {overview && !loading && !error && !filteredVersions.length && <p role="status" className="py-3 text-sm text-[var(--prd-muted)]">نسخه‌ای مطابق فیلترها در فهرست دریافت‌شده وجود ندارد.</p>}
    </section>

    <details className={panel}>
      <summary className="min-h-11 cursor-pointer font-bold leading-7 [overflow-wrap:anywhere]">مقایسه عملیاتی خروجی تأییدشده با استاندارد همان زمان</summary><div className="flex flex-wrap items-center justify-between gap-3 min-w-0"><label className="flex items-center gap-2 text-xs min-w-0 max-w-full">بازه <select className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50" value={days} onChange={e => setDays(Number(e.target.value) as 7 | 30 | 90)}><option value={7}>۷ روز</option><option value={30}>۳۰ روز</option><option value={90}>۹۰ روز</option></select></label></div>
      <p className="mt-2 text-xs leading-6 text-[var(--prd-muted)]">زمان واقعی بین پذیرش QR و ارسال خروجی ایستگاه مبناست. فقط توقف تأییدشده غیرمنتسب به اپراتور از آن حذف می‌شود. توقف‌های تأییدنشده و استراحت‌های ثبت‌نشده هنوز ممکن است تفسیر نرخ را تحت تأثیر بگذارند؛ هیچ امتیاز یا جریمه‌ای از این نسبت تولید نمی‌شود.</p>
      <div className="mt-3 overflow-x-auto min-w-0 max-w-full rounded-xl"><table className="w-full min-w-[1120px] text-right text-sm border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5"><thead><tr className="border-b text-xs text-[var(--prd-muted)] border-[var(--prd-border)]"><th className="p-2">سفارش / ایستگاه</th><th className="p-2">دستگاه / اپراتور</th><th className="p-2">خروجی سالم</th><th className="p-2">زمان مفید / توقف</th><th className="p-2">نرخ مصوب</th><th className="p-2">هدف همان بازه</th><th className="p-2">نرخ واقعی</th><th className="p-2">نسبت توصیفی</th></tr></thead><tbody>{overview?.observations.map(o => <tr key={o.id} className="border-b align-top border-[var(--prd-border)]"><td className="p-2"><strong>{o.orderNumber} / کیت {o.kitSequence}</strong><p className="text-xs text-[var(--prd-muted)]">{o.operationName}</p></td><td className="p-2">{o.machineCode} — {o.machineName}<p className="text-xs text-[var(--prd-muted)]">{o.operatorName}</p></td><td className="p-2">{o.good ?? "—"} {unitNames[o.outputUnit] ?? o.outputUnit}</td><td className="p-2">{o.eligibleMinutes === null ? "—" : `${o.eligibleMinutes.toFixed(1)} دقیقه`}<p className="text-xs text-[var(--prd-muted)]">توقف: {o.excludedMinutes === null ? "—" : `${o.excludedMinutes.toFixed(1)} دقیقه`}</p></td><td className="p-2">{o.standardGoodPerHour ? `${o.standardGoodPerHour} / ساعت (نسخه ${o.standardVersion})` : "—"}<p className="text-xs text-[var(--prd-muted)]">حدود همان نسخه: {o.minGoodPerHour ?? "نامشخص"} – {o.maxGoodPerHour ?? "نامشخص"}</p></td><td className="p-2">{o.expectedGood ?? "—"}</td><td className="p-2">{o.actualGoodPerHour === null ? "—" : o.actualGoodPerHour.toLocaleString("fa-IR")}<p className="text-xs text-[var(--prd-muted)]">{o.capacityBand === "BELOW" ? "کمتر از حداقل؛ بررسی علت" : o.capacityBand === "ABOVE" ? "بالاتر از حداکثر؛ بررسی صحت" : o.capacityBand === "WITHIN" ? "در بازه تعریف‌شده" : "بازه قابل ارزیابی نیست"}</p></td><td className="p-2">{o.attainmentPercentage === null ? <span className="text-xs text-[var(--prd-muted)]">{o.reason}</span> : `${o.attainmentPercentage.toLocaleString("fa-IR")}%`}</td></tr>)}</tbody></table></div>
      {!loading && !overview?.observations.length && <p className="py-4 text-sm text-[var(--prd-muted)]">گزارش ایستگاه تأییدشده‌ای در این بازه وجود ندارد.</p>}
    </details>
  </main>;
}
