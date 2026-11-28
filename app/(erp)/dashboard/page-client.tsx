import Link from "next/link";
import { ArrowLeft, BarChart3, CalendarDays, Clock3, Factory, Package, RefreshCw, ShoppingCart, Users, Warehouse, ShieldCheck, Activity, LayoutGrid } from "lucide-react";
import type { DashboardSummary, DashboardSection, DashboardSeries, DashboardInsights } from "@/modules/dashboard/dashboard-summary-service";
import { chartSegments } from "@/modules/dashboard/dashboard-insights-policy";

const icons = { sales: ShoppingCart, production: Factory, warehouse: Warehouse, packing: Package, hr: Users };
const panel = "min-w-0 rounded-2xl border border-[var(--db-border)] bg-[var(--db-panel)] p-4 shadow-sm sm:p-5";
const muted = "text-xs leading-relaxed text-[var(--db-muted)]";
const iconBox = "grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--db-tint)] text-[var(--db-icon)]";
const titleRow = "mb-4 flex items-start gap-3 [&>div]:min-w-0 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:leading-relaxed [&_p]:text-xs [&_p]:leading-relaxed [&_p]:text-[var(--db-muted)]";
const linkClass = "inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-[var(--db-accent)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--db-accent)]";
const blockTitle = "flex flex-wrap items-baseline justify-between gap-2 [&>h3]:text-base [&>h3]:font-bold [&>span]:text-xs [&>span]:text-[var(--db-muted)]";
const statusGrid = "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-4";
const kpiGrid = "grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,172px),1fr))]";
const shortcutGrid = "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,225px),1fr))] gap-3";
const tones = {
  sales: "[--db-tint:#eaf1ff] [--db-icon:#1d4ed8] group-data-[theme=dark]/theme:[--db-tint:#233751] group-data-[theme=dark]/theme:[--db-icon:#b5ceff]",
  production: "[--db-tint:#e1f5ee] [--db-icon:#08776b] group-data-[theme=dark]/theme:[--db-tint:#193e3c] group-data-[theme=dark]/theme:[--db-icon:#6fe6d1]",
  warehouse: "[--db-tint:#f0eaff] [--db-icon:#7041c7] group-data-[theme=dark]/theme:[--db-tint:#32284c] group-data-[theme=dark]/theme:[--db-icon:#cab3ff]",
  packing: "[--db-tint:#fff0d9] [--db-icon:#9a4e10] group-data-[theme=dark]/theme:[--db-tint:#463521] group-data-[theme=dark]/theme:[--db-icon:#ffcc88]",
  hr: "[--db-tint:#e1f5ee] [--db-icon:#08776b] group-data-[theme=dark]/theme:[--db-tint:#193e3c] group-data-[theme=dark]/theme:[--db-icon:#6fe6d1]",
};
const palette = ["var(--dash-blue)", "var(--dash-teal)", "var(--dash-amber)", "var(--dash-rose)"];
const countFormat = new Intl.NumberFormat("fa-IR");
const number = (value: number) => countFormat.format(value);
const timeFormat = new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" });
const dayFormat = new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", dateStyle: "full" });
const duration = (minutes: number) => `${number(Math.floor(minutes / 60))} ساعت و ${number(minutes % 60)} دقیقه`;

function Bars({ values, labels, title, compact = false }: { values: number[]; labels: string[]; title: string; compact?: boolean }) {
  const max = Math.max(1, ...values);
  return <figure className="min-w-0 w-full m-0" aria-label={title}>
    <div className="grid grid-cols-7 items-end gap-1 sm:gap-2" dir="ltr">
      {values.map((v,i) => <div key={i} className="grid min-w-0 justify-items-center gap-1" title={`${labels[i]}: ${number(v)}`}>
        <span className="text-xs font-bold break-words [overflow-wrap:anywhere]">{number(v)}</span>
        <span className={`flex w-full max-w-7 items-end overflow-hidden rounded-md bg-[var(--db-subtle)] ${compact ? "h-8" : "h-24"}`}><span className="w-full rounded-t-md bg-[var(--dash-blue)]" style={{height:`${v/max*100}%`}} /></span>
        <span className="text-center text-[10px] leading-relaxed text-[var(--db-muted)] [overflow-wrap:anywhere]" dir="rtl">{labels[i]}</span>
      </div>)}
    </div>
  </figure>;
}

