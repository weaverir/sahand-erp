"use client";

import { useEffect, useState } from "react";
import { api, req } from "./api";
import { JalaliDateTimePicker, formatJalaliDate, tehranDateTimeToIso } from "./jalali-date-picker";

type Scope = "ALL" | "OWN" | "DEPARTMENT" | "ASSIGNED";
type Rule = { permissionId: string; scope: Scope; isAllowed: boolean };
type Permission = { id: string; key: string; name: string; module: { name: string } };
type Role = { id: string; key: string; name: string; editable: boolean; permissions: Rule[] };
type Catalog = { users: { id: string; username: string; fullName: string }[]; roles: Role[]; permissions: Permission[] };
type Detail = {
  roles: { id: string; role: { key: string; name: string; isActive: boolean }; expiresAt: string | null; revocable: boolean }[];
  permissions: { id: string; permission: { key: string; name: string }; scope: Scope; isAllowed: boolean; expiresAt: string | null }[];
  effective: { permissions: string[]; globalPermissions: string[] };
};
const scopes: Record<Scope, string> = { OWN: "شخصی", ASSIGNED: "موارد اختصاص‌یافته", DEPARTMENT: "دپارتمان", ALL: "سراسری" };
const field = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm";
const button = "rounded-xl border border-[var(--border)] px-3 py-2.5 text-sm font-semibold hover:bg-[var(--muted)] disabled:opacity-50";
const primary = "rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50";
const card = "space-y-3 rounded-2xl border border-[var(--border)] p-4";
const endpoint = "/api/organization/user-access";
const message = (e: unknown) => e instanceof Error ? e.message : "عملیات ناموفق بود.";
const expired = (d: string | null) => !!d && Date.parse(d) <= Date.now();

