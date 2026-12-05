import Link from 'next/link';
import { redirect } from 'next/navigation';
import { productionTheme } from '@/components/production/production-ui';
import ApsScenarioCharts from '@/components/production/aps-scenario-charts';
import { requirePagePermission } from '@/modules/permissions/page-access';
import { checkPermission } from '@/modules/permissions/access-control';
import { ApsError, APS_VIEW, parseApsQuery } from '@/modules/production/aps-policy';
import { recoveryId } from '@/modules/production/aps-recovery-policy';
import { readApsRecovery } from '@/modules/production/aps-service';

const path='/production/aps/recovery';
const panel='rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] p-4 min-w-0 space-y-3';
const field='block w-full rounded-lg border border-slate-400/40 bg-[var(--prd-panel)] p-2';
const fmt=new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'short',timeStyle:'short'});
const num=new Intl.NumberFormat('fa-IR');
const time=(s:string|null)=>s?fmt.format(new Date(s)):'—';
const labels:Record<string,string>={NO_SLOT:'پنجره معتبر کافی نیست',RESERVATION_UNVERIFIED:'رزرو معتبر احراز نشده',WAITING_MATERIALS:'انتظار مواد',MATERIAL_NOT_ACCEPTED:'تحویل مواد احراز نشده',AWAITING_HANDOVER:'منتظر تحویل مواد',NO_SCENARIO:'پوشش کامل احراز نشده',INVALID_KIT_PLAN:'طرح پک نامعتبر',UNVERIFIED_DURATION:'مدت عملیات نامعتبر',UNSUPPORTED_ROUTE:'مسیر عملیات پشتیبانی نشده'};
export default async function RecoveryPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const user=await requirePagePermission('production.work_order.view');
  const grants=await Promise.all(['production.work_order.view',APS_VIEW,'warehouse.stock.view','items.items.view'].map(permission=>checkPermission({userId:user.id,permission})));
  if(grants.some(g=>!g.allowed||!g.scopes.includes('ALL')))redirect('/forbidden');
  const p=await searchParams;
  let data:Awaited<ReturnType<typeof readApsRecovery>>;
  let query:ReturnType<typeof parseApsQuery>;
  try{
    const id=recoveryId(p.baselineId);
    const filters=new URLSearchParams({scope:'reserved'});
    for(const [k,v] of Object.entries(p)){if(k==='baselineId')continue;if((k!=='days'&&k!=='buffer')||typeof v!=='string')throw new ApsError('فیلتر نامعتبر است.',400);filters.set(k,v);}
    query=parseApsQuery(filters);data=await readApsRecovery(user.id,query,id);
  }catch(e){if(!(e instanceof ApsError))throw e;if(e.statusCode===403)redirect('/forbidden');return <main dir="rtl" className={productionTheme}><section className={panel}><h1 className="font-bold">برنامه جایگزین در دسترس نیست</h1><p role="alert">{e.message}</p><p className="text-sm">برنامه مصوب همچنان فعال است. این خطا مجوز ابطال آن نیست.</p><Link className="underline" href="/production/aps/deviation">بازگشت به پایش انحراف</Link></section></main>;}
  const r=data;
  return <main dir="rtl" className={productionTheme}>
    <header className={panel}><h1 className="text-xl font-bold">پیشنهاد برنامه جایگزین — {r.orderNumber}</h1><p>پیش‌نمایش مستقل برای دستور آزادشده بدون سابقه اجرا. هیچ برنامه مصوب، تخصیص اجرایی یا تعهد فروش تغییر نمی‌کند.</p><Link className="underline" href={`/production/aps/deviation?baselineId=${encodeURIComponent(r.baselineId)}`}>بازگشت به گزارش انحراف</Link></header>
    <section className={panel}><form method="get" action={path} className="grid gap-3 sm:grid-cols-2"><input type="hidden" name="baselineId" value={r.baselineId}/><label>افق بررسی (روز)<input className={field} name="days" type="number" min={1} max={14} required defaultValue={query.days}/></label><label>حاشیه هر عملیات (دقیقه)<input className={field} name="buffer" type="number" min={0} max={120} required defaultValue={query.buffer}/></label><button className="rounded-xl bg-blue-700 text-white p-2 sm:col-span-2">محاسبه دوباره</button></form></section>
    <section className={panel}><h2 className="font-bold">مقایسه دو برنامه</h2><div className="grid grid-cols-2 md:grid-cols-4 gap-3">{([['شروع مصوب',time(r.oldFirst)],['شروع جایگزین',time(r.coverage.first)],['پایان مصوب',time(r.oldFinish)],['پایان جایگزین',time(r.coverage.finish)],['تغییر پایان (دقیقه)',r.delayMinutes===null?'—':num.format(r.delayMinutes)],['عملیات تغییر یافته',num.format(r.changed)],['نسخه‌های دیگر محفوظ',num.format(r.protectedBaselines)],['پنجره‌های حذف‌شده به علت عدم دسترسی',num.format(r.excludedWindows)]] as const).map(([label,value])=><div key={label} className="rounded-xl bg-slate-500/10 p-3"><p className="text-xs opacity-80">{label}</p><p className="font-bold">{value}</p></div>)}</div><p className="text-sm">{num.format(r.protectedOperations)} بازه مصوب یا پیشنهاد دیگر در این شبیه‌سازی محافظت شد.</p>{r.coverage.finish===null?<p role="alert" className="text-amber-600">پوشش کامل سفارش احراز نشده است؛ موعد پایان اعلام نمی‌شود. {r.coverage.reasons.map(x=>labels[x]??x).join('، ')}</p>:<p className="text-sm">{r.coverage.late===true?'پیشنهاد پس از موعد فعلی دستور است.':'پیشنهاد را با موعد فروش بررسی کنید.'} {r.coverage.state==='CONDITIONAL_SCENARIO'?'مشروط به تحویل واقعی مواد رزروشده.':''}</p>}</section>
    <ApsScenarioCharts kits={r.kits} operations={r.operations} asOf={r.asOf} horizon={r.horizon}/>
    <section className={panel}><h2 className="font-bold">مقایسه دقیق عملیات مصوب و جایگزین</h2><div className="overflow-x-auto"><table className="w-full text-right text-sm whitespace-nowrap [&_td]:p-2 [&_th]:p-2"><thead><tr>{['پک / عملیات','دستگاه و اپراتور مصوب','زمان مصوب','دستگاه و اپراتور پیشنهادی','زمان پیشنهادی','تغییر'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{r.changes.map(c=><tr key={`${c.kitId}/${c.stepId}`} className="border-t border-[var(--prd-border)]"><td>{num.format(c.sequence)} / {c.step}</td><td>{c.oldMachine} / {c.oldOperator}</td><td>{time(c.oldStart)} ـ {time(c.oldEnd)}</td><td>{c.newMachine??'—'} / {c.newOperator??'—'}</td><td>{time(c.newStart)} ـ {time(c.newEnd)}</td><td>{c.newStart===null?'بدون پیشنهاد':c.changed?'تغییر':'بدون تغییر'}</td></tr>)}</tbody></table></div></section>
    <p className="text-sm opacity-80">پیشنهاد بر مبنای تخصیص‌های واقعی موجود و نرخ مصوب است. برای تغییر برنامه، ابتدا برنامه‌ریز باید وضعیت واقعی اجرا و مواد را بررسی کند و فقط از گردش کار موجود ابطال و تصویب مجدد استفاده کند. در این صفحه امکان ابطال، تصویب یا ثبت تخصیص وجود ندارد.</p>
  </main>;
}
