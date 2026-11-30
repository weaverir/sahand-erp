"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays, RefreshCw } from "lucide-react";

type Shift = { id: string; title: string; startsAt: string; endsAt: string; mandatory: boolean; cancelledAt?: string };
type Data = { shifts: Shift[]; limited: boolean };
const day = new Intl.DateTimeFormat("fa-IR", { dateStyle: "full", timeZone: "Asia/Tehran" });
const clock = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" });
const number = new Intl.NumberFormat("fa-IR");
const panel = "rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4";

export default function PersonalExceptionalShiftsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/attendance/me/exceptional-shifts", { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "دریافت برنامه ممکن نشد.");
        if (!Array.isArray(result.shifts) || typeof result.limited !== "boolean") throw new Error("پاسخ نامعتبر است.");
        if (!controller.signal.aborted) setData(result);
      } catch (e) {
        if (!controller.signal.aborted) { setData(null); setError(e instanceof Error ? e.message : "خطا در دریافت برنامه"); }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision]);
  return <main dir="rtl" className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
    <header className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
      <div><Link href="/attendance/my" className="text-sm text-[var(--accent)]">بازگشت به ترددهای من</Link>
        <h1 className="mt-2 flex items-center gap-2 text-xl font-bold"><CalendarDays size={22}/>شیفت‌های استثنایی من</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">شیفت‌های مصوب آینده و در حال اجرا و لغوهای مربوط به آن‌ها؛ برنامه عادی در این فهرست نیست.</p>
      </div>
      <button type="button" disabled={loading} onClick={() => { setData(null); setError(""); setLoading(true); setRevision(v => v + 1); }} className="flex items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-50"><RefreshCw size={16} className={loading ? "animate-spin" : ""}/>به‌روزرسانی</button>
    </header>
    {loading && <p role="status" className={panel}>در حال دریافت برنامه...</p>}
    {error && <p role="alert" className={panel}>{error}</p>}
    {data && <section className="space-y-3">
      {data.limited && <p role="status" className={panel}>فهرست محدود است یا بعضی برنامه‌ها نیاز به بررسی دارند؛ با منابع انسانی هماهنگ کنید.</p>}
      {!data.shifts.length && !data.limited && <p className={panel}>شیفت استثنایی مصوب جاری ندارید.</p>}
      {data.shifts.map(row => <article key={row.id} className={panel}>
        <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="font-bold">{row.title}</h2><span className={`rounded-full px-3 py-1 text-xs font-semibold ${row.cancelledAt ? "bg-rose-500/15 text-rose-600" : row.mandatory ? "bg-amber-500/15 text-amber-600" : "bg-sky-500/15 text-sky-600"}`}>{row.cancelledAt ? "لغو شده" : row.mandatory ? "حضور الزامی" : "حضور اختیاری"}</span></div>
        <p className="mt-2 text-sm">{day.format(new Date(row.startsAt))}</p>
        <p className="mt-2 text-lg font-semibold" dir="rtl">{clock.format(new Date(row.startsAt))} تا {clock.format(new Date(row.endsAt))}</p>
        <p className="mt-2 text-sm text-[var(--muted)]">مدت برنامه: {number.format((Date.parse(row.endsAt) - Date.parse(row.startsAt)) / 60000)} دقیقه · {row.cancelledAt ? "برنامه قبلی" : "مصوب منابع انسانی"}</p>
        <p className="mt-2 text-xs text-[var(--muted)]">{row.cancelledAt ? "این برنامه دیگر موظفی ایجاد نمی‌کند؛ در صورت اصلاح، برنامه جدید را بررسی کنید." : row.mandatory ? "موظفی مطابق برنامه مصوب و قواعد موتور کارکرد بررسی می‌شود." : "عدم حضور در شیفت اختیاری کسری ایجاد نمی‌کند."}</p>
      </article>)}
    </section>}
    <p className="text-xs text-[var(--muted)]">این صفحه برنامه مصوب را نمایش می‌دهد، نه گزارش قطعی کارکرد یا حقوق. در صورت مغایرت با تقویم یا شیفت، با منابع انسانی هماهنگ کنید.</p>
  </main>;
}
