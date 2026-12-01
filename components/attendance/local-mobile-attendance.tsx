"use client";
import Link from "next/link";
import { freshGps, validGpsAccuracy, MAX_GPS_ACCURACY_METERS } from "@/modules/attendance/mobile-geofence-policy";
import { Camera, MapPin, ScanFace, LogIn, LogOut, CalendarDays, CheckCircle2, AlertCircle, ShieldCheck, Loader2, Smartphone, Building2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Challenge = { challengeId: string; nonce: string; expiresAt: string };
type Position = { latitude: number; longitude: number; accuracyMeters: number; timestamp: number };

async function post<T>(path: string, body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? data.message ?? "خطای سرور");
  return (data.data ?? data) as T;
}

// GPS availability is browser state, not a value derived from a React effect.
function subscribeToGpsSupport() {
  return () => {};
}

function getGpsSupport(): boolean | null {
  return typeof navigator !== "undefined" && Boolean(navigator.geolocation);
}

function getServerGpsSupport(): boolean | null {
  return null;
}

type LabQuality = { faceCount: number; qualityOk: boolean; issues: string[]; brightness: number | null; sharpness: number | null };
type LabResult = { mode: "DIAGNOSTIC_ONLY"; reference: LabQuality; sample: LabQuality; cosineSimilarity: number | null; livenessPassed: false; attendanceAuthorized: false };
const labIssues: Record<string, string> = {
  NO_FACE: "چهره پیدا نشد", MULTIPLE_FACES: "بیش از یک چهره", FACE_TOO_SMALL: "چهره دور است",
  FACE_CROPPED: "چهره خارج از کادر", BAD_LIGHT: "نور نامناسب", BLUR: "تصویر تار است",
  INVALID_FACE: "کادر نامعتبر", INVALID_FEATURE: "ویژگی تصویر نامعتبر است",
};

