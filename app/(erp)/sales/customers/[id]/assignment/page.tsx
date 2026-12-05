import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { Users, History } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { readCustomerAssignment } from "@/modules/sales/customer-assignment-service";
import { orderButton, orderMuted, orderPanel, orderTheme } from "@/components/orders/order-ui";
import AssignmentForm from "./assignment-form";
const date = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });
type Props = { params: Promise<{ id: string }> };
function object(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function name(value: unknown) { const record = object(value); return typeof record.name === "string" ? record.name : "بدون مسئول"; }
function snapshot(value: unknown) { const record = object(value); return { owner: name(record.owner), shares: Array.isArray(record.shares) ? record.shares.map(name).join("، ") || "—" : "—" }; }
async function Content({ params }: Props) {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  const { id } = await params;
  let data;
  try { data = await readCustomerAssignment(user.id, id); } catch (error) { if (error instanceof CustomerDirectoryError) { if (error.statusCode === 403) redirect("/forbidden"); if (error.statusCode === 404 || error.statusCode === 400) notFound(); } throw error; }
  const owner = data.candidates.find(u => u.id === data.ownerUserId);
  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}><div className="flex min-w-0 items-center gap-3"><span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Users size={27}/></span><div className="min-w-0"><p className={orderMuted}>Sahand CRM / تخصیص مشتری</p><h1 className="text-2xl font-black [overflow-wrap:anywhere]">{data.customer.name}</h1><p className={orderMuted}>کد مشتری: <bdi>{data.customer.code}</bdi></p></div></div><Link className={orderButton} href={`/sales/customers/${encodeURIComponent(id)}`}>پرونده مشتری</Link></header>
    <section className="grid gap-3 sm:grid-cols-2"><article className={orderPanel}><p className={orderMuted}>مسئول فعلی</p><p className="mt-2 text-lg font-black [overflow-wrap:anywhere]">{owner?.fullName ?? "بدون مسئول"}</p></article><article className={orderPanel}><p className={orderMuted}>کارشناسان اشتراکی ثبت‌شده</p><p className="mt-2 text-lg font-black">{new Intl.NumberFormat("fa-IR").format(data.shareIds.length)}</p></article></section>
    <p className={`${orderPanel} text-sm leading-7`}>مدیریت تخصیص فقط با مجوز مستقل و دسترسی سراسری انجام می‌شود. مشاهده پرونده‌های عادی برای کارشناسان بر اساس محدوده ALL، OWN یا ASSIGNED کنترل خواهد شد؛ تخصیص به‌تنهایی مجوز جدیدی ایجاد نمی‌کند.</p>
    <AssignmentForm key={`${id}:${data.revision}`} id={id} revision={data.revision} ownerUserId={data.ownerUserId} shareIds={data.shareIds} candidates={data.candidates}/>
    <section className={`${orderPanel} grid gap-3`}><h2 className="flex items-center gap-2 font-bold"><History size={19}/> سوابق تغییر مسئولیت</h2><p className={orderMuted}>۲۰ رویداد اخیر؛ تمامی تغییرات در AuditLog باقی می‌مانند.</p>{data.history.length === 0 ? <p className={orderMuted}>هنوز تغییر مسئولیتی ثبت نشده است.</p> : <ol className="grid gap-3">{data.history.map(event => { const details = object(event.details); const previous = snapshot(details.previous); const next = snapshot(details.next); return <li key={event.id} className="grid gap-2 rounded-xl border border-[var(--ord-border)] p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{event.actor?.fullName ?? "کاربر ثبت‌نشده"}</strong><time className={orderMuted} dateTime={event.createdAt.toISOString()}>{date.format(event.createdAt)}</time></div><div className="grid gap-2 sm:grid-cols-2"><div className="rounded-lg bg-[var(--ord-subtle)] p-2"><p className={orderMuted}>قبل</p><p className="[overflow-wrap:anywhere]">مسئول: {previous.owner}</p><p className="[overflow-wrap:anywhere]">اشتراک: {previous.shares}</p></div><div className="rounded-lg bg-[var(--ord-subtle)] p-2"><p className={orderMuted}>بعد</p><p className="[overflow-wrap:anywhere]">مسئول: {next.owner}</p><p className="[overflow-wrap:anywhere]">اشتراک: {next.shares}</p></div></div><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">دلیل: {typeof details.reason === "string" ? details.reason : "—"}</p></li>; })}</ol>}</section>
  </main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p>در حال دریافت تخصیص مشتری…</p>}><Content {...props}/></Suspense>; }
