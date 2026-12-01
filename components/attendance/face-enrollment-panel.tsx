"use client";
import { ScanFace, RefreshCw, Camera, ShieldCheck } from "lucide-react";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Profile = { id: string; isActive: boolean; enrolledAt: string; updatedAt: string; consentAcceptedAt: string | null; consentVersion: string | null };
type Status = { profile: Profile | null; canEnroll: boolean; enrollmentEnabled: boolean; selfEnrollment: boolean; blocker?: string | null };
const endpoint = "/api/attendance/face-profile";
const button = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold hover:bg-blue-500/10 disabled:opacity-50 [[data-theme=dark]_&]:border-white/10";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: "same-origin", cache: "no-store" });
  const json = await response.json().catch(() => null);
  if (!response.ok || json?.success !== true) throw new Error(json?.error || "ارتباط با سرویس مدیریت چهره ناموفق بود.");
  return json.data as T;
}

export default function FaceEnrollmentPanel({ userId, fullName }: { userId: string; fullName: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(true);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [cameraOn, setCameraOn] = useState(false);
  const [captured, setCaptured] = useState(false);
  const [consent, setConsent] = useState(false);
  const [identity, setIdentity] = useState(false);
  const [message, setMessage] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const photo = useRef<string | null>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const cameraPending = useRef(false);

  function releaseCamera() {
    generation.current += 1;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }
  useEffect(() => {
    mounted.current = true;
    function onHidden() {
      if (!document.hidden) return;
      if (cameraPending.current) { cameraPending.current = false; setBusy(false); }
      generation.current += 1;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
      if (video.current) video.current.srcObject = null;
      photo.current = null;
      if (canvas.current) { canvas.current.width = 1; canvas.current.height = 1; }
      setCameraOn(false); setCaptured(false); setConsent(false); setIdentity(false);
    }
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      mounted.current = false;
      generation.current += 1;
      if (timer.current) clearTimeout(timer.current);
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
      photo.current = null;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void request<Status>(`${endpoint}?userId=${encodeURIComponent(userId)}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setStatus(data); })
      .catch(error => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "دریافت وضعیت ناموفق بود."); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [userId]);
  function clearPhoto() {
    photo.current = null;
    if (canvas.current) { canvas.current.width = 1; canvas.current.height = 1; }
    setCaptured(false);
  }
  function resetCapture() {
    releaseCamera(); clearPhoto(); setCameraOn(false); setConsent(false); setIdentity(false);
  }
  async function load() {
    setBusy(true); setMessage(""); resetCapture(); setStatus(null);
    try { const data = await request<Status>(`${endpoint}?userId=${encodeURIComponent(userId)}`); if (mounted.current) setStatus(data); }
    catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : "دریافت وضعیت ناموفق بود."); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function startCamera() {
    if (!status?.canEnroll || !consent || !identity || busy || captured) return;
    releaseCamera(); clearPhoto(); setCameraOn(true); setMessage(""); setBusy(true);
    const token = generation.current;
    cameraPending.current = true;
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error("دوربین به HTTPS معتبر یا localhost نیاز دارد.");
      const opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      if (!mounted.current || generation.current !== token || !video.current) { opened.getTracks().forEach(t => t.stop()); return; }
      stream.current = opened;
      video.current.srcObject = opened;
      timer.current = setTimeout(() => { cameraPending.current = false; releaseCamera(); setCameraOn(false); setBusy(false); setMessage("مهلت دوربین پایان یافت؛ دوباره شروع کنید."); }, 30_000);
      await video.current.play();
      if (!mounted.current || generation.current !== token) return;
      setCameraOn(true);
    } catch (error) {
      if (mounted.current && generation.current === token) { cameraPending.current = false; releaseCamera(); setCameraOn(false); setBusy(false); setMessage(error instanceof Error ? `دوربین: ${error.message}` : "دوربین در دسترس نیست."); }
    } finally { if (mounted.current && generation.current === token) { cameraPending.current = false; setBusy(false); } }
  }
  function capture() {
    const v = video.current, c = canvas.current;
    if (busy || !cameraOn || !v || !c || !v.videoWidth || !v.videoHeight) { setMessage("تصویر دوربین هنوز آماده نیست."); return; }
    try {
      const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
      const context = c.getContext("2d");
      if (!context || Math.min(c.width, c.height) < 160) throw new Error("ابعاد تصویر کافی نیست.");
      context.drawImage(v, 0, 0, c.width, c.height);
      const encoded = c.toDataURL("image/jpeg", 0.85).split(",")[1];
      if (!encoded || encoded.length > 800_000) throw new Error("حجم تصویر بیش از حد مجاز است.");
      photo.current = encoded; setCaptured(true); setMessage("");
    } catch (error) { clearPhoto(); setMessage(error instanceof Error ? error.message : "تصویر گرفته نشد."); }
    finally { releaseCamera(); setCameraOn(false); }
  }
  async function save() {
    if (busy || !status?.canEnroll || !consent || !identity || !photo.current) return;
    if (status.profile && !window.confirm("تصویر مرجع قبلی جایگزین شود؟")) return;
    setBusy(true); setMessage("");
    try {
      const result = await request<{ profile: Profile; message: string }>(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId, consentAccepted: true, identityChecked: true, consentVersion: "attendance-face-v1", expectedRevision: status.profile?.updatedAt ?? null, referenceImageBase64: photo.current, referenceImageMimeType: "image/jpeg" }) });
      if (mounted.current) { setStatus({ ...status, profile: result.profile }); resetCapture(); setMessage(result.message); router.refresh(); }
    } catch (error) { if (mounted.current) { resetCapture(); setMessage(error instanceof Error ? error.message : "ثبت ناموفق بود."); } }
    finally { if (mounted.current) setBusy(false); }
  }
  async function erase() {
    if (busy || !status?.profile || !window.confirm("تصویر مرجع و رضایت ثبت‌شده از پایگاه داده جاری حذف شوند؟ پرونده و کارکرد باقی می‌مانند.")) return;
    resetCapture(); setBusy(true); setMessage("");
    try {
      const result = await request<{ message: string }>(endpoint, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId, confirmDelete: true, expectedRevision: status.profile.updatedAt }) });
      if (mounted.current) { setStatus({ ...status, profile: null }); setMessage(result.message); router.refresh(); }
    } catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : "حذف ناموفق بود."); }
    finally { if (mounted.current) setBusy(false); }
  }
  return (
    <section dir="rtl" className="print-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#151c38] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-lg font-bold"><ScanFace size={22} className="text-blue-500"/>مرجع چهره حضور و غیاب</h2><p className="text-sm opacity-75">{fullName} — مدیریت محدود به کاربران دارای مجوز سراسری ویرایش پرسنل</p></div>
        <button type="button" className={button} disabled={busy} onClick={() => void load()}><RefreshCw size={16}/>دریافت / بروزرسانی وضعیت</button>
      </div>
      {status && <>
        <p className="rounded-xl bg-slate-500/10 p-3 text-sm">{status.profile ? `مرجع ${status.profile.isActive ? "ثبت شده" : "غیرفعال"} — ${new Date(status.profile.enrolledAt).toLocaleString("fa-IR")}` : "تصویر مرجع ثبت نشده است."} {status.profile?.consentVersion ? ` | نسخه رضایت: ${status.profile.consentVersion}` : ""}</p>
        <p className="text-sm">این مرجع برای تطبیق یک‌به‌یک هنگام ثبت تردد است. تصویر مرجع به مرورگر برگردانده نمی‌شود.</p>
        {!status.canEnroll && <p className="text-sm text-amber-600">{status.blocker ?? (!status.enrollmentEnabled ? "ثبت مرجع توسط تنظیمات سرور غیرفعال است." : status.selfEnrollment ? "مدیر دیگری باید ثبت چهره شما را انجام دهد." : "وضعیت حساب یا همکاری برای ثبت مرجع مجاز نیست.")}</p>}
        {status.canEnroll && <div className="space-y-3">
          <p className="text-sm">پرسنل باید از هدف پردازش، ذخیره رمزنگاری‌شده تصویر و حق پس‌گرفتن رضایت آگاه باشند. در صورت عدم رضایت، از روش جایگزین ثبت تردد استفاده شود. رضایت را خارج از سیستم مستند کنید؛ این تیک گواهی مدیر است، نه امضای دیجیتال پرسنل.</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={identity} disabled={busy || cameraOn || captured} onChange={e => setIdentity(e.target.checked)} /> هویت و حضور همین فرد را بررسی کرده‌ام.</label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} disabled={busy || cameraOn || captured} onChange={e => setConsent(e.target.checked)} /> رضایت آگاهانه و مستند همین فرد برای ثبت مرجع دریافت شده است.</label>
          <label className="block text-sm">دوربین <select className="rounded-lg border bg-transparent p-2 text-base" value={facingMode} disabled={busy || cameraOn || captured} onChange={e=>setFacingMode(e.target.value === "environment" ? "environment" : "user")}><option value="user">جلو / وب‌کم</option><option value="environment">پشت گوشی</option></select></label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy || cameraOn || captured || !identity || !consent} onClick={() => void startCamera()}><Camera size={18}/>باز کردن دوربین</button>
            {cameraOn && <button type="button" className={button} disabled={busy} onClick={capture}>گرفتن تصویر مرجع</button>}
            {captured && <button type="button" className={`${button} bg-blue-600 text-white`} disabled={busy} onClick={() => void save()}><ShieldCheck size={18}/>بررسی کیفیت و ثبت رمزنگاری‌شده</button>}
            {(cameraOn || captured) && <button type="button" disabled={busy} className={button} onClick={resetCapture}>انصراف و پاک کردن تصویر</button>}
          </div>
        </div>}
        {status.profile && <button type="button" className={`${button} text-red-600`} disabled={busy} onClick={() => void erase()}>حذف مرجع / پس‌گرفتن رضایت</button>}
      </>}
      <video ref={video} muted autoPlay playsInline aria-label="پیش‌نمایش دوربین" className={cameraOn ? "w-full max-w-sm rounded-xl bg-black" : "hidden"}/>
      <canvas ref={canvas} aria-label="پیش‌نمایش تصویر مرجع" className={captured ? "w-full max-w-sm rounded-xl" : "hidden"}/>
      {busy && <p role="status" className="text-sm">در حال انجام عملیات…</p>}
      {message && <p role="status" className="rounded-xl bg-slate-500/10 p-3 text-sm">{message}</p>}
    </section>
  );
}