function AttendanceChart({ insights }: { insights: DashboardInsights }) {
  const points = insights.attendance;
  const max = Math.max(60, ...points.flatMap(p => [p.worked ?? 0,p.required ?? 0]));
  const x = (i:number) => 28+i*44;
  const y = (minutes:number) => 106-minutes/max*90;
  const paths = (key:"worked"|"required") => points.slice(1).flatMap((p,j) => {
    const a=points[j][key], b=p[key];
    return a===null || b===null ? [] : [`M ${x(j)} ${y(a)} L ${x(j+1)} ${y(b)}`];
  });
  return <figure className="m-0 min-w-0 w-full" aria-label="کارکرد و ساعت موظفی ثبت‌شده در سوابق تأییدشده هفت روز اخیر">
    <svg viewBox="0 0 320 122" role="img" aria-label="خط آبی کارکرد و خط نقطه‌چین ساعت موظفی؛ روز بدون سند تأییدشده فاقد نقطه است" className="mt-3 block h-auto max-h-44 w-full">
      {[16,46,76,106].map(v=><line key={v} x1="15" x2="307" y1={v} y2={v} stroke="var(--db-border)" strokeDasharray="3 4"/>)}
      <path d={paths("required").join(" ")} fill="none" stroke="var(--dash-teal)" strokeWidth="2" strokeDasharray="5 4"/>
      <path d={paths("worked").join(" ")} fill="none" stroke="var(--dash-blue)" strokeWidth="3" strokeLinecap="round"/>
      {points.map((p,i)=><g key={i}>
        {p.required!==null && <circle cx={x(i)} cy={y(p.required)} r="3" fill="var(--dash-teal)"><title>{p.label}؛ موظفی {duration(p.required)}</title></circle>}
        {p.worked!==null && <circle cx={x(i)} cy={y(p.worked)} r="4" fill="var(--dash-blue)"><title>{p.label}؛ کارکرد {duration(p.worked)}</title></circle>}
      </g>)}
    </svg>
    <div className="grid grid-cols-7 gap-1 text-center [&>span]:grid [&>span]:gap-1 [&>span]:text-[10px] [&>span]:text-[var(--db-muted)] [&>span]:[overflow-wrap:anywhere] [&_b]:text-[11px] [&_b]:text-[var(--db-text)]" dir="ltr">{points.map((p,i)=><span key={i} dir="rtl">{p.label}<b>{p.worked===null ? "—" : `${number(Math.floor(p.worked/60))}:${String(p.worked%60).padStart(2,"0")}`}</b></span>)}</div>
    <div className="my-3 flex flex-wrap justify-center gap-4 text-[11px] text-[var(--db-muted)] [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&_i]:inline-block [&_i]:size-2 [&_i]:shrink-0 [&_i]:rounded-full"><span><i style={{background:palette[0]}}/> کارکرد تأییدشده</span><span><i style={{background:palette[1]}}/> ساعت موظفی HR</span></div>
  </figure>;
}

