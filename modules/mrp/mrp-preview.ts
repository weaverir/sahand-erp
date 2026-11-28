/**
 * Read-only, deterministic BOM shortage preview.
 * No DB imports, no mutation, no purchase orders, no stock reservations.
 * The caller MUST supply an authorised, quality-filtered inventory snapshot.
 * Amounts are in each Item.baseUnit; decimals are max 4 digits (Prisma Decimal(18,4)).
 */

export type ItemUnit =
  | "PIECE" | "METER" | "KILOGRAM" | "GRAM" | "LITER"
  | "BOX" | "ROLL" | "SET";

export type ItemType =
  | "RAW_MATERIAL" | "COMPONENT" | "FINISHED_GOOD"
  | "SEMI_FINISHED" | "PACKAGING" | "CONSUMABLE";

export type Confidence = "VERIFIED" | "ESTIMATED" | "DECLARED";

export interface MrpItem {
  id: string;
  sku: string;
  name: string;
  itemType: ItemType;
  baseUnit: ItemUnit;
}

export interface MrpBomLine {
  componentItemId: string;
  /** Quantity of component base units for 1 product base unit. */
  quantity: string;
  /** Percentage, e.g. "2.5" means 2.5%, not 0.025. */
  wastePercentage: string;
  /** Optional components require a resolved variant/configuration. */
  isOptional?: boolean;
}

export interface MrpBom {
  productItemId: string;
  versionId: string;
  status: "APPROVED" | "DRAFT" | "OBSOLETE";
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
  lines: MrpBomLine[];
}

export interface MrpStock {
  itemId: string;
  quantity: string;
  stockStatus: "AVAILABLE" | "QUARANTINE" | "BLOCKED";
  /** For non-batched items, this must explicitly be true after stock validation. */
  qualityApproved: boolean;
  confidence: Confidence;
}

export interface MrpReservation {
  itemId: string;
  quantity: string;
}

export interface MrpOrderLine {
  itemId: string;
  quantity: string;
}

export interface MrpPreviewInput {
  items: MrpItem[];
  boms: MrpBom[];
  stock: MrpStock[];
  /** Only ACTIVE reservations, covering all other confirmed demands. */
  reservations: MrpReservation[];
  orderLines: MrpOrderLine[];
  /** ISO 8601 timestamp (injection avoids hidden time dependencies). */
  asOf: string;
}

export interface MrpPreviewLine {
  itemId: string;
  sku: string;
  name: string;
  baseUnit: ItemUnit;
  required: string;
  allocatedFromStock: string;
  uncovered: string;
  uncertainStockExcluded: string;
  type: "MAKE" | "BUY" | "UNRESOLVED";
}

export interface MrpPreviewResult {
  complete: boolean;
  /** If incomplete, NO automatic purchase / promise / reservation is allowed. */
  issues: string[];
  lines: MrpPreviewLine[];
}

const SCALE = BigInt(10000);
const HUNDRED_PERCENT = BigInt(100) * SCALE;
const MAX_DECIMAL_DIGITS = 4;

function amount(value: string, field: string): bigint {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,4})?$/.test(value)) {
    throw new Error(`${field}: expected a non-negative decimal string (up to 4 places)`);
  }
  const [whole, fractional = ""] = value.split(".");
  const digits = BigInt(whole) * SCALE + BigInt(fractional.padEnd(MAX_DECIMAL_DIGITS, "0") || "0");
  return digits;
}

