/**
 * Pure policy used before creating/approving a BOM. All quantities represent
 * component BASE UNIT per ONE product BASE UNIT. No database or React imports.
 */
export type BomDraftLineInput = {
  componentItemId: string;
  quantity: string;
  wastePercentage: string;
  notes?: string;
};
export type BomDraftInput = {
  productItemId: string;
  notes: string;
  lines: BomDraftLineInput[];
};

export type PolicyResult =
  | { ok: true; value: BomDraftInput }
  | { ok: false; error: string };

const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const decimalPattern = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/;
const counted = new Set(["PIECE", "BOX", "ROLL", "SET"]);

export function decimalIsValid(value: string, positive: boolean): boolean {
  return decimalPattern.test(value) && (!positive || Number(value) > 0);
}

export function isCountedUnit(unit: string): boolean {
  return counted.has(unit);
}

export function parseDraftBom(value: unknown): PolicyResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "داده ساختار محصول معتبر نیست." };
  }
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some((key) => !["productItemId", "notes", "lines"].includes(key))) {
    return { ok: false, error: "فیلد ناشناخته در درخواست BOM." };
  }
  if (typeof row.productItemId !== "string" || !idPattern.test(row.productItemId)) {
    return { ok: false, error: "شناسه محصول نامعتبر است." };
  }
  const notes = row.notes === undefined ? "" : row.notes;
  if (typeof notes !== "string" || notes.length > 1000) {
    return { ok: false, error: "توضیحات BOM بیش از حد طولانی یا نامعتبر است." };
  }
  if (!Array.isArray(row.lines) || row.lines.length < 1 || row.lines.length > 50) {
    return { ok: false, error: "BOM باید ۱ تا ۵۰ ردیف مواد داشته باشد." };
  }
  const lines: BomDraftLineInput[] = [];
  const seen = new Set<string>();
  for (const line of row.lines) {
    if (!line || typeof line !== "object" || Array.isArray(line)) {
      return { ok: false, error: "ساختار یکی از ردیف‌های BOM معتبر نیست." };
    }
    const part = line as Record<string, unknown>;
    if (Object.keys(part).some((key) => !["componentItemId", "quantity", "wastePercentage", "notes"].includes(key))) {
      return { ok: false, error: "فیلد ناشناخته در ردیف مواد." };
    }
    if (typeof part.componentItemId !== "string" || !idPattern.test(part.componentItemId)) {
      return { ok: false, error: "شناسه ماده اولیه معتبر نیست." };
    }
    if (part.componentItemId === row.productItemId || seen.has(part.componentItemId)) {
      return { ok: false, error: "مصرف خود محصول یا تکرار ماده در BOM مجاز نیست." };
    }
    if (typeof part.quantity !== "string" || !decimalIsValid(part.quantity, true)) {
      return { ok: false, error: "مقدار مصرف هر ماده باید عدد مثبت با حداکثر چهار رقم اعشار باشد." };
    }
    if (typeof part.wastePercentage !== "string" ||
        !decimalIsValid(part.wastePercentage, false) || Number(part.wastePercentage) > 100) {
      return { ok: false, error: "درصد پرت باید بین صفر تا ۱۰۰ باشد." };
    }
    const lineNotes = part.notes === undefined ? "" : part.notes;
    if (typeof lineNotes !== "string" || lineNotes.length > 200) {
      return { ok: false, error: "شرح ردیف BOM نامعتبر یا بیش از حد طولانی است." };
    }
    seen.add(part.componentItemId);
    lines.push({
      componentItemId: part.componentItemId,
      quantity: part.quantity,
      wastePercentage: part.wastePercentage,
      notes: lineNotes.trim(),
    });
  }
  return {
    ok: true,
    value: { productItemId: row.productItemId, notes: notes.trim(), lines },
  };
}

export type BomGraphNode = { productItemId: string; componentItemIds: string[] };

/**
 * The initial workflow supports ONE approved BOM per manufactured item.
 * A new approved BOM cannot introduce a cycle in the approved graph.
 * Version replacement/obsolescence is intentionally NOT implemented here.
 */
export function verifyBomApproval(
  candidate: BomGraphNode,
  approved: BomGraphNode[]
): string | null {
  if (approved.some((node) => node.productItemId === candidate.productItemId)) {
    return "برای این محصول قبلاً BOM تأییدشده ثبت شده است. فرآیند بازنگری نسخه هنوز فعال نیست.";
  }
  const graph = new Map<string, string[]>();
  for (const node of approved) {
    if (graph.has(node.productItemId)) {
      return "چند BOM تأییدشده برای یک محصول در سیستم وجود دارد؛ بررسی مدیریتی لازم است.";
    }
    graph.set(node.productItemId, node.componentItemIds);
  }
  graph.set(candidate.productItemId, candidate.componentItemIds);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(itemId: string): boolean {
    if (visiting.has(itemId)) return true;
    if (visited.has(itemId)) return false;
    visiting.add(itemId);
    for (const next of graph.get(itemId) ?? []) {
      if (visit(next)) return true;
    }
    visiting.delete(itemId);
    visited.add(itemId);
    return false;
  }
  return visit(candidate.productItemId)
    ? "این تأیید باعث ایجاد چرخه در BOMهای تأییدشده می‌شود."
    : null;
}

export function quantityFitsUnit(quantity: string, baseUnit: string): boolean {
  return decimalIsValid(quantity, true) &&
    (!isCountedUnit(baseUnit) || /^\d+$/.test(quantity));
}
