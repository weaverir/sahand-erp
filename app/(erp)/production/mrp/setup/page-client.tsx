"use client";

import { productionTheme } from "@/components/production/production-ui";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, ClipboardList, Loader2, Plus, RefreshCw } from "lucide-react";

type ItemUnit = "PIECE" | "METER" | "KILOGRAM" | "GRAM" | "LITER" | "BOX" | "ROLL" | "SET";
type ItemType = "RAW_MATERIAL" | "COMPONENT" | "FINISHED_GOOD" | "SEMI_FINISHED" | "PACKAGING" | "CONSUMABLE";
type CatalogItem = { id: string; sku: string; name: string; itemType: ItemType; baseUnit: ItemUnit; isActive: boolean };
type BomRow = {
  id: string; status: "DRAFT" | "APPROVED" | "OBSOLETE"; versionNumber: number;
  product: { id: string; sku: string; name: string };
  lines: Array<{ componentItemId: string; quantity: string; wastePercentage: string; component: { name: string; sku: string; baseUnit: ItemUnit } }>;
};
type BomList = { boms: BomRow[]; pagination: { total: number; totalPages: number } };
type Api<T> = { success: boolean; data?: T; error?: string; message?: string };

type FormLine = { componentItemId: string; quantity: string; wastePercentage: string };
const itemTypes: Array<{ value: ItemType; label: string }> = [
  { value: "RAW_MATERIAL", label: "ماده اولیه" },
  { value: "COMPONENT", label: "قطعه" },
  { value: "SEMI_FINISHED", label: "نیمه‌ساخته" },
  { value: "FINISHED_GOOD", label: "محصول نهایی" },
  { value: "PACKAGING", label: "بسته‌بندی" },
  { value: "CONSUMABLE", label: "مصرفی" },
];
const units: Array<{ value: ItemUnit; label: string }> = [
  { value: "PIECE", label: "عدد" }, { value: "METER", label: "متر" },
  { value: "KILOGRAM", label: "کیلوگرم" }, { value: "GRAM", label: "گرم" },
  { value: "LITER", label: "لیتر" }, { value: "BOX", label: "جعبه" },
  { value: "ROLL", label: "رول" }, { value: "SET", label: "ست" },
];
const unitLabel = Object.fromEntries(units.map((unit) => [unit.value, unit.label])) as Record<ItemUnit, string>;
const card = "p-4 sm:p-6 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm";
const inputClass = "w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
  let envelope: Api<T>;
  try { envelope = (await response.json()) as Api<T>; }
  catch { throw new Error(`پاسخ سرور قابل خواندن نیست (HTTP ${response.status}).`); }
  if (!response.ok || !envelope.success || envelope.data === undefined) {
    throw new Error(envelope.error ?? envelope.message ?? `خطای HTTP ${response.status}`);
  }
  return envelope.data;
}

async function getCatalog(signal?: AbortSignal) {
  const all: CatalogItem[] = [];
  // Bounded reading: never silently claim a partial catalog is complete.
  for (let page = 1; page <= 10; page++) {
    const data = await requestJson<{
      items: CatalogItem[];
      pagination: { page: number; totalPages: number; total: number };
    }>(`/api/items?limit=100&page=${page}`, { signal });
    if (!Array.isArray(data.items)) throw new Error("فهرست کالاهای دریافتی معتبر نیست.");
    all.push(...data.items);
    if (page >= data.pagination.totalPages) return all;
    if (page === 10) throw new Error("بیش از ۱۰۰۰ کالای فعال وجود دارد؛ این نسخه به جست‌وجوی سمت سرور نیاز دارد.");
  }
  return all;
}

async function getBoms(signal?: AbortSignal) {
  const result = await requestJson<BomList>("/api/production/mrp/boms?limit=100&page=1", { signal });
  if (!Array.isArray(result.boms)) throw new Error("فهرست BOMها معتبر نیست.");
  return result;
}

