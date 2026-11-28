import { formatStockDecimal, parseStockDecimal } from "./stock-availability-policy.ts";
import { planWorkOrderKits, type KitPlanningInput } from "../production/material-kit-plan.ts";

export const KIT_REFERENCE_TYPE = "MATERIAL_KIT";
export const KIT_ISSUE_UNIT_SET = new Set(["PIECE", "BOX", "ROLL", "SET", "METER", "KILOGRAM", "GRAM", "LITER"]);
export const KIT_MEASURED_UNIT_SET = new Set(["METER", "KILOGRAM", "GRAM", "LITER"]);
export const KIT_CODE_PATTERN = /^KIT-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const IDENTIFIER = /^[A-Za-z0-9_-]{5,128}$/;

export interface PrepareKitInput { workOrderId: string; sequence: number; receiverUserId: string; sourceLocationId: string }
export function parsePrepareKitInput(body: unknown): PrepareKitInput {
  if (!body || Array.isArray(body) || typeof body !== "object") throw new Error("داده درخواست معتبر نیست.");
  const obj = body as Record<string, unknown>;
  if (Object.keys(obj).some(key => !["workOrderId", "sequence", "receiverUserId", "sourceLocationId"].includes(key))) throw new Error("فیلد اضافی مجاز نیست.");
  if (!["workOrderId", "receiverUserId", "sourceLocationId"].every(key => typeof obj[key] === "string" && IDENTIFIER.test(obj[key]))) throw new Error("شناسه دستور، انبار یا تحویل‌گیرنده نامعتبر است.");
  if (typeof obj.sequence !== "number" || !Number.isInteger(obj.sequence) || obj.sequence < 1 || obj.sequence > 100) throw new Error("شماره کیت معتبر نیست.");
  return obj as unknown as PrepareKitInput;
}

export function getIssuableKit(input: KitPlanningInput, sequence: number) {
  const plan = planWorkOrderKits(input);
  const kit = plan.kits.find(row => row.sequence === sequence);
  if (!kit) throw new Error("شماره کیت با تعداد دستور تولید سازگار نیست.");
  if (kit.materials.some(row => !KIT_ISSUE_UNIT_SET.has(row.unit))) throw new Error("واحد اندازه‌گیری ناشناخته است و برای کیت پشتیبانی نمی‌شود.");
  return kit;
}

export interface ReserveCandidate { batchId: string; available: string; reserved: string; batchApproved: boolean; active: boolean; measurementVerified?: boolean }
export function allocateMaterialBatches(required: string, unit: string, candidates: ReserveCandidate[], allowIncomplete = false): { batchId: string; quantity: string }[] {
  if (!KIT_ISSUE_UNIT_SET.has(unit)) throw new Error("واحد کالا برای صدور کیت معتبر نیست.");
  const SCALE = BigInt(10000);
  let missing = parseStockDecimal(required);
  if (missing <= BigInt(0) || (!KIT_MEASURED_UNIT_SET.has(unit) && missing % SCALE !== BigInt(0))) throw new Error("مقدار مواد شمارشی باید صحیح و مثبت باشد.");
  const seen = new Set<string>();
  const allocations: {batchId:string;quantity:string}[] = [];
  for (const candidate of candidates) {
    if (!candidate.batchId || seen.has(candidate.batchId)) throw new Error("اطلاعات بچ‌های موجودی تکراری است.");
    seen.add(candidate.batchId);
    const total = parseStockDecimal(candidate.available);
    const reserved = parseStockDecimal(candidate.reserved);
    if (reserved > total) throw new Error("رزروها از موجودی قابل تأیید بیشتر هستند.");
    if (!candidate.batchApproved || !candidate.active || (KIT_MEASURED_UNIT_SET.has(unit) && candidate.measurementVerified !== true)) continue;
    const free = total - reserved;
    if (!KIT_MEASURED_UNIT_SET.has(unit) && free % SCALE !== BigInt(0)) throw new Error("موجودی قطعات شمارشی اعشاری است و باید اصلاح شود.");
    const take = free < missing ? free : missing;
    if (take > BigInt(0)) { allocations.push({batchId:candidate.batchId,quantity:formatStockDecimal(take)}); missing -= take; }
    if (missing === BigInt(0)) break;
  }
  if (missing > BigInt(0) && !allowIncomplete) throw new Error(KIT_MEASURED_UNIT_SET.has(unit) ? "اندازه‌گیری تأییدشده و موجودی آزاد برای این ماده کافی نیست." : "موجودی تأییدشده و آزاد برای ساخت این کیت کافی نیست.");
  return allocations;
}

/** Ensures issuing a reserved kit will not consume another order's active commitments. */
export function assertIssuableBalance(stock: string, allReservations: string, kitQuantity: string) {
  const balance = parseStockDecimal(stock);
  const committed = parseStockDecimal(allReservations);
  const own = parseStockDecimal(kitQuantity);
  if (own <= BigInt(0) || committed < own || committed > balance) throw new Error("موجودی یا رزروهای هم‌زمان تغییر کرده‌اند؛ خروج انبار مسدود شد.");
  return formatStockDecimal(balance - own);
}
