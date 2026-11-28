export const TELEMETRY_VIEW = "production.telemetry.view";
export const TELEMETRY_CONFIGURE = "production.telemetry.configure";
export const DEVICE_STATES = ["RUNNING", "IDLE", "FAULT", "UNKNOWN"] as const;
export type DeviceState = typeof DEVICE_STATES[number];
export class TelemetryError extends Error {
  constructor(message: string, public readonly statusCode = 400) { super(message); }
}
const fail = (message: string, status = 400): never => { throw new TelemetryError(message, status); };
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("درخواست نامعتبر است.");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || keys.some(k => !Object.hasOwn(row,k))) return fail("فیلدهای درخواست نامعتبر است.");
  return row;
}
function integer(value: unknown, min: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > 2147483646) return fail("عدد نامعتبر است.");
  return value;
}
function identifier(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(value)) return fail("شناسه دستگاه نامعتبر است.");
  return value;
}
export function parseTelemetryConfig(raw: unknown) {
  const row = object(raw,["action","machineId","expectedRevision","note"]);
  if (row.action !== "ISSUE" && row.action !== "REVOKE") return fail("عملیات نامعتبر است.");
  if (typeof row.note !== "string" || row.note.trim().length < 3 || row.note.trim().length > 500) return fail("دلیل معتبر لازم است.");
  return {action:row.action,machineId:identifier(row.machineId),expectedRevision:integer(row.expectedRevision,0),note:row.note.trim()} as const;
}
export function parseTelemetry(raw: unknown) {
  const row = object(raw,["machineId","sequence","observedAt","state","counter"]);
  if (typeof row.observedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.observedAt)) return fail("زمان UTC نامعتبر است.");
  const observedAt = new Date(row.observedAt);
  if (!Number.isFinite(observedAt.getTime()) || observedAt.toISOString() !== row.observedAt) return fail("زمان نامعتبر است.");
  if (!DEVICE_STATES.includes(row.state as DeviceState)) return fail("وضعیت گزارش دستگاه نامعتبر است.");
  return {machineId:identifier(row.machineId),sequence:integer(row.sequence,1),observedAt,state:row.state as DeviceState,counter:row.counter===null?null:integer(row.counter,0)};
}
export function parseBearer(header: string|null): string {
  if (!header || !/^Bearer [a-f0-9]{64}$/.test(header)) return fail("احراز هویت دستگاه ناموفق بود.",401);
  return header.slice(7);
}
export type Reading = ReturnType<typeof parseTelemetry>;
export type PreviousReading = { lastSequence:number|null; observedAt:Date|null; receivedAt:Date|null; state:DeviceState|null; counter:number|null };
export function readingDecision(previous:PreviousReading,input:Reading,now:Date): "ACCEPT"|"DUPLICATE" {
  const t=now.getTime(), observed=input.observedAt.getTime();
  if (!Number.isFinite(t) || observed<t-120000 || observed>t+30000) return fail("زمان نمونه خارج از محدوده مجاز است.",409);
  if (previous.lastSequence!==null) {
    if (!previous.observedAt || !previous.receivedAt || !previous.state) return fail("سابقه نمونه ناسازگار است.",409);
    if (input.sequence===previous.lastSequence) {
      if (input.observedAt.getTime()===previous.observedAt.getTime() && input.state===previous.state && input.counter===previous.counter) return "DUPLICATE";
      return fail("شماره نمونه تکراری با محتوای متفاوت است.",409);
    }
    if (input.sequence<previous.lastSequence || observed<=previous.observedAt.getTime()) return fail("نمونه قدیمی یا خارج از ترتیب است.",409);
    if (t-previous.receivedAt.getTime()<5000) return fail("فاصله ارسال نمونه حداقل پنج ثانیه است.",429);
  }
  // Counter is a raw observation, never a delta or verified output; reset is allowed.
  return "ACCEPT";
}
export function connectionState(row:{enabled:boolean;receivedAt:Date|null;observedAt:Date|null}|null,now:Date) {
  if (!row) return "MANUAL" as const;
  if (!row.enabled) return "DISABLED" as const;
  if (!row.receivedAt || !row.observedAt) return "WAITING" as const;
  return now.getTime()-row.receivedAt.getTime()>90000 || now.getTime()-row.observedAt.getTime()>90000 ? "STALE" as const : "RECENT" as const;
}
export async function readTelemetryJson(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json") return fail("نوع محتوا باید JSON باشد.",415);
  const length=request.headers.get("content-length");
  if (length!==null && (!/^\d+$/.test(length) || Number(length)>4096)) return fail("حجم درخواست بیش از حد مجاز است.",413);
  if (!request.body) return fail("بدنه درخواست لازم است.");
  const reader=request.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  try { while(true){ const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return fail("حجم درخواست بیش از حد مجاز است.",413);}chunks.push(value); } }
  finally { reader.releaseLock(); }
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try {return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{return fail("JSON نامعتبر است.");}
}
