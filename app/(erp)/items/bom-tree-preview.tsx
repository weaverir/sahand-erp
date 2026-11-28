"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Calculator, Layers3, PackageCheck, ShoppingBasket } from "lucide-react";
import {
  explodeBomPreview,
  type PreviewBom,
  type PreviewItem,
  type PreviewUnit,
} from "@/modules/mrp/bom-explosion-preview";

const units: Record<PreviewUnit, string> = {
  PIECE: "عدد", METER: "متر", KILOGRAM: "کیلوگرم", GRAM: "گرم",
  LITER: "لیتر", BOX: "جعبه", ROLL: "رول", SET: "ست",
};

function fa(value: string) {
  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 4 }).format(Number(value));
}

/** No writes or additional API calls. Uses the already-authorised Items/BOM data. */
export default function BomTreePreview({
  selectedBom,
  boms,
  items,
}: {
  selectedBom: PreviewBom;
  boms: PreviewBom[];
  items: PreviewItem[];
}) {
  const [quantity, setQuantity] = useState("100");
  const computed = useMemo(() => {
    try {
      return { result: explodeBomPreview({ selectedBom, boms, items, quantity }), error: "" };
    } catch (error) {
      return { result: null, error: error instanceof Error ? error.message : "محاسبه ساختار ممکن نیست." };
    }
  }, [selectedBom, boms, items, quantity]);
  const result = computed.result;

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-indigo-200/80 bg-indigo-50/30 [[data-theme=dark]_&]:border-indigo-900/60 [[data-theme=dark]_&]:bg-indigo-950/20" aria-label="پیش‌نمایش درخت مواد BOM">
      <div className="flex flex-col justify-between gap-3 border-b border-indigo-200/70 p-4 sm:flex-row sm:items-center [[data-theme=dark]_&]:border-indigo-900/60">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold">
            <Layers3 size={18} className="text-indigo-600" /> ساختار چندسطحی مواد و نیاز ناخالص
          </div>
          <p className="mt-1 text-xs leading-6 text-[var(--muted-foreground)]">
            پیش‌نمایش برای تعداد دلخواه، با محاسبه درصد پرت و زیرمجموعه نیمه‌ساخته‌ها
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium">
          <span className="shrink-0">مقدار تولید</span>
          <input
            aria-label="مقدار تولید برای محاسبه ساختار BOM"
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={quantity}
            onChange={event => setQuantity(event.target.value)}
            className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left text-sm outline-none focus:border-indigo-500 [[data-theme=dark]_&]:border-slate-700 [[data-theme=dark]_&]:bg-slate-900"
            placeholder="100"
          />
          <span className="shrink-0">{units[selectedBom.outputUnit]}</span>
        </label>
      </div>

      <div className="p-4">
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs leading-6 text-sky-900 [[data-theme=dark]_&]:border-sky-900 [[data-theme=dark]_&]:bg-sky-950/30 [[data-theme=dark]_&]:text-sky-200">
          <Calculator size={17} className="mt-1 shrink-0" />
          <span>این محاسبه فقط <strong>نیاز ناخالص مواد</strong> را نشان می‌دهد؛ موجودی انبار، قطعات نیمه‌ساخته آماده، رزروها و سفارش‌های خرید کسر نشده‌اند. برای بررسی کمبود واقعی از صفحه MRP استفاده کن.</span>
        </div>

        {computed.error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{computed.error}</div>
        )}
        {result && (
          <>
            {result.issues.length > 0 && (
              <div role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-900">
                <div className="mb-1 flex items-center gap-2 font-bold"><AlertTriangle size={16} /> ساختار نیازمند بررسی است؛ از ارقام زیر برای خرید یا تعهد تولید استفاده نکنید.</div>
                <ul className="list-inside list-disc">{result.issues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul>
              </div>
            )}
            {result.complete && selectedBom.status === "ACTIVE" && (
              <div className="mb-4 flex items-center gap-2 text-xs font-medium text-emerald-700 [[data-theme=dark]_&]:text-emerald-400">
                <PackageCheck size={16} /> درخت مواد بدون خطای ساختاری محاسبه شد؛ اعتبار زمانی نسخه، موجودی و کمبود باید در MRP بررسی شود.
              </div>
            )}
            <div className="grid gap-4 xl:grid-cols-2">
              <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white/85 [[data-theme=dark]_&]:bg-slate-900/80">
                <h4 className="border-b border-[var(--border)] p-3 text-sm font-bold">درخت ساخت و مواد</h4>
                <div className="max-h-[390px] space-y-1 overflow-auto p-2">
                  {result.rows.map(row => (
                    <div key={row.key} className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-xs hover:bg-indigo-50 [[data-theme=dark]_&]:hover:bg-slate-800">
                      <div className="min-w-0" style={{ paddingRight: `${Math.min(row.depth, 12) * 15}px` }}>
                        <div className="truncate font-semibold" title={row.name}>{row.depth > 0 ? "↳ " : ""}{row.name}</div>
                        <div className="truncate text-[10px] text-[var(--muted-foreground)]">{row.sku} · {row.type === "MAKE" ? `تولیدی، نسخه ${row.version}` : row.type === "BUY" ? "ماده/قطعه" : "نیازمند بررسی"}</div>
                      </div>
                      <span dir="ltr" className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] [[data-theme=dark]_&]:bg-slate-800">{fa(row.required)} {units[row.unit]}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white/85 [[data-theme=dark]_&]:bg-slate-900/80">
                <h4 className="flex items-center gap-2 border-b border-[var(--border)] p-3 text-sm font-bold"><ShoppingBasket size={17} /> جمع مواد اولیه و قطعات</h4>
                <div className="max-h-[390px] overflow-y-auto p-2">
                  {result.rawRequirements.length === 0 ? (
                    <p className="p-3 text-xs text-[var(--muted-foreground)]">ردیف مواد قابل محاسبه وجود ندارد.</p>
                  ) : result.rawRequirements.map(line => (
                    <div key={line.itemId} className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-2 py-3 last:border-0">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold">{line.name}</div>
                        <div className="text-[10px] text-[var(--muted-foreground)]">{line.sku}</div>
                      </div>
                      <span dir="ltr" className="shrink-0 text-xs font-bold text-indigo-600">{fa(line.required)} {units[line.unit]}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <a href="/production/mrp" className="mt-4 inline-flex items-center gap-2 rounded-xl border border-indigo-300 px-4 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 [[data-theme=dark]_&]:text-indigo-300">
              <Calculator size={15} /> بررسی موجودی و کمبود واقعی در MRP
            </a>
          </>
        )}
      </div>
    </section>
  );
}
