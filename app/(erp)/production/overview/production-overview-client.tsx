"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, Factory, PackageSearch, RefreshCw, ShieldAlert, Wrench } from "lucide-react";

import { productionTheme, productionPanel, productionHero, productionMuted, productionField, ProductionMetric, CountDistribution, AttainmentBar } from "@/components/production/production-ui";

type Group = { machineId: string; machineCode: string; machineName: string; routingStepId: string;
  operationName: string; outputUnit: string; observations: number; comparable: number; unscored: number;
  actualGood: string | null; expectedGood: string | null; attainmentPercentage: number | null;
  eligibleMinutes: number; excludedMinutes: number };
type Material = { itemId: string; sku: string; name: string; unit: string; allocated: string;
  consumed: string; scrap: string; remaining: string; kitLineCount: number };
type Cause = { sourceType: string; cause: string; unit: string; quantity: string; cases: number };
type Overview = {
  days: number; generatedAt: string;
  operations: { groups: Group[]; comparisons: Array<{ operationName: string; routingStepId: string; outputUnit: string;
    machines: Array<{ machineCode: string; machineName: string; comparable: number; attainmentPercentage: number | null }> }>;
    reviewCandidates: Array<{machineCode: string; routingStepId: string; operationName: string; outputUnit: string; comparable: number;
      attainmentPercentage: number; message: string}>;
    totalObserved: number; comparableObserved: number; unscoredObserved: number };
  materials: { completed: number; excludedIncomplete: number; excludedInconsistent: number; rows: Material[] };
  causes: { duplicateSources: number; rows: Cause[] };
  limits: Record<string, boolean>;
  explanations: { operations: string; materials: string; causes: string; ethics: string };
};
type Envelope = { success: boolean; data?: Overview; error?: string };
const causeLabel: Record<string, string> = {
  MACHINE_FAILURE: "خرابی دستگاه", RAW_MATERIAL_DEFECT: "ایراد مواد اولیه",
  PROCESS_ERROR: "خطای فرایند", SETUP_LOSS: "ضایعات تنظیم اولیه",
  POWER_OUTAGE: "قطعی برق", OPERATOR_ERROR: "خطای انسانی (تأییدشده)",
  UNDETERMINED: "علت نامشخص",
};
const unitLabel: Record<string, string> = { PIECE: "عدد", METER: "متر", KILOGRAM: "کیلوگرم",
  GRAM: "گرم", LITER: "لیتر", BOX: "جعبه", ROLL: "رول", SET: "ست" };
const card = productionPanel;
const muted = productionMuted;
const fmt = (value: number | null) => value === null ? "—" : new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
const unit = (name: string) => unitLabel[name] ?? name;
function percentText(value: number | null) { return value === null ? "فاقد مبنا" : `${fmt(value)}٪`; }

