import Link from "next/link";
import { ArrowLeft, BarChart3, CheckCircle2, Clock3, Factory, RotateCcw, XCircle } from "lucide-react";
import type { Stage } from "@/modules/sales/order-policy";

// Direct Tailwind utilities. Keep this palette local to order pages.
export const orderTheme = "mx-auto grid w-full min-w-0 max-w-[1700px] gap-4 text-[var(--ord-text)] [--ord-panel:#fff] [--ord-subtle:#f1f5f9] [--ord-border:#dce4ed] [--ord-text:#15263b] [--ord-muted:#506279] [--ord-accent:#1d5eb4] group-data-[theme=dark]/theme:[--ord-panel:#141f31] group-data-[theme=dark]/theme:[--ord-subtle:#1b2a40] group-data-[theme=dark]/theme:[--ord-border:#2b3b51] group-data-[theme=dark]/theme:[--ord-text:#eef4ff] group-data-[theme=dark]/theme:[--ord-muted:#aebed3] group-data-[theme=dark]/theme:[--ord-accent:#a6caff]";
export const orderPanel = "min-w-0 rounded-2xl border border-[var(--ord-border)] bg-[var(--ord-panel)] p-4 shadow-sm sm:p-5";
export const orderMuted = "text-xs leading-6 text-[var(--ord-muted)]";
export const orderButton = "inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl border border-[var(--ord-border)] bg-[var(--ord-panel)] px-3 py-2 text-sm font-semibold text-[var(--ord-text)] hover:border-[var(--ord-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ord-accent)] disabled:opacity-50";
export const orderPrimary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50";
export const orderField = "w-full min-w-0 rounded-xl border border-[var(--ord-border)] bg-[var(--ord-subtle)] px-3 py-2.5 text-sm text-[var(--ord-text)] focus-visible:outline-2 focus-visible:outline-[var(--ord-accent)] disabled:opacity-50";
export const orderHero = "flex min-w-0 flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]";
export const stageMeta = {
  SALES_PENDING: { label: "در انتظار فروش", icon: Clock3, color: "#d97706", tone: "bg-amber-100 text-amber-800 group-data-[theme=dark]/theme:bg-amber-400/15 group-data-[theme=dark]/theme:text-amber-200" },
  SALES_REJECTED: { label: "ردشده فروش", icon: XCircle, color: "#e11d48", tone: "bg-rose-100 text-rose-800 group-data-[theme=dark]/theme:bg-rose-400/15 group-data-[theme=dark]/theme:text-rose-200" },
  PRODUCTION_PENDING: { label: "در انتظار تولید", icon: Factory, color: "#2563eb", tone: "bg-blue-100 text-blue-800 group-data-[theme=dark]/theme:bg-blue-400/15 group-data-[theme=dark]/theme:text-blue-200" },
  SCHEDULE_PROPOSED: { label: "پیشنهاد موعد ثبت‌شده", icon: CheckCircle2, color: "#0d9488", tone: "bg-teal-100 text-teal-800 group-data-[theme=dark]/theme:bg-teal-400/15 group-data-[theme=dark]/theme:text-teal-200" },
  PRODUCTION_RETURNED: { label: "بازگشت به فروش", icon: RotateCcw, color: "#8b5cf6", tone: "bg-violet-100 text-violet-800 group-data-[theme=dark]/theme:bg-violet-400/15 group-data-[theme=dark]/theme:text-violet-200" },
} satisfies Record<Stage,{label:string;icon:typeof Clock3;color:string;tone:string}>;
const format = new Intl.NumberFormat("fa-IR");

/** Counts come from the already authorized, unfiltered review-stage groupBy. */
export function OrderStageOverview({ stages, counts, active, href, compact = false }: { stages: Stage[]; counts: {stage:Stage;count:number}[]; active:Stage|"ALL"; href:(stage:Stage|"ALL")=>string; compact?:boolean }) {
  const values = stages.map(stage=>({stage, count:counts.find(c=>c.stage===stage)?.count??0, ...stageMeta[stage]}));
  const total = values.reduce((sum,v)=>sum+v.count,0);
  const distribution=<figure className={`${orderPanel} m-0 grid gap-3`} aria-label="توزیع تعداد سفارش‌ها بر اساس مرحله بررسی">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-800 group-data-[theme=dark]/theme:bg-blue-400/15 group-data-[theme=dark]/theme:text-blue-200"><BarChart3 size={20} aria-hidden="true"/></span><div><h2 className="text-sm font-bold">توزیع مراحل بررسی</h2><p className={orderMuted}>همه سفارش‌های قابل مشاهده، مستقل از جست‌وجو و صفحه جاری</p></div></div><Link href={href("ALL")} aria-current={active==="ALL"?"page":undefined} className={orderButton}><strong className="tabular-nums">{format.format(total)}</strong> کل سفارش‌ها <ArrowLeft size={16} aria-hidden="true"/></Link></div>
      {total===0?<p className={`${orderMuted} rounded-xl bg-[var(--ord-subtle)] p-3`}>هنوز سفارشی در مراحل قابل مشاهده ثبت نشده است.</p>:<div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--ord-subtle)]" aria-hidden="true">{values.filter(v=>v.count>0).map(v=><span key={v.stage} className="h-full min-w-0" style={{width:`${v.count/total*100}%`,backgroundColor:v.color}}/>)}</div>}
      <figcaption className="flex flex-wrap gap-x-5 gap-y-2">{values.map(v=><span key={v.stage} className="inline-flex items-center gap-2 text-xs text-[var(--ord-muted)]"><i aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{backgroundColor:v.color}}/>{v.label}: <b className="tabular-nums text-[var(--ord-text)]">{format.format(v.count)}</b></span>)}</figcaption>
      <p className={orderMuted}>این نمودار مرحله بررسی ثبت‌شده را نشان می‌دهد، نه پیشرفت فیزیکی تولید یا وضعیت جاری ارسال و تحویل.</p>
    </figure>;
  return <section aria-label="نمای کلی مراحل بررسی" className="grid min-w-0 gap-3">
    <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,164px),1fr))]">
      {values.map(({stage,count,label,icon:Icon,tone})=><Link key={stage} href={href(stage)} aria-current={active===stage?"page":undefined} className={`${orderPanel} grid ${compact?"min-h-20":"min-h-28"} content-between gap-3 !p-3 transition-colors hover:border-[var(--ord-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ord-accent)] ${active===stage?"ring-2 ring-[var(--ord-accent)]":""}`}>
        <div className="flex min-w-0 items-start justify-between gap-2"><span className="min-w-0 text-xs font-semibold leading-6 [overflow-wrap:anywhere]">{label}</span><span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone}`}><Icon size={17} aria-hidden="true"/></span></div>
        <div className="flex items-end justify-between gap-2"><strong className="text-2xl font-black tabular-nums [overflow-wrap:anywhere]">{format.format(count)}</strong><ArrowLeft size={15} aria-hidden="true" className="shrink-0 text-[var(--ord-muted)]"/></div>
      </Link>)}
    </div>
    {compact?<details className="min-w-0"><summary className="cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-[var(--ord-muted)]">آمار و نمودار مراحل بررسی</summary>{distribution}</details>:distribution}
  </section>;
}
