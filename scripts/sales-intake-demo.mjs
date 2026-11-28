// Optional fixture for the local test database only; never changes existing records.
const args=process.argv.slice(2);
if(args.length!==1||args[0]!=='--insert-local-test')throw new Error('Use --insert-local-test explicitly.');
const target=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(target.protocol)||!['localhost','127.0.0.1','[::1]'].includes(target.hostname)||target.pathname!=='/sahand_erp'||(target.searchParams.get('schema')??'public')!=='public')throw new Error('Only local sahand_erp/public permitted.');
if([...target.searchParams.keys()].some(k=>!['schema','sslmode','connection_limit','pool_timeout','connect_timeout','socket_timeout','statement_cache_size'].includes(k))||new Set(target.searchParams.keys()).size!==[...target.searchParams.keys()].length)throw new Error('Unexpected URL options.');
const {PrismaClient}=await import('../generated/prisma/client.ts');
const prisma=new PrismaClient({datasourceUrl:target.toString()});
try{await prisma.$transaction(async tx=>{
 const rows=await tx.$queryRaw`SELECT current_database() AS db, current_schema() AS schema`;
 if(rows[0]?.db!=='sahand_erp'||rows[0]?.schema!=='public')throw new Error('Wrong database/schema.');
 const status=await tx.$queryRaw`SELECT count(*) AS n FROM public."_prisma_migrations" WHERE migration_name='20261125200000_sales_production_review' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`;
 const failed=await tx.$queryRaw`SELECT count(*) AS n FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`;
 if(Number(status[0]?.n)!==1||Number(failed[0]?.n)!==0)throw new Error('Apply migrations successfully first.');
 const demo=await tx.auditLog.findFirst({where:{action:'DEMO_FIXTURE_CREATED',entityType:'DemoDataset',entityId:'demo_dataset'},select:{id:true}});
 const item=await tx.item.findUnique({where:{sku:'DEMO-USB-C'},select:{id:true,isActive:true,itemType:true}});
 if(!demo||!item?.isActive||item.itemType!=='FINISHED_GOOD')throw new Error('Production demo dataset missing; use an existing customer/product instead.');
 const customer=await tx.customer.findUnique({where:{code:'DEMO-SALES-CUSTOMER'},select:{id:true,isActive:true}});
 if(customer){if(customer.id!=='demo_sales_intake_customer'||!customer.isActive)throw new Error('Existing code collision; no changes.');console.log('Demo customer already exists. No changes.');return;}
 await tx.customer.create({data:{id:'demo_sales_intake_customer',code:'DEMO-SALES-CUSTOMER',name:'مشتری آزمایشی سفارش تولید',description:'DEMO ONLY - synthetic local test customer',isActive:true}});
 console.log('Created local test customer DEMO-SALES-CUSTOMER. Product: DEMO-USB-C.');
},{isolationLevel:'Serializable',timeout:15000});}finally{await prisma.$disconnect();}