function Section({ section }: { section: DashboardSection }) {
  const Icon = icons[section.key];
  // Only disjoint statuses of the same entity are eligible for a share chart.
  const distribution = section.key === "warehouse" ? [] : section.key === "production" ? section.metrics.slice(0,3) : section.metrics;
  const total = distribution.reduce((sum,m)=>sum+m.value,0);
  const segments = chartSegments(distribution.map(m=>m.value));
  return <section className={`${panel} ${tones[section.key]} flex flex-col`} aria-labelledby={`dashboard-${section.key}`}>
    <header className={titleRow}><span className={iconBox}><Icon size={20} aria-hidden="true"/></span><div><h3 id={`dashboard-${section.key}`}>{section.title}</h3><p>{section.description}</p></div></header>
    {distribution.length>0 && <div className="flex flex-wrap items-center gap-4">
      <div className="relative size-32 shrink-0 [&>svg]:block [&>svg]:size-full [&>div]:absolute [&>div]:inset-0 [&>div]:grid [&>div]:place-content-center [&>div]:gap-1 [&>div]:text-center [&_strong]:text-xl [&_strong]:font-bold [&_small]:text-[9px] [&_small]:text-[var(--db-muted)]">
        <svg viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="44" fill="none" stroke="var(--db-border)" strokeWidth="12"/>
          {segments.map((s,i)=>s.length>0 && <circle key={i} cx="56" cy="56" r="44" pathLength="100" fill="none" stroke={palette[i]} strokeWidth="12" strokeDasharray={`${s.length} ${100-s.length}`} strokeDashoffset={-s.start} transform="rotate(-90 56 56)"/>)}
        </svg><div><strong>{number(total)}</strong><small>وضعیت‌های نمودار</small></div>
      </div>
      <dl className="grid min-w-0 flex-[1_1_132px] gap-3 [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-2 [&>div]:text-xs [&_dt]:flex [&_dt]:items-center [&_dt]:gap-1.5 [&_dd]:font-bold [&_i]:inline-block [&_i]:size-2 [&_i]:shrink-0 [&_i]:rounded-full">{distribution.map((m,i)=><div key={m.label} title={m.description}><dt><i style={{background:palette[i]}}/>{m.label}</dt><dd>{number(m.value)}</dd></div>)}</dl>
    </div>}
    {section.metrics.filter(m=>!distribution.includes(m)).map(m=><div key={m.label} className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--db-subtle)] p-3 text-xs [&>strong]:text-lg" title={m.description}><span>{m.label}</span><strong>{number(m.value)}</strong></div>)}
    <div className="mt-auto flex flex-wrap gap-3 pt-3">{section.links.map(l=><Link key={l.href} href={l.href} className={linkClass}>{l.title}<ArrowLeft size={14} aria-hidden="true"/></Link>)}</div>
  </section>;
}

function Trend({ series, labels }: { series: DashboardSeries; labels: string[] }) {
  return <section className={panel}><header className={titleRow}><span className={iconBox}><BarChart3 size={20} aria-hidden="true"/></span><div><h3>{series.title}</h3><p>{series.description} · ۷ روز اخیر</p></div></header>
    <div className="mb-4 flex items-baseline gap-2 [&>strong]:text-3xl [&>strong]:font-bold [&>span]:text-xs [&>span]:text-[var(--db-muted)]"><strong>{number(series.values.reduce((a,b)=>a+b,0))}</strong><span>رکورد در این بازه</span></div>
    <Bars values={series.values} labels={labels} title={series.title}/>
  </section>;
}

