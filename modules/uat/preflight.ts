// Standalone diagnostic. No production service or authorization policy is replaced.
export type Query = (sql: string, values?: unknown[]) => Promise<readonly Record<string, unknown>[]>;

export const COUNTS = {
  customers: `SELECT count(*)::text AS n FROM "Customer" WHERE "isActive"`,
  finishedItems: `SELECT count(*)::text AS n FROM "Item" WHERE "isActive" AND "itemType" = 'FINISHED_GOOD'`,
  rawItems: `SELECT count(*)::text AS n FROM "Item" WHERE "isActive" AND "itemType" IN ('RAW_MATERIAL','COMPONENT','PACKAGING','CONSUMABLE')`,
  approvedBoms: `SELECT count(*)::text AS n FROM "BomVersion" WHERE status='APPROVED'`,
  approvedRoutes: `SELECT count(*)::text AS n FROM "RoutingVersion" WHERE status='APPROVED'`,
  productionProducts: `SELECT count(*)::text AS n FROM "ProductProfile" p JOIN "Item" i ON i.id=p."itemId"
    WHERE i."isActive" AND i."itemType"='FINISHED_GOOD'
    AND (SELECT count(*) FROM "BomVersion" b WHERE b."productProfileId"=p.id AND b.status='APPROVED')=1
    AND EXISTS (SELECT 1 FROM "BomVersion" b JOIN "BomLine" l ON l."bomVersionId"=b.id
      WHERE b."productProfileId"=p.id AND b.status='APPROVED' AND l.quantity>0 AND NOT l."isOptional")
    AND (SELECT count(*) FROM "RoutingVersion" r WHERE r."productProfileId"=p.id AND r.status='APPROVED')=1
    AND EXISTS (SELECT 1 FROM "RoutingVersion" r JOIN "RoutingStep" s ON s."routingVersionId"=r.id WHERE r."productProfileId"=p.id AND r.status='APPROVED')`,
  machines: `SELECT count(*)::text AS n FROM "ProductionMachine" WHERE status='ACTIVE'`,
  managedMachines: `SELECT count(*)::text AS n FROM "ProductionMachine" WHERE status='ACTIVE' AND "managedAssignments"`,
  activeStandards: `SELECT count(*)::text AS n FROM "ProductionOperationStandard" s JOIN "ProductionMachine" m ON m.id=s."machineId" JOIN "RoutingStep" t ON t.id=s."routingStepId" JOIN "RoutingVersion" r ON r.id=t."routingVersionId" WHERE m.status='ACTIVE' AND r.status='APPROVED' AND s.status='ACTIVE' AND s."goodPerHour">0`,
  standardsWithRange: `SELECT count(*)::text AS n FROM "ProductionOperationStandard" s JOIN "ProductionMachine" m ON m.id=s."machineId" JOIN "RoutingStep" t ON t.id=s."routingStepId" JOIN "RoutingVersion" r ON r.id=t."routingVersionId" WHERE m.status='ACTIVE' AND r.status='APPROVED' AND s.status='ACTIVE' AND s."minGoodPerHour">0 AND s."maxGoodPerHour">=s."goodPerHour" AND s."goodPerHour">=s."minGoodPerHour"`,
  enabledQualifications: `SELECT count(*)::text AS n FROM "ProductionOperatorQualification" q JOIN "ProductionMachine" m ON m.id=q."machineId" JOIN "User" u ON u.id=q."operatorUserId" WHERE q.enabled AND m.status='ACTIVE' AND u."isActive" AND u."accessLevel"='ERP'`,
  activeErpAssignments: `SELECT count(DISTINCT u.id)::text AS n FROM "User" u JOIN "EmployeeAssignment" a ON a."userId"=u.id WHERE u."isActive" AND u."accessLevel"='ERP' AND a.status='ACTIVE' AND a."startDate" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AND (a."endDate" IS NULL OR a."endDate">(CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))`,
  scheduledQualifiedOperators: `SELECT count(DISTINCT q."operatorUserId")::text AS n FROM "ProductionOperatorQualification" q
    JOIN "User" u ON u.id=q."operatorUserId" JOIN "ProductionMachine" m ON m.id=q."machineId"
    JOIN "RoutingStep" t ON t.id=q."routingStepId" JOIN "RoutingVersion" r ON r.id=t."routingVersionId"
    JOIN "EmployeeShiftSchedule" h ON h."employeeUserId"=u.id JOIN "EmployeeShiftScheduleSegment" s ON s."scheduleId"=h.id JOIN "WorkShift" w ON w.id=s."workShiftId"
    WHERE q.enabled AND u."isActive" AND u."accessLevel"='ERP' AND m.status='ACTIVE' AND r.status='APPROVED' AND h.status='APPROVED' AND w."isActive" AND s."requiredMinutes">0 AND s."endsAt">s."startsAt"
    AND s."endsAt">(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AND s."startsAt"<(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')+interval '7 days'
    AND EXISTS (SELECT 1 FROM "EmployeeAssignment" a WHERE a."userId"=u.id AND a.status='ACTIVE' AND a."startDate"<s."endsAt" AND (a."endDate" IS NULL OR a."endDate">s."startsAt"))`,
  openMaintenance: `SELECT count(*)::text AS n FROM "ProductionMaintenanceTicket" WHERE status<>'CLOSED'`,
  qualityPlans: `SELECT count(*)::text AS n FROM "ProductionQualityPlan" WHERE required`,
  activeLocations: `SELECT count(*)::text AS n FROM "StockLocation" l JOIN "Warehouse" w ON w.id=l."warehouseId" WHERE l."isActive" AND w."isActive"`,
  positiveAvailableRows: `SELECT count(*)::text AS n FROM "StockBalance" WHERE status='AVAILABLE' AND quantity>0`,
  activeReservations: `SELECT count(*)::text AS n FROM "StockReservation" WHERE "isActive"`,
  approvedMeasurements: `SELECT count(*)::text AS n FROM "StockMeasurement" WHERE status='APPROVED' AND "verifiedRemaining">0`,
  suppliers: `SELECT count(*)::text AS n FROM "Supplier" WHERE "isActive"`,
  supplyRequests: `SELECT count(*)::text AS n FROM "ProductionSupplyRequest"`,
  approvedFinishedReceipts: `SELECT count(*)::text AS n FROM "ProductionFinishedReceipt" WHERE status='APPROVED'`,
  packingPackages: `SELECT count(*)::text AS n FROM "WarehousePackingPackage" WHERE quantity>0 AND quantity<=100`,
} as const;

