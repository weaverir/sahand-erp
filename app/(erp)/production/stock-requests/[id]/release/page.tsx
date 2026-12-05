import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { StockProductionRequestError,tehranDate } from "@/modules/sales/stock-production-request-policy";
import { readStockProductionRelease } from "@/modules/sales/stock-production-release-service";
import { orderTheme,orderPanel,orderHero,orderMuted,orderButton } from "@/components/orders/order-ui";
import StockReleaseForm from "./form";
async function Workspace({params}:{params:Promise<{id:string}>}){
  const user=await requirePagePermission("production.stock_production_request.approve");
  let p:Awaited<ReturnType<typeof readStockProductionRelease>>;
  try{const {id}=await params;p=await readStockProductionRelease(user.id,id);}
  catch(error){if(error instanceof StockProductionRequestError){if(error.statusCode===403)redirect("/forbidden");return <main dir="rtl" className={orderTheme}><p role="alert" className={orderPanel}>{error.message}</p><Link className={orderButton} href="/production/stock-requests">بازگشت</Link></main>;}throw error;}
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div><p className="text-xs text-blue-100">تولید / درخواست مازاد</p><h1 className="text-2xl font-black">آزادسازی دستور ساخت مستقل</h1><p className="text-sm">{p.name} · <span dir="ltr">{p.sku}</span></p></div><Link className={orderButton} href="/production/stock-requests">بازگشت</Link></header>
    <section className={`${orderPanel} grid gap-3`}><div className="grid gap-3 sm:grid-cols-2"><div><p className={orderMuted}>تعداد محصول</p><p className="text-xl font-black">{p.quantity.toLocaleString("fa-IR")} عدد</p></div><div><p className={orderMuted}>تعداد کیت</p><p className="text-xl font-black">{p.kitCount.toLocaleString("fa-IR")}</p></div></div><p className={orderMuted}>موعد درخواست (میلادی، غیرقطعی): {p.requestedDate??"تعیین نشده"}</p><h2 className="font-black">نیاز مواد با ضایعات BOM</h2><p className={orderMuted}>این جدول نیاز مواد است، نه تأیید موجودی. موجودی واقعی هنگام آزادسازی مجدداً کنترل می‌شود.</p><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-[var(--ord-border)]"><th className="p-2 text-right">کالا</th><th className="p-2 text-right">کد</th><th className="p-2 text-right">مقدار موردنیاز</th><th className="p-2 text-right">واحد</th></tr></thead><tbody>{p.needs.map(n=><tr key={n.itemId} className="border-b border-[var(--ord-border)]"><td className="p-2">{n.name}</td><td className="p-2" dir="ltr">{n.sku}</td><td className="p-2" dir="ltr">{n.required}</td><td className="p-2">{n.unit}</td></tr>)}</tbody></table></div></section>
    <StockReleaseForm id={p.id} version={p.version} today={tehranDate(new Date())} locations={p.locations} receivers={p.receivers}/>
  </main>;
}
export default function Page({params}:{params:Promise<{id:string}>}){return <Suspense fallback={<p>در حال بررسی درخواست…</p>}><Workspace params={params}/></Suspense>;}