function Personal({ insights }: { insights: DashboardInsights }) {
  const approved = insights.attendance.filter(p=>p.worked!==null);
  const minutes = approved.reduce((sum,p)=>sum+(p.worked??0),0);
  return <section aria-labelledby="dashboard-personal" className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,350px),1fr))] items-start gap-4">
    <div className={panel}><header className={titleRow}><span className={iconBox}><Activity size={20} aria-hidden="true"/></span><div><h3 id="dashboard-personal">کارکرد من</h3><p>۷ روز اخیر · فقط سوابق تأییدشده منابع انسانی</p></div></header>
      <div className="grid grid-cols-2 gap-2 [&>div]:grid [&>div]:content-start [&>div]:gap-1 [&>div]:rounded-xl [&>div]:bg-[var(--db-subtle)] [&>div]:p-3 [&_small]:text-xs [&_small]:text-[var(--db-muted)] [&_strong]:text-base [&_strong]:font-bold [&_strong]:leading-relaxed [&_span]:text-[10px] [&_span]:text-[var(--db-muted)]"><div><small>کارکرد ثبت‌شده</small><strong>{approved.length ? duration(minutes) : "—"}</strong><span>{number(approved.length)} روز دارای سند معتبر</span></div><div><small>مرخصی در انتظار</small><strong>{number(insights.pendingLeave)}</strong><Link href="/attendance/leave" className={linkClass}>درخواست‌های من <ArrowLeft size={13} aria-hidden="true"/></Link></div></div>
      <AttendanceChart insights={insights}/>
      <p className={muted}>روز بدون سند تأییدشده با خط تیره مشخص است؛ به معنای غیبت یا کارکرد صفر نیست.</p>
    </div>
    {insights.personal.length>0 && <div className={panel}><header className={titleRow}><span className={iconBox}><ShieldCheck size={20} aria-hidden="true"/></span><div><h3>فعالیت‌های ثبت‌شده من</h3><p>عملیات حساب شما · هفت روز اخیر</p></div></header>
      <div className="grid gap-3">{insights.personal.map(s=><div key={s.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 border-b border-[var(--db-border)] pb-3 [&_h4]:text-xs [&_h4]:font-bold [&_p]:text-[11px] [&_p]:text-[var(--db-muted)] [&>strong]:text-xl [&>strong]:font-bold [&>figure]:col-span-full"><div><h4>{s.title}</h4><p>{s.description}</p></div><strong>{number(s.values.reduce((a,b)=>a+b,0))}</strong><Bars values={s.values} labels={insights.labels} title={s.title} compact/></div>)}</div>
      <p className={muted}>تعداد ثبت عملیات، امتیاز ارزیابی یا درصد راندمان نیست.</p>
    </div>}
  </section>;
}

/** Server-rendered, responsive dashboard. Only server-projected data is rendered. */
export default function DashboardView({ fullName, summary }: { fullName: string; summary: DashboardSummary | null }) {
  return <div dir="rtl" className="sahand-dashboard mx-auto grid w-full min-w-0 max-w-[1700px] gap-4 tabular-nums text-[var(--db-text)] [--db-panel:#fff] [--db-subtle:#f1f5f9] [--db-border:#dce4ed] [--db-text:#15263b] [--db-muted:#506279] [--db-accent:#1d5eb4] [--db-tint:#eaf1ff] [--db-icon:#1d4ed8] [--dash-blue:#2563eb] [--dash-teal:#0d9488] [--dash-amber:#b45309] [--dash-rose:#be185d] group-data-[theme=dark]/theme:[--db-panel:#141f31] group-data-[theme=dark]/theme:[--db-subtle:#1b2a40] group-data-[theme=dark]/theme:[--db-border:#2b3b51] group-data-[theme=dark]/theme:[--db-text:#eef4ff] group-data-[theme=dark]/theme:[--db-muted:#aebed3] group-data-[theme=dark]/theme:[--db-accent:#a6caff] group-data-[theme=dark]/theme:[--db-tint:#233751] group-data-[theme=dark]/theme:[--db-icon:#b5ceff] group-data-[theme=dark]/theme:[--dash-blue:#7ba8ff] group-data-[theme=dark]/theme:[--dash-teal:#39d5bc] group-data-[theme=dark]/theme:[--dash-amber:#fbbf62] group-data-[theme=dark]/theme:[--dash-rose:#f58cb8]">
    <header className="relative isolate flex min-w-0 flex-col gap-4 overflow-hidden rounded-2xl bg-linear-to-br from-[#142b66] via-[#244caa] to-[#3976d6] p-5 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-7 before:pointer-events-none before:absolute before:-bottom-20 before:-left-20 before:h-52 before:w-96 before:bg-white/10 before:[clip-path:polygon(0_100%,32%_25%,47%_52%,69%_0,100%_100%)]">
      <div className="relative z-10 min-w-0"><span className="inline-flex items-center gap-2 text-xs font-semibold text-blue-100"><LayoutGrid size={15} aria-hidden="true"/> فضای کاری من · SAHAND ERP</span><h2 className="my-2 text-xl font-bold leading-relaxed [overflow-wrap:anywhere] sm:text-2xl">خوش آمدید، {fullName}</h2><p className="text-sm leading-relaxed text-blue-100">نمای امروز عملیات و عملکرد شما، متناسب با دسترسی‌های سازمانی.</p>
        <span className="mt-3 inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white"><ShieldCheck size={15} aria-hidden="true"/> داده‌های واقعی · متناسب با مجوز شما</span></div>
      <div className="relative z-10 grid min-w-0 shrink-0 justify-items-start gap-2 sm:justify-items-end [&>span]:flex [&>span]:items-center [&>span]:gap-2 [&>span]:text-sm [&>span]:font-bold [&>small]:text-[11px] [&>small]:text-blue-100">{summary && <><span><CalendarDays size={17} aria-hidden="true"/>{dayFormat.format(new Date(summary.checkedAt))}</span><small>آخرین خواندن داده‌ها (تهران): <time dateTime={summary.checkedAt}>{timeFormat.format(new Date(summary.checkedAt))}</time></small></>}
        <form action="/dashboard" method="get"><button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-bold text-blue-900! hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"><RefreshCw size={16} aria-hidden="true"/> تازه‌سازی</button></form></div>
    </header>
    {!summary ? <section role="alert" className={panel}><h3 className="mb-2 text-base font-bold">داده‌های داشبورد در دسترس نیست</h3><p className={muted}>خواندن اطلاعات موفق نبود. از دکمه تازه‌سازی استفاده کنید؛ هیچ مقدار نمونه نمایش داده نمی‌شود.</p></section> : <>
      {summary.sections.length>0 && <section aria-label="شاخص‌های اصلی" className={kpiGrid}>{summary.sections.map(s=>{const Icon=icons[s.key];const m=s.metrics[0];return <div key={s.key} className={`${panel} ${tones[s.key]} flex flex-col items-start gap-3 sm:flex-row sm:items-center [&>div]:grid [&>div]:min-w-0 [&>div]:gap-1 [&_small]:text-xs [&_small]:text-[var(--db-muted)] [&_strong]:text-2xl [&_strong]:font-bold [&_strong]:[overflow-wrap:anywhere] [&>div>span]:text-[11px] [&>div>span]:text-[var(--db-muted)]`}><span className={iconBox}><Icon size={20} aria-hidden="true"/></span><div><small>{m.label}</small><strong>{number(m.value)}</strong><span>{s.title}</span></div></div>;})}</section>}
      {summary.insights && <Personal insights={summary.insights}/>}
      {summary.sections.length>0 ? <section aria-labelledby="dashboard-metrics" className="grid min-w-0 gap-3"><div className={blockTitle}><h3 id="dashboard-metrics">نمای عملیات</h3><span>وضعیت ثبت‌شده · نه پایش زنده</span></div><div className={statusGrid}>{summary.sections.map(section=><Section key={section.key} section={section}/>)}</div></section> : <p role="status" className={muted}>آمار سراسری فقط برای کاربران دارای مجوز مشاهده سراسری بخش مربوطه نمایش داده می‌شود.</p>}
      {summary.insights && summary.insights.trends.length>0 && <section aria-labelledby="dashboard-trends" className="grid min-w-0 gap-3"><div className={blockTitle}><h3 id="dashboard-trends">روند هفتگی عملیات</h3><span>تعداد رکوردها، نه مبلغ یا مقدار محصول</span></div><div className={statusGrid}>{summary.insights.trends.map(s=><Trend key={s.key} series={s} labels={summary.insights!.labels}/>)}</div></section>}
      <section aria-labelledby="dashboard-shortcuts" className="grid min-w-0 gap-3"><div className={blockTitle}><h3 id="dashboard-shortcuts">دسترسی سریع من</h3><span>مسیرهای مجاز سامانه</span></div><div className={shortcutGrid}>{summary.links.map(link=><Link key={link.href} href={link.href} className="flex min-h-[76px] min-w-0 items-center gap-3 rounded-2xl border border-[var(--db-border)] bg-[var(--db-panel)] p-3 shadow-sm hover:border-[var(--db-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--db-accent)] [&>span:nth-child(2)]:grid [&>span:nth-child(2)]:min-w-0 [&>span:nth-child(2)]:flex-1 [&>span:nth-child(2)]:gap-1 [&_b]:text-xs [&_small]:text-[11px] [&_small]:text-[var(--db-muted)] [&>svg]:shrink-0 [&>svg]:text-[var(--db-accent)]"><span className={iconBox}><Clock3 size={18} aria-hidden="true"/></span><span><b>{link.title}</b><small>{link.description}</small></span><ArrowLeft size={16} aria-hidden="true"/></Link>)}</div></section>
    </>}
  </div>;
}
