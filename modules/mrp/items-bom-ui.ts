/**
 * Pure adapter between the existing /items presentation and Sahand's persisted
 * Item / BomVersion API. No server imports and no write side effects.
 * BOM quantities in the DB are ALWAYS per ONE base unit of output.
 */
export type ItemUnit = "PIECE" | "METER" | "KILOGRAM" | "GRAM" | "LITER" | "BOX" | "ROLL" | "SET";
export type ItemKind = "RAW_MATERIAL" | "COMPONENT" | "FINISHED_GOOD" | "SEMI_FINISHED" | "PACKAGING" | "CONSUMABLE";
export type CatalogItem = {
  id: string; sku: string; name: string; description?: string | null;
  itemType: ItemKind; baseUnit: ItemUnit; isActive: boolean;
  createdAt: string;
};
export type DisplayComponent = {
  id: string; itemId: string; quantity: number; unit: ItemUnit;
  wastePercent: number; description: string; sku?: string; name?: string;
};
export type DisplayBom = {
  id: string; code: string; productId: string; version: number;
  name: string; description: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  outputQuantity: number; outputUnit: ItemUnit;
  components: DisplayComponent[]; createdAt: string; updatedAt: string;
};
export type ApiBom = {
  id: string; versionNumber: number; status: "DRAFT" | "APPROVED" | "OBSOLETE";
  notes: string | null; createdAt: string; updatedAt: string;
  product: { id: string; sku: string; name: string; baseUnit: ItemUnit };
  lines: Array<{
    id: string; componentItemId: string; quantity: string;
    wastePercentage: string; notes: string | null;
    component: { sku: string; name: string; baseUnit: ItemUnit };
  }>;
};
export type BomLineInput = { componentItemId: string; quantity: string; wastePercentage: string; notes: string };
export type BomWrite = { productItemId: string; notes: string; lines: BomLineInput[] };
export type BomWriteForm = {
  productId: string; name: string; description: string; outputQuantity: number;
  outputUnit: ItemUnit; components: DisplayComponent[];
};

const HEADER = "عنوان ساختار: ";
const DETAIL = "\nتوضیحات:\n";
const countedUnits = new Set<ItemUnit>(["PIECE", "BOX", "ROLL", "SET"]);

/** Human-readable, backward compatible use of the existing BomVersion.notes field. */
export function encodeBomNotes(name: string, description: string): string {
  const title = name.trim();
  const detail = description.trim();
  if (!title || /[\r\n]/.test(title)) throw new Error("نام BOM باید یک خط متن باشد.");
  const notes = `${HEADER}${title}${DETAIL}${detail}`;
  if (notes.length > 1000) throw new Error("نام و توضیحات BOM در مجموع بیش از حد طولانی است.");
  return notes;
}

export function decodeBomNotes(notes: string | null, fallback: string) {
  if (!notes?.startsWith(HEADER) || !notes.includes(DETAIL)) {
    return { name: fallback, description: notes ?? "" };
  }
  const sep = notes.indexOf(DETAIL);
  const name = notes.slice(HEADER.length, sep).trim();
  return {
    name: name || fallback,
    description: notes.slice(sep + DETAIL.length),
  };
}

export function toDisplayBom(bom: ApiBom): DisplayBom {
  const fallback = `ساختار ${bom.product.name} — نسخه ${bom.versionNumber}`;
  const notes = decodeBomNotes(bom.notes, fallback);
  return {
    id: bom.id,
    code: `BOM-${bom.product.sku}-V${bom.versionNumber}`,
    productId: bom.product.id,
    version: bom.versionNumber,
    name: notes.name,
    description: notes.description,
    status: bom.status === "APPROVED" ? "ACTIVE" : bom.status === "OBSOLETE" ? "ARCHIVED" : "DRAFT",
    outputQuantity: 1,
    outputUnit: bom.product.baseUnit,
    createdAt: bom.createdAt,
    updatedAt: bom.updatedAt,
    components: bom.lines.map((line) => ({
      id: line.id,
      itemId: line.componentItemId,
      quantity: Number(line.quantity),
      unit: line.component.baseUnit,
      wastePercent: Number(line.wastePercentage),
      description: line.notes ?? "",
      sku: line.component.sku,
      name: line.component.name,
    })),
  };
}

function decimal(value: number, label: string, positive: boolean): string {
  if (!Number.isFinite(value) || (positive ? value <= 0 : value < 0) || value > 999999999999) {
    throw new Error(`${label} معتبر نیست.`);
  }
  const result = String(value);
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(result)) {
    throw new Error(`${label} باید حداکثر چهار رقم اعشار داشته باشد.`);
  }
  return result;
}

export function toBomWrite(form: BomWriteForm, catalog: CatalogItem[]): BomWrite {
  const product = catalog.find((item) => item.id === form.productId && item.isActive);
  if (!product || !["FINISHED_GOOD", "SEMI_FINISHED"].includes(product.itemType)) {
    throw new Error("محصول باید فعال و از نوع نهایی یا نیمه‌ساخته باشد.");
  }
  if (form.outputQuantity !== 1 || form.outputUnit !== product.baseUnit) {
    throw new Error("BOM باید به ازای یک واحد پایه محصول تعریف شود.");
  }
  if (form.components.length < 1 || form.components.length > 50) {
    throw new Error("BOM باید از یک تا پنجاه ماده تشکیل شود.");
  }
  const used = new Set<string>();
  const lines = form.components.map((component) => {
    const item = catalog.find((candidate) => candidate.id === component.itemId && candidate.isActive);
    if (!item || item.id === product.id || used.has(item.id)) {
      throw new Error("یکی از مواد نامعتبر، تکراری یا خود محصول خروجی است.");
    }
    if (item.baseUnit !== component.unit) throw new Error("واحد مصرف با واحد پایه ماده یکسان نیست.");
    const quantity = decimal(component.quantity, "مقدار مصرف", true);
    if (countedUnits.has(item.baseUnit) && !Number.isInteger(component.quantity)) {
      throw new Error("مصرف مواد شمارشی باید عدد صحیح باشد.");
    }
    if (component.wastePercent > 100) throw new Error("درصد پرت نباید بیشتر از ۱۰۰ باشد.");
    const wastePercentage = decimal(component.wastePercent, "درصد پرت", false);
    if (component.description.length > 200) throw new Error("شرح ردیف مواد بیش از حد طولانی است.");
    used.add(item.id);
    return { componentItemId: item.id, quantity, wastePercentage, notes: component.description.trim() };
  });
  return { productItemId: product.id, notes: encodeBomNotes(form.name, form.description), lines };
}