export default function ProductionOverviewClient() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [tab, setTab] = useState<"operations" | "materials" | "causes">("operations");
  const [selectedOperation, setSelectedOperation] = useState("all");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/production/overview?days=${days}`, { credentials: "same-origin", cache: "no-store" });
      const body = await response.json() as Envelope;
      if (!response.ok || !body.success || !body.data) throw new Error(body.error ?? "دریافت گزارش ناموفق بود.");
      if (ticket === requestId.current) setOverview(body.data);
    } catch (caught) {
      if (ticket === requestId.current) { setOverview(null); setError(caught instanceof Error ? caught.message : "ارتباط با سرور برقرار نشد."); }
    } finally { if (ticket === requestId.current) setLoading(false); }
  }, [days]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const operations = useMemo(() => overview?.operations.groups.filter(group =>
    selectedOperation === "all" || group.routingStepId === selectedOperation) ?? [], [overview, selectedOperation]);
  const options = useMemo(() => {
    const items = new Map<string, string>();
    for (const group of overview?.operations.groups ?? []) items.set(group.routingStepId, group.operationName);
    return [...items].sort((a, b) => a[1].localeCompare(b[1], "fa"));
  }, [overview]);
  const incomplete = overview ? Object.values(overview.limits).some(Boolean) : false;
  const totalMaterials = overview?.materials.rows.length ?? 0;
  return <main dir="rtl" className={productionTheme}>
    <section className={productionHero}>
      <Link href="/production" className="inline-flex items-center gap-2 text-xs font-medium text-blue-100"><ArrowRight size={15}/> مرکز تولید</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-black"><BarChart3 size={23}/> داشبورد پایش تولید</h1>
          <p className={`mt-2 max-w-3xl text-sm leading-7 text-blue-100`}>وضعیت دستگاه‌ها و عملیات، مصرف کیت‌های تکمیل‌شده و علت‌های قطعی ضایعات؛ فقط بر اساس شواهد تأییدشده.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="production-overview-days" className="text-xs">بازه گزارش</label>
          <select id="production-overview-days" value={days} onChange={event => { setSelectedOperation("all"); setDays(Number(event.target.value) as 7 | 30 | 90); }}
            className={`${productionField} !w-auto`}>
            <option value={7}>۷ روز</option><option value={30}>۳۰ روز</option><option value={90}>۹۰ روز</option>
          </select>
          <button type="button" onClick={() => void load()} disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">
            <RefreshCw size={15}/> تازه‌سازی
          </button>
        </div>
      </div>
      {overview && !loading && overview.days === days && <p className="mt-3 text-xs text-blue-100">آخرین دریافت: {new Date(overview.generatedAt).toLocaleString("fa-IR", {timeZone:"Asia/Tehran"})}</p>}
    </section>
    {error && <div role="alert" className="rounded-xl border border-red-300 p-4 text-sm text-red-600">{error}</div>}
    {loading && <p className="text-sm text-slate-500" role="status">در حال دریافت گزارش…</p>}
    {overview && !loading && overview.days === days && <>
      {incomplete && <section role="status" className="rounded-xl border border-amber-300 px-4 py-3 text-sm leading-7 text-amber-700 group-data-[theme=dark]/theme:text-amber-300">
        <ShieldAlert size={17} className="ml-2 inline"/> سقف تعداد رکورد در یک یا چند منبع پر شده است؛ گزارش نمونه‌ای و ناقص است و نباید به کل کارخانه تعمیم داده شود. بازه کوتاه‌تری انتخاب کنید.
      </section>}
      <section className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          { title: "مشاهدات ایستگاهی بررسی‌شده", value: fmt(overview.operations.totalObserved), icon: Factory },
          { title: "مشاهدات دارای مبنای معتبر", value: fmt(overview.operations.comparableObserved), icon: BarChart3 },
          { title: "کیت تکمیل‌شده قابل گزارش", value: fmt(overview.materials.completed), icon: PackageSearch },
          { title: "گروه نیازمند بررسی فرایند", value: fmt(overview.operations.reviewCandidates.length), icon: Wrench },
        ].map(metric => <ProductionMetric key={metric.title} label={metric.title} value={metric.value} icon={<metric.icon size={19}/>}/>)}
      </section>
      <div className="grid min-w-0 gap-3 xl:grid-cols-2">
        <CountDistribution title="پوشش شواهد عملیات" description="تعداد مشاهدات گزارش، نه درصد راندمان کارخانه" segments={[{label:"دارای مبنا",count:overview.operations.comparableObserved,tone:"teal"},{label:"فاقد مبنا",count:overview.operations.unscoredObserved,tone:"slate"}]}/>
        <CountDistribution title="اعتبار شواهد کیت‌ها" description="کیت‌های بررسی‌شده در همین گزارش؛ نه موجودی انبار" segments={[{label:"قابل گزارش",count:overview.materials.completed,tone:"blue"},{label:"تکمیل‌نشده",count:overview.materials.excludedIncomplete,tone:"amber"},{label:"ناسازگار",count:overview.materials.excludedInconsistent,tone:"rose"}]}/>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="نوع گزارش تولید">
        {([ ["operations", "عملکرد دستگاه‌ها"], ["materials", "مصرف مواد و مانده"], ["causes", "علت‌های تأییدشده ضایعات"] ] as const)
          .map(([key, label]) => <button type="button" role="tab" aria-selected={tab === key} key={key}
            onClick={() => setTab(key)} className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab === key ? "bg-blue-600 text-white" : "border border-slate-300"}`}>{label}</button>)}
      </div>
      {tab === "operations" && <section className={`${card} space-y-4`} role="tabpanel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">شاخص عملیاتی دستگاه و مرحله تولید</h2>
          <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm">فیلتر عملیات
            <select value={selectedOperation} onChange={e => setSelectedOperation(e.target.value)} className={`${productionField} max-w-60`}>
              <option value="all">همه عملیات</option>
              {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
        <p className={`text-xs leading-6 ${muted}`}>{overview.explanations.operations}</p>
        <div className="min-w-0 overflow-x-auto"><table className="w-full min-w-[820px] table-fixed text-right text-sm [&_th]:px-2 [&_td]:px-2 [&_td]:py-3 [&_td]:[overflow-wrap:anywhere]">
          <thead><tr className="border-b text-xs"><th className="w-[22%] py-3">عملیات</th><th className="w-[17%]">دستگاه</th><th className="w-[12%]">نمونه معتبر / کل</th><th className="w-[15%]">خروجی سالم / هدف</th><th className="w-[12%]">توقف حذف‌شده</th><th className="w-[22%]">تحقق توصیفی استاندارد</th></tr></thead>
          <tbody>{operations.map(row => <tr key={`${row.machineId}:${row.routingStepId}:${row.outputUnit}`} className="border-b border-slate-100 group-data-[theme=dark]/theme:border-white/10">
            <td className="py-3">{row.operationName}<span className={`block text-xs ${muted}`}>{unit(row.outputUnit)}</span></td>
            <td>{row.machineCode}<span className={`block text-xs ${muted}`}>{row.machineName}</span></td>
            <td>{fmt(row.comparable)} / {fmt(row.observations)}</td>
            <td>{row.actualGood ?? "—"} / {row.expectedGood ?? "—"}</td>
            <td>{fmt(row.excludedMinutes)} دقیقه</td>
            <td className="py-2"><AttainmentBar value={row.attainmentPercentage} label="تحقق استاندارد"/></td>
          </tr>)}</tbody>
        </table>{operations.length === 0 && <p className={`py-5 text-sm ${muted}`}>داده‌ای برای این بازه و فیلتر وجود ندارد.</p>}</div>
        <h3 className="text-sm font-bold">مقایسه فقط بین دستگاه‌های یک عملیات و یک واحد</h3>
        {overview.operations.comparisons.length === 0 ? <p className={`text-xs ${muted}`}>برای مقایسه معتبر حداقل دو دستگاه با سه مشاهده قابل‌مقایسه برای هر دستگاه لازم است.</p> :
          <div className="grid gap-3 lg:grid-cols-2">{overview.operations.comparisons.filter(group => selectedOperation === "all" || group.routingStepId === selectedOperation).map(group =>
            <div className="min-w-0 rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] p-3 [overflow-wrap:anywhere]" key={`${group.routingStepId}:${group.outputUnit}`}>
              <h4 className="mb-3 text-sm font-semibold">{group.operationName} — {unit(group.outputUnit)}</h4>
              {group.machines.map(machine => <div key={machine.machineCode} className="mb-3 flex items-center gap-3 text-xs">
                <span className="w-24 shrink-0 truncate" title={machine.machineName}>{machine.machineCode}</span>
                <div className="min-w-0 flex-1"><AttainmentBar value={machine.attainmentPercentage} label="تحقق استاندارد"/></div>
              </div>)}
            </div>)}</div>}
        {overview.operations.reviewCandidates.length > 0 && <div className="rounded-xl border border-amber-200 p-3">
          <h3 className="text-sm font-semibold">موارد پیشنهادی زیر ۹۰٪ تحقق استاندارد، صرفاً برای بررسی فرایند</h3>
          <div className="mt-2 space-y-2 text-xs">{overview.operations.reviewCandidates.filter(row => selectedOperation === "all" || row.routingStepId === selectedOperation).map(row =>
            <p key={`${row.machineCode}:${row.operationName}`}>{row.machineCode} / {row.operationName}: {percentText(row.attainmentPercentage)} — {row.message}</p>)}</div>
        </div>}
      </section>}
      {tab === "materials" && <section className={`${card} space-y-3`} role="tabpanel">
        <h2 className="font-bold">مصرف و مانده محاسباتی کیت‌های تکمیل‌شده</h2>
        <p className={`text-xs leading-6 ${muted}`}>{overview.explanations.materials}</p>
        <p className={`text-xs ${muted}`}>کیت کامل: {fmt(overview.materials.completed)} | کنارگذاشته‌شده به‌دلیل تکمیل‌نبودن: {fmt(overview.materials.excludedIncomplete)} | داده ناسازگار: {fmt(overview.materials.excludedInconsistent)}</p>
        <div className="min-w-0 overflow-x-auto"><table className="w-full min-w-[730px] text-right text-sm [&_td]:px-2 [&_th]:px-2 [&_td]:[overflow-wrap:anywhere]">
          <thead><tr className="border-b text-xs"><th className="py-3">کالا</th><th>واحد</th><th>تخصیص با پرت BOM</th><th>مصرف واقعی</th><th>ضایعات</th><th>مانده محاسباتی</th></tr></thead>
          <tbody>{overview.materials.rows.map(row => <tr key={`${row.itemId}:${row.unit}`} className="border-b border-slate-100 group-data-[theme=dark]/theme:border-white/10">
            <td className="py-3">{row.name}<span className={`block text-xs ${muted}`}>{row.sku}</span></td>
            <td>{unit(row.unit)}</td><td>{row.allocated}</td><td>{row.consumed}</td><td>{row.scrap}</td><td>{row.remaining}</td>
          </tr>)}</tbody>
        </table>{totalMaterials === 0 && <p className={`py-5 text-sm ${muted}`}>کیت تکمیل‌شده دارای داده معتبر در این بازه پیدا نشد.</p>}</div>
        <p className="text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">مانده به‌معنی سند برگشت یا موجودی قابل فروش نیست. برای مغایرت فیزیکی به گزارش مصرف و برگشت QR مراجعه کنید.</p>
      </section>}
      {tab === "causes" && <section className={`${card} space-y-3`} role="tabpanel">
        <h2 className="font-bold">علت‌های قطعی ضایعات با تاریخ تأیید در بازه گزارش</h2>
        <p className={`text-xs leading-6 ${muted}`}>{overview.explanations.causes}</p>
        <div className="min-w-0 overflow-x-auto"><table className="w-full min-w-[600px] text-right text-sm [&_td]:px-2 [&_th]:px-2 [&_td]:[overflow-wrap:anywhere]">
          <thead><tr className="border-b text-xs"><th className="py-3">منبع</th><th>علت تأییدشده</th><th>مقدار</th><th>واحد</th><th>تعداد پرونده</th></tr></thead>
          <tbody>{overview.causes.rows.map(row => <tr key={`${row.sourceType}:${row.cause}:${row.unit}`} className="border-b border-slate-100 group-data-[theme=dark]/theme:border-white/10">
            <td className="py-3">{row.sourceType === "OUTPUT" ? "خروجی محصول" : "مواد اولیه"}</td>
            <td>{causeLabel[row.cause] ?? row.cause}</td><td>{row.quantity}</td><td>{unit(row.unit)}</td><td>{fmt(row.cases)}</td>
          </tr>)}</tbody>
        </table>{overview.causes.rows.length === 0 && <p className={`py-5 text-sm ${muted}`}>علت تأییدشده‌ای در این بازه ثبت نشده است.</p>}</div>
        {overview.causes.duplicateSources > 0 && <p className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">منابع تکراری شناسایی و از شمارش دوم حذف شدند؛ سوابق نیازمند بررسی است.</p>}
      </section>}
      <section className={`${card} text-xs leading-7 ${muted}`}><ShieldAlert size={17} className="ml-2 inline"/>{overview.explanations.ethics}
        <p className="mt-2">این گزارش لحظه‌ای و از منابع محدود هر بخش خوانده می‌شود. برای تصمیم عملیاتی مهم، اسناد کیت، حواله، کیفیت و توقف را در صفحات مبنا بررسی کنید.</p>
      </section>
    </>}
  </main>;
}
