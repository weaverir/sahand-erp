'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Link2, Search, RefreshCw } from 'lucide-react';
import { RECORD_LABELS, type RecordKind, type Parent } from '@/modules/office-links/policy';
type RecordView={id:string;label:string;status:string|null;href:string|null};
type Snapshot={canAttach:boolean;kinds:RecordKind[];links:{linkId:string;kind:RecordKind;record:RecordView}[];options:RecordView[];optionsLimited:boolean};
type Query={kind:RecordKind|'';q:string;revision:number};
const field='mt-1 block w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-2 text-sm text-[var(--text)]';
const button='!inline-flex items-center gap-2 !rounded-lg !border !border-[var(--border)] !bg-[var(--surface-strong)] !px-3 !py-2 !text-xs !text-[var(--text)] disabled:opacity-50';
const statuses:Record<string,string>={DRAFT:'پیش‌نویس',OPEN:'باز',PENDING:'در انتظار',APPROVED:'تأییدشده',REJECTED:'ردشده',CANCELLED:'لغوشده',CONFIRMED:'تأییدشده',RELEASED:'آزادشده',IN_PROGRESS:'در حال اجرا',COMPLETED:'تکمیل‌شده',CLOSED:'مختومه',ACTIVE:'فعال',FORMER:'سابق',HELD:'توقف کیفیت',PAUSED:'متوقف',AWAITING_RELEASE:'در انتظار آزادسازی'};
// Keyed by parent and scope at the call site to discard every draft when switching records.
export default function OfficeRecordLinks({type,id,scope='mine'}:{type:Parent['type'];id:string;scope?:Parent['scope']}){
  const [query,setQuery]=useState<Query>({kind:'',q:'',revision:0});
  const [result,setResult]=useState<{key:string;data?:Snapshot;error?:string}|null>(null);
  const [draft,setDraft]=useState('');const [recordId,setRecordId]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  const key=JSON.stringify([type,id,scope,query]);
  useEffect(()=>{
    const abort=new AbortController();const params=new URLSearchParams({type,id,scope});if(query.kind){params.set('kind',query.kind);if(query.q)params.set('q',query.q);}
    void fetch(`/api/office-links?${params}`,{cache:'no-store',signal:abort.signal}).then(async r=>{const p=await r.json();if(!r.ok||!p.data)throw new Error(p.error||'دریافت ارتباطات ناموفق بود.');if(!abort.signal.aborted)setResult({key,data:p.data});}).catch(e=>{if(!abort.signal.aborted)setResult({key,error:e instanceof Error?e.message:'دریافت ارتباطات ناموفق بود.'});});return()=>abort.abort();
  },[type,id,scope,query,key]);
  const current=result?.key===key?result:null;const data=current?.data;
  function refresh(){setRecordId('');setError('');setQuery(q=>({kind:'',q:'',revision:q.revision+1}));setDraft('');}
  function search(e:FormEvent){e.preventDefault();setRecordId('');setError('');setQuery(q=>({...q,q:draft.trim(),revision:q.revision+1}));}
  async function attach(){if(busy||scope!=='mine'||!data?.canAttach||!query.kind||!data.options.some(r=>r.id===recordId))return;setBusy(true);setError('');try{const r=await fetch('/api/office-links',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,id,scope,kind:query.kind,recordId})});const p=await r.json();if(!r.ok||!p.data?.id)throw new Error(p.error||'ثبت ارتباط ناموفق بود.');refresh();}catch(e){setError(e instanceof Error?e.message:'ثبت ارتباط ناموفق بود.');}finally{setBusy(false);}}
  return <section aria-label="رکوردهای مرتبط ERP" className="min-w-0 space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-bold"><Link2 size={17} className="text-[var(--accent)]"/> رکوردهای مرتبط ERP</h3><button type="button" className={button} disabled={busy} onClick={refresh}><RefreshCw size={13}/> تازه‌سازی</button></div>
    <p className="text-xs text-[var(--muted)]">ارتباط فقط برای پیگیری است؛ هیچ مجوز یا عملیات اجرایی منتقل نمی‌شود.</p>
    {!current&&<p role="status" className="text-xs text-[var(--muted)]">در حال دریافت ارتباطات…</p>}{current?.error&&<p role="alert" className="text-sm text-[var(--red)]">{current.error}</p>}{error&&<p role="alert" className="text-sm text-[var(--red)]">{error}</p>}
    {data&&<><div className="space-y-2">{data.links.map(l=><article key={l.linkId} className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3"><p className="text-xs text-[var(--muted)]">{RECORD_LABELS[l.kind]}</p><p className="text-sm font-bold">{l.record.label}</p><p className="break-all text-xs text-[var(--muted)]">شناسه: {l.record.id}</p>{l.record.status&&<p className="text-xs">وضعیت فعلی: {statuses[l.record.status]??l.record.status}</p>}{l.record.href&&<Link href={l.record.href} className="text-xs font-medium text-[var(--accent)] underline underline-offset-4">مشاهده رکورد در ماژول اصلی</Link>}</article>)}{!data.links.length&&<p className="text-xs text-[var(--muted)]">رکورد مرتبط قابل مشاهده‌ای وجود ندارد.</p>}</div>
    {scope==='mine'&&data.canAttach&&data.kinds.length>0&&<div className="space-y-2 border-t border-[var(--border)] pt-3"><label className="block text-xs">نوع رکورد<select className={field} disabled={busy} value={query.kind} onChange={e=>{setDraft('');setRecordId('');setError('');setQuery(q=>({kind:e.target.value as Query['kind'],q:'',revision:q.revision+1}));}}><option value="">انتخاب ماژول</option>{data.kinds.map(k=><option key={k} value={k}>{RECORD_LABELS[k]}</option>)}</select></label>{query.kind&&<><form onSubmit={search} className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-xs">جستجو با شناسه یا کد رکورد<input className={field} value={draft} maxLength={100} disabled={busy} onChange={e=>setDraft(e.target.value)}/></label><button type="submit" className={button} disabled={busy}><Search size={13}/> جستجو</button></form><label className="block text-xs">رکورد<select className={field} value={recordId} disabled={busy} onChange={e=>setRecordId(e.target.value)}><option value="">انتخاب رکورد</option>{data.options.map(r=><option key={r.id} value={r.id}>{r.label} — {r.id}</option>)}</select></label>{data.optionsLimited&&<p className="text-xs text-[var(--muted)]">۳۰ نتیجه اول؛ برای یافتن رکورد دیگر جستجو را دقیق‌تر کنید.</p>}<button type="button" className={button} disabled={busy||!recordId} onClick={()=>void attach()}>ثبت ارتباط</button></>}</div>}</>}
  </section>;
}
