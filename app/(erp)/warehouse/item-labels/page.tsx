import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requirePagePermission } from '@/modules/permissions/page-access';
import { readItemLabels } from '@/modules/warehouse/item-label-service';
import { ITEM_LABEL_PATH, ITEM_LABEL_READ, ItemLabelError, itemLabelHref } from '@/modules/warehouse/item-label-policy';
import LabelPrint from './label-print';
const types:Record<string,string>={RAW_MATERIAL:'ماده اولیه',COMPONENT:'قطعه',FINISHED_GOOD:'محصول نهایی',SEMI_FINISHED:'نیمه‌ساخته',PACKAGING:'بسته‌بندی',CONSUMABLE:'مصرفی'};
const units:Record<string,string>={PIECE:'عدد',METER:'متر',KILOGRAM:'کیلوگرم',GRAM:'گرم',LITER:'لیتر',BOX:'جعبه',ROLL:'رول',SET:'ست'};
type Item={id:string;sku:string;name:string;itemType:string;baseUnit:string;code:string};
function LabelRow({item,canPrint}:{item:Item;canPrint:boolean}) {
  return <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
    <div className="min-w-0 space-y-1"><h2 className="font-bold break-words">{item.name}</h2><p className="text-xs opacity-70">{types[item.itemType]??item.itemType} · {units[item.baseUnit]??item.baseUnit}</p><p className="text-sm" dir="ltr">{item.sku}</p><p className="text-xs break-all opacity-70" dir="ltr">{item.code}</p></div>
    <div className="flex flex-wrap items-center gap-2"><Link className="rounded-lg border px-3 py-2 text-sm" href={itemLabelHref(item.code)}>مشخصات QR</Link>{canPrint&&<LabelPrint item={item}/>}</div>
  </article>;
}
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const user=await requirePagePermission(ITEM_LABEL_READ[0]);
  let result:Awaited<ReturnType<typeof readItemLabels>>|null=null;
  let error='';
  try{result=await readItemLabels(user.id,await searchParams);}
  catch(e){if(e instanceof ItemLabelError&&e.statusCode===403)redirect('/forbidden');error=e instanceof ItemLabelError?e.message:'بازیابی اطلاعات کالا ناموفق بود.';}
  const pageHref=(page:number,search:string)=>`${ITEM_LABEL_PATH}?${new URLSearchParams({page:String(page),search})}`;
  return <main dir="rtl" className="mx-auto max-w-5xl space-y-4 py-4">
    <header className="space-y-2"><Link href="/warehouse" className="text-sm opacity-70">بازگشت به انبار</Link><h1 className="text-2xl font-bold">QR و برچسب نوع کالا</h1><p className="text-sm opacity-75">QR ثابت هر نوع کالا، مستقل از بچ و بسته فیزیکی. اسکن فقط کالا را شناسایی می‌کند و موجب رزرو یا خروج موجودی نمی‌شود.</p></header>
    <section className="space-y-3 rounded-2xl border p-4"><h2 className="font-bold">شناسایی با اسکن</h2><p className="text-xs opacity-75">QR را با دوربین گوشی باز کنید یا متن اسکن‌شده را با اسکنر یا ورود دستی در کادر وارد کنید. برای مشاهده، ورود به ERP و مجوز انبار و کالا لازم است.</p>
      <form method="get" action={ITEM_LABEL_PATH} className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-sm">کد یا نشانی QR<input required name="code" dir="ltr" maxLength={512} placeholder="SH-ITEM-V1:…" className="mt-1 block w-full rounded-lg border bg-transparent p-2"/></label><button className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white" type="submit">شناسایی</button></form>
    </section>
    {error&&<p role="alert" className="rounded-xl border border-red-500/30 p-3 text-sm text-red-600">{error}</p>}
    {result?.mode==='scan'&&<section className="space-y-2"><h2 className="font-semibold">کالای شناسایی‌شده</h2><LabelRow item={result.item} canPrint={result.canPrint}/><p className="text-xs opacity-70">نوع کالا مشخص شد؛ مقدار، بچ و محل برداشت هنوز تعیین نشده‌اند.</p><Link className="text-sm text-blue-600" href={ITEM_LABEL_PATH}>بازگشت به فهرست</Link></section>}
    {result?.mode==='list'&&<section className="space-y-3 rounded-2xl border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">فهرست کالاهای فعال</h2><span className="text-sm opacity-70">{result.total.toLocaleString('fa-IR')} کالا</span></div>
      <form method="get" action={ITEM_LABEL_PATH} className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-sm">نام یا کد کالا<input name="search" defaultValue={result.search} maxLength={100} className="mt-1 block w-full rounded-lg border bg-transparent p-2"/></label><button type="submit" className="rounded-lg border px-4 py-2 text-sm">جست‌وجو</button><Link href={ITEM_LABEL_PATH} className="px-2 py-2 text-sm">پاک کردن</Link></form>
      {!result.canPrint&&<p className="text-xs opacity-70">برای چاپ برچسب مجوز مستقل خروجی کالا لازم است.</p>}
      {result.rows.length===0?<p className="py-4 text-sm opacity-75">کالای فعالی یافت نشد.</p>:result.rows.map(item=><LabelRow key={item.id} item={item} canPrint={result.canPrint}/>)}
      <nav aria-label="صفحه‌بندی" className="flex items-center justify-between gap-2 text-sm">{result.page>1?<Link href={pageHref(result.page-1,result.search)}>قبلی</Link>:<span/>}<span>صفحه {result.page.toLocaleString('fa-IR')} از {result.pages.toLocaleString('fa-IR')}</span>{result.page<result.pages?<Link href={pageHref(result.page+1,result.search)}>بعدی</Link>:<span/>}</nav>
    </section>}
    {!result&&<Link href={ITEM_LABEL_PATH} className="text-sm text-blue-600">بازگشت به فهرست</Link>}
  </main>;
}
