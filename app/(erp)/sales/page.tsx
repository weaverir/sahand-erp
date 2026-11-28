import Link from "next/link";
import { ArrowLeft, Bell, ClipboardList, LockKeyhole, ShoppingCart } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { checkPermission } from "@/modules/permissions/access-control";
import { orderTheme, orderHero, orderPanel, orderMuted } from "@/components/orders/order-ui";

export default async function SalesPage() {
  const user = await requirePagePermission("sales.sales_order.view");
  const grant = await checkPermission({userId:user.id,permission:"sales.sales_order.view"});
  const canOpen = grant.allowed && grant.scopes.includes("ALL");
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div className="flex min-w-0 items-start gap-3"><span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/15"><ShoppingCart size={28} aria-hidden="true"/></span><div className="min-w-0"><p className="text-xs text-blue-100">Sahand ERP / فضای کاری فروش</p><h1 className="mt-1 text-2xl font-black">مرکز فروش</h1><p className="mt-2 max-w-xl text-sm leading-7 text-blue-100">بررسی سفارش‌های مشتری، هماهنگی تولید و پیگیری خروج کالا از انبار.</p></div></div></header>
    {canOpen ? <section className="grid min-w-0 gap-3 md:grid-cols-2" aria-label="مسیرهای قابل دسترسی فروش">
      <Link href="/sales/orders" className={`${orderPanel} flex min-h-44 flex-col gap-3 hover:border-[var(--ord-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ord-accent)]`}><span className="grid size-12 place-items-center rounded-2xl bg-blue-100 text-blue-800 group-data-[theme=dark]/theme:bg-blue-400/15 group-data-[theme=dark]/theme:text-blue-200"><ClipboardList size={24} aria-hidden="true"/></span><h2 className="font-bold">کارتابل سفارش‌های مشتری</h2><p className={`${orderMuted} flex-1`}>ثبت، بررسی و مشاهده وضعیت سفارش؛ بر اساس مجوزهای شما.</p><span className="flex items-center justify-between text-sm font-bold text-[var(--ord-accent)]">ورود به کارتابل <ArrowLeft size={18} aria-hidden="true"/></span></Link>
      <Link href="/sales/orders/changes" className={`${orderPanel} flex min-h-44 flex-col gap-3 hover:border-[var(--ord-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ord-accent)]`}><span className="grid size-12 place-items-center rounded-2xl bg-teal-100 text-teal-800 group-data-[theme=dark]/theme:bg-teal-400/15 group-data-[theme=dark]/theme:text-teal-200"><Bell size={24} aria-hidden="true"/></span><h2 className="font-bold">رخدادهای برنامه تولید</h2><p className={`${orderMuted} flex-1`}>نسخه‌های تصویب یا ابطال‌شده و تغییرات برنامه پایان عملیات.</p><span className="flex items-center justify-between text-sm font-bold text-[var(--ord-accent)]">مشاهده رخدادها <ArrowLeft size={18} aria-hidden="true"/></span></Link>
    </section>:<section className={`${orderPanel} flex items-start gap-3`}><LockKeyhole size={23} className="shrink-0 text-[var(--ord-muted)]" aria-hidden="true"/><div><h2 className="font-bold">کارتابل سراسری در دسترس نیست</h2><p className={orderMuted}>مشاهده سفارش‌های شرکت نیاز به مجوز سراسری فروش دارد.</p></div></section>}
  </main>;
}
