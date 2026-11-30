"use client";
import { useRef, useState } from "react";
import { api, req } from "./api";
import type { DestinationAction, DestinationMode, DestinationRule } from "@/modules/correspondence/referral-scope";

const actions: { id: DestinationAction; label: string }[] = [
  { id: "skip_up", label: "عبور از مدیر مستقیم" }, { id: "down", label: "ارجاع به زیرمجموعه" },
  { id: "cross_unit", label: "ارجاع بین واحدها" }, { id: "same_unit", label: "ارجاع در همان واحد" },
  { id: "direct_send", label: "ارسال اولیه مستقیم" },
];
type Catalog = { rules: DestinationRule[]; units: { id: string; name: string }[]; targets: { id: string; responsibilityTitle: string | null; organizationUnit: { name: string }; user: { fullName: string } }[] };
const field = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-sm";
const button = "rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-bold disabled:opacity-50";
export default function CorrespondenceDestinationSettings({ assignmentId }: { assignmentId: string }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [action, setAction] = useState<DestinationAction>("cross_unit");
  const [mode, setMode] = useState<DestinationMode>("ALL");
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [targetAssignmentIds, setTargetIds] = useState<string[]>([]);
  const [version, setVersion] = useState(0);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const url = `/api/organization/assignments/${encodeURIComponent(assignmentId)}/correspondence-destinations`;
  function selectAction(next: DestinationAction, data: Catalog) {
    const rule = data.rules.find(r => r.action === next);
    setAction(next); setMode((rule?.mode ?? "ALL") as DestinationMode); setUnitIds(rule?.unitIds ?? []); setTargetIds(rule?.targetAssignmentIds ?? []); setVersion(rule?.version ?? 0); setSearch(""); setMessage(""); setError("");
  }
  async function load() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setMessage("");
    try { const data = await api<Catalog>(url, { cache: "no-store" }); setCatalog(data); selectAction(action, data); }
    catch (e) { setCatalog(null); setError(e instanceof Error ? e.message : "خطا در دریافت تنظیمات"); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function save() {
    if (!catalog || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const row = await api<DestinationRule>(url, req("PUT", { action, mode, unitIds: mode === "SELECTED" ? unitIds : [], targetAssignmentIds: mode === "SELECTED" ? targetAssignmentIds : [], expectedVersion: version }));
      const next = { ...catalog, rules: [...catalog.rules.filter(r => r.action !== action), row] }; setCatalog(next); selectAction(action, next); setMessage("محدوده مقصد ذخیره شد؛ مجوز پایه تغییری نکرد.");
    } catch (e) { setError(e instanceof Error ? e.message : "ذخیره ناموفق بود."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  function toggle(ids: string[], id: string, set: (value: string[]) => void) { if (ids.includes(id)) set(ids.filter(x => x !== id)); else if (ids.length < 100) set([...ids, id]); }
  const query = search.trim().toLocaleLowerCase("fa-IR");
  return <section className="space-y-3 rounded-2xl border border-[var(--border)] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">محدوده مقصد مکاتبات</h3><button type="button" className={button} disabled={busy} onClick={()=>void load()}>{busy ? "در حال پردازش..." : catalog ? "دریافت مجدد" : "تنظیم مقصدهای مجاز"}</button></div>
    <p className="text-xs leading-6 text-[var(--muted-foreground)]">این تنظیم فقط مجوز پایه با محدوده ALL را محدود می‌کند. ارسال عادی به مدیر مستقیم همچنان برقرار است. انتخاب فرد به معنی انتخاب همان انتصاب است، نه تمام مسئولیت‌های او.</p>
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{error}</p>}{message && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-300">{message}</p>}
    {catalog && <fieldset disabled={busy} className="space-y-3">
      <label className="block text-sm">نوع مجوز<select className={field} value={action} onChange={e=>selectAction(e.target.value as DestinationAction,catalog)}>{actions.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
      <label className="block text-sm">محدوده مقصد<select className={field} value={mode} onChange={e=>setMode(e.target.value as DestinationMode)}><option value="ALL">تمام مقصدهای مجاز در این جهت (بدون محدودیت اضافه)</option><option value="SELECTED">اشخاص یا واحدهای انتخاب‌شده</option>{(action==="down"||action==="direct_send")&&<option value="DIRECT_REPORTS">فقط زیرمجموعه مستقیم</option>}<option value="NONE">هیچ مقصدی در این جهت</option></select></label>
      {mode==="SELECTED"&&<div className="space-y-3"><input className={field} value={search} onChange={e=>setSearch(e.target.value)} placeholder="جست‌وجوی نام یا واحد" aria-label="جست‌وجوی مقصد"/>
      <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-sm font-bold">واحدها ({unitIds.length})</p><div className="max-h-48 overflow-auto rounded-lg border border-[var(--border)] p-2">{catalog.units.filter(u=>unitIds.includes(u.id)||u.name.toLocaleLowerCase("fa-IR").includes(query)).map(u=><label key={u.id} className="flex gap-2 p-1.5 text-sm"><input type="checkbox" checked={unitIds.includes(u.id)} disabled={!unitIds.includes(u.id)&&unitIds.length>=100} onChange={()=>toggle(unitIds,u.id,setUnitIds)}/>{u.name}</label>)}{unitIds.filter(id=>!catalog.units.some(u=>u.id===id)).map(id=><button key={id} type="button" className="block text-xs text-red-600" onClick={()=>toggle(unitIds,id,setUnitIds)}>حذف واحد غیرفعال: {id}</button>)}</div></div>
      <div><p className="text-sm font-bold">انتصاب‌ها ({targetAssignmentIds.length})</p><div className="max-h-48 overflow-auto rounded-lg border border-[var(--border)] p-2">{catalog.targets.filter(t=>targetAssignmentIds.includes(t.id)||`${t.user.fullName} ${t.organizationUnit.name} ${t.responsibilityTitle??""}`.toLocaleLowerCase("fa-IR").includes(query)).map(t=><label key={t.id} className="flex gap-2 p-1.5 text-sm"><input type="checkbox" checked={targetAssignmentIds.includes(t.id)} disabled={!targetAssignmentIds.includes(t.id)&&targetAssignmentIds.length>=100} onChange={()=>toggle(targetAssignmentIds,t.id,setTargetIds)}/><span>{t.user.fullName}<span className="block text-xs text-[var(--muted-foreground)]">{t.organizationUnit.name} · {t.responsibilityTitle??"مسئولیت سازمانی"}</span></span></label>)}{targetAssignmentIds.filter(id=>!catalog.targets.some(t=>t.id===id)).map(id=><button key={id} type="button" className="block text-xs text-red-600" onClick={()=>toggle(targetAssignmentIds,id,setTargetIds)}>حذف انتصاب غیرفعال: {id}</button>)}</div></div></div><p className="text-xs text-[var(--muted-foreground)]">عضویت در یکی از واحدها یا انتخاب صریح انتصاب، در جهت مجاز کافی است. سقف انتخاب: ۱۰۰ واحد و ۱۰۰ انتصاب.</p></div>}
      <button type="button" disabled={busy||(mode==="SELECTED"&&!unitIds.length&&!targetAssignmentIds.length)} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50" onClick={()=>void save()}>ذخیره محدوده</button>
    </fieldset>}
  </section>;
}