type CountKey = keyof typeof COUNTS | 'freeFinishedCandidates' | 'freeRawCandidates';
// Deliberately conservative COUNT of candidate stock rows, not an available-to-promise engine.
// Exclude every location/item pair with unbatched or invalid active reservation; do not sum across batches.
export const FREE_SQL = `WITH candidate AS (
  SELECT i."itemType"::text AS kind, b.quantity-COALESCE((SELECT sum(r.quantity) FROM "StockReservation" r WHERE r."isActive" AND r."itemId"=b."itemId" AND r."locationId"=b."locationId" AND r."batchId"=b."batchId"),0) AS free
  FROM "StockBalance" b JOIN "Item" i ON i.id=b."itemId" JOIN "Batch" a ON a.id=b."batchId" AND a."itemId"=i.id
  JOIN "StockLocation" l ON l.id=b."locationId" JOIN "Warehouse" w ON w.id=l."warehouseId"
  WHERE b.status='AVAILABLE' AND b.quantity>0 AND trunc(b.quantity)=b.quantity AND i."isActive" AND i."baseUnit" IN ('PIECE','BOX','ROLL','SET')
    AND a."qualityStatus"='APPROVED' AND (a."expiryDate" IS NULL OR a."expiryDate">(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')) AND l."isActive" AND w."isActive"
    AND NOT EXISTS (SELECT 1 FROM "StockReservation" r WHERE r."isActive" AND r."itemId"=b."itemId" AND r."locationId"=b."locationId" AND (r."batchId" IS NULL OR r.quantity<=0 OR trunc(r.quantity)<>r.quantity))
    AND (SELECT count(*) FROM "StockBalance" z WHERE z."itemId"=b."itemId" AND z."locationId"=b."locationId" AND z."batchId"=b."batchId" AND z.status='AVAILABLE')=1
)
SELECT count(*) FILTER (WHERE kind='FINISHED_GOOD' AND free>=1)::text AS finished,
       count(*) FILTER (WHERE kind IN ('RAW_MATERIAL','COMPONENT','PACKAGING','CONSUMABLE') AND free>=1)::text AS raw FROM candidate`;

// Only permission keys observed in the supplied shell or successful regression logs.
export const GROUPS = {
  sales: ['sales.customer.view','sales.quotation.view','sales.sales_order.view','sales.sales_order.create'],
  finance: ['accounting.sales_settlement.view'],
  production: ['production.work_order.view','production.sales_review.view','production.sales_review.approve','production.sales_review.release','production.aps.view','production.aps.approve','production.finished_receipt.request','production.finished_receipt.receive','production.finished_receipt.quality','production.quality.approve'],
  warehouse: ['items.items.view','warehouse.stock.view','warehouse.goods_issue.view','warehouse.packing.view','warehouse.packing.manage','warehouse.packing.confirm','warehouse.packing.materials','warehouse.packing.dispatch'],
  purchasing: ['warehouse.purchase_request.view','warehouse.purchase_request.create','warehouse.purchase_request.approve','warehouse.purchase_order.view','warehouse.purchase_order.create','warehouse.goods_receipt.view','warehouse.goods_receipt.create'],
  surplus: ['sales.stock_production_request.view','production.stock_production_request.view'],
} as const;
export const GRANTS_SQL = `SELECT p.key, count(DISTINCT u.id)::text AS holders FROM "Permission" p
  LEFT JOIN "UserPermission" g ON g."permissionId"=p.id AND g."isAllowed" AND g."isActive" AND g.scope='ALL' AND (g."expiresAt" IS NULL OR g."expiresAt">(CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))
  LEFT JOIN "User" u ON u.id=g."userId" AND u."isActive" AND u."accessLevel"='ERP'
  WHERE p.key=ANY($1::text[]) GROUP BY p.key ORDER BY p.key`;

