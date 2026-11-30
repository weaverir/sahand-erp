"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Challenge = { challengeId: string; nonce: string; expiresAt: string };
type Position = { latitude: number; longitude: number; accuracyMeters: number; timestamp: number };

async function post<T>(path: string, body: object): Promise<T> {
  const response = await fetch(path, { method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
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

export default function LocalMobileAttendance() {
  const gpsSupported = useSyncExternalStore(
    subscribeToGpsSupport,
    getGpsSupport,
    getServerGpsSupport
  );
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [gps, setGps] = useState("در انتظار GPS");
  const [status, setStatus] = useState("آماده شروع");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(p => {
      setGps(`دقت: ${Math.round(p.coords.accuracy)} متر`);
    }, e => setGps(e.message), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    return () => navigator.geolocation.clearWatch(id);
  }, []);
  useEffect(() => () => stream.current?.getTracks().forEach(t => t.stop()), []);

  async function capture(action: "CHECK_IN" | "CHECK_OUT") {
    setBusy(true);
    try {
      if (!window.isSecureContext || !navigator.geolocation || !navigator.mediaDevices?.getUserMedia)
        throw new Error("برای استفاده از GPS و دوربین، سایت را با HTTPS روی گوشی باز کنید.");
      const c = await post<Challenge>("/api/attendance/challenges", { action });
      const s = await post<{ sessionToken: string }>("/api/attendance/local/session", { challengeId: c.challengeId, nonce: c.nonce });
      setStatus("در حال دریافت تصاویر زنده؛ دوربین را ثابت نگه دارید.");
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640 }, audio: false });
      if (!video.current) throw new Error("دوربین آماده نیست.");
      video.current.srcObject = stream.current;
      await video.current.play();
      const canvas = document.createElement("canvas");
      canvas.width = 480; canvas.height = 360;
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise(resolve => setTimeout(resolve, 850));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("امکان پردازش تصویر نیست.");
        context.drawImage(video.current, 0, 0, canvas.width, canvas.height);
        const frameBase64 = canvas.toDataURL("image/jpeg", 0.72).split(",")[1];
        await post("/api/attendance/local/frame", { sessionToken: s.sessionToken, challengeId: c.challengeId, nonce: c.nonce, frameBase64 });
      }
      // Request fresh coordinates AFTER the camera sequence, not a cached initial fix.
      const fresh = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
      });
      const p: Position = { latitude: fresh.coords.latitude, longitude: fresh.coords.longitude, accuracyMeters: fresh.coords.accuracy, timestamp: fresh.timestamp };
      if (!p || Date.now() - p.timestamp > 10000 || p.accuracyMeters > 25)
        throw new Error("موقعیت مکانی تازه و دقیق در دسترس نیست.");
      const result = await post<{ leaveReturn?: { status: string; refundedMinutes?: number } }>(`/api/attendance/challenges/${encodeURIComponent(c.challengeId)}/verify`, {
        nonce: c.nonce, latitude: p.latitude, longitude: p.longitude,
        accuracyMeters: p.accuracyMeters, gpsTimestamp: p.timestamp, liveSessionToken: s.sessionToken,
      });
      const early = result.leaveReturn;
      setStatus(early?.status === "APPLIED" ? `حضور ثبت شد؛ ${early.refundedMinutes ?? 0} دقیقه به مانده مرخصی برگشت.` : early?.status === "REVIEW_REQUIRED" ? "حضور ثبت شد؛ بازگشت زودهنگام از مرخصی نیازمند بررسی منابع انسانی است." : "حضور توسط سرور ثبت شد.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "ثبت حضور ناموفق بود.");
    } finally {
      stream.current?.getTracks().forEach(t => t.stop()); stream.current = null;
      if (video.current) video.current.srcObject = null;
      setBusy(false);
    }
  }
  return <main dir="rtl" style={{ maxWidth: 480, margin: "auto", padding: 24 }}>
    <h1>سهند | حضور و غیاب داخلی</h1>
    <p role="status">{status}</p><p>{gpsSupported === false ? "GPS پشتیبانی نمی‌شود" : gps}</p>
    <video ref={video} playsInline muted style={{ width: "100%", borderRadius: 12, background: "#222" }} />
    <div style={{ display: "flex", gap: 12 }}>
      <button disabled={busy} onClick={() => void capture("CHECK_IN")}>ثبت ورود</button>
      <button disabled={busy} onClick={() => void capture("CHECK_OUT")}>ثبت خروج</button>
    </div>
    <p>محدوده مجاز حداکثر ۲۵ متر از نقطه ثبت‌شده شرکت است. GPS دقیق و HTTPS لازم است.</p>
    <p>پردازش روی سرور خصوصی است. ثبت حضور تا فعال شدن مدل معتبر Liveness عمداً رد می‌شود.</p>
  </main>;
}
