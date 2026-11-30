"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { GitBranch, Plus, Save, Send, Trash2, History, Search, SlidersHorizontal, CheckCircle2, AlertCircle } from "lucide-react";
import { MAX_STAGES, MAX_RECIPIENTS, parseWorkflowDefinition, type WorkflowDefinition, type WorkflowDraft, type WorkflowStage, type Recipient, type WorkflowCommand } from "@/modules/correspondence/workflow-template-policy";

import { WorkflowPreviewPanel } from "@/components/correspondence/workflow-preview-panel";
import { WorkflowDesignerCanvas, type WorkflowAssignment } from "@/components/correspondence/workflow-designer-canvas";
import { appendWorkflowStage, moveWorkflowStage, removeWorkflowStage, canAppendRecipient, inspectWorkflowDraft, recipientCount } from "@/modules/correspondence/workflow-designer-view";
type Template = WorkflowDraft & { id: string; revision: number; publishedVersion: number; updatedAt: string };
type Version = WorkflowDraft & { version: number; publishedAt: string };
type Directory = { templates: Template[]; assignments: WorkflowAssignment[]; units: {id:string;name:string;code:string}[]; canEdit: boolean; canPublish: boolean };
const panel = "rounded-2xl border border-[var(--border)] bg-[var(--surface-strong)] p-4 shadow-sm sm:p-5";
const field = "w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 text-sm !text-[var(--text)]";
const button = "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-medium disabled:opacity-40";
const primary = `${button} !bg-blue-600 !text-white`;
const muted = "text-sm text-[var(--muted)]";
const blank = (): WorkflowDraft => ({ name: "", definition: { schemaVersion: 1, priority: "NORMAL", returnMode: "DIRECT", stages: [] } });
const draftOf = (row: Template): WorkflowDraft => ({ name: row.name, definition: parseWorkflowDefinition(row.definition) });
const recipientKey = (r: Recipient) => r.kind === "FIXED" ? `FIXED:${r.assignmentId}` : r.kind;
const recipientFromKey = (key: string): Recipient => key === "SENDER_MANAGER" || key === "PREVIOUS_MANAGER" ? { kind: key } : { kind: "FIXED", assignmentId: key.slice(6) };
const when = (date: string) => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(date));
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const json = await response.json();
  if (!response.ok) throw new Error(typeof json.error === "string" ? json.error : "دریافت اطلاعات ناموفق بود.");
  return json.data as T;
}
export default function WorkflowTemplatesPage() {
  const [directory,setDirectory]=useState<Directory|null>(null);
  const [selected,setSelected]=useState<Template|null>(null);
  const [draft,setDraft]=useState<WorkflowDraft>(blank);
  const [versions,setVersions]=useState<Version[]|null>(null);
  const [historical,setHistorical]=useState<Version|null>(null);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [stageIndex,setStageIndex]=useState(0);
  const [search,setSearch]=useState("");
  const locked=useRef(false);
  useEffect(()=>{
    const controller=new AbortController();
    request<Directory>("/api/correspondence/workflows",{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setDirectory(data);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[]);
  const dirty=JSON.stringify(draft)!==JSON.stringify(selected?draftOf(selected):blank());
  const editing=!!directory?.canEdit&&!busy&&!historical;
  const stages=draft.definition.stages;
  const index=stages.length?Math.min(Math.max(stageIndex,0),stages.length-1):-1;
  const stage=stages[index];
  const inspection=inspectWorkflowDraft(draft,new Set(directory?.assignments.map(a=>a.id)??[]));
  const unavailableCondition=!!directory&&stages.some(s=>s.condition&&!directory.units.some(u=>u.id===s.condition?.unitId));
  if(unavailableCondition) inspection.errors.push("واحد شرط از فهرست واحدهای فعال انتخاب شود.");
  const visibleTemplates=directory?.templates.filter(t=>t.name.toLocaleLowerCase("fa-IR").includes(search.trim().toLocaleLowerCase("fa-IR")))??[];
  const num=(value:number)=>value.toLocaleString("fa-IR");
  const updateDefinition=(patch:Partial<WorkflowDefinition>)=>setDraft(old=>({...old,definition:{...old.definition,...patch}}));
  const updateStage=(index:number,patch:Partial<WorkflowStage>)=>updateDefinition({stages:stages.map((s,i)=>i===index?{...s,...patch}:s)});
  function updateCondition(unitId:string) {
    updateDefinition({stages:stages.map((s,i)=>{
      if(i!==index)return s;
      const next={...s};
      if(unitId)next.condition={kind:"SENDER_UNIT",unitId};else delete next.condition;
      return next;
    })});
  }
  function applyStages(result:ReturnType<typeof moveWorkflowStage>) {
    if(!editing||locked.current||!result)return;
    updateDefinition({stages:result.stages});setStageIndex(result.selectedIndex);setNotice("");
  }
  function moveStage(from:number,to:number) {
    if(!editing||locked.current)return;
    const result=moveWorkflowStage(stages,from,to);
    if(!result)return;
    if(stages.some(s=>s.reviewGate||s.recipients.some(r=>r.kind!=="FIXED"))&&!window.confirm("ترتیب مراحل تغییر می‌کند. گیرنده پویا همچنان براساس جایگاه جدید مرحله حل می‌شود؛ پس از جابه‌جایی تنظیمات را بررسی کنید. ادامه می‌دهید؟"))return;
    applyStages(result);
  }
  function deleteStage() {
    if(!editing||locked.current||!stage)return;
    if(!window.confirm("این مرحله از پیش‌نویس حذف شود؟ گیرندگان پویای مراحل دیگر را دوباره بررسی کنید."))return;
    applyStages(removeWorkflowStage(stages,index));
  }
  function select(row:Template|null) {
    if(dirty&&!window.confirm("تغییرات ذخیره‌نشده کنار گذاشته شوند؟"))return;
    setSelected(row);setDraft(row?draftOf(row):blank());setStageIndex(0);setVersions(null);setHistorical(null);setError("");setNotice("");
  }
  async function save(publish=false) {
    if(locked.current||!directory||historical||inspection.errors.length||(!publish&&!directory.canEdit)||(publish&&(!directory.canPublish||!selected||dirty||inspection.publishErrors.length)))return;
    if(publish&&!window.confirm("نسخه ذخیره‌شده منتشر شود؟ انتشار در این مرحله نامه‌ای ایجاد نمی‌کند."))return;
    locked.current=true;setBusy(true);setError("");setNotice("");
    try {
      const command:WorkflowCommand=publish&&selected?{kind:"PUBLISH",id:selected.id,expectedRevision:selected.revision}:selected?{kind:"SAVE",id:selected.id,expectedRevision:selected.revision,...draft}:{kind:"CREATE",...draft};
      if(!publish)parseWorkflowDefinition(draft.definition);
      const row=await request<Template>("/api/correspondence/workflows",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(command)});
      setDirectory(old=>old?{...old,templates:[row,...old.templates.filter(t=>t.id!==row.id)]}:old);
      setSelected(row);setDraft(draftOf(row));setVersions(null);setHistorical(null);setNotice(publish?`نسخه ${row.publishedVersion} منتشر شد؛ انتخاب این نسخه هنگام ثبت نامه تابع مجوزها و قابلیت اجرای الگو است.`:"پیش‌نویس ذخیره شد.");
    }catch(e){setError(e instanceof Error?e.message:"عملیات ناموفق بود.");}finally{locked.current=false;setBusy(false);}
  }
  async function history(){
    if(!selected||locked.current)return;
    locked.current=true;setBusy(true);setError("");
    try{const result=await request<{template:Template;versions:Version[]}>(`/api/correspondence/workflows?id=${encodeURIComponent(selected.id)}`);setVersions(result.versions.map(v=>({...v,definition:parseWorkflowDefinition(v.definition)})));setHistorical(null);}
    catch(e){setError(e instanceof Error?e.message:"دریافت تاریخچه ناموفق بود.");}finally{locked.current=false;setBusy(false);}
  }
  async function reload(){
    if(locked.current||(dirty&&!window.confirm("تغییرات ذخیره‌نشده کنار گذاشته شوند؟")))return;
    locked.current=true;setBusy(true);setError("");setNotice("");
    try{const data=await request<Directory>("/api/correspondence/workflows");const row=data.templates.find(t=>t.id===selected?.id)??null;setDirectory(data);setSelected(row);setDraft(row?draftOf(row):blank());setStageIndex(0);setVersions(null);setHistorical(null);}
    catch(e){setError(e instanceof Error?e.message:"دریافت ناموفق بود.");}finally{locked.current=false;setBusy(false);}
  }
  return <main dir="rtl" className="mx-auto max-w-[1700px] space-y-4 p-3 text-[var(--text)] sm:p-6">
    <header className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
      <div className="flex items-center gap-3"><span className="rounded-2xl bg-[var(--accent-soft)] p-3 text-[var(--accent)]"><GitBranch size={28}/></span><div><p className={muted}>اتوماسیون اداری / تنظیمات</p><h1 className="text-xl font-black">طراح گردش کار</h1><p className="text-xs leading-6 text-[var(--muted)]">طراحی و انتشار الگوها؛ اجرای واقعی هنوز فعال نیست.</p></div></div>
      <div className="flex flex-wrap gap-2"><Link href="/correspondence" className={button}>کارتابل</Link><button type="button" className={button} disabled={busy} onClick={()=>void reload()}>به‌روزرسانی</button></div>
    </header>
    {error&&<p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm">{error}</p>}
    {notice&&<p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">{notice}</p>}
    {!directory&&!error&&<p role="status" className={muted}>در حال دریافت الگوها…</p>}
    {directory&&<div className="grid items-start gap-4 xl:grid-cols-[220px_minmax(0,1fr)_minmax(280px,340px)]">
      <aside className={`${panel} min-w-0 space-y-3`}>
        <div className="flex items-center justify-between gap-2"><h2 className="font-bold">الگوها</h2>{directory.canEdit&&<button type="button" className={button} disabled={busy} onClick={()=>select(null)}><Plus size={16}/> جدید</button>}</div>
        <label className="relative block"><span className="sr-only">جست‌وجوی الگو</span><Search aria-hidden="true" size={16} className="absolute right-3 top-3 text-[var(--muted)]"/><input type="search" className={`${field} pr-9`} placeholder="جست‌وجو" value={search} onChange={e=>setSearch(e.target.value)}/></label>
        {!directory.templates.length&&<p className={muted}>الگویی ثبت نشده است.</p>}
        {!!directory.templates.length&&!visibleTemplates.length&&<p className={muted}>نتیجه‌ای یافت نشد.</p>}
        <div className="max-h-[420px] space-y-2 overflow-y-auto xl:max-h-[65vh]">{visibleTemplates.map(t=><button key={t.id} type="button" disabled={busy} aria-pressed={selected?.id===t.id} onClick={()=>select(t)} className={`${button} w-full flex-col !items-start text-right ${selected?.id===t.id?"!border-[var(--accent)] bg-[var(--accent-soft)]":""}`}><strong className="max-w-full break-words">{t.name}</strong><span className="text-xs text-[var(--muted)]">{t.publishedVersion?`انتشار ${num(t.publishedVersion)}`:"پیش‌نویس"} · ویرایش {num(t.revision)}</span></button>)}</div>
        {selected&&<button type="button" disabled={busy} className={`${button} w-full`} onClick={()=>void history()}><History size={16}/> تاریخچه انتشار</button>}
        {versions!==null&&<div className="space-y-2 border-t border-[var(--border)] pt-3"><h3 className="text-sm font-bold">نسخه‌های منتشرشده</h3>{!versions.length&&<p className={muted}>هنوز نسخه‌ای منتشر نشده است.</p>}<div className="max-h-72 space-y-2 overflow-y-auto">{versions.map(v=><button key={v.version} type="button" disabled={busy} aria-pressed={historical?.version===v.version} className={`${button} w-full flex-col !items-start text-right ${historical?.version===v.version?"!border-[var(--accent)] bg-[var(--accent-soft)]":""}`} onClick={()=>setHistorical(v)}><span className="max-w-full break-words">نسخه {num(v.version)} · {v.name}</span><span className="text-xs text-[var(--muted)]">{when(v.publishedAt)}</span></button>)}</div></div>}
      </aside>
      <section className={`${panel} min-w-0 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="text-xs text-[var(--muted)]">نقشه گردش</p><h2 className="break-words text-lg font-bold">{historical?.name??(draft.name.trim()||"الگوی بدون عنوان")}</h2></div><span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--muted)]">{historical?`نسخه منتشرشده ${num(historical.version)}`:dirty?"تغییرات ذخیره‌نشده":selected?"پیش‌نویس ذخیره‌شده":"پیش‌نویس جدید"}</span></div>
        {historical&&<button type="button" className={button} onClick={()=>setHistorical(null)}>بازگشت به پیش‌نویس</button>}
        <WorkflowDesignerCanvas definition={historical?historical.definition:draft.definition} assignments={directory.assignments} units={directory.units} issues={inspection.byStage} selectedIndex={index} readOnly={!!historical} editable={editing} onSelect={setStageIndex} onMove={moveStage} onAdd={()=>applyStages(appendWorkflowStage(stages))}/>
        {historical&&selected&&directory.canEdit&&<WorkflowPreviewPanel key={`${selected.id}:${historical.version}`} templateId={selected.id} version={historical.version} assignments={directory.assignments}/>}
        {!historical&&<div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
          {directory.canEdit&&<button type="button" className={primary} disabled={busy||!!inspection.errors.length||(!dirty&&!!selected)} onClick={()=>void save()}><Save size={16}/> ذخیره پیش‌نویس</button>}
          {directory.canPublish&&<button type="button" className={button} disabled={busy||!selected||dirty||!!inspection.errors.length||!!inspection.publishErrors.length} onClick={()=>void save(true)}><Send size={16}/> انتشار نسخه ذخیره‌شده</button>}
          <span className="text-xs text-[var(--muted)]">{num(stages.length)}/{num(MAX_STAGES)} مرحله · {num(recipientCount(stages))}/{num(MAX_RECIPIENTS)} گیرنده</span>
        </div>}
      </section>
      <aside className={`${panel} min-w-0 space-y-4`}>
        <div className="flex items-center gap-2"><SlidersHorizontal size={20} className="text-[var(--accent)]"/><h2 className="font-bold">{historical?"اطلاعات نسخه":"تنظیمات طراحی"}</h2></div>
        {historical?<div className="space-y-3 text-sm"><p className="break-words font-bold">{historical.name}</p><p className={muted}>تاریخ انتشار: {when(historical.publishedAt)}</p><p>اولویت: {historical.definition.priority==="URGENT"?"فوری":"عادی"}</p><p className={muted}>این نسخه ثابت است. برای تغییر، به پیش‌نویس بازگردید.</p></div>:<>
        <fieldset disabled={!editing} className="min-w-0 space-y-3 disabled:opacity-80">
          <label className="block text-sm">نام الگو<input className={`${field} mt-1`} maxLength={120} value={draft.name} onChange={e=>setDraft(old=>({...old,name:e.target.value}))}/></label>
          <label className="block text-sm">شیوه بازگشت<select className={`${field} mt-1`} value={draft.definition.returnMode} onChange={e=>updateDefinition({returnMode:e.target.value as WorkflowDefinition["returnMode"]})}><option value="DIRECT">مستقیم</option><option value="CHAIN">زنجیره‌ای</option><option value="SELECTIVE">انتخابی</option></select></label>
          <label className="block text-sm">اولویت<select className={`${field} mt-1`} value={draft.definition.priority} onChange={e=>updateDefinition({priority:e.target.value as WorkflowDefinition["priority"]})}><option value="NORMAL">عادی</option><option value="URGENT">فوری</option></select></label>
          {stage?<div className="space-y-3 border-t border-[var(--border)] pt-3">
            <div className="flex items-center justify-between gap-2"><h3 className="font-bold">تنظیم مرحله {num(index+1)}</h3>{directory.canEdit&&<button type="button" className={button} aria-label={`حذف مرحله ${num(index+1)}`} onClick={deleteStage}><Trash2 size={16}/></button>}</div>
            <label className="block text-sm">عنوان مرحله<input className={`${field} mt-1`} value={stage.title} maxLength={100} onChange={e=>updateStage(index,{title:e.target.value})}/></label>
            <label className="block text-sm">نوع اقدام<select className={`${field} mt-1`} value={stage.action} onChange={e=>updateStage(index,{action:e.target.value as WorkflowStage["action"]})}><option value="REVIEW">بررسی الزامی</option><option value="APPROVAL">تأیید الزامی</option></select></label>
            <label className="block text-sm">مهلت (ساعت)<input className={`${field} mt-1`} type="number" min={1} max={720} value={stage.dueHours??""} placeholder="بدون مهلت" onChange={e=>updateStage(index,{dueHours:e.target.value===""?null:Number(e.target.value)})}/></label>
              {(index>0||stage.condition)&&<label className="block text-sm">شرط اجرای مرحله<select className={`${field} mt-1`} value={stage.condition?.unitId??""} onChange={e=>updateCondition(e.target.value)}><option value="">همیشه الزامی</option>{stage.condition&&!directory.units.some(u=>u.id===stage.condition?.unitId)&&<option value={stage.condition.unitId}>واحد غیرفعال یا ناموجود</option>}{directory.units.map(u=><option key={u.id} value={u.id}>فقط فرستنده از {u.name} ({u.code})</option>)}</select><span className="mt-1 block text-xs text-[var(--muted)]">شرط از انتصاب واقعی فرستنده در زمان ثبت نامه خوانده می‌شود. مرحله فقط در صورت تطابق دقیق واحد اجرا می‌شود.</span></label>}
            <h4 className="text-sm font-bold">گیرندگان مرحله</h4>
            {index>0&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={!!stage.reviewGate} onChange={e=>{const checked=e.target.checked;updateDefinition({stages:stages.map((s,i)=>{if(i!==index)return s;const next={...s};if(checked)next.reviewGate=true;else delete next.reviewGate;return next;})});}}/> <span>فقط در صورت نیاز به بررسی تکمیلی در نتیجه مرحله قبل (گروه موازی، بدون شرط واحد)</span></label>}
            {stage.recipients.map((r,j)=><div key={j} className="space-y-1"><span className="text-xs text-[var(--muted)]">گیرنده {num(j+1)}</span><div className="flex items-center gap-1"><select aria-label={`گیرنده ${num(j+1)} مرحله ${num(index+1)}`} className={field} value={recipientKey(r)} onChange={e=>updateStage(index,{recipients:stage.recipients.map((old,k)=>j===k?recipientFromKey(e.target.value):old)})}>{r.kind==="FIXED"&&!directory.assignments.some(a=>a.id===r.assignmentId)&&<option value={recipientKey(r)}>{r.assignmentId?"انتصاب غیرفعال یا ناموجود":"انتخاب گیرنده"}</option>}{(index===0||r.kind==="SENDER_MANAGER")&&<option value="SENDER_MANAGER">مدیر مستقیم فرستنده</option>}{((index>0&&stages[index-1].recipients.length===1&&!stages[index-1].condition)||r.kind==="PREVIOUS_MANAGER")&&<option value="PREVIOUS_MANAGER">مدیر مستقیم مرحله قبل</option>}{directory.assignments.map(a=><option key={a.id} value={`FIXED:${a.id}`}>{a.user.fullName} · {a.organizationUnit.name} · {a.responsibilityTitle??"مسئولیت"}</option>)}</select><button type="button" className={button} aria-label={`حذف گیرنده ${num(j+1)}`} disabled={stage.recipients.length===1} onClick={()=>updateStage(index,{recipients:stage.recipients.filter((_,k)=>k!==j)})}><Trash2 size={14}/></button></div></div>)}
            {directory.canEdit&&<button type="button" className={`${button} w-full`} disabled={!canAppendRecipient(stages,index)} onClick={()=>updateStage(index,{recipients:[...stage.recipients,{kind:"FIXED",assignmentId:""}]})}><Plus size={16}/> گیرنده موازی</button>}
            {!!inspection.byStage[index]?.length&&<ul className="space-y-1 rounded-lg border border-[var(--orange)] p-2 text-xs leading-6 text-[var(--orange)]">{inspection.byStage[index].map(issue=><li key={issue}>{issue}</li>)}</ul>}
          </div>:<p className={muted}>برای تنظیم مرحله، ابتدا از نمودار یک مرحله اضافه کنید.</p>}
        </fieldset>
        <section className="space-y-2 border-t border-[var(--border)] pt-3">
          <div className="flex items-center gap-2">{inspection.errors.length||inspection.publishErrors.length?<AlertCircle size={18} className="text-[var(--orange)]"/>:<CheckCircle2 size={18} className="text-[var(--green)]"/>}<h3 className="text-sm font-bold">بررسی اولیه طراحی</h3></div>
          {!!inspection.errors.length&&<ul className="space-y-1 text-xs leading-6 text-[var(--orange)]">{inspection.errors.map(e=><li key={e}>{e}</li>)}</ul>}
          {!!inspection.publishErrors.length&&<ul className="space-y-1 text-xs leading-6 text-[var(--orange)]">{inspection.publishErrors.map(e=><li key={e}>انتشار: {e}</li>)}</ul>}
          {!inspection.errors.length&&!inspection.publishErrors.length&&<p className="text-xs text-[var(--green)]">ساختار اولیه قابل بررسی برای انتشار است.</p>}
          {inspection.byStage.some(issues=>issues.length>0)&&<div className="flex flex-wrap gap-1">{inspection.byStage.map((issues,i)=>issues.length>0?<button key={i} type="button" className={button} onClick={()=>setStageIndex(i)}>مرحله {num(i+1)}</button>:null)}</div>}
          <p className="text-xs leading-6 text-[var(--muted)]">کنترل نهایی گیرندگان، مجوزها و نسخه هنگام ذخیره و انتشار در سرور انجام می‌شود. گیرندگان پویا در زمان اجرای آینده حل می‌شوند.</p>
        </section></>}
      </aside>
    </div>}
  </main>;
}