export function localConnection(raw: string | undefined, expected: string): string {
  if (!raw || !/^[A-Za-z0-9_]+$/.test(expected)) throw new Error('Invalid local connection configuration');
  const url = new URL(raw);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) || decodeURIComponent(url.pathname.slice(1))!==expected || url.hash) throw new Error('Expected local database URL');
  for (const [key, value] of url.searchParams) {
    if (key !== 'schema' && key !== 'sslmode') throw new Error('Unsupported URL parameter');
    if (key === 'schema' && value !== 'public') throw new Error('Expected public schema');
    if (key === 'sslmode' && !['disable','require','verify-ca','verify-full','prefer','allow'].includes(value)) throw new Error('Invalid sslmode');
  }
  url.searchParams.delete('schema');
  return url.toString();
}
function one(rows: readonly Record<string, unknown>[]) {
  if (rows.length!==1) throw new Error('Unexpected aggregate row count');
  return rows[0];
}
function count(value: unknown): number {
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('Invalid aggregate count');
  return Number(value);
}
export function scenarios(c: Record<CountKey,number>, missing: readonly string[]) {
  const build = (id: string, keys: CountKey[], groups: readonly (keyof typeof GROUPS)[]) => {
    const zero = keys.filter(k=>c[k]===0);
    const unregistered = groups.flatMap(g=>GROUPS[g]).filter(k=>missing.includes(k));
    return {id, status: zero.length||unregistered.length ? 'CHECK_BLOCKERS' : 'CANDIDATE_ONLY', zero, unregistered};
  };
  const production: CountKey[] = ['productionProducts','machines','activeStandards','scheduledQualifiedOperators','activeLocations'];
  return [
    build('UAT-01', ['customers','finishedItems','freeFinishedCandidates','activeLocations'], ['sales','finance','warehouse']),
    build('UAT-02', ['customers',...production], ['sales','finance','production','warehouse']),
    build('UAT-03', ['rawItems','suppliers',...production], ['production','warehouse','purchasing']),
    build('UAT-04', production, ['surplus','production','warehouse']),
    build('UAT-05', ['customers','finishedItems','activeLocations'], ['sales','finance','warehouse']),
  ];
}

export async function inspect(query: Query, expected: string) {
  await query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await query("SET LOCAL statement_timeout = '10s'");
    await query("SET LOCAL lock_timeout = '2s'");
    await query('SET LOCAL search_path TO pg_catalog, public');
    const identity = one(await query("SELECT current_database() AS db, current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS isolation, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::text AS utc"));
    if (identity.db!==expected || identity.ro!=='on' || identity.isolation!=='repeatable read' || typeof identity.utc!=='string') throw new Error('Unexpected transaction identity');
    const counts = {} as Record<CountKey, number>;
    for (const [key, sql] of Object.entries(COUNTS)) counts[key as CountKey]=count(one(await query(sql)).n);
    const free = one(await query(FREE_SQL));
    counts.freeFinishedCandidates=count(free.finished); counts.freeRawCandidates=count(free.raw);
    const keys = [...new Set(Object.values(GROUPS).flat())];
    const grants = await query(GRANTS_SQL,[keys]);
    const registered = new Map<string,number>();
    for (const row of grants) {
      if (typeof row.key!=='string' || !keys.some(k=>k===row.key) || registered.has(row.key)) throw new Error('Invalid grant aggregate');
      registered.set(row.key,count(row.holders));
    }
    const missing = keys.filter(k=>!registered.has(k));
    return {
      version:'8B-1', database:expected, schema:'public', snapshotUtc:identity.utc, readOnly:true,
      environmentVerifiedAsDevelopment:false, counts,
      permissions:{missingRegistration:missing, directAllHolderCounts:Object.fromEntries(registered), effectivePermissionsVerified:false},
      scenarios:scenarios(counts,missing),
      manualChecks:['Confirm isolated development database before any writes','Verify actual effective grants and distinct approval actors','Select one product and verify full BOM expansion, waste, routing, quality and matching machine capacity','Verify active reservations, stock measurements and actual supply quantity-to-lead-time rules in ERP','Verify current shifts, exceptions, assignment and APS conflicts in ERP','Verify physical QR, exact kit balance, partial dispatch, and browser behavior'],
      result:'PREFLIGHT_ONLY_NOT_UAT_PASS',
    };
  } finally { await query('ROLLBACK'); }
}
