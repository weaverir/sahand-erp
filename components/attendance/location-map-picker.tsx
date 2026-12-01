"use client";
import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { mapPoint, project, unproject, radiusPixels, MAP_LAT_LIMIT, type MapPoint } from "@/modules/attendance/location-map-math";

const WIDTH = 768, HEIGHT = 512;
const initialCenter = { lat: 32.5, lng: 53.5 }; // Iran overview, not a selected workplace.
const tileTemplate = process.env.NEXT_PUBLIC_ATTENDANCE_MAP_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const button = "rounded-lg border border-slate-400/40 px-3 py-2 text-sm disabled:opacity-50";
export default function LocationMapPicker({ point, radius, disabled, onPick }: { point: MapPoint | null; radius: number; disabled: boolean; onPick: (point: MapPoint) => void }) {
  const [enabled, setEnabled] = useState(false);
  const [center, setCenter] = useState<MapPoint>(point ?? initialCenter);
  const [zoom, setZoom] = useState(point ? 18 : 5);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<string[]>([]);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const world = 256 * 2 ** zoom;
  const c = project(center, zoom), left = c.x - WIDTH / 2, top = c.y - HEIGHT / 2;
  const tiles = [];
  if (enabled) for (let y = Math.floor(top / 256); y <= Math.floor((top + HEIGHT) / 256); y++) {
    if (y < 0 || y >= 2 ** zoom) continue;
    for (let x = Math.floor(left / 256); x <= Math.floor((left + WIDTH) / 256); x++) {
      const tx = ((x % (2 ** zoom)) + 2 ** zoom) % (2 ** zoom);
      tiles.push({ key: `${zoom}/${x}/${y}`, url: tileTemplate.replace("{z}", String(zoom)).replace("{x}", String(tx)).replace("{y}", String(y)), x: x * 256 - left, y: y * 256 - top });
    }
  }
  const ready = tiles.length > 0 && tiles.every(t => loaded.includes(t.key));
  const p = point && Math.abs(point.lat) <= MAP_LAT_LIMIT ? project(point, zoom) : null;
  const markerX = p ? ((p.x - c.x + world / 2 + world) % world) - world / 2 + WIDTH / 2 : 0;
  function move(dx: number, dy: number) { setCenter(unproject(c.x + dx, c.y + dy, zoom)); setFailed(false); }
  function down(e: PointerEvent<SVGSVGElement>) { if (disabled || e.button !== 0 || !e.isPrimary) return; start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; e.currentTarget.setPointerCapture(e.pointerId); }
  function up(e: PointerEvent<SVGSVGElement>) {
    const s = start.current; start.current = null;
    if (!s || s.id !== e.pointerId || disabled) return;
    const r = e.currentTarget.getBoundingClientRect(); if (!r.width || !r.height) return;
    const dx = (e.clientX - s.x) * WIDTH / r.width, dy = (e.clientY - s.y) * HEIGHT / r.height;
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 7) { move(-dx, -dy); return; }
    if (failed || !ready || zoom < 15) return;
    onPick(unproject(left + (e.clientX - r.left) * WIDTH / r.width, top + (e.clientY - r.top) * HEIGHT / r.height, zoom));
  }
  function recenter() { if (point) { setCenter(mapPoint(point.lat, point.lng)); setZoom(18); setFailed(false); } }
  return <section className="space-y-2 rounded-xl border border-slate-400/40 p-3">
    <h2 className="font-bold">انتخاب دستی روی نقشه</h2>
    {!enabled ? <><p className="text-sm opacity-80">نقشه اینترنتی OpenStreetMap فقط با درخواست شما باز می‌شود. ارائه‌دهنده نقشه محدوده نمایشی و IP اتصال را دریافت می‌کند؛ اطلاعات پرسنلی ارسال نمی‌شود. در صورت قطع اینترنت از مختصات دستی استفاده کنید.</p><button type="button" className={button} disabled={disabled} onClick={() => setEnabled(true)}>نمایش نقشه</button></> : <>
      <div className="flex flex-wrap gap-2" dir="ltr">
        <button type="button" className={button} disabled={disabled || zoom >= 19} onClick={() => {setZoom(z=>z+1);setFailed(false);}} aria-label="بزرگ‌نمایی">+</button>
        <button type="button" className={button} disabled={disabled || zoom <= 3} onClick={() => {setZoom(z=>z-1);setFailed(false);}} aria-label="کوچک‌نمایی">−</button>
        <button type="button" className={button} disabled={disabled} onClick={()=>move(-192,0)} aria-label="غرب">←</button><button type="button" className={button} disabled={disabled} onClick={()=>move(0,-128)} aria-label="شمال">↑</button><button type="button" className={button} disabled={disabled} onClick={()=>move(0,128)} aria-label="جنوب">↓</button><button type="button" className={button} disabled={disabled} onClick={()=>move(192,0)} aria-label="شرق">→</button>
        <button type="button" className={button} disabled={disabled || !point || Math.abs(point.lat)>MAP_LAT_LIMIT} onClick={recenter}>مرکز روی مختصات</button>
        <button type="button" className={button} onClick={()=>{setEnabled(false);setLoaded([]);setFailed(false);}}>بستن نقشه</button>
      </div>
      <div dir="ltr" className="relative aspect-[3/2] overflow-hidden rounded-lg bg-slate-300">
        {tiles.map(t => (
          // Direct raster tile requests preserve the provider's HTTP caching and referrer.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={t.key} src={t.url} alt="" draggable={false} referrerPolicy="strict-origin-when-cross-origin" className="pointer-events-none absolute max-w-none select-none" style={{ left: `${t.x / WIDTH * 100}%`, top: `${t.y / HEIGHT * 100}%`, width: `${256 / WIDTH * 100}%`, height: `${256 / HEIGHT * 100}%` }} onLoad={()=>setLoaded(old=>old.includes(t.key)?old:[...old.slice(-63),t.key])} onError={()=>setFailed(true)}/>
        ))}
      <svg aria-label="نقشه انتخاب نقطه مرجع" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="absolute inset-0 block h-full w-full touch-none select-none" style={{ cursor: disabled ? "default" : "crosshair" }} onPointerDown={down} onPointerUp={up} onPointerCancel={()=>{start.current=null;}}>
        <rect width={WIDTH} height={HEIGHT} fill="transparent"/>
        {p && <g pointerEvents="none"><circle cx={markerX} cy={p.y-top} r={radiusPixels(radius, point?.lat ?? 0, zoom)} fill="#2563eb" fillOpacity=".18" stroke="#2563eb" strokeWidth="1.5"/><circle cx={markerX} cy={p.y-top} r="5" fill="#dc2626" stroke="white" strokeWidth="2"/></g>}
      </svg>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>بزرگ‌نمایی {zoom} / 19</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline" dir="ltr">© OpenStreetMap contributors</a></div>
      {failed ? <p role="status" className="text-sm text-amber-600">بخشی از نقشه دریافت نشد؛ برای جلوگیری از انتخاب اشتباه، انتخاب روی نقشه متوقف است. اینترنت یا مختصات دستی را بررسی کنید.</p> : <p className="text-sm">{zoom < 15 ? "برای انتخاب دقیق، ابتدا نقشه را بزرگ کنید." : !ready ? "در حال دریافت نقشه…" : "روی نقطه دلخواه بزنید؛ نشانگر و شعاع نمایش داده می‌شوند. برای جابه‌جایی، نقشه را بکشید."}</p>}
    </>}
  </section>;
}
