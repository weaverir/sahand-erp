'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, RefreshCw } from 'lucide-react';
import { NOTIFICATION_LABELS } from '@/modules/notifications/policy';
import { HISTORY_CATEGORIES, validHistoryPage, type HistoryCategory, type HistoryCursor, type HistoryPage } from '@/modules/notifications/history-policy';

const number=(n:number)=>n.toLocaleString('fa-IR');
const date=(v:string)=>new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'short',timeStyle:'short'}).format(new Date(v));
function HistoryRows({category,cursor,onNext,onPrevious,onNavigate}:{category:HistoryCategory;cursor:HistoryCursor|null;onNext:(next:HistoryCursor)=>void;onPrevious?:()=>void;onNavigate:()=>void}){
  const [page,setPage]=useState<HistoryPage|null>(null);
  const [error,setError]=useState('');
  const [actionError,setActionError]=useState('');
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let disposed=false;let controller:AbortController|undefined;let timer:number|undefined;
    function stop(){controller?.abort();controller=undefined;if(timer!==undefined)window.clearTimeout(timer);timer=undefined;}
    async function load(){
      if(disposed||document.visibilityState!=='visible'||controller)return;
      const active=new AbortController();controller=active;
      const params=new URLSearchParams({category});if(cursor){params.set('at',cursor.at);params.set('id',cursor.id);}
      try{
        const response=await fetch(`/api/notifications/history?${params}`,{credentials:'same-origin',cache:'no-store',signal:active.signal});
        if(!response.ok)throw new Error(response.status===403?'مجوز دریافت تاریخچه این بخش فعال نیست.':'دریافت تاریخچه ناموفق بود.');
        const result=await response.json();if(!validHistoryPage(result.data,category))throw new Error('پاسخ تاریخچه معتبر نیست.');
        if(!disposed&&!active.signal.aborted){setPage(result.data);setError('');}
      }catch(e){if(!disposed&&!active.signal.aborted){setPage(null);setError(e instanceof Error?e.message:'دریافت تاریخچه ناموفق بود.');}}
      finally{if(controller===active){controller=undefined;if(!disposed&&document.visibilityState==='visible')timer=window.setTimeout(()=>void load(),10000);}}
    }
    function visibility(){stop();if(document.visibilityState==='visible')void load();else{setPage(null);setError('');}}
    document.addEventListener('visibilitychange',visibility);timer=window.setTimeout(()=>void load(),0);
    return()=>{disposed=true;stop();document.removeEventListener('visibilitychange',visibility);};
  },[category,cursor,revision]);
  async function mark(id:string,key:string){
    if(busy||!page)return;setBusy(true);setActionError('');
    try{
      const response=await fetch('/api/notifications/history',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({category,id})});
      const result=await response.json();
      if(!response.ok||result.data?.id!==id||result.data?.key!==key||result.data?.read!==true)throw new Error('ثبت خواندن ناموفق بود؛ دوباره تلاش کنید.');
      setPage(old=>old?{...old,items:old.items.map(i=>i.id===id?{...i,read:true}:i)}:null);
    }catch(e){setPage(null);setActionError(e instanceof Error?e.message:'ثبت خواندن ناموفق بود.');}
    finally{setBusy(false);setRevision(v=>v+1);}
  }
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2"><p className="text-xs text-[var(--muted)]">رویدادهای ثبت‌شده، مستقل از کارهای جاری</p><button type="button" aria-label="تازه‌سازی تاریخچه" title="تازه‌سازی تاریخچه" className="!p-2" onClick={()=>{setPage(null);setError('');setActionError('');setRevision(v=>v+1);}}><RefreshCw size={16}/></button></div>
    {page&&<><p className="text-xs text-[var(--muted)]">{number(page.items.filter(i=>!i.read).length)} خوانده‌نشده در همین صفحه</p>{!page.items.length&&<p className="py-4 text-sm text-[var(--muted)]">رویدادی در این صفحه وجود ندارد.</p>}
      {page.items.map(i=><article key={i.key} className="rounded-xl border border-[var(--border)] p-3"><div className="flex items-start justify-between gap-2"><Link href={i.href} onClick={onNavigate} className="min-w-0 flex-1"><span className="block text-xs text-[var(--muted)]">{date(i.at)}</span><strong className="block break-words text-sm">{i.title}</strong><span className="text-xs text-[var(--accent)]">مشاهده بخش مرتبط</span></Link>{!i.read&&<button type="button" className="!p-2" disabled={busy} title="خوانده شد" aria-label="علامت‌گذاری رویداد به عنوان خوانده‌شده" onClick={()=>void mark(i.id,i.key)}><Check size={16}/></button>}</div>{i.read&&<span className="text-xs text-[var(--muted)]">خوانده‌شده</span>}</article>)}
    </>}
    {!page&&<p role={error?'alert':undefined} className="py-3 text-sm text-[var(--muted)]">{error||'در حال دریافت تاریخچه…'}</p>}
    {actionError&&<p role="alert" className="text-xs text-[var(--red)]">{actionError}</p>}
    <div className="flex items-center justify-between gap-2"><button type="button" className="!px-3 !py-1.5 text-xs" disabled={!onPrevious||busy} onClick={onPrevious}>صفحه جدیدتر</button><button type="button" className="!px-3 !py-1.5 text-xs" disabled={!page?.next||busy} onClick={()=>{if(page?.next)onNext(page.next);}}>صفحه قدیمی‌تر</button></div>
  </div>;
}
export default function NotificationHistory({onNavigate}:{onNavigate:()=>void}){
  const [category,setCategory]=useState<HistoryCategory>('letters');
  const [cursors,setCursors]=useState<(HistoryCursor|null)[]>([null]);
  const cursor=cursors.at(-1)??null;
  return <div className="mt-3 space-y-3"><label className="flex items-center justify-between gap-2 text-xs">بخش تاریخچه<select className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2" value={category} onChange={e=>{const next=HISTORY_CATEGORIES.find(c=>c===e.target.value);if(next){setCategory(next);setCursors([null]);}}}>{HISTORY_CATEGORIES.map(c=><option key={c} value={c}>{NOTIFICATION_LABELS[c]}</option>)}</select></label><HistoryRows key={`${category}:${cursor?.at??''}:${cursor?.id??''}`} category={category} cursor={cursor} onNext={next=>setCursors(old=>[...old,next])} onPrevious={cursors.length>1?()=>setCursors(old=>old.slice(0,-1)):undefined} onNavigate={onNavigate}/><p className="text-xs text-[var(--muted)]">تاریخچه فقط رویدادهای مکاتبات، وظایف و تصمیم مرخصی شخصی را با مجوز فعلی نشان می‌دهد. علامت خوانده‌شده تاریخچه مستقل از فهرست جاری است.</p></div>;
}
