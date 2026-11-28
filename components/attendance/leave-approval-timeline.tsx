import { CheckCircle2, Clock3, Circle, XCircle } from 'lucide-react';
import { leaveFlow, leaveFlowLabel, leaveRoleLabels, leaveTimeline, type LeaveStepView } from '@/modules/attendance/leave-workspace-view';
const labels={approved:'تأیید شد',rejected:'رد شد',current:'مرحله فعلی',waiting:'در انتظار مرحله قبل',stopped:'متوقف / بدون تصمیم',unknown:'نامشخص'};
const colors={approved:'var(--green)',rejected:'var(--red)',current:'var(--accent)',waiting:'var(--muted)',stopped:'var(--muted)',unknown:'var(--muted)'};
export function leaveDate(value:string){const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('fa-IR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tehran'}).format(date):'نامشخص';}
export function LeaveApprovalTimeline({status,steps}:{status:string;steps:readonly LeaveStepView[]}){
  const timeline=leaveTimeline(status,steps);
  return <section aria-label="مسیر تأیید مرخصی" className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 text-[var(--text)]">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">مسیر تأیید ثبت‌شده</h3><span className="text-xs text-[var(--muted)]">{leaveFlowLabel(leaveFlow(steps))}</span></div>
    {timeline.length===0?<p className="text-xs text-[var(--muted)]">مرحله‌ای ثبت نشده است.</p>:<ol className="grid gap-2 sm:grid-cols-2">{timeline.map(step=>{const Icon=step.state==='approved'?CheckCircle2:step.state==='rejected'?XCircle:step.state==='current'?Clock3:Circle;return <li key={step.stepOrder} className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"><div className="flex items-start gap-2"><Icon className="mt-0.5 shrink-0" size={17} style={{color:colors[step.state]}}/><div className="min-w-0"><p className="text-sm font-semibold">{leaveRoleLabels[step.requiredRole]??step.requiredRole}</p><p className="mt-1 text-xs" style={{color:colors[step.state]}}>{labels[step.state]}</p>{step.decidedAt&&<p className="mt-1 text-xs text-[var(--muted)]">{leaveDate(step.decidedAt)}</p>}</div></div>{step.note&&<p className="mt-2 whitespace-pre-wrap text-xs [overflow-wrap:anywhere] text-[var(--muted)]">{step.note}</p>}</li>;})}</ol>}
  </section>;
}
