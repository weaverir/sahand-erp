import PlanningNav from "@/components/production/planning-nav";
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { productionTheme } from '@/components/production/production-ui';
import ApsScenarioCharts from '@/components/production/aps-scenario-charts';
import { requirePagePermission } from '@/modules/permissions/page-access';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError, APS_VIEW, parseApsQuery } from '@/modules/production/aps-policy';
import { readApsResources } from '@/modules/production/aps-service';
import { resourceReviewToken } from '@/modules/production/aps-resource-approval-service';
import { RESOURCE_BATCH_LIMIT, type ResourceSettings } from '@/modules/production/aps-resource-approval-policy';
import ApsResourceApproval from '@/components/production/aps-resource-approval';

const path='/production/aps/resources';
const panel='rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] p-4 min-w-0 space-y-3';
const field='block w-full rounded-lg border border-slate-400/40 bg-[var(--prd-panel)] p-2';
const num=new Intl.NumberFormat('fa-IR');
const dates=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'short',timeStyle:'short'});
const time=(s:string|null)=>s?dates.format(new Date(s)):'—';
const labels:Record<string,string>={NO_QUALIFICATION:'فاقد صلاحیت ثبت‌شده',MACHINE_UNAVAILABLE:'دستگاه نامعتبر',OPERATOR_UNAVAILABLE:'اپراتور نامعتبر',BOOKED_RESOURCE:'منبع قبلاً تخصیص یافته',NO_ACTIVE_RATE:'فاقد نرخ مصوب معتبر',HR_WINDOW_MISSING:'شیفت یا مرخصی ناسازگار',INVALID_SESSION:'جلسه نامعتبر',MATERIAL_NOT_ACCEPTED:'مواد تحویل نشده',RESERVATION_UNVERIFIED:'رزرو تأیید نشده',APPROVED_BASELINE:'نسخه مصوب فعال (خارج از محاسبه)',WIP:'در جریان تولید (خارج از محاسبه)',RECEIVED:'دریافت‌شده (خارج از محاسبه)',ORDER_WIP:'دستور دارای پک نیمه‌کاره',LEGACY_RUN:'گردش قدیمی',UNSUPPORTED_ROUTE:'مسیر پشتیبانی‌نشده',INVALID_TARGET:'مقدار یا تاریخ نامعتبر'};
const label=(s:string)=>s.startsWith('NO_SLOT: ')?`بازه ناکافی: ${s.slice(9)}`:labels[s]??s;
export default async function ResourcesPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const user=await requirePagePermission('production.work_order.view');
  const grants=await Promise.all([APS_VIEW,'production.work_order.view','warehouse.stock.view','items.items.view','production.work_order.create'].map(permission=>checkPermission({userId:user.id,permission})));
  const allowed=(i:number)=>grants[i].allowed&&grants[i].scopes.includes('ALL');
  if(!allowed(0)||!allowed(1))redirect('/forbidden');
  const params=new URLSearchParams();for(const [k,v] of Object.entries(await searchParams)){if(Array.isArray(v))v.forEach(x=>params.append(k,x));else if(v!==undefined)params.append(k,v);}
  if(!params.has('scope'))params.set('scope','orders');
  let data:Awaited<ReturnType<typeof readApsResources>>;
  try{const query=parseApsQuery(params);if(query.scope==='reserved'&&!(allowed(2)&&allowed(3)))redirect('/forbidden');data=await readApsResources(user.id,query);}
  catch(e){if(!(e instanceof ApsError))throw e;return <main dir="rtl" className={productionTheme}><section className={panel}><h1 className="font-bold">پیشنهاد منابع در دسترس نیست</h1><p role="alert">{e.message}</p><Link className="underline" href={path}>بازگشت به فیلترهای پیش‌فرض</Link></section></main>;}
  const r=data.resources;
  const query=parseApsQuery(params);
  const settings:ResourceSettings={scope:query.scope==='reserved'?'reserved':'orders',days:query.days,buffer:query.buffer};
  const usedCount=r.suggestions.filter(s=>s.used).length;
  let token:string|null=null;
  if(allowed(4)&&usedCount>0&&usedCount<=RESOURCE_BATCH_LIMIT){try{token=resourceReviewToken(r,settings);}catch(e){if(!(e instanceof ApsError))throw e;}}

  const blockers=[...new Set([...r.beforeBlockers,...r.afterBlockers].map(b=>b.reason))];
  const max=Math.max(1,...r.beforeBlockers.map(b=>b.count),...r.afterBlockers.map(b=>b.count));
  return <main dir="rtl" className={productionTheme}>
    <PlanningNav active="resources" canMaterials={allowed(2)&&allowed(3)}/>
    <header className={panel}><h1 className="text-xl font-bold">پیشنهاد منابع و موانع برنامه تولید</h1><p className="text-sm opacity-80">بررسی دستگاه و اپراتور واجد صلاحیت در جلسات آینده موجود، با نرخ استاندارد مصوب. پیشنهادها تا ثبت صریح برنامه‌ریز، تخصیص اجرایی نیستند. ثبت منابع به معنی تصویب برنامه APS نیست.</p><div className="flex flex-wrap gap-4"><Link className="underline" href="/production/aps">بازگشت به APS</Link><Link className="underline" href="/production/aps/draft">میز کار برنامه‌ریز</Link></div></header>
    <section className={panel}><form method="get" action={path} className="grid gap-3 sm:grid-cols-3"><label>مبنای مواد<select name="scope" defaultValue={params.get('scope')??'orders'} className={field}><option value="orders">پک تحویل‌شده</option>{allowed(2)&&allowed(3)&&<option value="reserved">رزرو معتبر؛ مشروط</option>}</select></label><label>افق (روز)<input name="days" min={1} max={14} required type="number" defaultValue={params.get('days')??7} className={field}/></label><label>حاشیه عملیات (دقیقه)<input name="buffer" min={0} max={120} required type="number" defaultValue={params.get('buffer')??15} className={field}/></label><button type="submit" className="rounded-xl bg-blue-700 text-white p-2 sm:col-span-3">محاسبه پیشنهاد منابع</button></form></section>
    <section className={panel}><h2 className="font-bold">مقایسه پوشش قبل و بعد</h2><div className="grid grid-cols-2 md:grid-cols-4 gap-3">{([['پک دارای برنامه فعلی',r.before.planned],['پک دارای برنامه پیشنهادی',r.after.planned],['پایان کامل دستور فعلی',r.beforeOrders.filter(o=>o.finish).length],['پایان کامل دستور پیشنهادی',r.afterOrders.filter(o=>o.finish).length]] as const).map(([name,value])=><div key={name} className="rounded-xl bg-slate-500/10 p-3"><p className="text-xs opacity-80">{name}</p><p className="font-bold text-2xl">{num.format(value)}</p></div>)}</div><p className="text-xs opacity-75">{num.format(r.sessionCount)} جلسه بررسی‌شده، {num.format(r.candidateCount)} ترکیب واجد شرایط؛ پایان عملیات به معنی آماده بودن برای ارسال یا تحویل نیست.</p></section>
    <section className={panel}><h2 className="font-bold">موانع برنامه‌ریزی به تفکیک دلیل و عملیات</h2><p className="text-xs opacity-75">تعداد پک‌های دارای مانع یا خارج از محاسبه؛ نه درصد بهره‌برداری. خاکستری: فعلی، آبی: پس از پیشنهاد.</p>{blockers.map(reason=>{const before=r.beforeBlockers.find(b=>b.reason===reason)?.count??0,after=r.afterBlockers.find(b=>b.reason===reason)?.count??0;return <div key={reason} className="space-y-1"><div className="flex justify-between gap-2 text-sm"><span>{label(reason)}</span><span>{num.format(before)} ← {num.format(after)}</span></div><div className="h-2 rounded bg-slate-500/10"><div className="h-2 rounded bg-slate-500" style={{width:`${before/max*100}%`}}/></div><div className="h-2 rounded bg-slate-500/10"><div className="h-2 rounded bg-blue-600" style={{width:`${after/max*100}%`}}/></div></div>;})}{!blockers.length&&<p className="text-sm">در پک‌های موجود مانعی ثبت نشده است؛ نبود پک به معنی کافی بودن ظرفیت نیست.</p>}<details><summary className="cursor-pointer text-sm">علت رد ترکیب‌های دستگاه و اپراتور</summary>{r.diagnostics.map(d=><p key={d.reason} className="text-sm mt-1">{label(d.reason)}: {num.format(d.count)}</p>)}</details></section>
    <section className={panel}><h2 className="font-bold">پیشنهاد تخصیص جلسه</h2><p className="text-xs opacity-75">ردیف‌های استفاده‌نشده در سناریو را صرفاً گزینه آزمایشی بدانید. فقط ردیف‌های استفاده‌شده قابل ثبت گروهی هستند؛ پس از ثبت باید برنامه مجدداً محاسبه شود.</p><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-sm text-right"><thead><tr>{['دستور / عملیات','دستگاه','اپراتور','بازه جلسه','استفاده در سناریو'].map(s=><th key={s} className="p-2">{s}</th>)}</tr></thead><tbody>{r.suggestions.map(s=><tr key={`${s.sessionId}:${s.stepId}`} className="border-t border-[var(--prd-border)]"><td className="p-2">{s.orderNumber} / {s.step}</td><td className="p-2">{s.machine}</td><td className="p-2">{s.operator}</td><td className="p-2">{time(s.start)} ـ {time(s.end)}</td><td className="p-2">{s.used?'استفاده شده':'استفاده نشده'}</td></tr>)}</tbody></table></div>{!r.suggestions.length&&<p className="text-sm">پیشنهاد جدیدی یافت نشد؛ ممکن است جلسه، صلاحیت یا ظرفیت کافی تعریف نشده باشد.</p>}</section>
    <section className={panel}><h2 className="font-bold">مقایسه موعد پایان دستورها</h2><div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead><tr><th>دستور</th><th>قبل</th><th>بعد</th></tr></thead><tbody>{r.afterOrders.map(o=><tr key={o.id} className="border-t border-[var(--prd-border)]"><td className="p-2">{o.orderNumber} ـ {o.product}</td><td className="p-2">{time(r.beforeOrders.find(b=>b.id===o.id)?.finish??null)}</td><td className="p-2">{time(o.finish)}{o.late?' (پس از موعد)':''}{o.state==='CONDITIONAL_SCENARIO'?' (مشروط)':''}</td></tr>)}</tbody></table></div></section>
    {token&&<ApsResourceApproval key={token} token={token} settings={settings} count={usedCount}/>}
    {allowed(4)&&usedCount>RESOURCE_BATCH_LIMIT&&<p className="text-sm">بیش از ۳۰ تخصیص استفاده‌شده؛ برای ثبت، افق را کوتاه کنید.</p>}
    <ApsScenarioCharts kits={r.after.kits} operations={r.after.operations} asOf={data.asOf} horizon={data.horizon}/>
    <p className="text-xs opacity-75">این الگوریتم ابتکاری است: یک پیشنهاد برای هر عملیات بدون تخصیص معتبر در هر جلسه؛ اپراتور و دستگاه برای کل جلسه انحصاری در نظر گرفته می‌شوند. جلسات جدید ایجاد نمی‌شوند و تخصیص‌های واقعی یا مصوب تغییر نمی‌کنند. نتیجه لزوماً بهتر از برنامه فعلی نیست.</p>
  </main>;
}
