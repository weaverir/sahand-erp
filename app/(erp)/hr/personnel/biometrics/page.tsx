import Link from "next/link";
import { ScanFace, Search, UserRound, CheckCircle2 } from "lucide-react";
import { redirect } from "next/navigation";
import { prisma } from "@/libs/prisma";
import { requirePagePermission } from "@/modules/permissions/page-access";
import FaceEnrollmentPanel from "@/components/attendance/face-enrollment-panel";
import { checkPermission } from "@/modules/permissions/access-control";

export default async function BiometricsPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; employee?: string }> }) {
  const actor = await requirePagePermission("hr.personnel.view");
  const grants = await Promise.all(["hr.personnel.view", "hr.personnel.update"].map(permission => checkPermission({ userId: actor.id, permission })));
  if (!grants.every(g => g.allowed && g.scopes.includes("ALL"))) redirect("/forbidden");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0,100) : "";
  const n = Number(params.page ?? 1);
  const page = Number.isSafeInteger(n) && n > 0 && n <= 100000 ? n : 1;
  const where = q ? { OR: [{ personnelCode: { contains: q, mode: "insensitive" as const } }, { user: { fullName: { contains: q, mode: "insensitive" as const } } }] } : {};
  const [people, total] = await Promise.all([
    prisma.employeeProfile.findMany({ where, orderBy: [{ user: { fullName: "asc" } }, { id: "asc" }], skip: (page - 1) * 30, take: 30, select: { id: true, userId: true, personnelCode: true, employmentStatus: true, user: { select: { fullName: true, isActive: true, faceIdentityProfile: { select: { isActive: true, consentAcceptedAt: true } } } } } }),
    prisma.employeeProfile.count({ where }),
  ]);
  const selected = typeof params.employee === "string" ? people.find(p => p.id === params.employee) : undefined;
  const url = (p: number) => `/hr/personnel/biometrics?q=${encodeURIComponent(q)}&page=${p}`;
  return <main dir="rtl" className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
    <header className="rounded-2xl border border-slate-200/80 bg-white shadow-sm [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#151c38] p-5"><div className="flex items-center gap-3"><div className="rounded-xl bg-blue-500/10 p-3 text-blue-500"><ScanFace size={26}/></div><div><p className="text-xs text-blue-500">منابع انسانی / پرونده پرسنل</p><h1 className="text-xl font-bold sm:text-2xl">مدیریت بیومتریک پرسنل</h1></div></div><p className="mt-2 text-sm opacity-80">وضعیت مرجع چهره را ببینید و برای ثبت، جایگزینی یا حذف، کارمند را انتخاب کنید و از همین صفحه مرجع پرونده را مدیریت کنید. تصاویر و اطلاعات رمزنگاری‌شده در این فهرست خوانده نمی‌شوند.</p></header>
    <form action="/hr/personnel/biometrics" method="get" className="flex flex-wrap gap-2"><input name="q" defaultValue={q} maxLength={100} placeholder="نام یا کد پرسنلی" className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/10 [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#0c1430] [[data-theme=dark]_&]:text-white"/><button className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-white"><Search size={18}/>جستجو</button></form>
    {selected && <div id="biometrics" className="scroll-mt-24 space-y-3"><div className="flex items-center justify-between"><h2 className="font-bold">ثبت یا ویرایش مرجع: {selected.user.fullName}</h2><Link className="underline" href={url(page)}>بستن</Link></div><FaceEnrollmentPanel key={selected.userId} userId={selected.userId} fullName={selected.user.fullName}/><Link className="text-sm underline" href={`/hr/personnel/${encodeURIComponent(selected.id)}#biometrics`}>مشاهده پرونده کامل</Link></div>}
    <p className="text-sm">{total.toLocaleString("fa-IR")} پرونده</p>
    <section className="grid gap-3 sm:grid-cols-2">{people.map(person => { const f = person.user.faceIdentityProfile; const eligible = person.user.isActive && ["ACTIVE", "ON_LEAVE"].includes(person.employmentStatus); return <article key={person.id} className="space-y-2 rounded-2xl border border-slate-200/80 bg-white shadow-sm [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#151c38] p-4"><div className="flex items-center gap-3"><div className="rounded-xl bg-blue-500/10 p-3 text-blue-500"><UserRound size={22}/></div><h2 className="font-bold">{person.user.fullName}</h2></div><p className="text-sm opacity-80">کد: {person.personnelCode ?? "—"} | {eligible ? "حساب و پرونده مجاز" : "غیرمجاز برای ثبت جدید"}</p><p className={`flex items-center gap-2 text-sm ${f?.isActive && f.consentAcceptedAt?"text-emerald-500":"text-amber-500"}`} >{f?.isActive && f.consentAcceptedAt && <CheckCircle2 size={16}/>} {f?.isActive && f.consentAcceptedAt ? "مرجع ثبت شده" : f ? "مرجع غیرفعال یا رضایت ناقص" : "مرجع ثبت نشده"}</p><Link className="inline-flex items-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white" href={`${url(page)}&employee=${encodeURIComponent(person.id)}#biometrics`}>ثبت / مدیریت بیومتریک</Link></article>; })}</section>
    {!people.length && <p>پرونده‌ای در این صفحه یافت نشد.</p>}
    <nav className="flex gap-3 text-sm">{page > 1 && <Link href={url(page-1)}>صفحه قبل</Link>}{page * 30 < total && <Link href={url(page+1)}>صفحه بعد</Link>}</nav>
  </main>;
}
