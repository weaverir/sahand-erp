/** Phase 27: maintenance tickets are evidence and an ERP availability gate, not machine controls. */
export const MAINTENANCE_VIEW = "production.maintenance.view";
export const MAINTENANCE_REQUEST = "production.maintenance.request";
export const MAINTENANCE_WORK = "production.maintenance.work";
export const MAINTENANCE_RELEASE = "production.maintenance.release";
export const MAINTENANCE_STATUSES = ["OPEN", "IN_PROGRESS", "AWAITING_RELEASE", "CLOSED"] as const;
export type MaintenanceStatus = typeof MAINTENANCE_STATUSES[number];
export type MaintenanceKind = "CORRECTIVE" | "PREVENTIVE";
export type MaintenanceAction = "START" | "COMPLETE" | "RETURN" | "RESET" | "RELEASE";
export type MaintenanceCommand = { action: "REQUEST"; machineId: string; kind: MaintenanceKind; note: string } | { action: MaintenanceAction; ticketId: string; expectedRevision: number; note: string };
export class MaintenanceError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "MaintenanceError"; }
}
function bad(message: string): never { throw new MaintenanceError(message, 400); }
function id(v: unknown): string { if (typeof v !== "string" || !/^[a-zA-Z0-9_-]{5,128}$/.test(v)) bad("شناسه نامعتبر است."); return v; }
function note(v: unknown): string { if (typeof v !== "string" || v.trim().length < 3 || v.trim().length > 1000) bad("شرح باید بین ۳ تا ۱۰۰۰ نویسه باشد."); return v.trim(); }
function object(v: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) bad("بدنه درخواست نامعتبر است.");
  const obj = v as Record<string, unknown>;
  if (Object.keys(obj).some(k => !allowed.includes(k))) bad("فیلد ناشناس مجاز نیست.");
  return obj;
}
export function parseMaintenanceCommand(raw: unknown): MaintenanceCommand {
  const obj = object(raw, ["action", "machineId", "kind", "ticketId", "expectedRevision", "note"]);
  if (obj.action === "REQUEST") {
    object(obj, ["action", "machineId", "kind", "note"]);
    if (obj.kind !== "CORRECTIVE" && obj.kind !== "PREVENTIVE") bad("نوع تعمیر نامعتبر است.");
    return { action: "REQUEST", machineId: id(obj.machineId), kind: obj.kind, note: note(obj.note) };
  }
  object(obj, ["action", "ticketId", "expectedRevision", "note"]);
  if (obj.action !== "START" && obj.action !== "COMPLETE" && obj.action !== "RETURN" && obj.action !== "RESET" && obj.action !== "RELEASE") bad("عملیات تعمیرات نامعتبر است.");
  if (typeof obj.expectedRevision !== "number" || !Number.isInteger(obj.expectedRevision) || obj.expectedRevision < 1 || obj.expectedRevision >= 2147483647) bad("نسخه درخواست نامعتبر است.");
  return { action: obj.action, ticketId: id(obj.ticketId), expectedRevision: obj.expectedRevision, note: note(obj.note) };
}
export function maintenancePermission(action: MaintenanceCommand["action"]) {
  if (action === "REQUEST") return MAINTENANCE_REQUEST;
  if (action === "START" || action === "COMPLETE") return MAINTENANCE_WORK;
  return MAINTENANCE_RELEASE;
}
export function maintenanceTransition(current: { status: MaintenanceStatus; revision: number; technicianUserId: string | null; requestedByUserId: string }, action: Exclude<MaintenanceCommand, {action:"REQUEST"}>, actor: string, participated: boolean) {
  if (current.revision !== action.expectedRevision) throw new MaintenanceError("نسخه درخواست تغییر کرده است؛ دوباره بارگذاری کنید.");
  if (current.status === "CLOSED") throw new MaintenanceError("پرونده تعمیر بسته شده است.");
  if ((current.status === "OPEN") !== (current.technicianUserId === null)) throw new MaintenanceError("وضعیت مسئول تعمیر ناسازگار است.");
  if (action.action === "START" && current.status === "OPEN") return { status: "IN_PROGRESS" as const, technicianUserId: actor };
  if (action.action === "COMPLETE" && current.status === "IN_PROGRESS") {
    if (current.technicianUserId !== actor) throw new MaintenanceError("فقط تکنسین فعلی می‌تواند پایان تعمیر را ثبت کند.", 403);
    return { status: "AWAITING_RELEASE" as const, technicianUserId: actor };
  }
  if (((action.action === "RETURN" || action.action === "RELEASE") && current.status === "AWAITING_RELEASE") || (action.action === "RESET" && current.status === "IN_PROGRESS")) {
    if (participated || actor === current.requestedByUserId || actor === current.technicianUserId) throw new MaintenanceError("تصمیم بازگشت به تولید یا ارجاع مجدد باید مستقل از درخواست‌کننده و تمام تکنسین‌های پرونده باشد.", 403);
    if (action.action === "RELEASE") return { status: "CLOSED" as const, technicianUserId: current.technicianUserId };
    return { status: "OPEN" as const, technicianUserId: null };
  }
  throw new MaintenanceError("این تغییر در وضعیت فعلی مجاز نیست.");
}
export function parseMaintenanceQuery(p: URLSearchParams) {
  const keys = [...p.keys()];
  if (keys.some(k => !["machineId", "status", "page", "ticketId", "eventPage"].includes(k)) || new Set(keys).size !== keys.length) bad("فیلتر نامعتبر است.");
  const pageNumber = (key: string) => { const s = p.get(key) ?? "1"; if (!/^[1-9][0-9]{0,2}$/.test(s) || Number(s) > 200) bad("شماره صفحه نامعتبر است."); return Number(s); };
  const status = p.get("status") ?? "OPEN_CASES";
  if (status !== "ALL" && status !== "OPEN_CASES" && !MAINTENANCE_STATUSES.includes(status as MaintenanceStatus)) bad("وضعیت فیلتر نامعتبر است.");
  const machineId = p.get("machineId"); const ticketId = p.get("ticketId");
  if (p.has("eventPage") && !ticketId) bad("برای تاریخچه، شناسه پرونده لازم است.");
  return { status: status as MaintenanceStatus | "ALL" | "OPEN_CASES", machineId: machineId ? id(machineId) : null, page: pageNumber("page"), ticketId: ticketId === null ? null : id(ticketId), eventPage: pageNumber("eventPage") };
}
