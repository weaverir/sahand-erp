"use client";
import { useEffect,useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { orderButton } from "./order-ui";
export default function TimelineRefresh(){const router=useRouter();const [pending,startTransition]=useTransition();useEffect(()=>{const refresh=()=>{if(document.visibilityState==='visible')router.refresh();};const timer=window.setInterval(refresh,60000);document.addEventListener('visibilitychange',refresh);return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};},[router]);return <button type="button" disabled={pending} onClick={()=>startTransition(()=>router.refresh())} className={orderButton}><RefreshCw size={16} aria-hidden="true" className={pending?"animate-spin":""}/>{pending?'در حال به‌روزرسانی…':'به‌روزرسانی رخدادها'}</button>;}
