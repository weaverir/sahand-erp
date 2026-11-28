"use client";
import { useState,useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { Desk } from '@/modules/sales/order-policy';
import { orderButton, orderMuted } from './order-ui';
export default function TimelineReadButton({desk,eventKey,read}:{desk:Desk;eventKey:string;read:boolean}){
  const router=useRouter();
  const [busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState('');
  const pending=useRef(false);
  async function mark(){
    if(pending.current||read||done)return;
    pending.current=true;setBusy(true);setError('');
    try{
      const response=await fetch(`/api/sales/schedule-notifications?desk=${desk}`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventKey})});
      const result=await response.json();
      if(!response.ok||!result?.success||result?.data?.eventKey!==eventKey||result.data.read!==true)throw new Error(typeof result?.error==='string'?result.error:'ثبت خواندن ناموفق بود.');
      setDone(true);window.dispatchEvent(new Event('aps-timeline-read'));router.refresh();
    }catch(e){setError(e instanceof Error?e.message:'ثبت خواندن ناموفق بود.');}
    finally{pending.current=false;setBusy(false);}
  }
  return <div className="space-y-1">{read||done?<span className={orderMuted}>خوانده‌شده</span>:<button type="button" disabled={busy} onClick={()=>void mark()} className={`${orderButton} text-xs`}>{busy?'در حال ثبت…':'علامت‌گذاری به‌عنوان خوانده‌شده'}</button>}{error&&<p role="alert" className="text-xs text-rose-600 group-data-[theme=dark]/theme:text-rose-300">{error}</p>}</div>;
}