function format(value: bigint): string {
  const negative = value < BigInt(0);
  const positive = negative ? -value : value;
  const fraction = (positive % SCALE).toString().padStart(4, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${positive / SCALE}${fraction ? `.${fraction}` : ""}`;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - BigInt(1)) / b;
}

function isIndivisible(unit: ItemUnit): boolean {
  return ["PIECE", "BOX", "ROLL", "SET"].includes(unit);
}

function roundToBaseUnit(value: bigint, unit: ItemUnit): bigint {
  return isIndivisible(unit)
    ? ceilDiv(value, SCALE) * SCALE
    : value;
}

function isManufactured(item: MrpItem): boolean {
  return item.itemType === "FINISHED_GOOD" || item.itemType === "SEMI_FINISHED";
}

/** Pure function; every invocation recalculates from its own immutable snapshot. */
export function previewMrp(input: MrpPreviewInput): MrpPreviewResult {
  const asOf = new Date(input.asOf);
  if (Number.isNaN(asOf.valueOf())) throw new Error("asOf must be an ISO timestamp");
  if (!input.orderLines.length) throw new Error("At least one order line is required");

  const catalog = new Map<string, MrpItem>();
  for (const item of input.items) {
    if (!item.id || !item.sku || catalog.has(item.id)) throw new Error("Invalid or duplicate item");
    catalog.set(item.id, item);
  }

  const selectedBoms = new Map<string, MrpBom>();
  for (const bom of input.boms) {
    if (!catalog.has(bom.productItemId)) throw new Error(`Unknown BOM product: ${bom.productItemId}`);
    if (bom.status !== "APPROVED") continue;
    if (bom.effectiveFrom && new Date(bom.effectiveFrom) > asOf) continue;
    if (bom.effectiveUntil && new Date(bom.effectiveUntil) < asOf) continue;
    if (selectedBoms.has(bom.productItemId)) {
      throw new Error(`Ambiguous approved BOM: ${bom.productItemId}`);
    }
    selectedBoms.set(bom.productItemId, bom);
  }

  const available = new Map<string, bigint>();
  const uncertain = new Map<string, bigint>();
  for (const row of input.stock) {
    if (!catalog.has(row.itemId)) throw new Error(`Unknown stock item: ${row.itemId}`);
    const qty = amount(row.quantity, "stock.quantity");
    if (isIndivisible(catalog.get(row.itemId)!.baseUnit) && qty % SCALE !== BigInt(0)) {
      throw new Error(`Fractional stock for indivisible item: ${row.itemId}`);
    }
    if (row.stockStatus === "AVAILABLE" && row.qualityApproved) {
      const target = row.confidence === "VERIFIED" ? available : uncertain;
      target.set(row.itemId, (target.get(row.itemId) ?? BigInt(0)) + qty);
    }
  }
  for (const reservation of input.reservations) {
    if (!catalog.has(reservation.itemId)) throw new Error(`Unknown reservation item: ${reservation.itemId}`);
    const qty = amount(reservation.quantity, "reservation.quantity");
    if (isIndivisible(catalog.get(reservation.itemId)!.baseUnit) && qty % SCALE !== BigInt(0)) {
      throw new Error(`Fractional reservation for indivisible item: ${reservation.itemId}`);
    }
    const current = available.get(reservation.itemId) ?? BigInt(0);
    available.set(reservation.itemId, current > qty ? current - qty : BigInt(0));
  }

  type Totals = { required: bigint; allocated: bigint; uncovered: bigint; type: MrpPreviewLine["type"] };
  const totals = new Map<string, Totals>();
  const issues = new Set<string>();

  const add = (itemId: string, required: bigint, allocated: bigint, uncovered: bigint, type: Totals["type"]) => {
    const record = totals.get(itemId) ?? { required: BigInt(0), allocated: BigInt(0), uncovered: BigInt(0), type };
    record.required += required;
    record.allocated += allocated;
    record.uncovered += uncovered;
    if (type === "UNRESOLVED") record.type = type;
    else if (type === "MAKE" && record.type === "BUY") record.type = type;
    totals.set(itemId, record);
  };

  function expand(itemId: string, quantity: bigint, ancestors: string[]) {
    const item = catalog.get(itemId);
    if (!item) {
      issues.add(`Unknown component: ${itemId}`);
      return;
    }
    if (ancestors.includes(itemId)) {
      issues.add(`Cyclic BOM: ${[...ancestors, itemId].join(" -> ")}`);
      add(itemId, quantity, BigInt(0), quantity, "UNRESOLVED");
      return;
    }
    if (quantity <= BigInt(0)) return;

    const current = available.get(itemId) ?? BigInt(0);
    const allocated = current < quantity ? current : quantity;
    available.set(itemId, current - allocated);
    const uncovered = quantity - allocated;
    const bom = selectedBoms.get(itemId);

    if (uncovered === BigInt(0)) {
      add(itemId, quantity, allocated, BigInt(0), bom ? "MAKE" : isManufactured(item) ? "MAKE" : "BUY");
      return;
    }
    if (!bom) {
      const unresolved = isManufactured(item);
      add(itemId, quantity, allocated, uncovered, unresolved ? "UNRESOLVED" : "BUY");
      if (unresolved) issues.add(`No effective approved BOM for manufactured item: ${item.sku}`);
      return;
    }
    if (!bom.lines.length || bom.lines.some(line => line.isOptional)) {
      add(itemId, quantity, allocated, uncovered, "UNRESOLVED");
      issues.add(`Unresolved empty/optional BOM: ${item.sku} (${bom.versionId})`);
      return;
    }

    add(itemId, quantity, allocated, uncovered, "MAKE");
    for (const line of bom.lines) {
      const component = catalog.get(line.componentItemId);
      if (!component) {
        issues.add(`Unknown BOM component: ${line.componentItemId}`);
        continue;
      }
      const perUnit = amount(line.quantity, "bom.quantity");
      const waste = amount(line.wastePercentage, "bom.wastePercentage");
      if (perUnit === BigInt(0)) throw new Error(`Zero BOM quantity for ${component.sku}`);
      // Quantity is expressed in the component's base unit, per 1 parent base unit.
      const gross = ceilDiv(uncovered * perUnit, SCALE);
      const withWaste = ceilDiv(gross * (HUNDRED_PERCENT + waste), HUNDRED_PERCENT);
      expand(component.id, roundToBaseUnit(withWaste, component.baseUnit), [...ancestors, itemId]);
    }
  }

  for (const orderLine of input.orderLines) {
    const item = catalog.get(orderLine.itemId);
    if (!item) throw new Error(`Unknown ordered item: ${orderLine.itemId}`);
    const qty = amount(orderLine.quantity, "order.quantity");
    if (qty <= BigInt(0)) throw new Error("Order quantity must be positive");
    if (roundToBaseUnit(qty, item.baseUnit) !== qty) {
      throw new Error(`Non-integer order quantity for ${item.baseUnit}: ${item.sku}`);
    }
    expand(item.id, qty, []);
  }

  const lines = [...totals.entries()].map(([itemId, record]) => {
    const item = catalog.get(itemId)!;
    return {
      itemId,
      sku: item.sku,
      name: item.name,
      baseUnit: item.baseUnit,
      required: format(record.required),
      allocatedFromStock: format(record.allocated),
      uncovered: format(record.uncovered),
      uncertainStockExcluded: format(uncertain.get(itemId) ?? BigInt(0)),
      type: record.type,
    };
  }).sort((a,b) => a.sku.localeCompare(b.sku));

  return { complete: issues.size === 0, issues: [...issues], lines };
}
