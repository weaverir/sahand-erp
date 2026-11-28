/**
 * Pure, read-only inventory availability projection.
 * Matches the conservative confidence rule used by MRP Phase 2:
 * quantity in meter/weight/volume or unbatched stock is NOT verified.
 * All quantities use integer fixed-point arithmetic (Decimal(18,4)).
 */

export type StockStatus = "AVAILABLE" | "QUARANTINE" | "BLOCKED";
export type BatchQualityStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface StockBalanceInput {
  quantity: string;
  status: StockStatus;
  batchId: string | null;
  batch: { itemId: string; qualityStatus: BatchQualityStatus } | null;
  locationActive: boolean;
  warehouseActive: boolean;
  measurement?: {status:string;verifiedRemaining:string|null;unverifiedBookQuantity:string|null}|null;
}

export interface ReservationInput {
  quantity: string;
  batchId: string | null;
  batch: { itemId: string } | null;
}

export interface AvailabilityInput {
  itemId: string;
  sku: string;
  name: string;
  itemType: string;
  baseUnit: string;
  balances: StockBalanceInput[];
  reservations: ReservationInput[];
}

export interface AvailabilityOutput {
  itemId: string;
  sku: string;
  name: string;
  itemType: string;
  baseUnit: string;
  physical: string;
  verified: string;
  uncertain: string;
  restricted: string;
  reserved: string;
  freeVerified: string;
  uncoveredReservation: string;
  requiresMeasurement: boolean;
}

const MEASURED_UNITS = new Set(["METER", "KILOGRAM", "GRAM", "LITER"]);
const SCALE = BigInt(10000);

/** Exact nonnegative quantity from PostgreSQL Decimal(18,4), never binary float. */
export function parseStockDecimal(value: string): bigint {
  const match = /^(0|[1-9][0-9]{0,13})(?:\.([0-9]{1,4}))?$/.exec(value);
  if (!match) throw new Error("Invalid nonnegative inventory quantity");
  return BigInt(match[1]) * SCALE + BigInt((match[2] ?? "").padEnd(4, "0"));
}

export function formatStockDecimal(value: bigint): string {
  if (value < BigInt(0)) throw new Error("Negative inventory aggregate");
  const whole = value / SCALE;
  const fraction = String(value % SCALE).padStart(4, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function projectStockAvailability(input: AvailabilityInput): AvailabilityOutput {
  if (!input.itemId || !input.baseUnit) throw new Error("Missing inventory item identity");
  let physical = BigInt(0);
  let verified = BigInt(0);
  let uncertain = BigInt(0);
  let restricted = BigInt(0);
  let reserved = BigInt(0);
  const requiresMeasurement = MEASURED_UNITS.has(input.baseUnit);

  for (const balance of input.balances) {
    const quantity = parseStockDecimal(balance.quantity);
    if ((balance.batchId === null) !== (balance.batch === null)) {
      throw new Error("Stock balance/batch identity is inconsistent");
    }
    if (balance.batch && balance.batch.itemId !== input.itemId) {
      throw new Error("Stock batch belongs to another item");
    }
    physical += quantity;
    if (
      balance.status !== "AVAILABLE" ||
      !balance.locationActive ||
      !balance.warehouseActive ||
      (balance.batch !== null && balance.batch.qualityStatus !== "APPROVED")
    ) {
      restricted += quantity;
    } else if (requiresMeasurement && balance.batch !== null) {
      // Never elevate nominal measured stock without a signed certificate tied to the current ledger quantity.
      const cert=balance.measurement;
      if(cert?.status==="APPROVED"&&cert.verifiedRemaining!==null&&cert.unverifiedBookQuantity!==null){
        const actual=parseStockDecimal(cert.verifiedRemaining), gap=parseStockDecimal(cert.unverifiedBookQuantity);
        if(quantity===actual+gap){verified+=actual;uncertain+=gap;}else uncertain+=quantity;
      }else uncertain+=quantity;
    } else if (balance.batch === null) {
      uncertain += quantity;
    } else {
      verified += quantity;
    }
  }

  for (const reservation of input.reservations) {
    const quantity = parseStockDecimal(reservation.quantity);
    if ((reservation.batchId === null) !== (reservation.batch === null)) {
      throw new Error("Stock reservation/batch identity is inconsistent");
    }
    if (reservation.batch && reservation.batch.itemId !== input.itemId) {
      throw new Error("Reservation batch belongs to another item");
    }
    reserved += quantity;
  }

  return {
    itemId: input.itemId,
    sku: input.sku,
    name: input.name,
    itemType: input.itemType,
    baseUnit: input.baseUnit,
    physical: formatStockDecimal(physical),
    verified: formatStockDecimal(verified),
    uncertain: formatStockDecimal(uncertain),
    restricted: formatStockDecimal(restricted),
    reserved: formatStockDecimal(reserved),
    freeVerified: formatStockDecimal(verified > reserved ? verified - reserved : BigInt(0)),
    uncoveredReservation: formatStockDecimal(reserved > verified ? reserved - verified : BigInt(0)),
    requiresMeasurement,
  };
}
