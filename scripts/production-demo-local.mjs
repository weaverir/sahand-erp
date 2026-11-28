// Local test-only data; place in <project>/scripts/production-demo-local.mjs.
// No clone, no reset, no update/delete of pre-existing records.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import { hash } from 'bcryptjs';
const DB='sahand_erp';
const mode=process.argv[2]??'plan';
const note='DEMO ONLY | اطلاعات کاملاً فرضی، برای آموزش';
function fail(msg){throw new Error(msg)}
if(!['plan','seed'].includes(mode))fail('Use plan or seed --insert-local-test');
if(!existsSync(join(process.cwd(),'prisma','schema.prisma'))||!existsSync(join(process.cwd(),'package.json')))fail('Run from Sahand ERP root');
if(mode==='seed'&&(process.argv[3]!=='--insert-local-test'||process.argv.length!==4))fail('Explicit seed --insert-local-test required');
const target=new URL(process.env.DATABASE_URL??fail('Use node --env-file=.env --import tsx ...'));
if(!['postgresql:','postgres:'].includes(target.protocol)||!['localhost','127.0.0.1','[::1]'].includes(target.hostname)||target.pathname!==`/${DB}`||(target.searchParams.get('schema')??'public')!=='public')fail('Only local sahand_erp/public permitted. No hosted database.');
if([...target.searchParams.keys()].some(k=>!['schema','sslmode','connection_limit','pool_timeout','connect_timeout','socket_timeout','statement_cache_size'].includes(k))||new Set(target.searchParams.keys()).size!==[...target.searchParams.keys()].length)fail('Unexpected or duplicate DATABASE_URL options. Use a direct local PostgreSQL URL.');
const {PrismaClient}=await import('../generated/prisma/client.ts');
const prisma=new PrismaClient({datasourceUrl:target.toString()});
async function assertLocal(client){
 const rows=await client.$queryRaw`SELECT current_database() AS db, current_schema() AS schema`;
 if(rows[0]?.db!==DB||rows[0]?.schema!=='public')fail('Wrong database or schema after connecting');
 const migration=await client.$queryRaw`SELECT count(*) AS n FROM public."_prisma_migrations" WHERE migration_name='20261125190000_warehouse_stock_counts' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`;
 if(Number(migration[0]?.n)!==1)fail('Phase 31A migration must be applied successfully. Fix P3018 first.');
 const unresolved=await client.$queryRaw`SELECT count(*) AS n FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`;
 if(Number(unresolved[0]?.n)!==0)fail('Unresolved migration. Stop.');
}
if(mode==='plan'){
 try{
  await assertLocal(prisma);
  const existing=await prisma.auditLog.findFirst({where:{action:'DEMO_FIXTURE_CREATED',entityType:'DemoDataset',entityId:'demo_dataset'},select:{id:true}});
  console.log('Target verified: local sahand_erp/public. Read-only check.');
  console.log(existing?'Demo dataset already exists. Do NOT run seed again.':'No demo marker found. seed --insert-local-test inserts synthetic records in a single transaction.');
  console.log('No database creation, no migration changes, no deletion or update of pre-existing records. Back up the local DB first.');
 }finally{await prisma.$disconnect()}
 process.exit(0);
}
const password=`Demo-${randomBytes(12).toString('hex')}!`;
const passwordHash=await hash(password,12);
const now=new Date();
const H=3600000,DAY=24*H;
const at=(base,h)=>new Date(+base+h*H);
const dateOnly=(d)=>new Date(d.toISOString().slice(0,10)+'T00:00:00.000Z');
const tehranDate=(d)=>dateOnly(at(d,3.5));
const dayStart=(d)=>at(tehranDate(d),-3.5);
const weekStart=(d)=>{const a=tehranDate(d);return new Date(+a-((a.getUTCDay()+1)%7)*DAY)};
const id=(suffix)=>`demo_${suffix}`;
const user=(name)=>id('user_'+name);
const names={planner:'برنامه‌ریز تولید',supervisor:'سرپرست خط',op_a:'اپراتور الف',op_b:'اپراتور ب',op_c:'اپراتور ج',qc:'بازرس کیفیت تولید',warehouse:'انباردار',warehouse_qc:'بازرس کیفیت انبار',hr:'تأییدکننده منابع انسانی',tech:'تکنسین تعمیرات',manager:'مدیر مستقل',viewer:'مشاهده‌گر'};
const permissions=JSON.parse(readFileSync(new URL('./production-demo-permissions.json',import.meta.url),'utf8'));
const viewKeys=permissions.filter(k=>k.endsWith('.view'));
const productionWrite=['production.work_order.update','production.work_order.create','production.work_order.approve'];
const byRole={planner:[...productionWrite,'items.items.create','items.items.update','warehouse.purchase_request.create','warehouse.purchase_order.create','production.quality.plan.approve','production.telemetry.configure'],supervisor:[...productionWrite,'production.maintenance.request'],op_a:['production.work_order.update','production.finished_receipt.request'],op_b:['production.work_order.update','production.finished_receipt.request'],op_c:['production.work_order.update','production.finished_receipt.request'],qc:['production.quality.approve'],warehouse:['warehouse.goods_receipt.create','warehouse.goods_receipt.approve','warehouse.goods_issue.create','warehouse.goods_issue.approve','warehouse.stock_count.create','production.finished_receipt.receive'],warehouse_qc:['warehouse.goods_receipt.approve','warehouse.stock_count.approve','production.finished_receipt.quality'],hr:[],tech:['production.maintenance.work'],manager:[...productionWrite,'production.quality.plan.approve','production.maintenance.release','warehouse.purchase_request.approve','warehouse.purchase_order.approve','warehouse.goods_receipt.approve'],viewer:[]};
const data={users:[],qr:[],orders:[],note};
try{
 await prisma.$transaction(async tx=>{
  await assertLocal(tx);
  // No modifications to existing modules, permissions, roles or users.
  if(await tx.auditLog.findFirst({where:{action:'DEMO_FIXTURE_CREATED',entityType:'DemoDataset',entityId:id('dataset')},select:{id:true}}))fail('Demo dataset already exists. No duplicate insert or automatic cleanup.');
  const available=await tx.permission.findMany({where:{key:{in:permissions}},select:{id:true,key:true}});
  const permissionIds=new Map(available.map(p=>[p.key,p.id]));
  const mandatory=['production.work_order.view','warehouse.stock.view','items.items.view','warehouse.goods_receipt.view','production.aps.view','production.performance.view','production.quality.approve','production.finished_receipt.request','production.finished_receipt.receive','production.finished_receipt.quality','production.maintenance.view','production.maintenance.request','production.maintenance.work','production.maintenance.release','production.telemetry.view','production.telemetry.configure','warehouse.purchase_request.view','warehouse.purchase_order.view','warehouse.stock_count.view'];
  const missingRequired=mandatory.filter(k=>!permissionIds.has(k));
  if(missingRequired.length)fail('Required permissions missing: '+missingRequired.join(', ')+'. Resolve catalog before seed.');
  const missing=permissions.filter(k=>!permissionIds.has(k));
  if(missing.length)console.warn('Existing catalog does not contain these optional keys; not creating them: '+missing.join(', '));
  // Fixed demo IDs and unique DEMO codes provide a second collision guard.
  // Existing records are never updated, even if their identifiers conflict.
  await tx.organizationUnit.create({data:{id:id('org'),code:'DEMO-PROD',name:'واحد تولید آزمایشی'}});
  for(const [name,fullName] of Object.entries(names)){
   const uid=user(name),rid=id('role_'+name),username='demo_'+name;
   await tx.user.create({data:{id:uid,username,fullName:`آزمایشی | ${fullName}`,passwordHash,isActive:true,accessLevel:'ERP'}});
   await tx.role.create({data:{id:rid,key:'demo_'+name,name:fullName,isSystem:false}});
   await tx.userRole.create({data:{userId:uid,roleId:rid}});
   const keys=[...new Set([...viewKeys,...(byRole[name]??[])])].filter(k=>permissionIds.has(k));
   await tx.rolePermission.createMany({data:keys.map(k=>({roleId:rid,permissionId:permissionIds.get(k),scope:'ALL',isAllowed:true}))});
   await tx.employeeAssignment.create({data:{id:id('member_'+name),userId:uid,organizationUnitId:id('org'),responsibilityTitle:fullName,startDate:at(now,-24*90),notes:note}});
   data.users.push({username,role:fullName});
  }
  const items=[['cable','DEMO-CABLE-RAW','کابل خام آزمایشی','RAW_MATERIAL','METER'],['plug','DEMO-PLUG','سوکت آزمایشی','COMPONENT','PIECE'],['fg','DEMO-USB-C','کابل شارژ آزمایشی USB-C','FINISHED_GOOD','PIECE']];
  for(const [key,sku,name,itemType,baseUnit] of items)await tx.item.create({data:{id:id(key),sku,name,itemType,baseUnit,description:note}});
  await tx.supplier.create({data:{id:id('supplier'),code:'DEMO-SUP',name:'تأمین‌کننده فرضی'}});
  await tx.warehouse.create({data:{id:id('warehouse'),code:'DEMO-WH',name:'انبار آزمایشی'}});
  for(const [key,name] of [['raw','مواد اولیه'],['fg_loc','محصول نهایی'],['return_loc','برگشتی تولید']])await tx.stockLocation.create({data:{id:id(key),warehouseId:id('warehouse'),code:'DEMO-'+key.toUpperCase(),name}});
  await tx.productProfile.create({data:{id:id('profile'),itemId:id('fg'),connectorFrom:'USB-A',connectorTo:'USB-C',cableLengthMm:1000,technicalNotes:note}});
  await tx.bomVersion.create({data:{id:id('bom'),productProfileId:id('profile'),versionNumber:1,status:'APPROVED',effectiveFrom:at(now,-24*60),notes:note,lines:{create:[{componentItemId:id('cable'),quantity:'1',wastePercentage:'5',sequence:1},{componentItemId:id('plug'),quantity:'2',wastePercentage:'0',sequence:2}]}}});
  await tx.routingVersion.create({data:{id:id('route'),productProfileId:id('profile'),versionNumber:1,status:'APPROVED',notes:note,createdByUserId:user('planner'),approvedByUserId:user('manager'),approvedAt:at(now,-24*60)}});
  for(const [n,code,name,center,qc,peer] of [[1,'CUT','برش و آماده‌سازی','CUT',false,true],[2,'ASSEMBLE','مونتاژ و تست نهایی','ASSEMBLE',true,false]])await tx.routingStep.create({data:{id:id('step'+n),routingVersionId:id('route'),sequence:n,operationCode:code,operationName:name,workCenterCode:center,inputUnit:'PIECE',outputUnit:'PIECE',setupTimeMinutes:'5',requiresQC:qc,independentQcRequired:qc,operatorReview:peer,instructions:note}});
  await tx.productionQualityPlan.create({data:{routingStepId:id('step2'),required:true,method:'FULL',criteria:'تست پیوستگی، اتصال و ظاهر؛ داده آزمایشی',inspectionStation:'DEMO-QC',createdByUserId:user('manager'),createdAt:at(now,-24*60)}});
  for(const [key,center,managed,status] of [['cut','CUT',false,'ACTIVE'],['assembly','ASSEMBLE',false,'ACTIVE'],['cut_smart','CUT',true,'ACTIVE'],['assembly_smart','ASSEMBLE',true,'ACTIVE'],['repair','CUT',false,'MAINTENANCE'],['spare','CUT',false,'INACTIVE']]){
   await tx.productionMachine.create({data:{id:id(key),code:'DEMO-'+key.toUpperCase(),name:'دستگاه آزمایشی '+key,workCenterCode:center,managedAssignments:managed,status,description:note}});
   if(status==='ACTIVE'){const step=id(center==='CUT'?'step1':'step2');await tx.productionOperationStandard.create({data:{machineId:id(key),routingStepId:step,version:1,status:'ACTIVE',outputUnit:'PIECE',goodPerHour:'100',notes:note,createdByUserId:user('planner'),approvedByUserId:user('manager'),activatedAt:at(now,-24*60)}});}
  }
  for(const op of ['op_a','op_b','op_c']){
   await tx.productionOperatorCapacity.create({data:{operatorUserId:user(op),maxMachines:1}});
   for(const [machine,step] of [['cut_smart','step1'],['assembly_smart','step2']])await tx.productionOperatorQualification.create({data:{operatorUserId:user(op),machineId:id(machine),routingStepId:id(step),enabled:true}});
  }
  await tx.workShift.create({data:{id:id('shift'),code:'DEMO-SHIFT',name:'شیفت آموزشی',version:1}});
  const future=at(dayStart(now),24+7),liveStart=now,liveEnd=new Date(Math.min(+at(now,6),+at(dayStart(now),24)-60000));
  if(+liveEnd-+liveStart<30*60000)fail('Less than 30 minutes remain in Tehran day; seed after local midnight.');
  // Historical dates + current window + tomorrow (all Tehran civil dates).
  const past=Array.from({length:6},(_,i)=>at(dayStart(now),-24*(6-i)+7));
  const windows=[...past.map(d=>({start:d,end:at(d,8)})),{start:liveStart,end:liveEnd},{start:future,end:at(future,8)}];
  for(const op of ['supervisor','op_a','op_b','op_c']){
   const groups=new Map();for(const w of windows){const key=weekStart(w.start).toISOString();groups.set(key,[...(groups.get(key)??[]),w]);}
   for(const [key,ws] of groups){const sched=await tx.employeeShiftSchedule.create({data:{employeeUserId:user(op),weekStartDate:new Date(key),version:1,status:'APPROVED',createdByUserId:user('planner'),submittedByUserId:user('planner'),submittedAt:at(now,-24*30),reviewedByUserId:user('hr'),reviewedAt:at(now,-24*29),publishedAt:at(now,-24*29),notes:note}});for(const w of ws)await tx.employeeShiftScheduleSegment.create({data:{scheduleId:sched.id,workDate:tehranDate(w.start),segmentOrder:1,startsAt:w.start,endsAt:w.end,requiredMinutes:Math.floor((+w.end-+w.start)/60000),workShiftId:id('shift'),notes:note}});}
  }
  const addOrder=async(key,qty,status,start,end)=>{await tx.workOrder.create({data:{id:id(key),orderNumber:'DEMO-'+key.toUpperCase(),productProfileId:id('profile'),bomVersionId:id('bom'),routingVersionId:id('route'),plannedQuantity:String(qty),status,plannedStartAt:start,plannedEndAt:end,notes:note}});data.orders.push({number:'DEMO-'+key.toUpperCase(),quantity:qty,status});};
  await addOrder('history',600,'COMPLETED',past[0],at(past[5],8));
  await addOrder('live',250,'RELEASED',liveStart,liveEnd);
  await addOrder('aps',100,'RELEASED',future,at(future,8));
  await addOrder('shortage',10000,'PLANNED',future,at(future,24*7));
  await addOrder('draft',100,'DRAFT',future,at(future,8));
  const addSession=async(key,order,start,end,managed,first,second)=>{
   const sid=id('session_'+key);await tx.productionShiftSession.create({data:{id:sid,workOrderId:id(order),workShiftId:id('shift'),workDate:tehranDate(start),startsAt:start,endsAt:end,supervisorUserId:user('supervisor'),createdByUserId:user('planner'),createdAt:at(start,-1)}});
   for(const [n,op,machine] of [[1,first,managed?'cut_smart':'cut'],[2,second,managed?'assembly_smart':'assembly']])await tx.productionMachineAssignment.create({data:{id:id(`assign_${key}_${n}`),sessionId:sid,machineId:id(machine),operatorUserId:user(op),assignedByUserId:user('planner'),routingStepId:managed?id('step'+n):null,allocationMode:managed?'MANUAL':'LEGACY',createdAt:at(start,-0.5)}});
  };
  for(let i=0;i<6;i++)await addSession('h'+i,'history',past[i],at(past[i],8),false,i<3?'op_a':'op_b','op_c');
  await addSession('live','live',liveStart,liveEnd,false,'op_a','op_b');
  await addSession('aps','aps',future,at(future,8),true,'op_a','op_b');
  // Ledger-consistent starting receipts, including unmeasured and pending batches.
  const receipt=await tx.goodsReceipt.create({data:{id:id('receipt'),receiptNumber:'DEMO-GR-001',supplierId:id('supplier'),status:'POSTED',receiptDate:at(now,-24*20),description:note}});
  for(const [i,key,item,qty,quality,stock,measured] of [[1,'cable_cert','cable',3000,'APPROVED','AVAILABLE',true],[2,'cable_uncert','cable',500,'APPROVED','AVAILABLE',false],[3,'plug_ok','plug',6000,'APPROVED','AVAILABLE',false],[4,'plug_pending','plug',300,'PENDING','QUARANTINE',false],[5,'plug_rejected','plug',100,'REJECTED','BLOCKED',false]]){
   const batch=await tx.batch.create({data:{id:id(key),itemId:id(item),batchNumber:'DEMO-'+key.toUpperCase(),supplierBatchNumber:'DEMO-LOT-'+i,qualityStatus:quality}});
   const issued=key==='cable_cert'?735:key==='plug_ok'?1400:0;
   const receiptLine=await tx.goodsReceiptLine.create({data:{receiptId:receipt.id,lineNumber:i,itemId:id(item),batchId:batch.id,quantity:String(qty),description:note}});
   await tx.stockMovement.create({data:{itemId:id(item),batchId:batch.id,destinationLocationId:id('raw'),movementType:'RECEIPT',quantity:String(qty),referenceType:'GOODS_RECEIPT',referenceId:receipt.id,status:'POSTED',postedAt:at(now,-24*20),description:`RECEIPT_LINE:${receiptLine.id}`}});
   const b=await tx.stockBalance.create({data:{itemId:id(item),batchId:batch.id,locationId:id('raw'),status:stock,quantity:String(qty-issued)}});
   if(measured)await tx.stockMeasurement.create({data:{stockBalanceId:b.id,itemId:id(item),batchId:batch.id,locationId:id('raw'),unit:'METER',status:'APPROVED',measuredQuantity:'3000',ledgerAtMeasurement:'3000',balanceUpdatedAt:b.updatedAt,verifiedRemaining:String(qty-issued),unverifiedBookQuantity:'0',method:'MANUAL_VERIFIED',instrumentCode:'DEMO-METER',evidenceReference:'DEMO-SYNTHETIC',notes:note,measuredByUserId:user('warehouse'),reviewedByUserId:user('warehouse_qc'),reviewedAt:at(now,-24*19),createdAt:at(now,-24*19)}});
  }
  const makeKit=async(key,order,sequence,time)=>{
   const kit=await tx.materialIssueKit.create({data:{id:id(key),qrCode:'KIT-'+randomUUID(),workOrderId:id(order),sequence,targetFinishedPieces:100,sourceLocationId:id('raw'),receiverUserId:user('supervisor'),preparedByUserId:user('warehouse'),issuedByUserId:user('warehouse'),status:'ACCEPTED',issuedAt:at(time,-0.5),acceptedAt:at(time,-0.25),createdAt:at(time,-1)}});
   data.qr.push({order:'DEMO-'+order.toUpperCase(),sequence,code:kit.qrCode});
   const lines=[];
   for(const [n,item,batch,qty] of [[1,'cable','cable_cert',105],[2,'plug','plug_ok',200]]){
    const r=await tx.stockReservation.create({data:{itemId:id(item),locationId:id('raw'),batchId:id(batch),quantity:String(qty),referenceType:'MATERIAL_KIT',referenceId:kit.id,isActive:false,createdAt:at(time,-1)}});
    const l=await tx.materialIssueKitLine.create({data:{id:id(`${key}_line${n}`),kitId:kit.id,itemId:id(item),batchId:id(batch),reservationId:r.id,quantity:String(qty),lineNumber:n}});lines.push(l.id);
    await tx.stockMovement.create({data:{itemId:id(item),batchId:id(batch),sourceLocationId:id('raw'),movementType:'ISSUE',quantity:String(qty),referenceType:'MATERIAL_KIT',referenceId:kit.id,status:'POSTED',postedAt:at(time,-0.5),description:`Kit line ${r.id}`}});
   }
   return {kit,lines};
  };
  for(let i=0;i<6;i++){
   const key='history_kit'+i,time=past[i],first=i<3?'op_a':'op_b',second='op_c';
   const {kit,lines}=await makeKit(key,'history',i+1,time);
   const g1=i<3?98:95,g2=g1-2;
   for(const [n,op,sender,verifier,input,good,rej,offset,material] of [[1,first,'supervisor',second,100,g1,100-g1,0,[[100,i===0?0:5,i===0?5:0],[0,0,200]]],[2,second,first,'supervisor',g1,g2,2,2,[[0,0,i===0?5:0],[g2*2,200-g2*2,0]]]]){
    const h=await tx.productionStationHandoff.create({data:{id:id(`${key}_h${n}`),qrCode:'STN-'+randomUUID(),kitId:kit.id,routingStepId:id('step'+n),assignmentId:id(`assign_h${i}_${n}`),sequence:n,status:'VERIFIED',inputUnit:'PIECE',inputQuantity:String(input),outputUnit:'PIECE',goodQuantity:String(good),rejectedQuantity:String(rej),offeredByUserId:user(sender),acceptedByUserId:user(op),submittedByUserId:user(op),verifiedByUserId:user(verifier),acceptedAt:at(time,offset),submittedAt:at(time,offset+1),verifiedAt:at(time,offset+1.25),createdAt:at(time,offset-0.05),notes:note}});
    await tx.productionMaterialReport.create({data:{handoffId:h.id,revision:1,status:'VERIFIED',notes:note,reviewNotes:note,reportedByUserId:user(op),reviewedByUserId:user('supervisor'),reviewedAt:at(time,offset+1.1),createdAt:at(time,offset+1),lines:{create:material.map(([c,s,r],j)=>({kitLineId:lines[j],consumedQuantity:String(c),scrapQuantity:String(s),observedRemaining:String(r)}))}}});
    if(n===2)await tx.productionQualityInspection.create({data:{handoffId:h.id,planStepId:id('step2'),revision:1,inspectorUserId:user('qc'),method:'FULL',proposedGood:String(good),proposedRejected:String(rej),inspected:String(good),passed:String(good),rework:'0',scrap:'0',released:true,notes:note,createdAt:at(time,offset+1.15)}});
    if(n===1){await tx.productionScrapCase.create({data:{handoffId:h.id,sourceType:'OUTPUT',sourceId:h.id,revision:1,quantity:String(rej),unit:'PIECE',cause:i<3?'SETUP_LOSS':'RAW_MATERIAL_DEFECT',status:i===0?'REPORTED':'CONFIRMED',note,reportedByUserId:user(op),reviewedByUserId:i===0?null:user('manager'),reviewedAt:i===0?null:at(time,4)}});}
   }
   if(i===0)await tx.productionMachineDowntime.create({data:{assignmentId:id('assign_h0_1'),reason:'MACHINE_FAILURE',status:'CONFIRMED',startsAt:at(time,0.2),endsAt:at(time,0.35),notes:note,reportedByUserId:user(first),decidedByUserId:user('supervisor'),decidedAt:at(time,0.5)}});
   if(i===0){
    const returned=await tx.batch.create({data:{itemId:id('cable'),batchNumber:'DEMO-RET-CABLE',qualityStatus:'PENDING'}});
    const ret=await tx.productionMaterialReturn.create({data:{kitId:kit.id,qrCode:'RET-'+randomUUID(),revision:1,status:'RECEIVED',destinationLocationId:id('return_loc'),requestedByUserId:user('supervisor'),receivedByUserId:user('warehouse'),requestedAt:at(time,3.5),receivedAt:at(time,3.75),requestNote:note,reviewNote:note,lines:{create:[{kitLineId:lines[0],sourceBatchId:id('cable_cert'),receivedBatchId:returned.id,quantity:'5'},{kitLineId:lines[1],sourceBatchId:id('plug_ok'),quantity:'0'}]}}});
    await tx.stockBalance.create({data:{itemId:id('cable'),batchId:returned.id,locationId:id('return_loc'),status:'QUARANTINE',quantity:'5'}});
    await tx.stockMovement.create({data:{itemId:id('cable'),batchId:returned.id,destinationLocationId:id('return_loc'),movementType:'RETURN',quantity:'5',referenceType:'PRODUCTION_MATERIAL_RETURN',referenceId:ret.id,status:'POSTED',postedAt:at(time,3.75),description:`Production kit ${kit.id}; kit line ${lines[0]}; original batch ${id('cable_cert')}`}});
    data.qr.push({order:'DEMO-HISTORY RETURN',sequence:1,code:ret.qrCode});
   }
   // One pending receipt allows actual independent QC; others are historical receipts.
   const fgBatch=await tx.batch.create({data:{itemId:id('fg'),batchNumber:'DEMO-FG-'+(i+1),qualityStatus:i===5?'PENDING':'APPROVED'}});
   const fr=await tx.productionFinishedReceipt.create({data:{kitId:kit.id,finalHandoffId:id(`${key}_h2`),revision:1,itemId:id('fg'),destinationLocationId:id('fg_loc'),quantity:String(g2),status:i===5?'RECEIVED':'APPROVED',batchId:fgBatch.id,requestedByUserId:user(second),requestedAt:at(time,4),requestNote:note,receivedByUserId:user('warehouse'),receivedAt:at(time,4.25),receiptNote:note,inspectedByUserId:i===5?null:user('warehouse_qc'),inspectedAt:i===5?null:at(time,4.5),qualityNote:i===5?null:note}});
   await tx.stockBalance.create({data:{itemId:id('fg'),batchId:fgBatch.id,locationId:id('fg_loc'),status:i===5?'QUARANTINE':'AVAILABLE',quantity:String(g2)}});
   await tx.stockMovement.create({data:{itemId:id('fg'),batchId:fgBatch.id,destinationLocationId:id('fg_loc'),movementType:'PRODUCTION_OUTPUT',quantity:String(g2),referenceType:'ProductionFinishedReceipt',referenceId:fr.id,status:'POSTED',postedAt:at(time,4.25),description:'Verified finished pack receipt'}});
  }
  // APS future, accepted but not started. Existing ledger already includes this issue.
  await makeKit('aps_kit','aps',1,at(now,-1));
  const ticket=await tx.productionMaintenanceTicket.create({data:{machineId:id('repair'),kind:'CORRECTIVE',status:'OPEN',revision:1,requestedByUserId:user('supervisor')}});
  await tx.productionMaintenanceEvent.create({data:{ticketId:ticket.id,revision:1,actorUserId:user('supervisor'),action:'REQUEST',note}});
  // No fake attendance, liveness or device credentials. Telemetry starts manual.
  await tx.auditLog.create({data:{actorUserId:user('manager'),action:'DEMO_FIXTURE_CREATED',entityType:'DemoDataset',entityId:id('dataset'),details:{synthetic:true,localTestDatabase:true,description:note,historyKits:6,apsKits:1,orders:5}}});
 },{isolationLevel:'Serializable',timeout:120000});
 console.log('\nDEMO SEED COMPLETED. Save the following credentials privately.');
 console.log('Common random password for demo accounts:',password);
 console.table(data.users);console.table(data.orders);console.table(data.qr);
 console.log('Live session ends:',new Date(Math.min(+at(now,6),+at(dayStart(now),24)-60000)).toISOString(),'| APS session starts:',at(dayStart(now),31).toISOString());
 console.log('Historical quantities: raw cable 3000 - 735 = 2265 m; connectors 6000 - 1400 = 4600 pieces; FG 567 pieces (474 available, 93 quarantine).');
}finally{await prisma.$disconnect()}
