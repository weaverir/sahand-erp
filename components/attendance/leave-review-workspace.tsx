'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck2, RefreshCw, Search, Clock3, CheckCircle2, XCircle, ListChecks } from 'lucide-react';
import { currentLeaveAction, emptyLeaveFilter, leaveFlow, leaveFlowLabel, leaveRoleLabels, leaveStatusLabels, leaveTimeline, leaveTypeLabel, leaveWorkspaceView, type LeaveFilter, type LeaveWorkspaceRow, type LeaveStepView } from '@/modules/attendance/leave-workspace-view';
import { LeaveApprovalTimeline, leaveDate } from './leave-approval-timeline';
const panel='rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5';
const control='min-w-0 rounded-xl border border-[var(--border)] !bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text)]';
const button='inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] !bg-[var(--bg-secondary)] px-3 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-40';
const fmt=new Intl.NumberFormat('fa-IR');
function duration(minutes:number){return Number.isSafeInteger(minutes)&&minutes>=0?`${fmt.format(Math.floor(minutes/60))} ساعت و ${fmt.format(minutes%60)} دقیقه`:'نامشخص';}
type ReviewRow=Omit<LeaveWorkspaceRow,'canDecide'> & {stepOrder:number;requiredRole:string};
type HrRow=Omit<LeaveWorkspaceRow,'employee'|'unit'|'approvalSteps'> & {employee:{fullName:string};employeeAssignment:{organizationUnit?:{name:string}};approvalSteps:LeaveStepView[]};
export function LeaveReviewWorkspace({mode}:{mode:'review'|'oversight'}){
  const [rows,setRows]=useState<LeaveWorkspaceRow[]|null>(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [filter,setFilter]=useState<LeaveFilter>(emptyLeaveFilter),[selectedId,setSelectedId]=useState('');
  const [notes,setNotes]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false);
  const readRef=useRef<AbortController|null>(null),writing=useRef(false);
  const read=useCallback(async()=>{
    readRef.current?.abort();const controller=new AbortController();readRef.current=controller;
    try{
      const response=await fetch(mode==='review'?'/api/attendance/me/leave/reviews':'/api/attendance/hr/leave/requests',{cache:'no-store',credentials:'same-origin',signal:controller.signal});
      const data=await response.json();if(!response.ok)throw Error(data.error||'دریافت درخواست‌ها ناموفق بود.');
      if(!Array.isArray(data.requests)||data.requests.some((row:unknown)=>!row||typeof row!=='object'||!('approvalSteps' in row)||!Array.isArray(row.approvalSteps)))throw Error('پاسخ سرور نامعتبر است.');
      const next:LeaveWorkspaceRow[]=mode==='review'?(data.requests as ReviewRow[]).map(r=>({...r,canDecide:leaveTimeline(r.status,r.approvalSteps).some(s=>s.stepOrder===r.stepOrder&&s.requiredRole===r.requiredRole&&s.state==='current')})):(data.requests as HrRow[]).map(r=>({...r,employee:r.employee.fullName,unit:r.employeeAssignment.organizationUnit?.name??'واحد نامشخص',canDecide:r.canDecide===true}));
      if(!controller.signal.aborted){setRows(next);setError('');}
    }catch(e){if(!controller.signal.aborted){setRows(null);setError(e instanceof Error?e.message:'خطا در دریافت درخواست‌ها');}}
    finally{if(!controller.signal.aborted)setLoading(false);}
  },[mode]);
  const refresh=useCallback(()=>{setLoading(true);setError('');return read();},[read]);
  useEffect(()=>{
    const timer=setTimeout(()=>{void read();},0);
    return()=>{clearTimeout(timer);readRef.current?.abort();};
  },[read]);
  const view=leaveWorkspaceView(rows??[],filter);
  const selected=view.rows.find(r=>r.id===selectedId)??view.rows[0];
  const step=selected&&!loading&&rows?currentLeaveAction(selected):undefined;
  function change<K extends keyof LeaveFilter>(key:K,value:LeaveFilter[K]){setFilter(old=>({...old,[key]:value}));}
  async function decide(decision:'APPROVED'|'REJECTED'){
    if(writing.current||!selected||!step)return;
    const note=(notes[selected.id]??'').trim();
    if(mode==='review'&&decision==='REJECTED'&&!note){setError('دلیل رد را وارد کنید.');return;}
    if(!window.confirm(decision==='APPROVED'?'این مرحله تأیید شود؟':'درخواست رد شود؟'))return;
    writing.current=true;setBusy(true);setError('');setNotice('');
    try{
      const response=await fetch(`/api/attendance/hr/leave/requests/${encodeURIComponent(selected.id)}/decision`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision,note,expectedStepOrder:step.stepOrder})});
      const data=await response.json();
      if(!response.ok){if(response.status===409||response.status===403)await refresh();throw Error(data.error||'ثبت تصمیم ناموفق بود.');}
      setNotes(old=>({...old,[selected.id]:''}));setNotice('تصمیم ثبت شد.');await refresh();
    }catch(e){setError(e instanceof Error?e.message:'خطا در ثبت تصمیم');}
    finally{writing.current=false;setBusy(false);}
  }
  return <main dir="rtl" className="grid min-w-0 gap-4 p-3 text-[var(--text)] sm:p-6">
    <header className={`${panel} flex flex-wrap items-center justify-between gap-3`}><div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"><CalendarCheck2 size={25}/></span><div><h1 className="text-xl font-black sm:text-2xl">{mode==='review'?'کارتابل تأیید مرخصی':'نظارت و بررسی مرخصی'}</h1><p className="mt-1 text-xs text-[var(--muted)]">{mode==='review'?'فقط درخواست‌های قابل اقدام در مرحله فعلی':'حداکثر ۱۰۰ درخواست اخیر سازمان؛ اقدام فقط با مجوز مرحله فعلی'}</p></div></div><button type="button" className={button} disabled={busy||loading} onClick={()=>void refresh()}><RefreshCw size={16}/>به‌روزرسانی</button></header>
    {error&&<p role="alert" className="rounded-xl border border-[var(--border)] p-3 text-sm text-[var(--red)]">{error}</p>}{notice&&<p role="status" className="text-sm text-[var(--green)]">{notice}</p>}
    {loading?<p role="status" className={panel}>در حال دریافت درخواست‌ها…</p>:rows===null?<div className={panel}><p>داده قابل نمایش نیست.</p><button className={button} onClick={()=>void refresh()}>تلاش مجدد</button></div>:<>
      <section aria-label="آمار درخواست‌های دریافتی" className="grid grid-cols-2 gap-2 lg:grid-cols-4">{(mode==='review'?[
        {label:'نیازمند اقدام من',value:view.counts.mine,Icon:ListChecks,color:'var(--accent)'},{label:'مسیر تولید',value:view.counts.production,Icon:CalendarCheck2,color:'var(--accent)'},{label:'مسیر اداری',value:view.counts.office,Icon:Clock3,color:'var(--orange)'},{label:'مسیر نامشخص',value:view.counts.unknown,Icon:ListChecks,color:'var(--muted)'}]:[
        {label:'کل درخواست‌های دریافتی',value:view.counts.all,Icon:ListChecks,color:'var(--accent)'},{label:'باز',value:view.counts.open,Icon:Clock3,color:'var(--orange)'},{label:'تأیید نهایی',value:view.counts.approved,Icon:CheckCircle2,color:'var(--green)'},{label:'ردشده',value:view.counts.rejected,Icon:XCircle,color:'var(--red)'}]).map(({label,value,Icon,color})=><div key={label} className={`${panel} grid gap-2`}><Icon size={20} style={{color}}/><strong className="text-2xl font-black tabular-nums">{fmt.format(value)}</strong><span className="text-xs text-[var(--muted)]">{label}</span></div>)}</section>
      {mode==='oversight'&&<section className={`${panel} grid gap-2`} aria-label="توزیع وضعیت درخواست‌های دریافتی"><div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold">توزیع وضعیت</h2><span className="text-xs text-[var(--muted)]">{fmt.format(view.counts.mine)} قابل اقدام توسط شما</span></div>{view.counts.all>0?<div className="flex h-3 overflow-hidden rounded-full bg-[var(--bg-secondary)]">{[{n:view.counts.open,c:'var(--orange)'},{n:view.counts.approved,c:'var(--green)'},{n:view.counts.rejected,c:'var(--red)'},{n:view.counts.other,c:'var(--muted)'}].map(({n,c})=><div key={c} style={{width:`${n/view.counts.all*100}%`,backgroundColor:c}}/>)}</div>:<p className="text-xs text-[var(--muted)]">درخواستی ثبت نشده است.</p>}<p className="text-xs text-[var(--muted)]">سایر وضعیت‌ها (لغو، پیش‌نویس یا نامشخص): {fmt.format(view.counts.other)}</p></section>}
      <section aria-label="فیلتر درخواست‌ها" className={`${panel} grid gap-2 sm:grid-cols-2 xl:grid-cols-4`}><label className="grid gap-1 text-xs"><span className="flex items-center gap-1"><Search size={14}/>جستجو</span><input className={control} value={filter.query} onChange={e=>change('query',e.target.value)} placeholder="نام، واحد یا نوع مرخصی"/></label><label className="grid gap-1 text-xs">مسیر<select className={control} value={filter.flow} onChange={e=>change('flow',e.target.value as LeaveFilter['flow'])}><option value="all">همه</option><option value="production">تولید</option><option value="office">اداری</option><option value="unknown">نامشخص</option></select></label><label className="grid gap-1 text-xs">واحد<select className={control} value={filter.unit} onChange={e=>change('unit',e.target.value)}><option value="">همه</option>{view.units.map(unit=><option key={unit}>{unit}</option>)}</select></label><label className="grid gap-1 text-xs">وضعیت<select className={control} value={filter.status} onChange={e=>change('status',e.target.value)}><option value="all">همه</option><option value="open">باز</option>{Object.entries(leaveStatusLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>{mode==='oversight'&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={filter.mine} onChange={e=>change('mine',e.target.checked)}/>فقط قابل اقدام من</label>}<button className={button} onClick={()=>setFilter(emptyLeaveFilter)}>پاک کردن فیلتر</button></section>
      <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)]"><section aria-label="فهرست درخواست‌ها" className={`${panel} grid gap-2`}><h2 className="font-bold">درخواست‌ها <span className="text-sm text-[var(--muted)]">{fmt.format(view.rows.length)}</span></h2>{view.rows.length===0?<p className="p-3 text-sm text-[var(--muted)]">درخواستی مطابق فیلتر وجود ندارد.</p>:view.rows.map(row=><button type="button" key={row.id} disabled={busy} aria-pressed={selected?.id===row.id} onClick={()=>setSelectedId(row.id)} className={`grid gap-1 rounded-xl border p-3 text-right disabled:opacity-50 ${selected?.id===row.id?'border-[var(--accent)] !bg-[var(--accent-soft)]':'border-[var(--border)] !bg-[var(--bg-secondary)]'}`}><strong className="[overflow-wrap:anywhere]">{row.employee}</strong><span className="text-xs text-[var(--muted)]">{row.unit} · {leaveFlowLabel(leaveFlow(row.approvalSteps))}</span><span className="text-xs">{leaveTypeLabel(row.leaveTypeKey)} · {leaveStatusLabels[row.status]??row.status}</span><span className="text-xs text-[var(--muted)]">{leaveDate(row.startAt)}</span></button>)}</section>
      <section aria-label="جزئیات درخواست" className={`${panel} grid min-w-0 gap-4`}>{!selected?<p className="text-sm text-[var(--muted)]">درخواستی برای نمایش انتخاب نشده است.</p>:<><div><h2 className="text-lg font-bold">{selected.employee}</h2><p className="text-sm text-[var(--muted)]">{selected.unit} · {leaveTypeLabel(selected.leaveTypeKey)} · {leaveStatusLabels[selected.status]??selected.status}</p></div><div className="grid gap-2 rounded-xl bg-[var(--bg-secondary)] p-3 text-sm sm:grid-cols-2"><p>شروع: {leaveDate(selected.startAt)}</p><p>پایان: {leaveDate(selected.endAt)}</p><p>مدت محاسبه‌شده: {duration(selected.requestedMinutes)}</p></div>{selected.earlyReturn&&<div className="rounded-xl border border-[var(--border)] p-3 text-sm"><p>بازگشت زودهنگام: {leaveDate(selected.earlyReturn.returnedAt)}</p><p>پایان اولیه: {leaveDate(selected.earlyReturn.originalEndAt)}</p>{selected.earlyReturn.status==='APPLIED'?<p>مصرف: {duration(selected.earlyReturn.usedMinutes??0)} · برگشت: {duration(selected.earlyReturn.refundedMinutes??0)}</p>:<p className="text-[var(--orange)]">نیازمند بررسی؛ مانده تغییر نکرده است.</p>}</div>}{selected.reason&&<div><h3 className="text-sm font-semibold">توضیحات درخواست</h3><p className="whitespace-pre-wrap text-sm text-[var(--muted)] [overflow-wrap:anywhere]">{selected.reason}</p></div>}<LeaveApprovalTimeline status={selected.status} steps={selected.approvalSteps}/>{step?<div className="grid gap-2"><p className="text-sm text-[var(--accent)]">اقدام شما: {leaveRoleLabels[step.requiredRole]??step.requiredRole}</p><label className="grid gap-1 text-sm">توضیح تصمیم<textarea className={control} rows={3} maxLength={1000} disabled={busy} value={notes[selected.id]??''} onChange={e=>setNotes(old=>({...old,[selected.id]:e.target.value}))}/></label><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>void decide('APPROVED')} className="rounded-xl !bg-[var(--green)] px-4 py-2 font-semibold !text-slate-950 disabled:opacity-40">تأیید مرحله</button><button type="button" disabled={busy||(mode==='review'&&!notes[selected.id]?.trim())} onClick={()=>void decide('REJECTED')} className={button}>رد درخواست</button></div></div>:<p className="rounded-xl border border-[var(--border)] p-3 text-sm text-[var(--muted)]">صرفاً مشاهده؛ در این مرحله مجوز اقدام ندارید.</p>}</>}</section></div>
    </>}
  </main>;
}