export default function MrpSetupClient({ canCreateItem, canCreateBom, canApproveBom }: {
  canCreateItem: boolean;
  canCreateBom: boolean;
  canApproveBom: boolean;
}) {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [bomList, setBomList] = useState<BomList | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [itemForm, setItemForm] = useState({ sku: "", name: "", itemType: "RAW_MATERIAL" as ItemType, baseUnit: "PIECE" as ItemUnit });
  const [productItemId, setProductItemId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<FormLine[]>([{ componentItemId: "", quantity: "1", wastePercentage: "0" }]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void Promise.all([getCatalog(controller.signal), getBoms(controller.signal)])
      .then(([catalog, boms]) => {
        if (!active) return;
        setItems(catalog);
        setBomList(boms);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "خطا در بارگذاری اطلاعات.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, []);

  const products = items.filter((item) => item.itemType === "FINISHED_GOOD" || item.itemType === "SEMI_FINISHED");
  const selectedProductId = products.some((item) => item.id === productItemId) ? productItemId : (products[0]?.id ?? "");
  const componentItems = items.filter((item) => item.id !== selectedProductId);

  async function reload() {
    setLoading(true);
    setError("");
    try {
      const [catalog, boms] = await Promise.all([getCatalog(), getBoms()]);
      setItems(catalog);
      setBomList(boms);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "دریافت مجدد ناموفق بود.");
    } finally { setLoading(false); }
  }

  async function createItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreateItem || busy) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await requestJson<CatalogItem>("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sku: itemForm.sku.trim(), name: itemForm.name.trim(),
          itemType: itemForm.itemType, baseUnit: itemForm.baseUnit,
        }),
      });
      setItems(await getCatalog());
      setItemForm({ sku: "", name: "", itemType: "RAW_MATERIAL", baseUnit: "PIECE" });
      setSuccess("کالا در دیتابیس ثبت شد. برای تعریف BOM می‌توانی از آن استفاده کنی.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ثبت کالا انجام نشد.");
    } finally { setBusy(false); }
  }

  function changeLine(index: number, changes: Partial<FormLine>) {
    setLines((previous) => previous.map((line, i) => i === index ? { ...line, ...changes } : line));
  }

  async function createBom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreateBom || busy || !selectedProductId) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await requestJson<{ id: string }>("/api/production/mrp/boms", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productItemId: selectedProductId, notes, lines }),
      });
      setBomList(await getBoms());
      setNotes("");
      setLines([{ componentItemId: "", quantity: "1", wastePercentage: "0" }]);
      setSuccess("BOM فقط به‌صورت پیش‌نویس در دیتابیس ذخیره شد؛ هنوز در MRP استفاده نمی‌شود.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "ثبت BOM انجام نشد.");
    } finally { setBusy(false); }
  }

  async function approveBom(bom: BomRow) {
    if (!canApproveBom || busy) return;
    if (!window.confirm(`تأیید نسخه ${bom.versionNumber} از BOM محصول ${bom.product.name}؟\nاین نسخه برای محاسبات MRP فعال می‌شود و تغییر نسخه در این مرحله پشتیبانی نمی‌شود.`)) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await requestJson<{ id: string }>(`/api/production/mrp/boms/${encodeURIComponent(bom.id)}/approve`, { method: "POST" });
      setBomList(await getBoms());
      setSuccess("BOM تأیید شد و از این پس در محاسبات MRP قابل استفاده است.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تأیید BOM ناموفق بود.");
    } finally { setBusy(false); }
  }

  return (
    <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
      <header className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
        <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
          <div>
            <div className="flex items-center gap-2 min-w-0"><ClipboardList size={26} /><h1 className="text-xl font-bold leading-tight [overflow-wrap:anywhere]">اطلاعات واقعی کالا و BOM</h1></div>
            <p className="mt-2 text-sm text-blue-100">ثبت در PostgreSQL؛ مستقل از اطلاعات نمایشی صفحه قبلی کالاها</p>
          </div>
          <div className="flex flex-wrap gap-2 min-w-0">
            <Link className="rounded-xl border border-white/30 px-3 py-2 text-xs hover:bg-white/10 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)]" href="/production/mrp">پیش‌نمایش MRP</Link>
            <button type="button" onClick={()=>void reload()} disabled={loading || busy} className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-3 py-2 text-xs disabled:opacity-50 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10"><RefreshCw size={14}/> تازه‌سازی</button>
          </div>
        </div>
      </header>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 group-data-[theme=dark]/theme:bg-red-950/40 p-3 text-sm text-red-800 group-data-[theme=dark]/theme:text-red-300 min-w-0 flex-wrap"><AlertCircle size={19}/>{error}</div>}
      {success && <div role="status" className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 group-data-[theme=dark]/theme:bg-green-950/40 p-3 text-sm text-green-800 group-data-[theme=dark]/theme:text-green-300 min-w-0 flex-wrap"><CheckCircle2 size={19}/>{success}</div>}
      {loading && <div className="flex items-center gap-2 text-sm min-w-0"><Loader2 className="animate-spin" size={17}/>در حال خواندن داده‌ها از API...</div>}

      <section className={card}>
        <div className="mb-4 flex flex-wrap justify-between gap-2 min-w-0"><h2 className="font-bold leading-7 [overflow-wrap:anywhere]">۱. ثبت کالای واقعی</h2><span className="text-xs text-[var(--prd-muted)]">{items.length} کالای فعال در فهرست</span></div>
        {!canCreateItem ? <p className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">مجوز `items.items.create` سراسری نداری؛ این فرم فقط نمایشی است.</p> : null}
        <form onSubmit={(event)=>void createItem(event)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 min-w-0">
          <label className="space-y-1 text-xs min-w-0 max-w-full">کد کالا<input required maxLength={100} className={inputClass} value={itemForm.sku} onChange={(event)=>setItemForm({...itemForm,sku:event.target.value})} placeholder="USB-C-001"/></label>
          <label className="space-y-1 text-xs min-w-0 max-w-full">نام کالا<input required maxLength={200} className={inputClass} value={itemForm.name} onChange={(event)=>setItemForm({...itemForm,name:event.target.value})} placeholder="کابل USB-C"/></label>
          <label className="space-y-1 text-xs min-w-0 max-w-full">نوع کالا<select className={inputClass} value={itemForm.itemType} onChange={(event)=>setItemForm({...itemForm,itemType:event.target.value as ItemType})}>{itemTypes.map((t)=><option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
          <label className="space-y-1 text-xs min-w-0 max-w-full">واحد پایه<select className={inputClass} value={itemForm.baseUnit} onChange={(event)=>setItemForm({...itemForm,baseUnit:event.target.value as ItemUnit})}>{units.map((u)=><option key={u.value} value={u.value}>{u.label}</option>)}</select></label>
          <div className="flex items-end min-w-0"><button type="submit" disabled={!canCreateItem || busy || loading} className={`${primary} w-full`}><Plus size={16}/> ثبت کالا</button></div>
        </form>
        <p className="mt-3 text-xs text-[var(--prd-muted)]">برای محصول نهایی واحد «عدد»، برای سیم واحد «متر» و برای نخ یا گرانول واحد وزن مناسب است. این فرم موجودی انبار ایجاد نمی‌کند.</p>
      </section>

      <section className={card}>
        <h2 className="mb-1 font-bold leading-7 [overflow-wrap:anywhere]">۲. تعریف نسخه پیش‌نویس BOM</h2>
        <p className="mb-4 text-xs text-[var(--prd-muted)]">هر ردیف مقدار ماده در واحد پایه همان ماده، به ازای ساخت <strong>یک واحد</strong> از محصول انتخابی است. پرت به درصد وارد می‌شود.</p>
        {products.length===0 ? <p className="rounded-xl bg-amber-50 group-data-[theme=dark]/theme:bg-amber-950/40 p-3 text-sm text-amber-800 group-data-[theme=dark]/theme:text-amber-300">هنوز محصول نهایی یا نیمه‌ساخته واقعی ثبت نشده است. ابتدا یک کالا از این نوع ایجاد کن.</p> :
          <form onSubmit={(event)=>void createBom(event)} className="space-y-3 min-w-0">
            <label className="block space-y-1 text-xs min-w-0 max-w-full">محصول موردنظر<select className={inputClass} value={selectedProductId} onChange={(event)=>setProductItemId(event.target.value)}>{products.map((item)=><option key={item.id} value={item.id}>{item.sku} — {item.name}</option>)}</select></label>
            {lines.map((line,index)=> {
              const selected = componentItems.find((item)=>item.id===line.componentItemId);
              return <div key={index} className="grid items-end gap-2 rounded-xl border border-[var(--prd-border)] p-3 sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] min-w-0">
                <label className="space-y-1 text-xs min-w-0 max-w-full">ماده / قطعه<select className={inputClass} required value={line.componentItemId} onChange={(event)=>changeLine(index,{componentItemId:event.target.value})}><option value="">انتخاب کن...</option>{componentItems.map((item)=><option key={item.id} value={item.id}>{item.sku} — {item.name} ({unitLabel[item.baseUnit]})</option>)}</select></label>
                <label className="space-y-1 text-xs min-w-0 max-w-full">مقدار برای یک محصول{selected?` (${unitLabel[selected.baseUnit]})`:""}<input className={inputClass} required value={line.quantity} onChange={(event)=>changeLine(index,{quantity:event.target.value})} inputMode="decimal" placeholder="1"/></label>
                <label className="space-y-1 text-xs min-w-0 max-w-full">پرت (%)<input className={inputClass} required value={line.wastePercentage} onChange={(event)=>changeLine(index,{wastePercentage:event.target.value})} inputMode="decimal" placeholder="0"/></label>
                <button type="button" disabled={lines.length===1 || busy} onClick={()=>setLines((prev)=>prev.filter((_,i)=>i!==index))} className="rounded-xl border border-red-200 px-3 py-2 text-sm text-red-700 group-data-[theme=dark]/theme:text-red-300 disabled:opacity-40 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)]">حذف ردیف</button>
              </div>;
            })}
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <button type="button" disabled={lines.length>=50 || busy} className="rounded-xl border border-[var(--prd-border)] px-3 py-2 text-sm disabled:opacity-40 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)]" onClick={()=>setLines((prev)=>[...prev,{componentItemId:"",quantity:"1",wastePercentage:"0"}])}>+ ماده جدید</button>
              <input value={notes} onChange={(event)=>setNotes(event.target.value)} maxLength={1000} className={`${inputClass} min-w-48 flex-1`} placeholder="توضیحات نسخه (اختیاری)"/>
              <button type="submit" disabled={!canCreateBom || busy || loading} className={primary}>{busy?<Loader2 size={16} className="animate-spin"/>:<Plus size={16}/>} ذخیره پیش‌نویس</button>
            </div>
            {!canCreateBom && <p className="text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">برای ثبت پیش‌نویس مجوز سراسری `production.work_order.create` نیاز است.</p>}
          </form>
        }
      </section>

      <section className={card}>
        <h2 className="mb-4 font-bold leading-7 [overflow-wrap:anywhere]">۳. نسخه‌های BOM ثبت‌شده در دیتابیس</h2>
        {bomList && bomList.pagination.total>bomList.boms.length && <p className="mb-3 text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">فقط ۱۰۰ نسخه آخر نمایش داده می‌شود؛ برای نسخه‌های قدیمی‌تر صفحه‌بندی API وجود دارد.</p>}
        {!bomList?.boms.length && <p className="text-sm text-[var(--prd-muted)]">هیچ BOM واقعی ثبت نشده است.</p>}
        <div className="space-y-3 min-w-0">
          {bomList?.boms.map((bom)=><article key={bom.id} className="rounded-xl border border-[var(--prd-border)] p-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div><p className="font-bold">{bom.product.sku} — {bom.product.name}</p><p className="text-xs text-[var(--prd-muted)]">نسخه {bom.versionNumber} · {bom.lines.length} ماده</p></div>
              <div className="flex items-center gap-2 min-w-0"><span className={`rounded-full px-3 py-1 text-xs font-bold ${bom.status==="APPROVED"?"bg-green-100 text-green-800":"bg-amber-100 text-amber-800"}`}>{bom.status==="APPROVED"?"تأییدشده":bom.status==="DRAFT"?"پیش‌نویس":"منسوخ"}</span>
                {bom.status==="DRAFT" && canApproveBom && <button type="button" disabled={busy} className={primary} onClick={()=>void approveBom(bom)}>تأیید BOM</button>}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--prd-muted)] min-w-0">
              {bom.lines.map((line,i)=><span key={`${line.componentItemId}-${i}`} className="rounded-lg bg-[var(--prd-soft)] px-2 py-1">{line.component.sku}: {line.quantity} {unitLabel[line.component.baseUnit]} · پرت {line.wastePercentage}٪</span>)}
            </div>
          </article>)}
        </div>
      </section>
      <p className="text-xs text-[var(--prd-muted)]">ثبت کالا و پیش‌نویس/تأیید BOM عملیات واقعی دیتابیس هستند. این صفحه موجودی، رزرو، سفارش خرید یا تولید را تغییر نمی‌دهد. ابتدا روی دیتابیس آزمایشی تست کن.</p>
    </main>
  );
}
