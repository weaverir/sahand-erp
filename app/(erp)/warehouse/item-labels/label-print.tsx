'use client';
import { useState } from 'react';
import QRCode from 'qrcode';
import { itemLabelUrl } from '@/modules/warehouse/item-label-policy';
type Item = {sku:string;name:string;baseUnit:string;code:string};
export default function LabelPrint({item}:{item:Item}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function print() {
    if (busy) return;
    setError('');
    const w=window.open('','_blank','width=420,height=520');
    if (!w) {setError('مرورگر پنجره چاپ را مسدود کرده است.');return;}
    w.opener=null;
    setBusy(true);
    try {
      const url=itemLabelUrl(window.location.origin,item.code);
      const src=await QRCode.toDataURL(url,{width:300,margin:4,errorCorrectionLevel:'M'});
      if(w.closed)throw new Error('پنجره چاپ بسته شد.');
      const d=w.document;
      d.title='برچسب نوع کالا';
      d.documentElement.lang='fa';d.body.dir='rtl';
      d.body.style.cssText='font:14px sans-serif;text-align:center;margin:10px;color:#000;background:#fff';
      const h=d.createElement('h2');h.textContent=item.name;d.body.replaceChildren(h);
      for(const value of ['شرکت سهند پیشرو ارتباطات کیان','کد کالا: '+item.sku,'واحد پایه: '+item.baseUnit,'QR نوع کالا — نه بسته فیزیکی',item.code]) {
        const p=d.createElement('p');p.textContent=value;d.body.append(p);
      }
      const img=d.createElement('img');img.width=300;img.height=300;img.alt='QR نوع کالا';
      img.onload=()=>{if(!w.closed){w.focus();w.print();}};
      img.onerror=()=>{if(!w.closed)w.close();setError('تصویر QR آماده نشد.');};
      d.body.append(img);img.src=src;
    } catch(e) {if(!w.closed)w.close();setError(e instanceof Error?e.message:'چاپ ناموفق بود.');}
    finally{setBusy(false);}
  }
  return <div className="space-y-1"><button type="button" disabled={busy} onClick={()=>void print()} className="rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50">{busy?'آماده‌سازی…':'چاپ QR کالا'}</button>{error&&<p role="alert" className="text-xs text-red-600">{error}</p>}</div>;
}
