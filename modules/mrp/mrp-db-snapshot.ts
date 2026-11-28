/**
 * Pure Prisma-result -> MRP snapshot projection.
 * It intentionally does NOT infer verified physical length or mass from StockBalance.
 * Database data and user data MUST be validated by previewMrp before any decision.
 */
import type {
  ItemType,
  ItemUnit,
  MrpPreviewInput,
  MrpOrderLine,
} from "./mrp-preview";

type DecimalText = { toString(): string };

type QualityStatus = "PENDING" | "APPROVED" | "REJECTED";
type StockStatus = "AVAILABLE" | "QUARANTINE" | "BLOCKED";

type VersionStatus = "DRAFT" | "APPROVED" | "OBSOLETE";

export interface DbSnapshotRows {
  items: Array<{
    id: string;
    sku: string;
    name: string;
    itemType: ItemType;
    baseUnit: ItemUnit;
    isActive: boolean;
  }>;
  boms: Array<{
    id: string;
    status: VersionStatus;
    effectiveFrom: Date | null;
    effectiveUntil: Date | null;
    productProfile: { itemId: string };
    lines: Array<{
      componentItemId: string;
      quantity: DecimalText;
      wastePercentage: DecimalText;
      isOptional: boolean;
    }>;
  }>;
  balances: Array<{
    measurements?: Array<{status:string;verifiedRemaining:DecimalText|null;unverifiedBookQuantity:DecimalText|null}>;
    itemId: string;
    batchId: string | null;
    status: StockStatus;
    quantity: DecimalText;
    batch: { itemId: string; qualityStatus: QualityStatus } | null;
  }>;
  reservations: Array<{
    itemId: string;
    quantity: DecimalText;
  }>;
}

const FIXED_SCALE=BigInt(10000);
function parseFixed(text:string):bigint{
  const m=/^(0|[1-9][0-9]{0,13})(?:\.([0-9]{1,4}))?$/.exec(text);
  if(!m)throw new Error("Invalid measured stock decimal");
  return BigInt(m[1])*FIXED_SCALE+BigInt((m[2]??"").padEnd(4,"0"));
}
function printFixed(value:bigint):string{
  const fraction=String(value%FIXED_SCALE).padStart(4,"0").replace(/0+$/,"");
  return `${value/FIXED_SCALE}${fraction?`.${fraction}`:""}`;
}

const QUANTITY_NOT_PROVEN = new Set<ItemUnit>([
  "METER", "KILOGRAM", "GRAM", "LITER",
]);

/**
 * IMPORTANT:
 * - Counted, batched inventory with APPROVED QC is treated as verified in
 *   the CURRENT ERP LEDGER only (not a guarantee of recent physical count).
 * - Unbatched stock is NEVER treated as verified without a count/audit field.
 * - Meter/weight/volume are verified ONLY up to a signed physical certificate
 *   whose remaining measured balance still reconciles exactly with the ledger.
 * - A mismatched batch/item association fails closed.
 */
export function buildMrpSnapshot(
  rows: DbSnapshotRows,
  orderLines: MrpOrderLine[],
  asOf: Date
): MrpPreviewInput {
  if (Number.isNaN(asOf.getTime())) {
    throw new Error("Invalid planning timestamp");
  }

  const activeItems = rows.items.filter((item) => item.isActive);
  const itemIds = new Set(activeItems.map((item) => item.id));
  const unitByItem = new Map(activeItems.map((item) => [item.id, item.baseUnit]));

  for (const balance of rows.balances) {
    if (!itemIds.has(balance.itemId)) {
      throw new Error("Inventory contains inactive/unknown item");
    }
    if (balance.batchId !== null) {
      if (!balance.batch || balance.batch.itemId !== balance.itemId) {
        throw new Error("Stock balance has invalid item/batch association");
      }
    } else if (balance.batch !== null) {
      throw new Error("Stock balance has unexpected batch association");
    }
  }

  return {
    asOf: asOf.toISOString(),
    orderLines: orderLines.map((line) => ({ ...line })),
    items: activeItems.map((item) => ({
      id: item.id,
      sku: item.sku,
      name: item.name,
      itemType: item.itemType,
      baseUnit: item.baseUnit,
    })),
    boms: rows.boms
      .filter((bom) => itemIds.has(bom.productProfile.itemId))
      .map((bom) => ({
        versionId: bom.id,
        productItemId: bom.productProfile.itemId,
        status: bom.status,
        effectiveFrom: bom.effectiveFrom?.toISOString() ?? null,
        effectiveUntil: bom.effectiveUntil?.toISOString() ?? null,
        lines: bom.lines.map((line) => ({
          componentItemId: line.componentItemId,
          quantity: line.quantity.toString(),
          wastePercentage: line.wastePercentage.toString(),
          isOptional: line.isOptional,
        })),
      })),
    stock: rows.balances.flatMap((balance) => {
      const qualityApproved = balance.batch?.qualityStatus === "APPROVED";
      const unit = unitByItem.get(balance.itemId);
      if (!unit) throw new Error("Stock item has no base unit");
      const unverifiedMeasurement = QUANTITY_NOT_PROVEN.has(unit);
      const countedVerified = qualityApproved && !unverifiedMeasurement;
      const ledger = balance.quantity.toString();
      const base = {itemId:balance.itemId,stockStatus:balance.status,
        qualityApproved:balance.batchId === null?true:qualityApproved};
      if(!unverifiedMeasurement || !qualityApproved || balance.batchId===null || balance.status!=="AVAILABLE")
        return [{...base,quantity:ledger,confidence:countedVerified?"VERIFIED" as const:"ESTIMATED" as const}];
      // Measurements are trusted only if their certified remainder and the excluded
      // ledger portion reconcile exactly. Invalid/stale certificates fail closed.
      const certs=balance.measurements??[];
      if(certs.length!==1)return [{...base,quantity:ledger,confidence:"ESTIMATED" as const}];
      const cert=certs[0];
      if(cert.status!=="APPROVED"||!cert.verifiedRemaining||!cert.unverifiedBookQuantity)
        return [{...base,quantity:ledger,confidence:"ESTIMATED" as const}];
      const quantity=parseFixed(ledger), verified=parseFixed(cert.verifiedRemaining.toString()), gap=parseFixed(cert.unverifiedBookQuantity.toString());
      if(quantity!==verified+gap)return [{...base,quantity:ledger,confidence:"ESTIMATED" as const}];
      return [
        ...(verified>BigInt(0)?[{...base,quantity:printFixed(verified),confidence:"VERIFIED" as const}]:[]),
        ...(gap>BigInt(0)?[{...base,quantity:printFixed(gap),confidence:"ESTIMATED" as const}]:[]),
      ];
    }),
    reservations: rows.reservations.map((reservation) => ({
      itemId: reservation.itemId,
      quantity: reservation.quantity.toString(),
    })),
  };
}
