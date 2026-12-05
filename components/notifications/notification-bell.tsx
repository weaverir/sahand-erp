'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import NotificationHistory from './notification-history';
import {Bell,Check,RefreshCw,X} from 'lucide-react';
import {NOTIFICATION_LABELS,NOTIFICATION_PATHS,type NotificationCategory,type NotificationSnapshot} from '@/modules/notifications/policy';

const number=(n:number)=>n.toLocaleString('fa-IR');
const date=(v:string)=>new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'short',timeStyle:'short'}).format(new Date(v));
function validSnapshot(raw:unknown):raw is NotificationSnapshot{
  if(!raw||typeof raw!=='object')return false;
  const d=raw as NotificationSnapshot;
  return Array.isArray(d.items)&&d.items.length<=560&&Array.isArray(d.enabled)&&d.enabled.every(c=>Object.hasOwn(NOTIFICATION_LABELS,c))&&typeof d.limited==='boolean'&&typeof d.checkedAt==='string'&&Number.isFinite(Date.parse(d.checkedAt))&&d.items.every(i=>i&&typeof i.key==='string'&&/^[0-9a-f]{64}$/.test(i.key)&&Object.hasOwn(NOTIFICATION_LABELS,i.category)&&i.href===NOTIFICATION_PATHS[i.category]&&typeof i.title==='string'&&typeof i.at==='string'&&Number.isFinite(Date.parse(i.at))&&typeof i.read==='boolean'&&typeof i.urgent==='boolean'&&typeof i.overdue==='boolean')&&new Set(d.items.map(i=>i.key)).size===d.items.length&&d.unreadCount===d.items.filter(i=>!i.read).length;
}
export default function NotificationBell({className}:{className:string}){
  const [snapshot,setSnapshot]=useState<NotificationSnapshot|null>(null);
  const [open,setOpen]=useState(false);
  const [tab,setTab]=useState<'current'|'history'>('current');
  const [category,setCategory]=useState<NotificationCategory|'all'>('all');
  const [onlyUnread,setOnlyUnread]=useState(false);
  const [transport,setTransport]=useState<'stream'|'poll'|'offline'|'loading'>('loading');
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let disposed=false,visible=false,generation=0;let source:EventSource|undefined,interval:number|undefined,watchdog:number|undefined,controller:AbortController|undefined;
    function cleanup(){generation++;source?.close();source=undefined;if(interval!==undefined)window.clearInterval(interval);interval=undefined;if(watchdog!==undefined)window.clearTimeout(watchdog);watchdog=undefined;controller?.abort();controller=undefined;}
    function accept(raw:unknown,mode:'stream'|'poll'){
      if(!validSnapshot(raw))throw new Error('Invalid snapshot');
      if(!disposed&&visible){setSnapshot(raw);setTransport(mode);}
    }
    function fallback(){
      cleanup();if(disposed||!visible)return;
      const current=generation;
      async function fetchSnapshot(){
        if(disposed||!visible||current!==generation||controller)return;
        const c=new AbortController();controller=c;
        try{const response=await fetch('/api/notifications',{cache:'no-store',credentials:'same-origin',signal:c.signal});if(!response.ok)throw new Error('Unavailable');const result=await response.json();if(current===generation&&!disposed)accept(result.data,'poll');}
        catch{if(current===generation&&!disposed){setSnapshot(null);setTransport('offline');}}
        finally{if(controller===c)controller=undefined;}
      }
      void fetchSnapshot();interval=window.setInterval(()=>void fetchSnapshot(),15000);
    }
    function start(){
      cleanup();visible=document.visibilityState==='visible';if(!visible||disposed)return;
      if(typeof EventSource==='undefined'){fallback();return;}
      const current=generation;
      const connection=new EventSource('/api/notifications/stream');source=connection;
      connection.addEventListener('snapshot',(event:MessageEvent)=>{if(disposed||current!==generation||!visible)return;try{accept(JSON.parse(event.data),'stream');if(watchdog!==undefined)window.clearTimeout(watchdog);watchdog=window.setTimeout(()=>{if(current===generation)fallback();},25000);}catch{fallback();}});
      connection.addEventListener('unavailable',()=>{if(current===generation)fallback();});
      connection.onerror=()=>{if(current!==generation||disposed)return;setSnapshot(null);setTransport('loading');if(connection.readyState===EventSource.CLOSED)fallback();};
      watchdog=window.setTimeout(()=>{if(current===generation)fallback();},20000);
    }
    function visibility(){if(document.visibilityState==='visible')start();else{visible=false;cleanup();setSnapshot(null);setTransport('loading');}}
    document.addEventListener('visibilitychange',visibility);start();
    return()=>{disposed=true;visible=false;cleanup();document.removeEventListener('visibilitychange',visibility);};
  },[revision]);
  useEffect(()=>{if(!open)return;const handler=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false);};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[open]);
  async function mark(key:string){if(busy||!snapshot)return;setBusy(true);setError('');try{const r=await fetch('/api/notifications',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({key})});const result=await r.json();if(!r.ok||result.data?.key!==key||result.data?.read!==true)throw new Error('ثبت خواندن ناموفق بود؛ فهرست را تازه کنید.');setSnapshot(old=>{if(!old)return old;const items=old.items.map(i=>i.key===key?{...i,read:true}:i);return {...old,items,unreadCount:items.filter(i=>!i.read).length};});setRevision(r=>r+1);}catch(e){setError(e instanceof Error?e.message:'ثبت خواندن ناموفق بود.');}finally{setBusy(false);}}
  const rows=snapshot?.items.filter(i=>(category==='all'||i.category===category)&&(!onlyUnread||!i.read))??[];
  const label=snapshot?`مرکز اعلان‌ها؛ ${number(snapshot.unreadCount)} خوانده‌نشده در فهرست جاری`:'مرکز اعلان‌ها؛ شمارش هنوز در دسترس نیست';
  return <div className="relative">
    <button type="button" className={className} aria-expanded={open} aria-controls="erp-notification-center" aria-label={label} title={label} onClick={()=>setOpen(v=>!v)}><Bell size={18}/>{snapshot&&snapshot.unreadCount>0&&<span aria-hidden="true" className="absolute -left-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-5 text-white">{number(snapshot.unreadCount)}</span>}</button>
    {open&&<section id="erp-notification-center" aria-label="مرکز اعلان‌ها" dir="rtl" className="fixed inset-x-3 top-20 z-[100] max-h-[75dvh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 text-[var(--text)] shadow-2xl sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-[26rem]">
      <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">مرکز اعلان‌ها</h2><p className="text-xs text-[var(--muted)]">{transport==='stream'?'اتصال زنده · همگام‌سازی رویدادها':transport==='poll'?'به‌روزرسانی دوره‌ای':transport==='offline'?'ارتباط در دسترس نیست':'در حال اتصال'}</p></div><div className="flex items-center gap-2"><button type="button" title="تازه‌سازی" aria-label="تازه‌سازی" className="!p-2" onClick={()=>{setSnapshot(null);setTransport('loading');setRevision(r=>r+1);}}><RefreshCw size={16}/></button><button type="button" title="بستن" aria-label="بستن" className="!p-2" onClick={()=>setOpen(false)}><X size={16}/></button></div></header>
      <div className="mt-3 flex gap-2 border-b border-[var(--border)] pb-2"><button type="button" aria-pressed={tab==='current'} className="!px-3 !py-1.5 text-xs" onClick={()=>setTab('current')}>کارهای جاری</button><button type="button" aria-pressed={tab==='history'} className="!px-3 !py-1.5 text-xs" onClick={()=>setTab('history')}>تاریخچه رویدادها</button></div>
      {tab==='history'?<NotificationHistory onNavigate={()=>setOpen(false)}/>:<>
      {snapshot&&<><div className="my-3 flex flex-wrap items-center gap-2"><strong className="text-sm">{number(snapshot.unreadCount)} خوانده‌نشده</strong><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={onlyUnread} onChange={e=>setOnlyUnread(e.target.checked)}/> فقط خوانده‌نشده</label><select aria-label="نوع اعلان" className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-1 text-xs" value={category} onChange={e=>setCategory(e.target.value as NotificationCategory|'all')}><option value="all">همه بخش‌ها</option>{snapshot.enabled.map(c=><option key={c} value={c}>{NOTIFICATION_LABELS[c]}</option>)}</select></div>{snapshot.limited&&<p className="mb-2 text-xs text-[var(--muted)]">فهرست محدود است؛ شمارنده فقط موارد نمایش‌داده‌شده را نشان می‌دهد.</p>}{!snapshot.enabled.length&&<p className="py-3 text-sm text-[var(--muted)]">مجوز دریافت اعلان برای حساب شما فعال نیست.</p>}{snapshot.enabled.length>0&&!rows.length&&<p className="py-3 text-sm text-[var(--muted)]">اعلان جاری مطابق فیلتر وجود ندارد.</p>}<div className="space-y-2">{rows.map(i=><article key={i.key} className="rounded-xl border border-[var(--border)] p-3"><div className="flex items-start justify-between gap-2"><Link href={i.href} onClick={()=>setOpen(false)} className="min-w-0 flex-1"><span className="block text-xs text-[var(--muted)]">{NOTIFICATION_LABELS[i.category]} · {date(i.at)}</span><strong className="block text-sm">{i.title}</strong><span className="text-xs text-[var(--accent)]">مشاهده کارتابل مرتبط</span></Link>{!i.read&&<button type="button" className="!p-2" aria-label="علامت‌گذاری به عنوان خوانده‌شده" title="خوانده شد" disabled={busy} onClick={()=>void mark(i.key)}><Check size={16}/></button>}</div>{i.urgent&&<span className="text-xs text-[var(--red)]">{i.overdue?'معوق':'اولویت بالا'}</span>}{i.read&&<span className="mr-2 text-xs text-[var(--muted)]">خوانده‌شده</span>}</article>)}</div><p className="mt-3 text-xs text-[var(--muted)]">آخرین بررسی: {date(snapshot.checkedAt)} · فقط کارهای جاری</p></>}
      {!snapshot&&<p className="py-4 text-sm text-[var(--muted)]">{transport==='offline'?'دریافت اعلان‌ها ناموفق بود.':'در حال دریافت اعلان‌ها…'}</p>}{error&&<p role="alert" className="mt-2 text-xs text-[var(--red)]">{error}</p>}</>}
    </section>}
  </div>;
}
