"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import type { readMrpPurchases } from "@/modules/warehouse/mrp-purchase-service";

type Progress = Awaited<ReturnType<typeof readMrpPurchases>>;
type Line = { itemId: string; sku: string; name: string; baseUnit: string; uncovered: string };
export default function MrpPurchasePanel({ lines, hideManualLink = false }: { lines: Line[]; hideManualLink?: boolean }) {
  const [id, setId] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const line = lines.find(row => row.itemId === id);
  async function load() {
    if (!line || pending.current) return;
    pending.current = true; setBusy(true); setError(""); setProgress(null);
    try {
      const res = await fetch(`/api/warehouse/mrp-purchases?itemId=${encodeURIComponent(line.itemId)}`, { credentials: "same-origin", cache: "no-store" });
      const data = await res.json() as { success: boolean; data?: Progress; message?: string; error?: string };
      if (!res.ok || !data.success || !data.data) throw new Error(data.message || data.error || "بررسی خریدها ناموفق بود.");
      if (data.data.itemId !== line.itemId || data.data.sku !== line.sku || data.data.unit !== line.baseUnit) throw new Error("مشخصات کالا تغییر کرده است؛ MRP را دوباره محاسبه کنید.");
      setProgress(data.data);
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در بررسی خریدها."); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section className="mt-6 space-y-3 rounded-xl border border-[var(--prd-border)] p-4 min-w-0">
    <h3 className="font-bold">بررسی خریدهای جاری برای کمبود مواد</h3>
    <p className="text-sm opacity-80">خریدها در یک خواندن جداگانه و بدون رزرو بررسی می‌شوند. این اطلاعات به کل شرکت مربوط است و به این نیاز تولید تخصیص نیافته است؛ از کمبود MRP کم نمی‌شود.</p>
    <div className="flex flex-wrap items-end gap-3 min-w-0"><label className="flex-1 min-w-0 max-w-full">ماده دارای کمبود<select className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 mt-1 block" value={id} disabled={busy} onChange={e => { setId(e.target.value); setProgress(null); setError(""); }}><option value="">انتخاب کالا</option>{lines.map(r => <option key={r.itemId} value={r.itemId}>{r.sku} ـ {r.name}</option>)}</select></label><button type="button" disabled={!line || busy} onClick={() => void load()} className="rounded-xl border border-[var(--prd-border)] px-4 py-2 disabled:opacity-50 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)]">{busy ? "در حال بررسی..." : "بررسی / تازه‌سازی"}</button></div>
    {error && <p role="alert" className="text-sm text-red-600 group-data-[theme=dark]/theme:text-red-300">{error}</p>}
    {line && progress && <><p className="text-sm">کمبود پیش‌نمایش: {line.uncovered} {line.baseUnit} | زمان بررسی خرید: {new Date(progress.asOf).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })}</p>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">{[["درخواست در انتظار تأیید", progress.pendingRequest], ["درخواست تأییدشده بدون سفارش", progress.approvedRequest], ["سفارش در انتظار تأیید", progress.pendingOrder], ["مانده دریافت‌نشده سفارش تأییدشده", progress.approvedRemaining], ["از مانده بالا: رسید پیش‌نویس", progress.draftReceipt]].map(([label, value]) => <div key={label} className="rounded-lg border border-[var(--prd-border)] p-3 min-w-0"><dt className="text-sm opacity-80">{label}</dt><dd className="font-bold" dir="ltr">{value}</dd></div>)}</dl>
      <p className="text-sm">مقدار قطعی رسید از مانده سفارش کم شده است، نه از کمبود MRP. رسید پیش‌نویس بخشی از مانده دریافت‌نشده است و نباید دوباره جمع شود. هیچ‌یک از این مقادیر تضمین تأمین نیست.</p>
      {progress.canCreate && !hideManualLink && <Link className="inline-block rounded-xl bg-blue-700 px-4 py-2 text-white min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)]" href={`/warehouse/purchase-requests?mrpSku=${encodeURIComponent(progress.sku)}`}>بررسی و ثبت دستی درخواست خرید</Link>}
    </>}
  </section>;
}
