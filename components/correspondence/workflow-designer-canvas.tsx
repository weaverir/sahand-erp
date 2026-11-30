"use client";

import { ArrowDown, ArrowUp, CheckCircle2, Clock3, GitBranch, Play, Plus, RotateCcw, UserRound, Users, AlertCircle } from "lucide-react";
import type { Recipient, WorkflowDefinition } from "@/modules/correspondence/workflow-template-policy";
import { canAppendStage, recipientCount } from "@/modules/correspondence/workflow-designer-view";

export type WorkflowAssignment = { id: string; responsibilityTitle: string | null; user: { fullName: string }; organizationUnit: { name: string } };
export function recipientLabel(recipient: Recipient, assignments: readonly WorkflowAssignment[]) {
  if (recipient.kind === "SENDER_MANAGER") return "مدیر مستقیم فرستنده";
  if (recipient.kind === "PREVIOUS_MANAGER") return "مدیر مستقیم گیرنده مرحله قبل";
  const target = assignments.find(a => a.id === recipient.assignmentId);
  return target ? `${target.user.fullName} · ${target.organizationUnit.name} · ${target.responsibilityTitle ?? "مسئولیت"}` : recipient.assignmentId ? `انتصاب ناموجود یا غیرفعال (${recipient.assignmentId})` : "گیرنده تعیین نشده";
}
const num = (n: number) => n.toLocaleString("fa-IR");
const ctl = "inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-strong)] p-2 text-xs disabled:opacity-35 focus-visible:ring-2 focus-visible:ring-[var(--accent)]";
function Connector() { return <div aria-hidden="true" className="mx-auto flex h-8 flex-col items-center"><span className="h-4 w-px bg-[var(--accent)] opacity-60"/><ArrowDown className="text-[var(--accent)]" size={15}/></div>; }
export function WorkflowDesignerCanvas({ definition, assignments, units=[], issues, selectedIndex, readOnly, editable, onSelect, onMove, onAdd }: {
  definition: WorkflowDefinition; assignments: readonly WorkflowAssignment[]; units?: readonly {id:string;name:string;code:string}[]; issues: readonly string[][];
  selectedIndex: number; readOnly: boolean; editable: boolean;
  onSelect: (index: number) => void; onMove: (from: number, to: number) => void; onAdd: () => void;
}) {
  const stages = definition.stages;
  const canEdit = editable && !readOnly;
  const parallelCount = stages.filter(s => s.recipients.length > 1).length;
  return <div className="min-w-0 space-y-3">
    <div className="grid grid-cols-3 gap-2" aria-label="خلاصه طراحی">
      {[["مرحله",stages.length],["گیرنده",recipientCount(stages)],["گروه موازی",parallelCount]].map(([label,value])=><div key={label} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 text-center"><p className="text-lg font-black tabular-nums">{num(Number(value))}</p><p className="text-xs text-[var(--muted)]">{label}</p></div>)}
    </div>
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3 sm:p-5" style={{backgroundImage:"radial-gradient(var(--border) 1px, transparent 1px)",backgroundSize:"20px 20px"}}>
      <div className="mx-auto flex w-fit items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-strong)] px-4 py-2 text-sm font-bold"><Play size={16} className="text-[var(--green)]"/> شروع گردش</div>
      {stages.map((stage,index)=>{
        const selected = !readOnly && selectedIndex === index;
        const invalid = !readOnly && !!issues[index]?.length;
        const title = stage.title || "مرحله بدون عنوان";
        return <div key={index}><Connector/><section aria-label={`مرحله ${num(index+1)}: ${title}`} className={`mx-auto max-w-2xl rounded-2xl border bg-[var(--surface-strong)] p-3 shadow-sm ${selected?"border-[var(--accent)] ring-2 ring-[var(--accent)]/20":invalid?"border-[var(--orange)]":"border-[var(--border)]"}`}>
          <div className="flex items-start gap-2">
            {readOnly?<div className="min-w-0 flex-1"><p className="text-xs text-[var(--muted)]">مرحله {num(index+1)}</p><h3 className="break-words font-bold">{title}</h3></div>:<button type="button" aria-pressed={selected} aria-label={`انتخاب مرحله ${num(index+1)}: ${title}`} onClick={()=>onSelect(index)} className="min-w-0 flex-1 rounded-lg p-1 text-right"><span className="block text-xs text-[var(--muted)]">مرحله {num(index+1)} · {selected?"انتخاب شده":"انتخاب برای تنظیمات"}</span><span className="block break-words font-bold">{title}</span></button>}
            {canEdit&&<div className="flex shrink-0 gap-1"><button type="button" aria-label={`انتقال مرحله ${num(index+1)} به بالا`} title="انتقال به بالا" className={ctl} disabled={index===0} onClick={()=>onMove(index,index-1)}><ArrowUp size={15}/></button><button type="button" aria-label={`انتقال مرحله ${num(index+1)} به پایین`} title="انتقال به پایین" className={ctl} disabled={index===stages.length-1} onClick={()=>onMove(index,index+1)}><ArrowDown size={15}/></button></div>}
          </div>
          <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--muted)]"><span className="inline-flex items-center gap-1"><CheckCircle2 size={14}/>{stage.action==="APPROVAL"?"تأیید الزامی":"بررسی الزامی"}</span><span className="inline-flex items-center gap-1"><Clock3 size={14}/>{stage.dueHours===null?"بدون مهلت":`${num(stage.dueHours)} ساعت`}</span>{stage.recipients.length>1&&<span className="inline-flex items-center gap-1 text-[var(--accent)]"><GitBranch size={14}/> همه گیرندگان الزامی</span>}</div>
          {stage.reviewGate&&<p className="mt-2 rounded-lg border border-[var(--orange)] p-2 text-xs text-[var(--orange)]">شرط: نتیجه بررسی مرحله قبل، نیاز به بررسی تکمیلی</p>}
          {stage.condition&&<p className="mt-2 rounded-lg border border-[var(--orange)] p-2 text-xs text-[var(--orange)]">شرط: فقط فرستنده از واحد {units.find(u=>u.id===stage.condition?.unitId)?.name??stage.condition.unitId}</p>}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">{stage.recipients.map((r,i)=><div key={i} className="flex min-w-0 items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5"><span className="rounded-lg bg-[var(--accent-soft)] p-1.5 text-[var(--accent)]">{r.kind==="FIXED"?<UserRound size={16}/>:<Users size={16}/>}</span><div className="min-w-0"><p className="text-[10px] text-[var(--muted)]">{r.kind==="FIXED"?"گیرنده ثابت":"گیرنده پویا"} {num(i+1)}</p><p className="break-words text-xs leading-5">{recipientLabel(r,assignments)}</p></div></div>)}</div>
          {invalid&&<div className="mt-2 flex items-center gap-1 text-xs text-[var(--orange)]"><AlertCircle size={15}/> نیاز به اصلاح تنظیمات مرحله</div>}
        </section></div>;
      })}
      {!stages.length&&<p className="mx-auto my-4 max-w-sm rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-4 text-center text-sm text-[var(--muted)]">هنوز مرحله‌ای تعریف نشده است.</p>}
      {canEdit&&<><Connector/><button type="button" disabled={!canAppendStage(stages)} onClick={onAdd} className="mx-auto flex w-full max-w-sm items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--accent)] bg-[var(--accent-soft)] p-3 text-sm font-bold text-[var(--accent)] disabled:opacity-40"><Plus size={18}/> افزودن مرحله</button></>}
      <Connector/><div className="mx-auto flex w-fit items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-strong)] px-4 py-2 text-sm font-bold"><RotateCcw size={16} className="text-[var(--green)]"/> بازگشت {definition.returnMode==="DIRECT"?"مستقیم":definition.returnMode==="CHAIN"?"زنجیره‌ای":"انتخابی"}</div>
    </div>
    <p className="text-xs leading-6 text-[var(--muted)]">{readOnly?"نمای نسخه منتشرشده؛ غیرقابل ویرایش.":"برای تنظیم گیرندگان، مهلت و نوع اقدام، یک مرحله را انتخاب کنید. جابه‌جایی مراحل، ترتیب بررسی را تغییر می‌دهد."} این نمودار مسیر طراحی است، نه گردش اجراشده.</p>
  </div>;
}
