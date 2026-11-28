export class BatchTraceError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) { super(message); this.statusCode = statusCode; }
}
export const TRACE_PERMISSIONS = ["warehouse.stock.view", "items.items.view"] as const;
export const TRACE_LIMITS = { batches: 100, balances: 1000, movements: 5000, reservations: 2000 } as const;
export function parseBatchTraceQuery(p: URLSearchParams) {
  for (const key of p.keys()) if (!["sku", "batch"].includes(key) || p.getAll(key).length !== 1) throw new BatchTraceError("فیلتر نامعتبر است.", 400);
  const sku = p.get("sku")?.trim() ?? "", batch = p.get("batch")?.trim() ?? "";
  if (sku.length > 120 || batch.length > 160 || [...(sku + batch)].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) || (!sku && batch)) throw new BatchTraceError("کد کالا یا شماره بچ نامعتبر است.", 400);
  return { sku, batch };
}
export function assertTraceLimit(length: number, max: number) {
  if (length > max) throw new BatchTraceError("تعداد سوابق بیش از سقف گزارش است؛ جمع ناقص نمایش داده نمی‌شود. در فهرست بچ‌ها شماره دقیق بچ را وارد کنید.", 422);
}
const counted = new Set(["PIECE", "BOX", "ROLL", "SET"]);
const units = new Set([...counted, "METER", "KILOGRAM", "GRAM", "LITER"]);
function quantity(raw: string, unit: string, positive = false): bigint {
  if (!units.has(unit) || !/^\d{1,14}(?:\.\d{1,4})?$/.test(raw)) throw new BatchTraceError("مقدار یا واحد سابقه نامعتبر است.");
  const [whole, fraction = ""] = raw.split(".");
  const n = BigInt(whole) * BigInt(10000) + BigInt(fraction.padEnd(4, "0"));
  if ((positive && n === BigInt(0)) || (counted.has(unit) && n % BigInt(10000) !== BigInt(0))) throw new BatchTraceError("مقدار سابقه نامعتبر است.");
  return n;
}
function format(n: bigint) {
  const sign = n < BigInt(0) ? "-" : "", abs = n < BigInt(0) ? -n : n;
  const fraction = String(abs % BigInt(10000)).padStart(4, "0").replace(/0+$/, "");
  return `${sign}${abs / BigInt(10000)}${fraction ? `.${fraction}` : ""}`;
}
type Identity = { id: string; itemId: string; batchId: string | null; quantity: string };
type Balance = Identity & { locationId: string; status: string };
type Reservation = Identity & { locationId: string; isActive: boolean };
type Movement = Identity & { sourceLocationId: string | null; destinationLocationId: string | null; movementType: string; status: string; postedAt: string | null };
type Position = { available: bigint; quarantine: bigint; blocked: bigint; reserved: bigint; incoming: bigint; outgoing: bigint; ledgerRunning: bigint; negativeHistory: boolean };
const empty = (): Position => ({ available: BigInt(0), quarantine: BigInt(0), blocked: BigInt(0), reserved: BigInt(0), incoming: BigInt(0), outgoing: BigInt(0), ledgerRunning: BigInt(0), negativeHistory: false });
export function reconcileBatch(input: { itemId: string; batchId: string; unit: string; qualityStatus: string; balances: Balance[]; movements: Movement[]; reservations: Reservation[] }) {
  if (!units.has(input.unit) || !["PENDING", "APPROVED", "REJECTED"].includes(input.qualityStatus)) throw new BatchTraceError("هویت بچ نامعتبر است.");
  assertTraceLimit(input.balances.length, TRACE_LIMITS.balances); assertTraceLimit(input.movements.length, TRACE_LIMITS.movements); assertTraceLimit(input.reservations.length, TRACE_LIMITS.reservations);
  const positions = new Map<string, Position>();
  const at = (id: string) => { if (!id) throw new BatchTraceError("محل سابقه نامعتبر است."); let p = positions.get(id); if (!p) { p = empty(); positions.set(id, p); } return p; };
  const check = (rows: Identity[]) => { const ids = new Set<string>(); for (const r of rows) { if (!r.id || ids.has(r.id) || r.itemId !== input.itemId || r.batchId !== input.batchId) throw new BatchTraceError("سابقه تکراری یا متعلق به کالای دیگری است."); ids.add(r.id); } };
  check(input.balances); check(input.movements); check(input.reservations);
  const balanceKeys = new Set<string>();
  for (const b of input.balances) {
    const key = JSON.stringify([b.locationId, b.status]);
    if (balanceKeys.has(key)) throw new BatchTraceError("مانده تکراری برای محل و وضعیت وجود دارد."); balanceKeys.add(key);
    const p = at(b.locationId), n = quantity(b.quantity, input.unit);
    if (b.status === "AVAILABLE") p.available += n;
    else if (b.status === "QUARANTINE") p.quarantine += n;
    else if (b.status === "BLOCKED") p.blocked += n;
    else throw new BatchTraceError("وضعیت مانده نامعتبر است.");
  }
  for (const r of input.reservations) { if (!r.isActive) throw new BatchTraceError("رزرو غیرفعال در گزارش فعال وجود دارد."); at(r.locationId).reserved += quantity(r.quantity, input.unit, true); }
  // Aggregate equal timestamps before checking running balance; posting order at equal timestamps is unknown.
  const timeline = new Map<string, Map<string, bigint>>();
  for (const m of input.movements) {
    if (m.status !== "POSTED" || !m.postedAt || !Number.isFinite(Date.parse(m.postedAt))) throw new BatchTraceError("گردش فاقد ثبت قطعی یا زمان معتبر است.");
    const s = m.sourceLocationId, d = m.destinationLocationId;
    const incoming = ["RECEIPT", "PRODUCTION_OUTPUT"].includes(m.movementType);
    const outgoing = ["ISSUE", "PRODUCTION_CONSUMPTION", "SALES_SHIPMENT"].includes(m.movementType);
    const flexible = ["ADJUSTMENT", "RETURN", "REVERSAL"].includes(m.movementType);
    if ((!s && !d) || (s && s === d) || (incoming && (s || !d)) || (outgoing && (!s || d)) || (m.movementType === "TRANSFER" && (!s || !d)) || (!incoming && !outgoing && !flexible && m.movementType !== "TRANSFER")) throw new BatchTraceError("جهت گردش ثبت‌شده نامعتبر یا پشتیبانی‌نشده است.");
    const n = quantity(m.quantity, input.unit, true);
    const stamp = new Date(m.postedAt).toISOString();
    let deltas = timeline.get(stamp); if (!deltas) { deltas = new Map(); timeline.set(stamp, deltas); }
    if (s) { at(s).outgoing += n; deltas.set(s, (deltas.get(s) ?? BigInt(0)) - n); }
    if (d) { at(d).incoming += n; deltas.set(d, (deltas.get(d) ?? BigInt(0)) + n); }
  }
  for (const stamp of [...timeline.keys()].sort()) for (const [id, delta] of timeline.get(stamp)!) { const p = at(id); p.ledgerRunning += delta; if (p.ledgerRunning < BigInt(0)) p.negativeHistory = true; }
  const rows = [...positions].sort(([a], [b]) => a.localeCompare(b)).map(([locationId, p]) => {
    const book = p.available + p.quarantine + p.blocked, net = p.incoming - p.outgoing;
    return { locationId, available: format(p.available), quarantine: format(p.quarantine), blocked: format(p.blocked), reserved: format(p.reserved), book: format(book), incoming: format(p.incoming), outgoing: format(p.outgoing), net: format(net), difference: format(book - net), negativeHistory: p.negativeHistory, reservedAboveAvailable: p.reserved > p.available, qualityConflict: (input.qualityStatus !== "APPROVED" && p.available > BigInt(0)) };
  });
  const total = [...positions.values()].reduce((a,p)=>({book:a.book+p.available+p.quarantine+p.blocked,net:a.net+p.incoming-p.outgoing,reserved:a.reserved+p.reserved}),{book:BigInt(0),net:BigInt(0),reserved:BigInt(0)});
  return { rows, book:format(total.book), net:format(total.net), difference:format(total.book-total.net), reserved:format(total.reserved), matching: rows.length > 0 && input.movements.length > 0 && rows.every(r=>r.difference === "0" && !r.negativeHistory), hasMovements:input.movements.length>0 };
}
