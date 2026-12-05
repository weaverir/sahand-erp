import type { ReactNode } from "react";

// Direct Tailwind utilities, local to production screens. No global stylesheet dependency.
export const productionTheme = "mx-auto grid w-full min-w-0 max-w-[1700px] gap-4 pb-10 text-[var(--prd-text)] [--prd-panel:#fff] [--prd-soft:#f1f5f9] [--prd-border:#dce4ed] [--prd-text:#15263b] [--prd-muted:#506279] [--prd-accent:#1d5eb4] group-data-[theme=dark]/theme:[--prd-panel:#141f31] group-data-[theme=dark]/theme:[--prd-soft:#1b2a40] group-data-[theme=dark]/theme:[--prd-border:#2b3b51] group-data-[theme=dark]/theme:[--prd-text:#eef4ff] group-data-[theme=dark]/theme:[--prd-muted:#aebed3] group-data-[theme=dark]/theme:[--prd-accent:#a6caff]";
export const productionPanel = "min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] p-4 shadow-sm sm:p-5";
export const productionMuted = "text-sm leading-6 text-[var(--prd-muted)]";
export const productionHero = "min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]";
export const productionField = "w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
export const productionButton = "inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50";
const colors = {blue:"#2563eb",teal:"#0d9488",amber:"#d97706",rose:"#e11d48",slate:"#64748b",violet:"#8b5cf6"} as const;
type Tone = keyof typeof colors;
const fmt = new Intl.NumberFormat("fa-IR", {maximumFractionDigits:2});
export function ProductionMetric({label,value,icon,tone="blue"}:{label:string;value:ReactNode;icon?:ReactNode;tone?:Tone}) {
  return <div className={`${productionPanel} grid min-h-28 content-between gap-3 !p-3`}><div className="flex min-w-0 items-start justify-between gap-2"><span className="min-w-0 text-xs font-semibold leading-6 [overflow-wrap:anywhere]">{label}</span>{icon&&<span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--prd-soft)]" style={{color:colors[tone]}}>{icon}</span>}</div><strong className="text-2xl font-black tabular-nums [overflow-wrap:anywhere]">{value}</strong></div>;
}
export type CountSegment = {label:string;count:number;tone:Tone};
/** A distribution of counts from one bounded evidence set, not a performance score. */
export function CountDistribution({title,description,segments}:{title:string;description:string;segments:readonly CountSegment[]}) {
  const valid=segments.every(s=>Number.isSafeInteger(s.count)&&s.count>=0);
  const total=valid?segments.reduce((n,s)=>n+s.count,0):NaN;
  const known=Number.isSafeInteger(total)&&total>=0;
  return <figure aria-label={title} className={`${productionPanel} m-0 grid content-start gap-3`}><div><h2 className="text-base font-bold">{title}</h2><p className={productionMuted}>{description}</p></div>{!known?<p role="status" className={productionMuted}>داده نمودار معتبر نیست.</p>:total===0?<p className={`${productionMuted} rounded-xl bg-[var(--prd-soft)] p-3`}>رکوردی در این مجموعه ثبت نشده است.</p>:<div className="grid min-w-0 items-center gap-4 sm:grid-cols-[128px_minmax(0,1fr)]"><div className="relative mx-auto size-32 shrink-0"><svg viewBox="0 0 100 100" aria-hidden="true" className="size-full -rotate-90"><circle cx="50" cy="50" r="39" pathLength="100" fill="none" stroke="var(--prd-soft)" strokeWidth="13"/>{segments.map((s,i)=>{const length=s.count/total*100;const start=segments.slice(0,i).reduce((sum,previous)=>sum+previous.count/total*100,0);return length>0?<circle key={i} cx="50" cy="50" r="39" pathLength="100" fill="none" stroke={colors[s.tone]} strokeWidth="13" strokeDasharray={`${length} ${100-length}`} strokeDashoffset={-start}/>:null;})}</svg><div className="absolute inset-0 grid place-content-center text-center"><strong className="text-xl font-black tabular-nums">{fmt.format(total)}</strong><span className="text-xs text-[var(--prd-muted)]">کل رکوردها</span></div></div><figcaption className="grid min-w-0 gap-2">{segments.map((s,i)=><div key={i} className="flex min-w-0 items-center gap-2 text-sm"><span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{backgroundColor:colors[s.tone]}}/><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{s.label}</span><b className="shrink-0 tabular-nums">{fmt.format(s.count)}</b></div>)}</figcaption></div>}</figure>;
}
/** Render the server result as-is; clamp visual width, never the displayed percentage. */
export function AttainmentBar({value,label="تحقق هدف"}:{value:string|number|null;label?:string}) {
  const n=typeof value==="string"&&/^\d+(\.\d+)?$/.test(value)?Number(value):typeof value==="number"?value:NaN;
  const known=Number.isFinite(n)&&n>=0;
  return <div className="grid min-w-0 gap-2" aria-label={label}><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[var(--prd-muted)]">{label}</span><strong className="text-lg font-black tabular-nums">{known?`${fmt.format(n)}٪`:"فاقد مبنا"}</strong></div>{known&&<div aria-hidden="true" className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--prd-soft)]"><div className="h-full rounded-full bg-linear-to-r from-blue-600 to-teal-500" style={{width:`${Math.min(100,n)}%`}}/></div>}{known&&n>100&&<span className="text-xs text-[var(--prd-muted)]">بیش از هدف؛ طول نوار تا ۱۰۰٪ نمایش داده می‌شود.</span>}</div>;
}

/** Read-only mobile presentation of the same evidence as the desktop table. */
export function EvidenceCard({title,fields,children}:{title:ReactNode;fields:readonly (readonly [string,ReactNode])[];children?:ReactNode}) {
  return <article className="min-w-0 rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] p-3 [overflow-wrap:anywhere]"><h3 className="font-bold leading-7">{title}</h3><dl className="mt-3 grid grid-cols-2 gap-3 text-sm">{fields.map(([name,value])=><div key={name} className="min-w-0"><dt className="text-xs text-[var(--prd-muted)]">{name}</dt><dd className="mt-1 font-semibold tabular-nums">{value??"—"}</dd></div>)}</dl>{children&&<div className="mt-3">{children}</div>}</article>;
}
