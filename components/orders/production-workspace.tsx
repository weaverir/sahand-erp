"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Factory, ClipboardList, ShieldCheck, Settings2, Warehouse, Boxes, PackagePlus, ShoppingCart, Search, X, ScanQrCode, PackageSearch } from "lucide-react";
import type { LucideIcon } from "lucide-react";

type Entry = { title: string; description: string; href?: string; label?: string };
type AvailableEntry = Entry & { href: string };
type Group = { id: string; title: string; description: string; icon: LucideIcon; paths: string[] };
const productionGroups: Group[] = [
  { id: "planning", title: "سفارش و برنامه‌ریزی", description: "بررسی سفارش، زمان‌بندی و تخصیص منابع", icon: CalendarDays, paths: ["/production/incoming-orders", "/production/aps/center", "/production/aps", "/production/mrp", "/production/shifts/planning", "/production/shifts"] },
  { id: "operations", title: "اجرای تولید و گردش پک", description: "تحویل، اسکن، ثبت مصرف و تحویل محصول", icon: ScanQrCode, paths: ["/production/stations/scan", "/production/stations", "/production/consumption", "/production/returns", "/production/finished-receipts"] },
  { id: "quality", title: "کیفیت و عملکرد", description: "بازرسی، هدف روزانه، مغایرت و گزارش عملکرد", icon: ShieldCheck, paths: ["/production/inspections", "/production/quality", "/production/overview", "/production/material-variance", "/production/daily-targets", "/production/daily-performance", "/production/operator-performance"] },
  { id: "equipment", title: "اطلاعات پایه و تجهیزات", description: "کالا، مسیر ساخت، ظرفیت و وضعیت دستگاه", icon: Settings2, paths: ["/items", "/production/routings", "/production/machines", "/production/standards", "/production/maintenance", "/production/device-telemetry"] },
];
const warehouseGroups: Group[] = [
  { id: "kits", title: "تحویل مواد به تولید", description: "رزرو، چاپ QR، خروج مواد و دریافت برگشت", icon: Boxes, paths: ["/warehouse/material-kits", "/warehouse/issue-plan", "/warehouse/production-returns"] },
  { id: "inbound", title: "ورود کالا و کنترل کیفیت", description: "رسید، بازرسی بچ، اندازه‌گیری و تأمین‌کننده", icon: PackagePlus, paths: ["/warehouse/receipts", "/production/finished-receipts", "/warehouse/quality", "/warehouse/measurements", "/warehouse/suppliers"] },
  { id: "outbound", title: "آماده‌سازی ارسال", description: "بررسی پوشش و بسته‌بندی محصول نهایی", icon: ShoppingCart, paths: ["/warehouse/packing-readiness", "/warehouse/packing-manifests"] },
  { id: "inventory", title: "موجودی و ردیابی", description: "مانده، رزرو، گردش، بچ و شمارش", icon: PackageSearch, paths: ["/warehouse/stock", "/warehouse/reservations", "/warehouse/movements", "/warehouse/batch-trace", "/warehouse/stock-counts"] },
  { id: "supply", title: "تأمین و خرید", description: "کسری واقعی، پیش‌بینی مواد و سفارش خرید", icon: CalendarDays, paths: ["/warehouse/production-supply/preventive", "/warehouse/production-supply", "/warehouse/purchase-requests", "/warehouse/purchase-orders"] },
];
// Titles are presentation only. The server still supplies every permitted destination.
const names: Record<string, [string, string, string?]> = {
  "/production/incoming-orders": ["سفارش‌های ورودی فروش", "بررسی سفارش و پیشنهاد زمان تولید؛ سپس آزادسازی و رزرو مواد."],
  "/production/aps/center": ["داشبورد برنامه‌ریزی SIPE", "نمای یکپارچه وضعیت برنامه، مواد و ابزارهای تصمیم‌گیری."],
  "/production/aps": ["برنامه تولید و گانت", "محاسبه زمان‌بندی، بررسی ظرفیت و ثبت نسخه مصوب.", "APS"],
  "/production/mrp": ["محاسبه نیاز مواد", "پیش‌نمایش مواد لازم؛ بدون رزرو یا خروج.", "MRP"],
  "/production/shifts/planning": ["تخصیص هوشمند منابع", "پیشنهاد دستگاه و اپراتور واجد شرایط."],
  "/production/shifts": ["جلسه شیفت و تخصیص دستگاه", "تعریف جلسه، تخصیص اپراتور و ثبت توقف."],
  "/production/stations/scan": ["اسکن QR پک (اپراتور)", "دریافت، ثبت خروجی و انتقال پک مرتبط با حساب خودتان.", "بارکد اسکن"],
  "/production/stations": ["گردش پک و اسکن QR", "تحویل اولیه، انتقال بین ایستگاه‌ها و تأیید خروجی.", "بارکد تحویل پک"],
  "/production/consumption": ["مصرف و مانده مواد", "ثبت مصرف واقعی و پرت و تأیید گزارش هر ایستگاه."],
  "/production/returns": ["برگشت مواد از تولید", "صدور QR مانده مواد و تحویل به انبار."],
  "/production/finished-receipts": ["تحویل محصول نهایی", "درخواست و دریافت محصول و بررسی قرنطینه."],
  "/production/inspections": ["بازرسی مستقل کیفیت", "طرح بازرسی و تصمیم درباره خروجی ایستگاه."],
  "/production/quality": ["علت ضایعات و کیفیت", "بررسی و تأیید علت مغایرت‌های ثبت‌شده."],
  "/production/overview": ["داشبورد عملکرد تولید", "مشاهده خروجی مستند دستگاه‌ها و ضایعات."],
  "/production/material-variance": ["مغایرت BOM و مصرف", "مقایسه مواد مرجع، مصرف، پرت و مانده."],
  "/production/daily-targets": ["هدف روزانه اپراتور", "تعریف هدف نسخه‌دار برای تخصیص و شیفت مصوب."],
  "/production/daily-performance": ["تحقق هدف روزانه", "ارزیابی مستند هدف و زمان مؤثر."],
  "/production/operator-performance": ["راندمان اپراتورها", "مقایسه توصیفی و هم‌مبنا، بدون تصمیم انضباطی."],
  "/items": ["کالاها و فرمول ساخت (BOM)", "تعریف محصول و مواد موردنیاز آن."],
  "/production/routings": ["مسیر ساخت و ایستگاه‌ها", "ترتیب عملیات، واحدها و تأیید مستقل مسیر.", "Routing فرآیند فرایند"],
  "/production/machines": ["شناسنامه دستگاه‌ها", "تعریف دستگاه، مرکز کاری و وضعیت ثبتی."],
  "/production/standards": ["ظرفیت ساعتی دستگاه", "ثبت حداقل، نرخ استاندارد و حداکثر و تأیید مستقل."],
  "/production/maintenance": ["تعمیرات و نگهداری", "ثبت خرابی، سرویس و آزادسازی پس از تعمیر."],
  "/production/device-telemetry": ["پایش داده دستگاه‌ها", "آخرین گزارش رابط صنعتی؛ نه وضعیت قطعی اجرا."],
  "/warehouse/material-kits": ["پک‌های QRدار تولید", "آماده‌سازی، رزرو، چاپ QR، تکمیل مواد و ثبت خروج.", "حواله کیت بارکد"],
  "/warehouse/issue-plan": ["پیش‌نمایش مواد پک", "محاسبه نیاز هر پک ۱۰۰تایی؛ بدون صدور QR یا خروج."],
  "/warehouse/production-returns": ["دریافت برگشت تولید", "اسکن QR، شمارش و رسید مستقل مواد برگشتی."],
  "/warehouse/receipts": ["رسید ورود کالا", "ثبت و تأیید رسید به قرنطینه."],
  "/warehouse/quality": ["کنترل کیفیت ورودی", "بررسی بچ و آزادسازی یا مسدود کردن مواد."],
  "/warehouse/measurements": ["اندازه‌گیری رول و وزن", "ثبت و تأیید مستقل مقدار قابل اتکا."],
  "/warehouse/suppliers": ["تأمین‌کنندگان", "مدیریت مشخصات تأمین‌کننده رسید."],
  "/warehouse/packing-readiness": ["بررسی آمادگی بسته‌بندی", "بررسی محصول تأییدشده و رزرو همان سفارش."],
  "/warehouse/packing-manifests": ["بسته‌بندی سفارش", "چاپ QR بسته، رزرو و تأیید شمارش؛ بدون خروج کالا."],
  "/warehouse/stock": ["موجودی قابل استفاده", "تفکیک مانده دفتری، قابل‌اتکا و قرنطینه."],
  "/warehouse/reservations": ["رزروهای فعال", "مقدار و منشأ تعهدات فروش و تولید."],
  "/warehouse/movements": ["گردش‌های انبار", "مشاهده رسید، حواله، انتقال و مصرف."],
  "/warehouse/batch-trace": ["ردیابی بچ", "تطبیق گردش و مانده هر بچ در محل."],
  "/warehouse/stock-counts": ["انبارگردانی", "شمارش فیزیکی و بررسی مستقل مغایرت."],
  "/warehouse/production-supply/preventive": ["تأمین پیشگیرانه مواد", "پیش‌بینی کسری و زمان اقدام؛ بدون ثبت خرید."],
  "/warehouse/production-supply": ["کارتابل کسری تولید", "کسری واقعی رزرو و پیگیری تأمین."],
  "/warehouse/purchase-requests": ["درخواست خرید", "ثبت و بررسی درخواست مستقل یا مرتبط با تولید."],
  "/warehouse/purchase-orders": ["سفارش خرید", "پیگیری سفارش و رسیدهای مرحله‌ای."],
};
function normalize(value: string) {
  return value.toLocaleLowerCase("fa").replace(/ي|ى/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200d]/g, " ").replace(/\s+/g, " ").trim();
}
const surface = "min-w-0 rounded-2xl border border-slate-200 bg-white group-data-[theme=dark]/theme:border-[#2b3b51] group-data-[theme=dark]/theme:bg-[#141f31]";
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";
export default function ProductionWorkspace({ cards, mode = "production" }: { cards: Entry[]; mode?: "production" | "warehouse" }) {
  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState("all");
  const warehouse = mode === "warehouse";
  const groups = warehouse ? warehouseGroups : productionGroups;
  const available = cards.filter((c): c is AvailableEntry => Boolean(c.href));
  const byPath = new Map(available.map(c => [c.href, c] as const));
  const grouped = groups.map(g => ({ ...g, entries: g.paths.flatMap(path => { const c = byPath.get(path); return c ? [c] : []; }) }));
  const known = new Set(groups.flatMap(g => g.paths));
  const other = [...byPath.values()].filter(c => c.href && !known.has(c.href));
  const sections = [...grouped, { id: "other", title: "سایر مسیرهای مجاز", description: "امکانات دیگر این بخش", icon: ClipboardList, paths: [], entries: other }].filter(g => g.entries.length > 0);
  const search = normalize(query ?? "");
  const visible = sections.filter(g => search || !groupId || groupId === "all" || g.id === groupId).map(g => ({ ...g, entries: g.entries.filter(c => !search || normalize([g.title, c.title, c.description, c.href, ...(names[c.href ?? ""] ?? [])].join(" ")).includes(search)) })).filter(g => g.entries.length > 0);
  const Icon = warehouse ? Warehouse : Factory;
  return <main dir="rtl" className="mx-auto grid w-full min-w-0 max-w-[1500px] gap-5 pb-10 text-slate-900 group-data-[theme=dark]/theme:text-slate-100">
    <header className={`${surface} flex flex-wrap items-center justify-between gap-4 p-5 sm:p-7`}>
      <div className="min-w-0 flex-1"><p className="mb-2 text-xs font-semibold text-slate-500 group-data-[theme=dark]/theme:text-slate-400">Sahand ERP / عملیات سازمان</p><h1 className="text-2xl font-black sm:text-3xl">{warehouse ? "مرکز کار انبار" : "مرکز کار تولید"}</h1><p className="mt-2 text-sm leading-7 text-slate-600 group-data-[theme=dark]/theme:text-slate-300">{warehouse ? "کار موردنظر را انتخاب کنید: از رسید کالا تا تحویل مواد و آماده‌سازی ارسال." : "کار موردنظر را انتخاب کنید: از سفارش فروش و برنامه‌ریزی تا اجرای پک و کیفیت."}</p></div>
      <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-blue-500/10 text-blue-700 group-data-[theme=dark]/theme:text-blue-300"><Icon size={28} aria-hidden="true"/></span>
    </header>
    <section className={`${surface} grid gap-3 p-3 sm:p-4`} aria-label="انتخاب کار و جست‌وجو">
      <div className="relative"><Search size={19} aria-hidden="true" className="pointer-events-none absolute right-3 top-3.5 text-slate-500"/><input value={query ?? ""} onChange={e => setQuery(e.target.value)} aria-label="جست‌وجوی بخش‌ها" placeholder={warehouse ? "مثلاً QR، رسید یا موجودی" : "مثلاً QR، شیفت یا ظرفیت"} className={`min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-12 pr-10 text-sm group-data-[theme=dark]/theme:border-[#2b3b51] group-data-[theme=dark]/theme:bg-[#1b2a40] ${focus}`}/>{query && <button type="button" aria-label="پاک کردن جست‌وجو" onClick={() => setQuery("")} className={`absolute left-2 top-1.5 grid size-9 place-items-center rounded-lg ${focus}`}><X size={17}/></button>}</div>
      <div className="flex flex-wrap gap-2" aria-label="دسته‌بندی کارها">{[{id:"all", title:"همه بخش‌ها"}, ...sections].map(g => <button key={g.id} type="button" aria-pressed={!search && groupId === g.id} onClick={() => {setGroupId(g.id); setQuery("");}} className={`min-h-10 rounded-xl border px-3 text-xs font-semibold sm:text-sm ${focus} ${!search && groupId === g.id ? "border-blue-600 bg-blue-700 text-white" : "border-slate-200 hover:border-blue-400 group-data-[theme=dark]/theme:border-[#2b3b51]"}`}>{g.title}</button>)}</div>
      <p className="text-xs text-slate-500 group-data-[theme=dark]/theme:text-slate-400" role="status">{visible.reduce((n,g) => n + g.entries.length, 0).toLocaleString("fa-IR")} مسیر قابل مشاهده{search ? " در نتیجه جست‌وجو" : ""}؛ این عدد تعداد کارهای باز نیست.</p>
    </section>
    {visible.length === 0 && <p className={`${surface} p-6 text-sm`} role="status">{byPath.size ? "مسیر منطبق با جست‌وجو پیدا نشد." : "مسیر قابل دسترسی در این بخش وجود ندارد."}</p>}
    {visible.map(g => <section key={g.id} className="grid min-w-0 gap-3"><div className="flex items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-500/10 text-blue-700 group-data-[theme=dark]/theme:text-blue-300"><g.icon size={20} aria-hidden="true"/></span><div className="min-w-0"><h2 className="font-bold">{g.title}</h2><p className="mt-1 text-xs leading-5 text-slate-500 group-data-[theme=dark]/theme:text-slate-400">{g.description}</p></div></div><div className="grid min-w-0 gap-2 md:grid-cols-2 2xl:grid-cols-3">{g.entries.map(c => {const presentation = names[c.href ?? ""];return <Link key={c.href} href={c.href} className={`${surface} ${focus} flex min-h-24 min-w-0 items-center justify-between gap-3 p-4 hover:border-blue-400`}><div className="min-w-0 [overflow-wrap:anywhere]"><h3 className="text-sm font-bold leading-6">{presentation?.[0] ?? c.title}</h3><p className="mt-1 text-xs leading-6 text-slate-600 group-data-[theme=dark]/theme:text-slate-300">{presentation?.[1] ?? c.description}</p></div><ArrowLeft size={17} className="shrink-0 text-blue-600 group-data-[theme=dark]/theme:text-blue-300" aria-hidden="true"/></Link>;})}</div></section>)}
  </main>;
}
