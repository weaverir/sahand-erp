"use client";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowDown, CheckCircle2, Play, RotateCcw } from "lucide-react";
import type { WorkflowAssignment } from "./workflow-designer-canvas";
import type { WorkflowPreview, PreviewPerson } from "@/modules/correspondence/workflow-preview-policy";
const field="w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 text-sm !text-[var(--text)]";
const person=(p:PreviewPerson)=>`${p.name} · ${p.unit}${p.title?` · ${p.title}`:""}`;
const num=(n:number)=>n.toLocaleString("fa-IR");
export function WorkflowPreviewPanel({templateId,version,assignments}:{templateId:string;version:number;assignments:readonly WorkflowAssignment[]}) {
  const [sender,setSender]=useState("");
  const [result,setResult]=useState<WorkflowPreview|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function run() {
    if(!sender||pending.current)return;
    const controller=new AbortController();pending.current=controller;setBusy(true);setError("");setResult(null);
    try {
      const response=await fetch("/api/correspondence/workflows/preview",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({templateId,version,senderAssignmentId:sender}),signal:controller.signal});
      const json=await response.json();
      if(!response.ok)throw new Error(typeof json.error==="string"?json.error:"شبیه‌سازی ناموفق بود.");
      if(!controller.signal.aborted)setResult(json.data as WorkflowPreview);
    } catch(e) {if(!controller.signal.aborted)setError(e instanceof Error?e.message:"شبیه‌سازی ناموفق بود.");}
    finally {if(pending.current===controller){pending.current=null;if(!controller.signal.aborted)setBusy(false);}}
  }
  return <section className="min-w-0 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4" aria-label="شبیه‌سازی مسیر">
    <div className="flex items-center gap-2"><Play size={20} className="text-[var(--accent)]"/><h3 className="font-bold">شبیه‌سازی نسخه {num(version)}</h3></div>
    <p className="text-xs leading-6 text-[var(--muted)]">مسیر را با انتصاب واقعی فرستنده و مجوزهای فعلی بررسی کنید. این عملیات صرفاً خواندنی است؛ هیچ نامه‌ای ثبت یا اجرا نمی‌شود.</p>
    <label className="block space-y-1 text-sm">انتصاب فرستنده آزمایشی<select className={field} value={sender} disabled={busy} onChange={e=>{setSender(e.target.value);setResult(null);setError("");}}><option value="">انتخاب انتصاب</option>{assignments.map(a=><option key={a.id} value={a.id}>{a.user.fullName} · {a.organizationUnit.name} · {a.responsibilityTitle??"مسئولیت"}</option>)}</select></label>
    <button type="button" disabled={!sender||busy} onClick={()=>void run()} className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] !bg-blue-600 px-3 py-2 text-sm !text-white disabled:opacity-40"><Play size={16}/>{busy?"در حال بررسی…":"بررسی مسیر و مجوزها"}</button>
    {error&&<p role="alert" className="rounded-xl border border-[var(--orange)] p-3 text-sm text-[var(--orange)]">{error}</p>}
    {result&&<div className="space-y-3" aria-live="polite">
      <div className="rounded-xl border border-[var(--border)] p-3 space-y-1"><div className="flex items-center gap-2">{result.issues.length?<AlertCircle size={18} className="text-[var(--orange)]"/>:<CheckCircle2 size={18} className="text-[var(--green)]"/>}<strong className="text-sm">{result.issues.length?"مسیر نیاز به اصلاح مجوزها دارد":"کنترل اولیه مسیر و مجوزها موفق"}</strong></div><p className="text-xs text-[var(--muted)]">{new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Tehran"}).format(new Date(result.checkedAt))} · نتیجه فقط برای همین لحظه معتبر است.</p></div>
      <p className="break-words text-sm"><strong>فرستنده:</strong> {person(result.sender)}</p>
      {result.stages.map(stage=><div key={stage.index} className="space-y-2"><ArrowDown size={16} className="mx-auto text-[var(--accent)]"/><div className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3 space-y-2"><div className="flex flex-wrap items-center justify-between gap-1"><strong className="break-words text-sm">{num(stage.index+1)}. {stage.title}</strong><span className="text-xs text-[var(--muted)]">{stage.action==="APPROVAL"?"تأیید الزامی":"بررسی الزامی"} · {stage.dueHours===null?"بدون مهلت":`${num(stage.dueHours)} ساعت`}</span></div><p className="break-words text-xs text-[var(--muted)]">ارجاع‌دهنده: {person(stage.from)}{stage.directSend?" · ارسال مستقیم":""}{stage.parallel?" · گروه موازی؛ پاسخ به ارجاع‌دهنده":""}</p>{stage.reviewGate&&<p className="text-xs text-[var(--orange)]">گروه اختیاری تا ثبت نتیجه بررسی؛ در این شبیه‌سازی مسیر شامل گروه کنترل شده است.</p>}{stage.recipients.map(r=><p key={r.id} className="break-words rounded-lg border border-[var(--border)] p-2 text-sm">{person(r)}</p>)}{result.issues.filter(i=>i.stage===stage.index).map((i,j)=><p key={j} className="text-xs text-[var(--orange)]">{i.message}</p>)}</div></div>)}
      {result.conditionContext&&<div className="space-y-1 rounded-xl border border-[var(--border)] p-3"><strong className="text-sm">نتیجه شروط واحد فرستنده</strong>{result.conditionContext.decisions.map(d=><p key={d.index} className="text-xs">مرحله {num(d.index+1)} · {d.title} — {d.included?"مشمول و الزامی":"عدم تطابق واحد؛ خارج از مسیر"}</p>)}</div>}
      <div className="rounded-xl border border-[var(--border)] p-3 space-y-2"><div className="flex items-center gap-2"><RotateCcw size={16}/><strong className="text-sm">مسیر بازگشت{result.returnMode==="SELECTIVE"?" (نمونه انتخاب مستقیم)":""}</strong></div>{result.returnHops.map(hop=><p key={hop.from.id} className="break-words text-xs">{person(hop.from)} ← {person(hop.to)}</p>)}<p className="break-words text-sm">مسئول اختتام: {person(result.closer)}</p>{result.issues.filter(i=>i.stage===null).map((i,j)=><p key={j} className="text-xs text-[var(--orange)]">{i.message}</p>)}</div>
      <p className="text-xs leading-6 text-[var(--muted)]">این نتیجه مجوز اجرای آینده یا تأیید نامه نیست. اجرای واقعی برای الگوهایی با مرحله نخست تک‌گیرنده و مراحل بعدی ترتیبی یا موازی فعال است. مجوزهای استفاده و انجام مرحله هنگام ارسال دوباره بررسی می‌شوند.</p>
    </div>}
  </section>;
}
