/** Read-only GROSS BOM explosion. No stock, reservations, or DB mutations. */
export type PreviewUnit = "PIECE" | "METER" | "KILOGRAM" | "GRAM" | "LITER" | "BOX" | "ROLL" | "SET";
export type PreviewKind = "RAW_MATERIAL" | "COMPONENT" | "FINISHED_GOOD" | "SEMI_FINISHED" | "PACKAGING" | "CONSUMABLE";
export interface PreviewItem { id: string; sku: string; name: string; baseUnit: PreviewUnit; itemType: PreviewKind; isActive: boolean }
export interface PreviewBom { id: string; productId: string; version: number; status: "DRAFT" | "ACTIVE" | "ARCHIVED"; outputQuantity: number; outputUnit: PreviewUnit; components: { itemId: string; quantity: number; unit: PreviewUnit; wastePercent: number }[] }
export interface PreviewTreeRow { key: string; depth: number; sku: string; name: string; required: string; unit: PreviewUnit; type: "MAKE" | "BUY" | "UNRESOLVED"; version?: number }
export interface PreviewGrossLine { itemId: string; sku: string; name: string; required: string; unit: PreviewUnit }
export interface PreviewResult { complete: boolean; rows: PreviewTreeRow[]; rawRequirements: PreviewGrossLine[]; issues: string[] }

const SCALE = BigInt(10000);
const PERCENT = BigInt(100) * SCALE;
const countable = new Set<PreviewUnit>(["PIECE", "BOX", "ROLL", "SET"]);
const regex = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/;
function parse(value: string): bigint {
  if (!regex.test(value)) throw new Error("مقدار باید عدد مثبت با حداکثر ۴ رقم اعشار باشد.");
  const [integer, decimals = ""] = value.split(".");
  return BigInt(integer) * SCALE + BigInt(decimals.padEnd(4, "0") || "0");
}
function fromNumber(value: number): bigint {
  if (!Number.isFinite(value) || value < 0) throw new Error("مقدار BOM نامعتبر است.");
  return parse(value.toString());
}
function divUp(a: bigint, b: bigint): bigint { return (a + b - BigInt(1)) / b; }
function unitRound(qty: bigint, unit: PreviewUnit) { return countable.has(unit) ? divUp(qty, SCALE) * SCALE : qty; }
function format(qty: bigint) {
  const fraction = (qty % SCALE).toString().padStart(4, "0").replace(/0+$/, "");
  return `${qty / SCALE}${fraction ? `.${fraction}` : ""}`;
}

export function explodeBomPreview(input: { selectedBom: PreviewBom; boms: PreviewBom[]; items: PreviewItem[]; quantity: string }): PreviewResult {
  const { selectedBom, boms, items } = input;
  const catalog = new Map(items.map(i => [i.id, i]));
  const product = catalog.get(selectedBom.productId);
  if (!product) throw new Error("محصول BOM در کاتالوگ یافت نشد.");
  if (selectedBom.outputQuantity !== 1 || selectedBom.outputUnit !== product.baseUnit) throw new Error("خروجی BOM باید یک واحد پایه محصول باشد.");
  const demand = parse(input.quantity);
  if (demand <= BigInt(0) || (countable.has(product.baseUnit) && demand % SCALE !== BigInt(0))) throw new Error("مقدار سفارش با واحد محصول سازگار نیست.");
  const issues = new Set<string>();
  if (selectedBom.status !== "ACTIVE") issues.add("نسخه انتخابی فعال نیست؛ محاسبه صرفاً برای بررسی است و برای تعهد تولید معتبر نیست.");
  const active = new Map<string, PreviewBom>();
  const ambiguous = new Set<string>();
  for (const bom of boms) if (bom.status === "ACTIVE") {
    if (active.has(bom.productId)) ambiguous.add(bom.productId);
    else active.set(bom.productId, bom);
  }
  for (const id of ambiguous) issues.add(`چند BOM فعال برای ${catalog.get(id)?.sku ?? id} وجود دارد.`);
  const rows: PreviewTreeRow[] = [];
  const totals = new Map<string, bigint>();
  function visit(itemId: string, qty: bigint, depth: number, path: string, parents: string[], forced?: PreviewBom) {
    if (rows.length >= 600) { issues.add("تعداد ردیف‌های نمایش از ۶۰۰ بیشتر شد."); return; }
    const item = catalog.get(itemId);
    if (!item) { issues.add(`کالا با شناسه ${itemId} پیدا نشد.`); return; }
    const cycle = parents.includes(itemId);
    const manufactured = item.itemType === "FINISHED_GOOD" || item.itemType === "SEMI_FINISHED";
    const bom = forced ?? active.get(itemId);
    const canExpand = manufactured && !!bom && !cycle && !ambiguous.has(itemId) && depth < 12;
    rows.push({ key: path, depth, sku: item.sku, name: item.name, required: format(qty), unit: item.baseUnit,
      type: canExpand ? "MAKE" : manufactured ? "UNRESOLVED" : "BUY", ...(canExpand ? { version: bom.version } : {}) });
    if (!item.isActive) issues.add(`کالای ${item.sku} غیرفعال است.`);
    if (!manufactured) { totals.set(item.id, (totals.get(item.id) ?? BigInt(0)) + qty); return; }
    if (cycle) { issues.add(`چرخه BOM در ${item.sku} شناسایی شد.`); return; }
    if (!canExpand) { issues.add(`BOM فعال و یکتا برای ${item.sku} در دسترس نیست یا عمق بیش از ۱۲ مرحله است.`); return; }
    if (bom.outputQuantity !== 1 || bom.outputUnit !== item.baseUnit || !bom.components.length) {
      issues.add(`مقدار خروجی، واحد یا اقلام BOM ${item.sku} معتبر نیست.`); return;
    }
    const seen = new Set<string>();
    for (const [index, line] of bom.components.entries()) {
      if (seen.has(line.itemId)) { issues.add(`ماده تکراری در BOM ${item.sku}.`); continue; }
      seen.add(line.itemId);
      const child = catalog.get(line.itemId);
      if (!child || child.baseUnit !== line.unit) { issues.add(`ماده یا واحد ناسازگار در BOM ${item.sku}.`); continue; }
      try {
        const perUnit = fromNumber(line.quantity);
        const waste = fromNumber(line.wastePercent);
        if (perUnit <= BigInt(0) || waste > PERCENT) throw new Error("مقدار یا پرت نامعتبر است.");
        const net = divUp(qty * perUnit, SCALE);
        const gross = divUp(net * (PERCENT + waste), PERCENT);
        visit(child.id, unitRound(gross, child.baseUnit), depth + 1, `${path}.${index}`, [...parents, itemId]);
      } catch { issues.add(`محاسبه ماده ${child.sku} ممکن نیست؛ مقدار یا درصد پرت را اصلاح کنید.`); }
    }
  }
  visit(product.id, demand, 0, "root", [], selectedBom);
  const rawRequirements = [...totals.entries()].map(([id, qty]) => {
    const item = catalog.get(id)!;
    return { itemId: id, sku: item.sku, name: item.name, required: format(qty), unit: item.baseUnit };
  }).sort((a, b) => a.sku.localeCompare(b.sku));
  return { complete: issues.size === 0, rows, rawRequirements, issues: [...issues] };
}