export default function UserAccessManager() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [userId, setUserId] = useState("");
  const [detail, setDetail] = useState<{ id: string; value: Detail } | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [roleId, setRoleId] = useState("");
  const [permissionId, setPermissionId] = useState("");
  const [scope, setScope] = useState<Scope>("OWN");
  const [allowed, setAllowed] = useState(true);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("23:59");
  const [search, setSearch] = useState("");
  const [roleEditor, setRoleEditor] = useState(false);
  const [editRoleId, setEditRoleId] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleKey, setRoleKey] = useState("");
  const [rules, setRules] = useState<Record<string, Rule>>({});
  const [effectiveSearch, setEffectiveSearch] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<Catalog>(endpoint, { signal: controller.signal, cache: "no-store" })
      .then(data => { if (!controller.signal.aborted) setCatalog(data); })
      .catch(e => { if (!controller.signal.aborted) { setCatalog(null); setError(message(e)); } });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    api<Detail>(`${endpoint}?userId=${encodeURIComponent(userId)}`, { signal: controller.signal, cache: "no-store" })
      .then(value => { if (!controller.signal.aborted) setDetail({ id: userId, value }); })
      .catch(e => { if (!controller.signal.aborted) { setDetail(null); setError(message(e)); } });
    return () => controller.abort();
  }, [userId, revision]);

  async function submit(body: object) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await api(endpoint, req("POST", body));
      setDetail(null); setRevision(n => n + 1);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  function submitUser(body: object) {
    if (!userId || detail?.id !== userId) return;
    void submit({ ...body, userId });
  }
  function selectEditor(id: string) {
    const role = catalog?.roles.find(r => r.id === id && r.editable);
    setEditRoleId(role?.id ?? ""); setRoleName(role?.name ?? ""); setRoleKey(role?.key ?? "");
    const available = new Set(catalog?.permissions.map(p => p.id) ?? []);
    setRules(Object.fromEntries((role?.permissions ?? []).filter(p => available.has(p.permissionId)).map(p => [p.permissionId, p])));
  }
  const selectedRole = catalog?.roles.find(r => r.id === roleId);
  const selectedUser = catalog?.users.find(u => u.id === userId);
  const grants = detail?.id === userId ? detail.value : null;
  const filtered = catalog?.permissions.filter(p => `${p.key} ${p.name} ${p.module.name}`.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const expiresAt = () => date ? tehranDateTimeToIso(date, time) : null;
  return <section dir="rtl" className="space-y-4 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-lg font-black">دسترسی مستقیم کاربران</h3><p className="mt-1 text-xs leading-6 text-[var(--muted-foreground)]">نقش‌ها و مجوزهای فردی مستقل از انتصاب؛ بخش قدیمی در پایین صفحه حفظ شده است.</p></div>
      <button type="button" className={button} disabled={busy} onClick={() => { setDetail(null); setError(""); setRevision(n => n + 1); }}>بروزرسانی</button>
    </div>
    {error && <p role="alert" className="rounded-xl border border-red-500/30 p-3 text-sm text-red-600">{error}</p>}
    {!catalog ? <p className="text-sm text-[var(--muted-foreground)]">{error ? "دسترسی به این بخش برای مدیران فنی مجاز است." : "در حال دریافت اطلاعات..."}</p> : <>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-xs font-semibold">انتخاب کاربر<select className={field} disabled={busy} value={userId} onChange={e => { setUserId(e.target.value); setDetail(null); setError(""); setRoleId(""); setPermissionId(""); }}><option value="">کاربر را انتخاب کنید</option>{catalog.users.map(u => <option value={u.id} key={u.id}>{u.fullName} ({u.username})</option>)}</select></label>
        <div className="flex items-end"><button type="button" className={button} disabled={busy} onClick={() => setRoleEditor(v => !v)}>{roleEditor ? "بستن مدیریت نقش‌ها" : "ایجاد / ویرایش نقش عادی"}</button></div>
      </div>
      <label className="block space-y-1 text-xs font-semibold">جستجوی مجوز در فرم‌ها<input value={search} onChange={e => setSearch(e.target.value)} className={field} placeholder="نام، کد یا ماژول"/></label>
      {roleEditor && <div className={card}>
        <h4 className="font-bold">تعریف نقش عادی و مجوزهای پیش‌فرض</h4>
        <p className="text-xs leading-6 text-[var(--muted-foreground)]">تغییر نقش موجود روی تمام دارندگان آن اعمال می‌شود. نقش‌های سیستمی قابل ویرایش نیستند؛ از مجوز فردی برای استثنا استفاده کنید.</p>
        <select aria-label="نقش برای ویرایش" className={field} disabled={busy} value={editRoleId} onChange={e => selectEditor(e.target.value)}><option value="">نقش جدید</option>{catalog.roles.filter(r => r.editable).map(r => <option key={r.id} value={r.id}>{r.name} — {r.key}</option>)}</select>
        <div className="grid gap-2 sm:grid-cols-2"><input aria-label="نام نقش" className={field} value={roleName} onChange={e => setRoleName(e.target.value)} placeholder="نام نقش"/><input aria-label="کد نقش" dir="ltr" className={field} value={roleKey} disabled={!!editRoleId} onChange={e => setRoleKey(e.target.value)} placeholder="sales.expert"/></div>
        <p className="text-xs">مجوزهای انتخاب‌شده: {Object.keys(rules).length}</p>
        <div className="max-h-80 space-y-1 overflow-auto">{filtered.map(p => <div key={p.id} className="grid items-center gap-2 rounded-lg border border-[var(--border)] p-2 sm:grid-cols-[1fr_130px_120px]">
          <label className="flex min-w-0 items-center gap-2 text-xs"><input type="checkbox" checked={!!rules[p.id]} onChange={e => { const checked = e.target.checked; setRules(old => { const next = { ...old }; if (checked) next[p.id] = { permissionId: p.id, scope: "OWN", isAllowed: true }; else delete next[p.id]; return next; }); }}/><span className="break-all">{p.name}<span dir="ltr" className="block text-[10px] text-[var(--muted-foreground)]">{p.key}</span></span></label>
          {rules[p.id] && <><select aria-label="محدوده نقش" className={field} value={rules[p.id].scope} onChange={e => { const value = e.target.value as Scope; setRules(old => ({ ...old, [p.id]: { ...old[p.id], scope: value } })); }}>{Object.entries(scopes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><select aria-label="وضعیت مجوز نقش" className={field} value={String(rules[p.id].isAllowed)} onChange={e => { const value = e.target.value === "true"; setRules(old => ({ ...old, [p.id]: { ...old[p.id], isAllowed: value } })); }}><option value="true">اجازه</option><option value="false">منع</option></select></>}
        </div>)}</div>
        <button type="button" className={primary} disabled={busy || !roleName.trim() || !roleKey.trim()} onClick={() => { if (!window.confirm(editRoleId ? "تغییر روی تمام دارندگان نقش اعمال می‌شود. تأیید می‌کنید؟" : "نقش جدید ثبت شود؟")) return; void submit({ action: "SAVE_ROLE", roleId: editRoleId || null, name: roleName, key: roleKey, permissions: Object.values(rules) }); }}>ذخیره نقش</button>
      </div>}
      {userId && !grants && <p className="text-sm">{error || "در حال بررسی مجوزهای کاربر..."}</p>}
      {selectedUser && grants && <>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className={card}><h4 className="font-bold">اختصاص نقش مستقیم</h4><p className="text-xs text-[var(--muted-foreground)]">برای مدیریت منابع انسانی، نقش موجود hr_manager را انتخاب کنید.</p>
            <select aria-label="نقش مستقیم" className={field} disabled={busy} value={roleId} onChange={e => setRoleId(e.target.value)}><option value="">انتخاب نقش</option>{catalog.roles.map(r => <option key={r.id} value={r.id}>{r.name} — {r.key}</option>)}</select>
            {selectedRole && <details className="text-xs"><summary className="cursor-pointer">مشاهده {selectedRole.permissions.length} مجوز نقش قبل از اختصاص</summary><div className="mt-2 max-h-48 space-y-1 overflow-auto" dir="ltr">{selectedRole.permissions.map(p => <div key={p.permissionId}>{catalog.permissions.find(k => k.id === p.permissionId)?.key ?? "inactive/unknown"} · {p.isAllowed ? p.scope : "DENY"}</div>)}</div></details>}
            <button type="button" className={primary} disabled={busy || !roleId} onClick={() => { if (window.confirm(`تمام مجوزهای نقش ${selectedRole?.name ?? ""} به ${selectedUser.fullName} اختصاص یابد؟`)) submitUser({ action: "GRANT_ROLE", roleId, expiresAt: expiresAt() }); }}>ثبت نقش مستقیم</button>
          </div>
          <div className={card}><h4 className="font-bold">مجوز اختصاصی فرد</h4><p className="text-xs leading-6 text-[var(--muted-foreground)]">اجازه فردی محدوده مجوزهای ارثی را جایگزین می‌کند؛ هر منع صریح معتبر اولویت دارد.</p>
            <select aria-label="مجوز فردی" className={field} value={permissionId} onChange={e => setPermissionId(e.target.value)}><option value="">انتخاب مجوز</option>{filtered.map(p => <option key={p.id} value={p.id}>{p.name} — {p.key}</option>)}</select>
            <div className="grid grid-cols-2 gap-2"><select aria-label="محدوده مجوز" className={field} value={scope} onChange={e => setScope(e.target.value as Scope)}>{Object.entries(scopes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><select aria-label="وضعیت مجوز" className={field} value={String(allowed)} onChange={e => setAllowed(e.target.value === "true")}><option value="true">اجازه</option><option value="false">منع</option></select></div>
            <button type="button" className={primary} disabled={busy || !permissionId} onClick={() => submitUser({ action: "SET_PERMISSION", permissionId, scope, isAllowed: allowed, expiresAt: expiresAt() })}>ثبت مجوز فردی</button>
          </div>
        </div>
        <div className={card}><p className="text-xs font-semibold">انقضای ثبت بعدی نقش یا مجوز (اختیاری)</p><JalaliDateTimePicker date={date} time={time} onDateChange={setDate} onTimeChange={setTime}/></div>
        <div className={card}><h4 className="font-bold">نقش‌ها و مجوزهای مستقیم ثبت‌شده</h4>
          {!grants.roles.length && !grants.permissions.length && <p className="text-xs text-[var(--muted-foreground)]">هیچ دسترسی مستقیمی ثبت نشده است.</p>}
          {grants.roles.map(g => <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2 text-sm"><span>{g.role.name} ({g.role.key}) {expired(g.expiresAt) || !g.role.isActive ? "— غیرفعال / منقضی" : g.expiresAt ? `— ${formatJalaliDate(g.expiresAt)}` : ""}</span>{g.revocable && <button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm("نقش مستقیم لغو شود؟")) submitUser({ action: "REVOKE_ROLE", id: g.id }); }}>لغو نقش</button>}</div>)}
          {grants.permissions.map(g => <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2 text-sm"><span>{g.permission.name} — {g.isAllowed ? scopes[g.scope] : "منع"} {expired(g.expiresAt) ? "— منقضی" : g.expiresAt ? `— ${formatJalaliDate(g.expiresAt)}` : ""}<span dir="ltr" className="block text-xs">{g.permission.key}</span></span><button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm("استثنای فردی لغو شود؟ مجوز نقش یا انتصاب ممکن است دوباره مؤثر شود.")) submitUser({ action: "REVOKE_PERMISSION", id: g.id }); }}>لغو استثنا</button></div>)}
        </div>
        <div className={card}><h4 className="font-bold">مجوزهای مؤثر — {grants.effective.permissions.length} مورد</h4><p className="text-xs leading-6 text-[var(--muted-foreground)]">خروجی همان موتور مجوزدهی API و سایدبار، شامل نقش‌ها، مجوز فردی و دسترسی‌های قدیمی انتصاب. شرایط گردش کار جداگانه بررسی می‌شوند.</p><input className={field} placeholder="جستجوی مجوز مؤثر" value={effectiveSearch} onChange={e => setEffectiveSearch(e.target.value)}/><div dir="ltr" className="max-h-64 space-y-1 overflow-auto text-left text-xs">{grants.effective.permissions.filter(p => p.toLowerCase().includes(effectiveSearch.toLowerCase())).map(p => <div key={p} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-2"><span className="break-all">{p}</span><span>{grants.effective.globalPermissions.includes(p) ? "ALL" : "Scoped"}</span></div>)}</div></div>
      </>}
    </>}
  </section>;
}
