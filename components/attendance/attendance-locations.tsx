"use client";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { MapPin, LocateFixed, Save } from "lucide-react";
import LocationMapPicker from "./location-map-picker";
import { COMPANY_RADIUS_METERS, validGpsAccuracy, MAX_GPS_ACCURACY_METERS } from "@/modules/attendance/mobile-geofence-policy";

type Location = { id: string; code: string; name: string; status: string; latitude: string | null; longitude: string | null; geofenceRadiusMeters: number; geofenceEnabled: boolean; updatedAt: string };
const field = "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/10 [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#0c1430] [[data-theme=dark]_&]:text-white";
export default function AttendanceLocations({ initial }: { initial: Location[] }) {
  const [locations, setLocations] = useState(initial);
  const [id, setId] = useState("");
  const [code, setCode] = useState(""); const [name, setName] = useState("");
  const [lat, setLat] = useState(""); const [lng, setLng] = useState(""); const [radius, setRadius] = useState(String(COMPANY_RADIUS_METERS));
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const selected = locations.find(l => l.id === id);
  function choose(value: string) {
    const l = locations.find(x => x.id === value);
    setId(value); setCode(l?.code ?? ""); setName(l?.name ?? ""); setLat(l?.latitude ?? ""); setLng(l?.longitude ?? ""); setRadius(String(Math.min(COMPANY_RADIUS_METERS, l?.geofenceRadiusMeters ?? COMPANY_RADIUS_METERS))); setMessage("");
  }
  function gps() {
    if (pending.current) return;
    if (!window.isSecureContext || !navigator.geolocation) { setMessage("دریافت موقعیت به HTTPS معتبر و مجوز مکان نیاز دارد."); return; }
    pending.current = true; setBusy(true); setMessage("در حال دریافت موقعیت…");
    navigator.geolocation.getCurrentPosition(p => {
      pending.current = false; setBusy(false);
      if (!validGpsAccuracy(p.coords.accuracy)) { setMessage(`دقت ${Math.round(p.coords.accuracy)} متر است؛ حداکثر ${MAX_GPS_ACCURACY_METERS} متر مجاز است؛ مختصات قبلی تغییر نکرد. در محل با گوشی و فضای باز امتحان کنید.`); return; }
      setLat(p.coords.latitude.toFixed(7)); setLng(p.coords.longitude.toFixed(7)); setMessage(`دقت ${Math.round(p.coords.accuracy)} متر؛ مختصات را بررسی و سپس ذخیره کنید.`);
    }, e => { pending.current = false; setBusy(false); setMessage(`دریافت GPS ناموفق (${e.code}).`); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }
  async function save(e: FormEvent) {
    e.preventDefault(); if (pending.current) return;
    if (!lat.trim() || !lng.trim() || !radius.trim()) { setMessage("مختصات و شعاع را کامل کنید."); return; }
    if (!window.confirm("نقطه مرجع محل کار و شعاع برای ثبت تردد تغییر کند؟")) return;
    pending.current = true; setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/organization/attendance-locations", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: selected?.id ?? null, revision: selected?.updatedAt ?? null, code, name, latitude: Number(lat), longitude: Number(lng), radius: Number(radius) }) });
      const b = await res.json(); if (!res.ok || !b.success) throw new Error(b.error ?? "خطا در ذخیره");
      const l = b.data as Location;
      setLocations(old => [...old.filter(x => x.id !== l.id), l]); setId(l.id); setCode(l.code); setName(l.name); setLat(l.latitude ?? ""); setLng(l.longitude ?? ""); setRadius(String(l.geofenceRadiusMeters)); setMessage("محدوده ذخیره شد. محل را به واحد یا انتصاب کارکنان تخصیص دهید.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "خطا در ذخیره"); } finally { pending.current = false; setBusy(false); }
  }
  return <main dir="rtl" className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
    <header className="rounded-2xl border border-slate-200/80 bg-white shadow-sm [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#151c38] p-5"><div className="flex items-center gap-3"><div className="rounded-xl bg-blue-500/10 p-3 text-blue-500"><MapPin size={26}/></div><div><p className="text-xs text-blue-500">ساختار سازمانی / حضور و غیاب</p><h1 className="text-xl font-bold sm:text-2xl">محدوده مکانی حضور و غیاب</h1></div></div><p className="mt-2 text-sm">نقطه مرجع محل کار را در همان محل تنظیم کنید. مختصات فقط با تأیید ذخیره می‌شوند؛ شعاع حداکثر {COMPANY_RADIUS_METERS} متر است. GPS به تنهایی جعل موقعیت را رد نمی‌کند.</p></header>
    <form onSubmit={save} className="space-y-4 rounded-2xl border border-slate-200/80 bg-white shadow-sm [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#151c38] p-4">
      <label className="block space-y-1">محل سازمانی<select className={field} disabled={busy} value={id} onChange={e => choose(e.target.value)}><option value="">ایجاد محل جدید</option>{locations.map(l => <option disabled={l.status !== "ACTIVE"} key={l.id} value={l.id}>{l.name} ({l.code}){l.status !== "ACTIVE" ? " — غیرفعال" : ""}</option>)}</select></label>
      {!selected && <div className="grid gap-3 sm:grid-cols-2"><label>کد محل<input className={field} required pattern="[A-Za-z0-9_-]{2,50}" value={code} disabled={busy} onChange={e=>setCode(e.target.value)} placeholder="FACTORY" dir="ltr"/></label><label>نام محل<input className={field} required minLength={2} maxLength={150} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label></div>}
      {selected && <p className="text-sm">{selected.geofenceEnabled && selected.latitude !== null && selected.longitude !== null ? `محدوده فعلی: ${Math.min(COMPANY_RADIUS_METERS,selected.geofenceRadiusMeters)} متر` : "محدوده فعلی تنظیم نشده"}</p>}
      <button type="button" disabled={busy} className="inline-flex items-center gap-2 rounded-xl border border-slate-400/30 px-4 py-3 text-sm font-bold text-blue-500" onClick={gps}><LocateFixed size={18}/>دریافت موقعیت فعلی محل کار</button>
      <LocationMapPicker key={id || "new"} disabled={busy} point={lat.trim() && lng.trim() && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180 ? { lat: Number(lat), lng: Number(lng) } : null} radius={Math.min(COMPANY_RADIUS_METERS, Math.max(1, Number(radius) || COMPANY_RADIUS_METERS))} onPick={p => { setLat(p.lat.toFixed(7)); setLng(p.lng.toFixed(7)); setMessage("نقطه روی نقشه انتخاب شد؛ برای اعمال، ذخیره محدوده را بزنید."); }} />
      <div className="grid gap-3 sm:grid-cols-2"><label>عرض جغرافیایی (Latitude)<input dir="ltr" type="number" step="any" min={-90} max={90} required className={field} disabled={busy} value={lat} onChange={e=>setLat(e.target.value)}/></label><label>طول جغرافیایی (Longitude)<input dir="ltr" type="number" step="any" min={-180} max={180} required className={field} disabled={busy} value={lng} onChange={e=>setLng(e.target.value)}/></label></div>
      <label className="block">شعاع مجاز (متر)<input type="number" required min={1} max={COMPANY_RADIUS_METERS} step={1} className={field} disabled={busy} value={radius} onChange={e=>setRadius(e.target.value)}/></label>
      <button disabled={busy} type="submit" className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-bold text-white disabled:opacity-50"><Save size={18}/>ذخیره محدوده</button>
      {message && <p role="status" className="rounded-lg border p-3 text-sm">{message}</p>}
    </form>
    <section className="rounded-xl border p-4 text-sm leading-7"><h2 className="font-bold">تخصیص محل خدمت</h2><p>در چارت سازمانی، محل را در واحد سازمانی یا انتصاب فرد تعیین کنید. محل مستقیم انتصاب بر محل واحد اولویت دارد. ایجاد محل، انتصاب کارکنان را خودکار تغییر نمی‌دهد.</p><Link className="font-bold underline" href="/organization">رفتن به چارت و انتصاب‌ها</Link></section>
  </main>;
}
