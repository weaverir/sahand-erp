// SIPE acceptance preflight: local sahand_erp only, strictly read-only.
// Run from the project root: node --env-file=.env --import tsx scripts/sipe-uat-preflight.mjs
import { existsSync } from 'node:fs';

let prisma;
try {
  if (!existsSync('prisma/schema.prisma') || !existsSync('package.json')) {
    throw new Error('NOT_PROJECT_ROOT');
  }
  const url = new URL(process.env.DATABASE_URL ?? '');
  const allowed = new Set(['schema','sslmode','connection_limit','pool_timeout','connect_timeout','socket_timeout','statement_cache_size']);
  const keys = [...url.searchParams.keys()];
  if (!['postgresql:', 'postgres:'].includes(url.protocol) ||
      !['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
      url.pathname !== '/sahand_erp' || (url.searchParams.get('schema') ?? 'public') !== 'public' ||
      keys.some(k => !allowed.has(k)) || new Set(keys).size !== keys.length) {
    throw new Error('WRONG_DATABASE_TARGET');
  }
  const { PrismaClient } = await import('../generated/prisma/client.ts');
  prisma = new PrismaClient({ datasourceUrl: url.toString() });
  const report = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [identity] = await tx.$queryRaw`SELECT current_database() AS db, current_schema() AS schema, current_setting('transaction_read_only') AS readonly`;
    if (identity?.db !== 'sahand_erp' || identity?.schema !== 'public' || identity?.readonly !== 'on') throw new Error('DATABASE_GUARD_FAILED');
    const [migration] = await tx.$queryRaw`SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS applied, count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unresolved, count(*) FILTER (WHERE migration_name = '20261201120000_production_capacity_range' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS capacity_migration FROM public."_prisma_migrations"`;
    if (migration.unresolved !== 0 || migration.capacity_migration !== 1) throw new Error('MIGRATION_CHECK_FAILED');
    const now = new Date();
    const horizon = new Date(now.getTime() + 14 * 86400000);
    const counts = {
      activeFinishedItems: await tx.item.count({where:{itemType:'FINISHED_GOOD',isActive:true}}),
      approvedBoms: await tx.bomVersion.count({where:{status:'APPROVED'}}),
      approvedRoutings: await tx.routingVersion.count({where:{status:'APPROVED'}}),
      activeMachines: await tx.productionMachine.count({where:{status:'ACTIVE'}}),
      activeManagedMachines: await tx.productionMachine.count({where:{status:'ACTIVE',managedAssignments:true}}),
      activeStandards: await tx.productionOperationStandard.count({where:{status:'ACTIVE',activatedAt:{lte:now}}}),
      activeStandardsWithBothBounds: await tx.productionOperationStandard.count({where:{status:'ACTIVE',activatedAt:{lte:now},minGoodPerHour:{not:null},maxGoodPerHour:{not:null}}}),
      enabledQualifications: await tx.productionOperatorQualification.count({where:{enabled:true}}),
      approvedShiftSegmentsNext14Days: await tx.employeeShiftScheduleSegment.count({where:{startsAt:{lt:horizon},endsAt:{gt:now},schedule:{status:'APPROVED'}}}),
      futureProductionSessionsNext14Days: await tx.productionShiftSession.count({where:{startsAt:{gte:now,lt:horizon}}}),
      activeStockLocations: await tx.stockLocation.count({where:{isActive:true,warehouse:{isActive:true}}}),
      positiveAvailableStockRows: await tx.stockBalance.count({where:{status:'AVAILABLE',quantity:{gt:0}}}),
      activeReservations: await tx.stockReservation.count({where:{isActive:true}}),
      activeBaselines: await tx.productionApsBaseline.count({where:{revokedAt:null}}),
      demoDatasetMarker: await tx.auditLog.count({where:{action:'DEMO_FIXTURE_CREATED',entityType:'DemoDataset',entityId:'demo_dataset'}}),
      demoAccounts: await tx.user.count({where:{username:{startsWith:'demo_'},isActive:true}}),
      demoCustomer: await tx.customer.count({where:{code:'DEMO-SALES-CUSTOMER',isActive:true}}),
    };
    const sales = await tx.salesProductionReview.groupBy({by:['stage'],_count:{_all:true}});
    const production = await tx.workOrder.groupBy({by:['status'],_count:{_all:true}});
    const kits = await tx.materialIssueKit.groupBy({by:['status'],_count:{_all:true}});
    const demoItems = await tx.item.findMany({where:{sku:{startsWith:'DEMO-'}},take:30,orderBy:{sku:'asc'},select:{sku:true,itemType:true,baseUnit:true,isActive:true}});
    return {checkedAt:now.toISOString(),target:identity,migrations:migration,counts,sales,production,kits,demoItems,
      note:'Raw configuration counts only. Eligibility, material coverage, permissions and physical execution are not proven by this report.'};
  },{isolationLevel:'RepeatableRead',timeout:30000});
  console.log(JSON.stringify(report,null,2));
  console.log('SIPE_PREFLIGHT_READ_ONLY_PASS');
} catch (error) {
  // Avoid printing credentials or internal records from driver errors.
  const safe = new Set(['NOT_PROJECT_ROOT','WRONG_DATABASE_TARGET','DATABASE_GUARD_FAILED','MIGRATION_CHECK_FAILED']);
  const detail = error instanceof Error && safe.has(error.message) ? error.message : (typeof error?.code === 'string' && /^P\d{4}$/.test(error.code) ? error.code : 'CHECK_CONNECTION_OR_GENERATED_CLIENT');
  console.error('SIPE_PREFLIGHT_FAILED:',detail);
  process.exitCode = 1;
} finally {
  if (prisma) await prisma.$disconnect();
}