export default function LocalMobileAttendance({ diagnosticsEnabled = false, operationalEnabled = false, canPunch = false, readiness }: { diagnosticsEnabled?: boolean; operationalEnabled?: boolean; canPunch?: boolean; readiness?: { assignment: boolean; locationName: string | null; radius: number | null; face: boolean } }) {
  const gpsSupported = useSyncExternalStore(
    subscribeToGpsSupport,
    getGpsSupport,
    getServerGpsSupport
  );
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [gps, setGps] = useState("هنوز درخواست نشده");
  const [camera, setCamera] = useState("هنوز درخواست نشده");
  const pending = useRef(false);
  const mounted = useRef(true);
  const [status, setStatus] = useState("آماده شروع");
  const [busy, setBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [outcome, setOutcome] = useState<"idle" | "success" | "error">("idle");
  const ready = canPunch && operationalEnabled && !!readiness?.assignment && !!readiness?.face && readiness?.radius != null;
  const [labConsent, setLabConsent] = useState(false);
  const [labResult, setLabResult] = useState<LabResult | null>(null);
  useEffect(() => {
    mounted.current = true;
    function onHidden() {
      if (!document.hidden) return;
      stream.current?.getTracks().forEach(t => t.stop());
      stream.current = null;
      if (video.current) video.current.srcObject = null;
      setCameraOn(false);
    }
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      mounted.current = false;
      stream.current?.getTracks().forEach(t => t.stop());
      stream.current = null;
    };
  }, []);

  function ensureHardware(kind?: "gps" | "camera") {
    if (!window.isSecureContext)
      throw new Error("برای استفاده از GPS و دوربین، سایت را با HTTPS روی گوشی باز کنید.");
    if (kind !== "camera" && !navigator.geolocation)
      throw new Error("مرورگر از موقعیت مکانی پشتیبانی نمی‌کند.");
    if (kind !== "gps" && !navigator.mediaDevices?.getUserMedia)
      throw new Error("مرورگر از دسترسی دوربین پشتیبانی نمی‌کند.");
  }

  async function getFreshPosition(): Promise<GeolocationPosition> {
    const position = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
    });
    if (mounted.current) setGps(`دقت: ${Math.round(position.coords.accuracy)} متر`);
    return position;
  }

  async function openCamera() {
    const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640 }, audio: false });
    if (!mounted.current || document.hidden) {
      media.getTracks().forEach(t => t.stop());
      throw new Error("صفحه بسته شده است.");
    }
    stream.current = media;
    setCameraOn(true);
    setCamera("مجاز و قابل دسترسی");
  }

  function releaseCamera() {
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    if (mounted.current) setCameraOn(false);
  }

  function captureLabFrame(): string {
    const element = video.current;
    if (!mounted.current || !element || !stream.current || !element.videoWidth || !element.videoHeight || element.readyState < 2) {
      throw new Error("تصویر دوربین آماده نیست؛ دوباره آزمایش کنید.");
    }
    const scale = Math.min(1, 640 / Math.max(element.videoWidth, element.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(element.videoWidth * scale);
    canvas.height = Math.round(element.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("پردازش تصویر در دسترس نیست.");
    ctx.drawImage(element, 0, 0, canvas.width, canvas.height);
    const encoded = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
    canvas.width = 0; canvas.height = 0;
    if (!encoded) throw new Error("تصویر دریافت نشد.");
    return encoded;
  }

  async function testFaceLab() {
    if (pending.current || !diagnosticsEnabled || !labConsent) return;
    pending.current = true;
    setBusy(true);
    setLabResult(null);
    try {
      ensureHardware("camera");
      if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) {
        throw new Error("آزمایش چهره فقط از localhost روی کامپیوتر مجاز است.");
      }
      await openCamera();
      if (!video.current || !stream.current) throw new Error("دوربین آماده نیست.");
      video.current.srcObject = stream.current;
      await video.current.play();
      setStatus("آزمایش چهره: مستقیم به دوربین نگاه کنید؛ تصویر اول تا ۲ ثانیه دیگر.");
      await new Promise<void>(resolve => setTimeout(resolve, 2000));
      const referenceImageBase64 = captureLabFrame();
      setStatus("تصویر اول دریافت شد؛ کمی زاویه سر را تغییر دهید. تصویر دوم تا ۳ ثانیه دیگر.");
      await new Promise<void>(resolve => setTimeout(resolve, 3000));
      const sampleImageBase64 = captureLabFrame();
      releaseCamera();
      setStatus("در حال بررسی کیفیت و شباهت دو تصویر روی سرور محلی...");
      const result = await post<LabResult>("/api/attendance/local/diagnostics", {
        referenceImageBase64, sampleImageBase64, consentAccepted: true,
      });
      if (mounted.current) {
        setLabResult(result);
        setStatus("آزمایش چهره پایان یافت؛ هیچ تردد یا تصویر مرجعی ثبت نشده است.");
      }
    } catch (error) {
      if (mounted.current) setStatus(error instanceof Error ? error.message : "آزمایش ناموفق بود.");
    } finally {
      releaseCamera();
      pending.current = false;
      if (mounted.current) { setBusy(false); setLabConsent(false); }
    }
  }

  async function testHardware(kind: "gps" | "camera") {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      ensureHardware(kind);
      if (kind === "gps") {
        await getFreshPosition();
      } else {
        await openCamera();
        if (!video.current || !stream.current) throw new Error("نمایشگر دوربین آماده نیست.");
        video.current.srcObject = stream.current;
        await video.current.play();
        if (mounted.current) setStatus("تصویر زنده دوربین؛ پس از ۵ ثانیه خودکار بسته می‌شود.");
        await new Promise<void>(resolve => setTimeout(resolve, 5000));
      }
      if (mounted.current) setStatus("آزمایش موفق بود؛ هیچ ترددی ثبت نشده است.");
    } catch (error) {
      let message: string;
      if (error instanceof Error && error.name === "Error") {
        message = error.message;
      } else if (kind === "gps") {
        const code = (error as GeolocationPositionError | null)?.code;
        message = code === 1 ? "GPS (1): مجوز موقعیت مکانی رد شده است؛ مجوز سایت و گوشی را بررسی کنید."
          : code === 2 ? "GPS (2): موقعیت در دسترس نیست؛ Location گوشی و دریافت سیگنال را بررسی کنید."
          : code === 3 ? "GPS (3): مهلت دریافت موقعیت تمام شد؛ در فضای باز دوباره امتحان کنید."
          : "GPS: دریافت موقعیت ناموفق بود.";
      } else {
        const name = (error as { name?: string } | null)?.name ?? "UnknownError";
        message = `Camera (${name}): مجوز دوربین، تنظیمات گوشی و آزاد بودن دوربین را بررسی کنید.`;
      }
      if (mounted.current) {
        if (kind === "gps") setGps(message); else setCamera(message);
        setStatus(message);
      }
    } finally {
      releaseCamera();
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function capture(action: "CHECK_IN" | "CHECK_OUT") {
    if (pending.current || !ready) return;
    setOutcome("idle");
    pending.current = true;
    setBusy(true);
    try {
      ensureHardware();
      // Ask for permissions before the short-lived server challenge.
      setStatus("در حال بررسی مجوزهای گوشی...");
      await openCamera();
      const initialPosition = await getFreshPosition();
      if (!validGpsAccuracy(initialPosition.coords.accuracy)) throw new Error(`خطای GPS ${Math.round(initialPosition.coords.accuracy)} متر است؛ حداکثر ${MAX_GPS_ACCURACY_METERS} متر مجاز است.`);
      if (!mounted.current) return;
      const c = await post<Challenge>("/api/attendance/challenges", { action });
      const s = await post<{ sessionToken: string }>("/api/attendance/local/session", { challengeId: c.challengeId, nonce: c.nonce });
      if (!mounted.current || !video.current || !stream.current) throw new Error("دوربین آماده نیست.");
      setStatus("در حال دریافت تصاویر دوربین؛ مستقیم نگاه کنید.");
      video.current.srcObject = stream.current;
      await video.current.play();
      await new Promise(resolve => setTimeout(resolve, 600));
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise(resolve => setTimeout(resolve, 900));
        if (!mounted.current || !video.current || !stream.current) throw new Error("دوربین بسته شده است.");
        setStatus(`در حال دریافت تصویر ${i + 1} از ۳؛ مستقیم به دوربین نگاه کنید.`);
        const frameBase64 = captureLabFrame();
        await post("/api/attendance/local/frame", { sessionToken: s.sessionToken, challengeId: c.challengeId, nonce: c.nonce, frameBase64 }, AbortSignal.timeout(15000));
      }
      // Request fresh coordinates AFTER the camera sequence, not a cached initial fix.
      releaseCamera();
      const fresh = await getFreshPosition();
      if (!mounted.current) return;
      const p: Position = { latitude: fresh.coords.latitude, longitude: fresh.coords.longitude, accuracyMeters: fresh.coords.accuracy, timestamp: fresh.timestamp };
      if (!freshGps(p.timestamp, Date.now())) throw new Error("موقعیت مکانی تازه در دسترس نیست؛ دوباره تلاش کنید.");
      if (!validGpsAccuracy(p.accuracyMeters)) throw new Error(`خطای GPS ${Math.round(p.accuracyMeters)} متر است؛ حداکثر ${MAX_GPS_ACCURACY_METERS} متر مجاز است.`);
      setStatus("در حال تطبیق چهره و ثبت تردد در سرور…");
      const result = await post<{ leaveReturn?: { status: string; refundedMinutes?: number } }>(`/api/attendance/challenges/${encodeURIComponent(c.challengeId)}/verify`, {
        nonce: c.nonce, latitude: p.latitude, longitude: p.longitude,
        accuracyMeters: p.accuracyMeters, gpsTimestamp: p.timestamp, liveSessionToken: s.sessionToken,
      });
      const early = result.leaveReturn;
      setOutcome("success");
      setStatus(early?.status === "APPLIED" ? `حضور ثبت شد؛ ${early.refundedMinutes ?? 0} دقیقه به مانده مرخصی برگشت.` : early?.status === "REVIEW_REQUIRED" ? "حضور ثبت شد؛ بازگشت زودهنگام از مرخصی نیازمند بررسی منابع انسانی است." : action === "CHECK_IN" ? "ورود با موفقیت ثبت شد." : "خروج با موفقیت ثبت شد.");
    } catch (error) {
      if (mounted.current) { setOutcome("error"); setStatus(error instanceof Error ? error.message : "ثبت حضور ناموفق بود؛ مجوزهای گوشی و اتصال را بررسی کنید."); }
    } finally {
      releaseCamera();
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const panel = "rounded-2xl border border-slate-200/80 bg-white shadow-sm [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:bg-[#151c38]";
  const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-blue-500/10 disabled:opacity-50 [[data-theme=dark]_&]:border-white/10 [[data-theme=dark]_&]:text-slate-200";
  const conditions = [
    { label: "انتصاب سازمانی", value: readiness?.assignment ? "فعال" : "تعریف نشده", ok: !!readiness?.assignment, Icon: ShieldCheck },
    { label: "محل خدمت", value: readiness?.locationName ?? "تعریف نشده", ok: readiness?.radius != null, Icon: Building2 },
    { label: "محدوده مجاز", value: readiness?.radius == null ? "تنظیم نشده" : `${readiness.radius.toLocaleString("fa-IR")} متر`, ok: readiness?.radius != null, Icon: MapPin },
    { label: "مرجع چهره", value: readiness?.face ? "ثبت شده" : "نیازمند ثبت منابع انسانی", ok: !!readiness?.face, Icon: ScanFace },
  ];
  return <main dir="rtl" className="mx-auto w-full max-w-6xl space-y-5 p-3 text-slate-900 sm:p-6 [[data-theme=dark]_&]:text-slate-100">
    <header className={`${panel} flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6`}>
      <div className="flex items-center gap-3"><div className="rounded-2xl bg-blue-500/10 p-3 text-blue-500"><ScanFace size={30}/></div><div><p className="text-xs font-semibold text-blue-500">پرسنلی / حضور و غیاب</p><h1 className="mt-1 text-xl font-bold sm:text-2xl">ثبت ورود و خروج من</h1><p className="mt-1 text-sm text-slate-500 [[data-theme=dark]_&]:text-slate-400">ثبت تردد با موقعیت مکانی و تطبیق چهره</p></div></div>
      <Link href="/attendance/my" className={secondary}><CalendarDays size={18}/> کارکرد و ترددهای من</Link>
    </header>
    {canPunch && <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">{conditions.map(({label,value,ok,Icon})=><article key={label} className={`${panel} min-w-0 p-4`}><div className="flex items-center justify-between gap-2"><Icon size={20} className="text-blue-500"/>{ok?<CheckCircle2 size={17} className="text-emerald-500"/>:<AlertCircle size={17} className="text-amber-500"/>}</div><p className="mt-3 text-xs text-slate-500 [[data-theme=dark]_&]:text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-bold sm:text-base">{value}</p></article>)}</section>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className={`${panel} space-y-4 p-4 sm:p-6`}>
        <div className="flex items-center justify-between gap-2"><h2 className="font-bold">ثبت تردد</h2><span className={`rounded-full px-3 py-1 text-xs font-semibold ${ready?"bg-emerald-500/10 text-emerald-600 [[data-theme=dark]_&]:text-emerald-300":"bg-amber-500/10 text-amber-600 [[data-theme=dark]_&]:text-amber-300"}`}>{ready?"آماده ثبت":"پیش‌نیاز ناقص"}</span></div>
        <div className="relative mx-auto flex aspect-[4/3] max-h-80 w-full items-center justify-center overflow-hidden rounded-2xl bg-slate-950 text-slate-400">
          <video ref={video} playsInline muted aria-label="پیش‌نمایش دوربین" className={`absolute inset-0 h-full w-full object-contain ${cameraOn?"":"invisible"}`}/>
          {!cameraOn && <div className="flex flex-col items-center gap-3 px-5 text-center"><ScanFace size={64} strokeWidth={1}/><p className="text-sm">دوربین فقط هنگام ثبت یا آزمایش فعال می‌شود.</p></div>}
          {cameraOn && <div aria-hidden className="pointer-events-none absolute inset-[14%] rounded-[30%] border-2 border-dashed border-blue-400/75"/>}
        </div>
        <div role="status" aria-live="polite" className={`flex items-center gap-2 rounded-xl p-3 text-sm ${outcome==="success"?"bg-emerald-500/10 text-emerald-600 [[data-theme=dark]_&]:text-emerald-300":outcome==="error"?"bg-rose-500/10 text-rose-600 [[data-theme=dark]_&]:text-rose-300":"bg-blue-500/10 text-blue-600 [[data-theme=dark]_&]:text-blue-300"}`}>{busy?<Loader2 size={18} className="shrink-0 animate-spin"/>:outcome==="success"?<CheckCircle2 size={18}/>:<AlertCircle size={18}/>}<span>{status}</span></div>
        {canPunch && <div className="grid grid-cols-2 gap-3">
          <button type="button" disabled={busy || !ready} onClick={() => void capture("CHECK_IN")} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-4 font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"><LogIn size={21}/> ثبت ورود</button>
          <button type="button" disabled={busy || !ready} onClick={() => void capture("CHECK_OUT")} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-4 font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"><LogOut size={21}/> ثبت خروج</button>
        </div>}
        {!ready && <p className="text-sm text-amber-600 [[data-theme=dark]_&]:text-amber-300">{!operationalEnabled?"ثبت عملیاتی در تنظیمات سرور غیرفعال است.":"انتصاب، محل خدمت، مجوز و مرجع چهره باید تکمیل شوند."}</p>}
        <p className="text-xs leading-6 text-slate-500 [[data-theme=dark]_&]:text-slate-400">تطبیق با مرجع و GPS انجام می‌شود؛ تشخیص زنده بودن یا جعل تصویر انجام نمی‌شود. در صورت مشکل در ثبت، با منابع انسانی برای ثبت جایگزین هماهنگ کنید.</p>
      </section>
      <aside className="space-y-4">
        <section className={`${panel} space-y-4 p-5`}><h2 className="flex items-center gap-2 font-bold"><Smartphone size={20} className="text-blue-500"/> وضعیت دستگاه</h2>
          <div className="flex items-center gap-3"><MapPin size={20} className="shrink-0 text-blue-500"/><div className="min-w-0"><p className="text-sm font-bold">موقعیت مکانی</p><p className="text-xs text-slate-500 [[data-theme=dark]_&]:text-slate-400">{gpsSupported === false ? "پشتیبانی نمی‌شود" : gps}</p></div></div>
          <div className="flex items-center gap-3"><Camera size={20} className="shrink-0 text-blue-500"/><div className="min-w-0"><p className="text-sm font-bold">دوربین</p><p className="text-xs text-slate-500 [[data-theme=dark]_&]:text-slate-400">{camera}</p></div></div>
          <div className="grid grid-cols-2 gap-2"><button type="button" disabled={busy} onClick={() => void testHardware("gps")} className={secondary}>آزمایش GPS</button><button type="button" disabled={busy} onClick={() => void testHardware("camera")} className={secondary}>آزمایش دوربین</button></div>
        </section>
        <details className={`${panel} p-5 text-sm leading-7`}><summary className="cursor-pointer font-bold">راهنمای نصب روی گوشی</summary><p className="mt-2">اندروید: Chrome ← Install app. آیفون: Safari ← Share ← Add to Home Screen. اتصال HTTPS معتبر و آنلاین لازم است.</p></details>
      </aside>
    </div>
    {diagnosticsEnabled && <details className={`${panel} p-4 space-y-3`}><summary className="cursor-pointer text-sm font-bold">ابزار فنی مدیر — آزمایش تطبیق</summary>
      <h2 className="font-semibold">آزمایش محلی موتور چهره (PC)</h2>
      <p className="text-xs">دو تصویر از خودتان به سرویس خصوصی برای مقایسه آزمایشی ارسال می‌شود. تصویر و بردار ویژگی در این مسیر ذخیره نمی‌شوند. این آزمایش احراز هویت یا تشخیص زنده بودن نیست.</p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={labConsent} disabled={busy} onChange={event => setLabConsent(event.target.checked)} />
        با پردازش موقت دو تصویر از چهره خودم برای آزمایش موافقم.
      </label>
      <button type="button" disabled={busy || !labConsent} onClick={() => void testFaceLab()} className="w-full rounded-lg bg-sky-700 px-3 py-3 text-sm text-white disabled:opacity-50">آزمایش تشخیص و تطبیق چهره</button>
      {labResult && <div className="space-y-2 text-sm" role="status">
        {([ ["تصویر اول", labResult.reference], ["تصویر دوم", labResult.sample] ] as const).map(([label, quality]) => <div key={label} className="rounded-lg border p-2">
          <p>{label}: تعداد چهره {quality.faceCount} — {quality.qualityOk ? "کیفیت مناسب آزمایشی" : quality.issues.map(issue => labIssues[issue] ?? issue).join("، ")}</p>
          <p className="text-xs">روشنایی: {quality.brightness ?? "—"} | وضوح: {quality.sharpness ?? "—"}</p>
        </div>)}
        <p>شباهت کسینوسی: <b dir="ltr">{labResult.cosineSimilarity === null ? "—" : labResult.cosineSimilarity.toFixed(4)}</b> (از ۱- تا ۱؛ نه درصد اطمینان)</p>
        <p className="text-amber-600 dark:text-amber-400">Liveness تأیید نشده؛ مجوز ثبت تردد صادر نشده است.</p>
      </div>}
    </details>}
  </main>;
}
