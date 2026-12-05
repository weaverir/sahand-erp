const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createRequire } = require('node:module');
const file = path.resolve(__dirname,'../modules/production/assignment-planning-service.ts');
const localRequire = createRequire(file);
const {productionHolidaySchedule}=require("./production-holiday-schedule-fixture.cjs");
const compiled = ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const key={sessionId:'session01',machineId:'machine01',routingStepId:'step01'};
const actor='manager01';
function harness(options={}) {
  const now=Date.now(), start=new Date(now+3600000),end=new Date(now+8*3600000);
  const liveStart=new Date(now-3600000);
  const session={id:key.sessionId,workShiftId:'shift01',workDate:new Date(new Date(+(options.live?liveStart:start)+210*60000).toISOString().slice(0,10)+"T00:00:00Z"),startsAt:options.live?liveStart:start,endsAt:end,workOrder:{status:'RELEASED',routingVersionId:'version01'}};
  if(options.holiday){const civil=new Date('2099-01-12T00:00:00Z'); session.workDate=civil;session.startsAt=new Date('2099-01-12T03:30:00Z');session.endsAt=new Date('2099-01-12T11:30:00Z');}
  const member={id:'member01',organizationUnitId:'unit01',isPrimary:true,assignmentType:'PRIMARY',status:'ACTIVE',startDate:new Date('2023-01-01'),endDate:null};
  const exception={id:'exception01',employeeAssignmentId:member.id,workDate:session.workDate,startsAt:session.startsAt,endsAt:session.endsAt,mandatory:true,status:'APPROVED',version:2,reviewedAt:new Date('2025-01-01'),reviewedByUserId:'hr01',...options.exception};
  const machine={id:key.machineId,status:'ACTIVE',managedAssignments:true,workCenterCode:'CENTER01'};
  const step={id:key.routingStepId,routingVersionId:'version01',workCenterCode:'CENTER01',routingVersion:{status:'APPROVED'}};
  const calls=[],audit=[],rows=options.bookings??[];
  let attempts=0;
  const tx={
    productionApsBaseline:{findMany:async()=>options.baselines??[]},
    productionShiftSession:{findUnique:async()=>session},
    productionMachine:{findUnique:async()=>({...machine,...options.machine}),update:async args=>{calls.push(['machine.update',args]);return machine;}},
    routingStep:{findUnique:async()=>({...step,...options.step})},
    user:{findUnique:async({where})=>({id:where.id,fullName:where.id,isActive:true,accessLevel:'ERP',employeeProfile:{employmentStatus:'ACTIVE'},...options.operator})},
    employeeAssignment:{findFirst:async()=>options.noMembership?null:{id:'member01'},findMany:async()=>options.noMembership?[]:[member]},
    holidayCalendarDay:{findMany:async()=>[{isHoliday:!!options.holiday,isWorkingDayOverride:options.holiday?null:true}]},
    exceptionalShift:{findMany:async()=>options.noException?[]:[exception]},leaveRequest:{findFirst:async()=>options.leave?{id:"leave01"}:null},
    productionOperatorQualification:{findUnique:async()=>options.noQualification?null:{enabled:true},findMany:async()=>[{operatorUserId:'operator02'},{operatorUserId:'operator01'}],upsert:async args=>{calls.push(['qualification.upsert',args]);return{id:'qualification01'};}},
    productionOperatorCapacity:{findUnique:async()=>({maxMachines:options.capacity??2}),upsert:async args=>{calls.push(['capacity.upsert',args]);return args.create;}},
    employeeShiftScheduleSegment:{findMany:async()=>options.noSchedule?[]:[{startsAt:session.startsAt,endsAt:session.endsAt}]},
    productionMachineAssignment:{findMany:async ({where})=>rows.filter(r=>r.id!==where.id?.not && (r.machineId===key.machineId||r.operatorUserId===where.OR[1].operatorUserId)),count:async()=>options.legacyCount??0,
      findUnique:async()=>options.assignment??null,create:async args=>{calls.push(['assignment.create',args]);return{id:'assignment01',operatorUserId:args.data.operatorUserId};},update:async args=>{calls.push(['assignment.update',args]);return{id:args.where.id,operatorUserId:args.data.operatorUserId};}},
    attendanceRecord:{findMany:async()=> (options.records??[]).map(r=>({...r,workDate:session.workDate}))},
    auditLog:{create:async ({data})=>{audit.push(data);return{};}},
  };
  const prisma={$transaction:async(fn,config)=>{assert.equal(config.isolationLevel,'Serializable');attempts++;if(options.retry&&attempts===1)throw Object.assign(new Error('retry'),{code:'P2034'});return fn(tx);}};
  const mod={exports:{}};
  const mockRequire=id=>id==='./production-holiday-schedule'?{productionHolidaySchedule}:id==='server-only'?{}:id==='@/libs/prisma'?{prisma}:id==='@/modules/permissions/access-control'?{checkPermission:async(_arg,client)=>{assert.equal(client,tx);return{allowed:!options.noPermission};}}:localRequire(id.endsWith('policy')?id+'.ts':id);
  new Function('require','module','exports',compiled)(mockRequire,mod,mod.exports);
  return {service:mod.exports,calls,audit,tx,attempts:()=>attempts};
}
test('managed manual creation uses real decision and audit in a serializable transaction',async()=>{
  const h=harness();const result=await h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator01'},actor);
  assert.equal(result.operatorUserId,'operator01');assert.equal(h.calls[0][1].data.allocationMode,'MANUAL');assert.equal(h.audit[0].details.presenceVerified,false);assert.equal(h.audit[0].details.live,false);
});
test('automatic choice re-evaluates capacity and deterministic recommendation; retry is bounded',async()=>{
  const h=harness({retry:true,bookings:[{id:'assigned02',sessionId:key.sessionId,machineId:'machine02',operatorUserId:'operator01',routingStepId:'step01'}]});
  const result=await h.service.allocateManaged({...key,mode:'AUTO'},actor);
  assert.equal(result.operatorUserId,'operator02');assert.equal(h.attempts(),2);assert.equal(h.calls.length,1);
});
test('stale suggestion cannot silently choose a different operator',async()=>{
  const h=harness();await assert.rejects(h.service.allocateManaged({...key,mode:'SUGGESTED',operatorUserId:'operator02'},actor));assert.equal(h.calls.length,0);assert.equal(h.audit.length,0);
});
for(const [name,options] of [['no qualification',{noQualification:true}],['no permission',{noPermission:true}],['no schedule',{noSchedule:true}],['inactive employee',{operator:{isActive:false}}],['inactive machine',{machine:{status:'MAINTENANCE'}}],['wrong operation',{step:{routingVersionId:'version02'}}],['live without attendance',{live:true}],['capacity exceeded',{capacity:1,bookings:[{id:'assigned02',sessionId:key.sessionId,machineId:'machine02',operatorUserId:'operator01',routingStepId:'step01'}]}]]){
  test(`allocation denies ${name} before any write`,async()=>{const h=harness(options);await assert.rejects(h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator01'},actor));assert.equal(h.calls.length,0);assert.equal(h.audit.length,0);});
}
const old={...key,id:'assignment01',operatorUserId:'operator01',_count:{handoffs:0,downtimes:0},machine:{managedAssignments:true}};
test('unused assignment may change operator with audit, retaining assignment id',async()=>{
  const h=harness({assignment:old});await h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator02',replaceAssignmentId:old.id,expectedOperatorUserId:old.operatorUserId,reason:'تعویض اپراتور'},actor);
  assert.equal(h.calls[0][0],'assignment.update');assert.deepEqual(h.calls[0][1].data,{operatorUserId:'operator02'});assert.equal(h.audit[0].details.previousOperatorUserId,'operator01');
});
test('historical assignment, stale expected operator and missing reason block reassignment',async()=>{
  for(const [assignment,expectedOperatorUserId,reason] of [[{...old,_count:{handoffs:1,downtimes:0}},old.operatorUserId,'reason'],[{...old,_count:{handoffs:0,downtimes:1}},old.operatorUserId,'reason'],[old,'operator03','reason'],[old,old.operatorUserId,'']]){
    const h=harness({assignment});await assert.rejects(h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator02',replaceAssignmentId:old.id,expectedOperatorUserId,reason},actor));assert.equal(h.calls.length,0);
  }
});
test('managed custody cannot use mismatched routing or lack live evidence; legacy unconfigured stays compatible',async()=>{
  const h=harness({assignment:old,live:true});await assert.rejects(h.service.requireManagedCustody(h.tx,old.id,'step02'));await assert.rejects(h.service.requireManagedCustody(h.tx,old.id,'step01'));
  const legacy=harness({assignment:{...old,routingStepId:null,machine:{managedAssignments:false}}});await legacy.service.requireManagedCustody(legacy.tx,old.id,'step02');
  const blocked=harness({assignment:{...old,routingStepId:null,machine:{managedAssignments:true}}});await assert.rejects(blocked.service.requireManagedCustody(blocked.tx,old.id,'step01'));
});
test('configuration refuses self-grant, invalid capacity and activation with legacy bookings',async()=>{
  const h=harness({machine:{managedAssignments:false},legacyCount:1});
  await assert.rejects(h.service.configureAssignment({action:'CAPACITY',operatorUserId:actor,maxMachines:2,reason:'reason'},actor));
  await assert.rejects(h.service.configureAssignment({action:'CAPACITY',operatorUserId:'operator01',maxMachines:9,reason:'reason'},actor));
  await assert.rejects(h.service.configureAssignment({action:'QUALIFICATION',operatorUserId:'operator01',machineId:key.machineId,routingStepId:key.routingStepId,enabled:true,reason:'reason'},actor));assert.equal(h.calls.length,0);
});
test('strict parsing blocks injected payload and arbitrary auto choice',async()=>{
  const h=harness();await assert.rejects(h.service.allocateManaged({...key,mode:'AUTO',operatorUserId:'operator01'},actor));await assert.rejects(h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator01',unexpected:true},actor));assert.equal(h.calls.length,0);
});
test('verified live check-in authorizes managed allocation and destination custody',async()=>{
  const record={status:'OPEN',workDate:new Date('2026-11-25T00:00:00Z'),events:[{eventType:'CHECK_IN',occurredAt:new Date(Date.now()-1800000),source:'PWA',geofencePassed:true,verifications:['GPS','FACE','LIVENESS'].map(verificationType=>({verificationType,status:'PASSED'}))}]};
  const h=harness({assignment:old,live:true,records:[record]});
  await h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator01'},actor);
  assert.equal(h.audit[0].details.presenceVerified,true);await h.service.requireManagedCustody(h.tx,old.id,key.routingStepId);
});
test('first qualification enables managed device and records change; capacity change is audited',async()=>{
  const h=harness({machine:{managedAssignments:false},noQualification:true});
  await h.service.configureAssignment({action:'QUALIFICATION',operatorUserId:'operator01',machineId:key.machineId,routingStepId:key.routingStepId,enabled:true,reason:'training'},actor);
  assert.equal(h.calls[0][0],'machine.update');assert.equal(h.calls[1][0],'qualification.upsert');assert.equal(h.audit[0].details.after,true);
  await h.service.configureAssignment({action:'CAPACITY',operatorUserId:'operator01',maxMachines:3,reason:'capacity approved'},actor);
  assert.equal(h.audit[1].details.before,2);assert.equal(h.audit[1].details.after,3);
});
function baseline(change={}){return {workOrderId:'order01',evidence:{version:1,orderId:'order01',operations:[{kitId:'kit01',stepId:'step01',assignmentId:'assignment01',machineId:'machine02',operatorId:'operator01',start:new Date(Date.now()+2*3600000).toISOString(),end:new Date(Date.now()+3*3600000).toISOString(),...change}]}};}
test('manual managed assignment cannot use operator reserved by active APS baseline',async()=>{const h=harness({baselines:[baseline()]});await assert.rejects(h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator01'},actor),{statusCode:409});assert.equal(h.calls.length,0);assert.equal(h.audit.length,0);});
test('automatic and preview select free qualified operator instead of committed operator',async()=>{const h=harness({baselines:[baseline()]});const preview=await h.service.previewAssignments(key);assert.equal(preview.recommendedOperatorUserId,'operator02');assert.equal(preview.candidates.find(p=>p.operatorUserId==='operator01').eligible,false);assert.equal((await h.service.allocateManaged({...key,mode:'AUTO'},actor)).operatorUserId,'operator02');});
test('suggested assignment is stale when baseline commits operator after preview',async()=>{const h=harness({baselines:[baseline()]});await assert.rejects(h.service.allocateManaged({...key,mode:'SUGGESTED',operatorUserId:'operator01'},actor),{statusCode:409});assert.equal(h.calls.length,0);});
test('all managed candidates blocked when device is committed, even with parallel operator capacity',async()=>{const h=harness({baselines:[baseline({machineId:key.machineId})],capacity:8});assert.equal((await h.service.previewAssignments(key)).recommendedOperatorUserId,null);await assert.rejects(h.service.allocateManaged({...key,mode:'AUTO'},actor),{statusCode:409});assert.equal(h.calls.length,0);});
test('reassignment of referenced assignment blocked even without overlapping dates',async()=>{const h=harness({assignment:old,baselines:[baseline({start:new Date(Date.now()+10*3600000).toISOString(),end:new Date(Date.now()+11*3600000).toISOString()})]});await assert.rejects(h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator02',replaceAssignmentId:old.id,expectedOperatorUserId:old.operatorUserId,reason:'change operator'},actor),{statusCode:409});assert.equal(h.calls.length,0);});
test('managed malformed baseline fails before writes',async()=>{const h=harness({baselines:[baseline({assignmentId:null})]});await assert.rejects(h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator02'},actor),{statusCode:409});assert.equal(h.calls.length,0);});

test('managed holiday allocation requires exact approved mandatory HR exception and audits its ID',async()=>{const h=harness({holiday:true,noSchedule:true});const r=await h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator01'},actor);assert.equal(r.operatorUserId,'operator01');assert.equal(h.audit[0].details.exceptionalShiftId,'exception01');});
test('weekly holiday schedule never substitutes missing, optional, cancelled, short or leave-conflicting exceptional approval',async()=>{for(const patch of [{noException:true},{exception:{mandatory:false}},{exception:{status:'CANCELLED'}},{exception:{endsAt:new Date('2099-01-12T10:30:00Z')}},{leave:true}]){const h=harness({holiday:true,...patch});await assert.rejects(h.service.allocateManaged({...key,mode:'MANUAL',operatorUserId:'operator01'},actor));assert.equal(h.calls.length,0);}});

test('reviewed APS registration writes exact operator with manual mode and audit group',async()=>{
  const h=harness();h.tx.productionMachineAssignment.findFirst=async()=>null;
  const s=await h.tx.productionShiftSession.findUnique();
  const result=await h.service.registerReviewedApsResource(h.tx,actor,{...key,stepId:key.routingStepId,operatorId:'operator02',start:s.startsAt.toISOString(),end:s.endsAt.toISOString()},'batch01','review');
  assert.equal(result.operatorUserId,'operator02');assert.equal(h.calls[0][1].data.allocationMode,'MANUAL');assert.equal(h.audit[0].details.source,'APS_RESOURCE_REVIEW');assert.equal(h.audit[0].details.batchId,'batch01');
});
test('reviewed APS registration rejects occupied stage, leave, revoked qualification and started session',async()=>{
  for(const options of [{existing:true},{leave:true},{noQualification:true},{live:true}]){
    const h=harness(options);h.tx.productionMachineAssignment.findFirst=async()=>options.existing?{id:'existing'}:null;
    const s=await h.tx.productionShiftSession.findUnique();
    await assert.rejects(h.service.registerReviewedApsResource(h.tx,actor,{...key,stepId:key.routingStepId,operatorId:'operator02',start:s.startsAt.toISOString(),end:s.endsAt.toISOString()},'batch01','review'));
    assert.equal(h.calls.length,0);assert.equal(h.audit.length,0);
  }
});
