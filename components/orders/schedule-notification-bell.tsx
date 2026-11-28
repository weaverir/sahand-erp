"use client";
import { useEffect,useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import type { Desk } from '@/modules/sales/order-policy';
export default function ScheduleNotificationBell({desk,className}:{desk:Desk;className:string}){
  const [count,setCount]=useState<number|null>(null);
  useEffect(()=>{
    let disposed=false,busy=false,queued=false;
    const controller=new AbortController();
    async function refresh(){
      if(disposed||document.visibilityState!=='visible')return;
      if(busy){queued=true;return;}
      busy=true;
      try{
        const response=await fetch(`/api/sales/schedule-notifications?desk=${desk}&summary=1`,{credentials:'same-origin',cache:'no-store',signal:controller.signal});
        const result=await response.json();const n=result?.data?.unreadCount;
        if(!response.ok||!result?.success||typeof n!=='number'||!Number.isInteger(n)||n<0||n>30)throw new Error('Invalid notification count');
        if(!disposed)setCount(n);
      }catch{if(!disposed)setCount(null);}
      finally{busy=false;if(queued&&!disposed){queued=false;void refresh();}}
    }
    const onChange=()=>{void refresh();};void refresh();
    const timer=window.setInterval(onChange,60000);
    document.addEventListener('visibilitychange',onChange);window.addEventListener('aps-timeline-read',onChange);
    return ()=>{disposed=true;controller.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',onChange);window.removeEventListener('aps-timeline-read',onChange);};
  },[desk]);
  const title=count===null?'اعلان‌های برنامه تولید؛ شمارش در دسترس نیست':`اعلان‌های برنامه تولید؛ ${count.toLocaleString('fa-IR')} خوانده‌نشده در ۳۰ رخداد اخیر`;
  return <Link href={desk==='sales'?'/sales/orders/changes':'/production/incoming-orders/changes'} className={className} title={title} aria-label={title}><Bell size={18}/>{count!==null&&count>0&&<span aria-hidden="true" className="absolute -left-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-5 text-white">{count.toLocaleString('fa-IR')}</span>}</Link>;
}
