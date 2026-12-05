const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assessCandidate, scheduleCovers, verifiedPresence, rankCandidates } = require('../modules/production/assignment-planning-policy.ts');
const facts = () => ({sessionId:'session01',machineId:'machine01',operatorUserId:'operator01',machineActive:true,machineManaged:true,orderActive:true,stepMatches:true,operatorActive:true,qualified:true,scheduleCovered:true,sessionEnded:false,live:true,present:true,maxMachines:2,bookings:[]});
const booking = (overrides={}) => ({sessionId:'session01',machineId:'machine02',operatorUserId:'operator01',routingStepId:'step01',...overrides});
test('eligible live allocation, explicit qualification and default one-machine capacity',()=>{
  assert.equal(assessCandidate(facts()).eligible,true);
  assert.equal(assessCandidate({...facts(),maxMachines:1,bookings:[booking()]}).eligible,false);
});
for(const field of ['machineActive','machineManaged','orderActive','stepMatches','operatorActive','qualified','scheduleCovered','present']){
  test(`fails closed when ${field} is false for a live assignment`,()=>assert.equal(assessCandidate({...facts(),[field]:false}).eligible,false));
}
test('ended session blocked; future reservation not represented as attendance',()=>{
  assert.equal(assessCandidate({...facts(),sessionEnded:true}).eligible,false);
  assert.equal(assessCandidate({...facts(),live:false,present:false}).eligible,true);
});
test('same operator can run multiple distinct managed machines only in same session and capacity',()=>{
  assert.equal(assessCandidate({...facts(),bookings:[booking()]}).eligible,true);
  assert.equal(assessCandidate({...facts(),bookings:[booking(),booking({machineId:'machine03'})]}).eligible,false);
  assert.equal(assessCandidate({...facts(),bookings:[booking({sessionId:'session02'})]}).eligible,false);
  assert.equal(assessCandidate({...facts(),bookings:[booking({routingStepId:null})]}).eligible,false);
});
test('device conflict blocks even a different operator; malformed capacity blocks',()=>{
  assert.equal(assessCandidate({...facts(),bookings:[booking({machineId:'machine01',operatorUserId:'operator02'})]}).eligible,false);
  for(const maxMachines of [0,9,1.5,NaN,Infinity]) assert.equal(assessCandidate({...facts(),maxMachines}).eligible,false);
});
const date = s=>new Date(`2026-11-25T${s}:00Z`);
test('schedule allows split sessions for planning but not execution during break or out of bounds',()=>{
  const segments=[{startsAt:date('07:00'),endsAt:date('11:00')},{startsAt:date('12:00'),endsAt:date('16:00')}];
  assert.equal(scheduleCovers(segments,date('07:00'),date('16:00'),date('06:00')),true);
  assert.equal(scheduleCovers(segments,date('07:00'),date('16:00'),date('10:00')),true);
  assert.equal(scheduleCovers(segments,date('07:00'),date('16:00'),date('11:00')),false);
  assert.equal(scheduleCovers(segments,date('06:00'),date('16:00'),date('06:00')),false);
  assert.equal(scheduleCovers(segments,date('07:00'),date('16:00'),date('16:00')),false);
  assert.equal(scheduleCovers([],date('07:00'),date('16:00'),date('07:00')),false);
});
test('overnight interval uses real instants rather than UTC date equality',()=>{
  const start=date('22:00'), end=new Date('2026-11-26T06:00:00Z');
  assert.equal(scheduleCovers([{startsAt:start,endsAt:end}],start,end,new Date('2026-11-26T02:00:00Z')),true);
});
const proof=['GPS','FACE','LIVENESS'].map(verificationType=>({verificationType,status:'PASSED'}));
const entry=()=>({eventType:'CHECK_IN',occurredAt:date('07:00'),source:'PWA',geofencePassed:true,verifications:proof});
const rec=(...events)=>({status:'OPEN',events});
test('verified PWA check-in passes; offline, missing liveness and rejected verification fail',()=>{
  assert.equal(verifiedPresence([rec(entry())],date('10:00')),true);
  for(const e of [{...entry(),source:'OFFLINE'},{...entry(),geofencePassed:false},{...entry(),verifications:proof.slice(0,2)},{...entry(),verifications:[...proof,{verificationType:'FACE',status:'FAILED'}]}]) assert.equal(verifiedPresence([rec(e)],date('10:00')),false);
});
test('closed, break, ambiguous, stale or future entry does not establish presence',()=>{
  for(const eventType of ['CHECK_OUT','AUTO_CHECK_OUT','BREAK_START']) assert.equal(verifiedPresence([rec(entry(),{...entry(),eventType,occurredAt:date('09:00')})],date('10:00')),false);
  assert.equal(verifiedPresence([rec(entry()),rec(entry())],date('10:00')),false);
  assert.equal(verifiedPresence([{...rec(entry()),status:'APPROVED'}],date('10:00')),false);
  assert.equal(verifiedPresence([rec(entry())],date('06:00')),false);
  assert.equal(verifiedPresence([rec(entry())],date('23:01')),false);
  assert.equal(verifiedPresence([rec(...Array(1001).fill(entry()))],date('10:00')),false);
});
test('break completed after verified entry restores presence; no entry fails',()=>{
  assert.equal(verifiedPresence([rec(entry(),{...entry(),eventType:'BREAK_START',occurredAt:date('08:00')},{...entry(),eventType:'BREAK_END',occurredAt:date('09:00')})],date('10:00')),true);
  assert.equal(verifiedPresence([rec({...entry(),eventType:'BREAK_END'})],date('10:00')),false);
});
test('ranking is deterministic, eligibility-first, least load and remaining capacity, without mutation',()=>{
  const rows=[{operatorUserId:'b',eligible:true,usedMachines:0,maxMachines:2},{operatorUserId:'a',eligible:true,usedMachines:0,maxMachines:2},{operatorUserId:'c',eligible:true,usedMachines:0,maxMachines:3},{operatorUserId:'d',eligible:false,usedMachines:0,maxMachines:8},{operatorUserId:'e',eligible:true,usedMachines:1,maxMachines:8}];
  assert.deepEqual(rankCandidates(rows).map(r=>r.operatorUserId),['c','a','b','e']);
  assert.deepEqual(rows.map(r=>r.operatorUserId),['b','a','c','d','e']);
});
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('legacy entry cannot bypass managed rules; offer, accept and peer review recheck inside execution transactions',()=>{
  const service=read('modules/production/execution-service.ts');
  assert.match(service,/if \(machine\.managedAssignments\) fail/);
  assert.match(service,/await guardManaged\(tx, input\.assignmentId, step\.id\);\s*const approved = await guardApsCustody\(tx, [^\n]+\);\s*const handoff = await tx\.productionStationHandoff\.create/);
  assert.match(service,/await guardManaged\(tx, handoff\.assignmentId, handoff\.routingStepId\);\s*const acceptedAt = new Date\(\);\s*if \(!handoff\.assignment\.operator\.isActive \|\| handoff\.assignment\.operator\.accessLevel !== "ERP" \|\| handoff\.assignment\.session\.startsAt > acceptedAt \|\| handoff\.assignment\.session\.endsAt <= acceptedAt\) fail\([^\n]+, 403\);\s*const approved = await guardApsCustody\(tx, [^\n]+\);\s*const changed/);
  assert.match(service,/await guardManaged\(tx, assignmentId, next\.id\)/);
});
test('new API has independent global rights, origin checks and no build-runtime override',()=>{
  const api=read('app/api/production/execution/planning/route.ts');
  assert.match(api,/authorizeGlobalRequest\(request,"production\.work_order\.view"\)/);
  assert.match(api,/authorizeGlobalRequest\(request,"production\.work_order\.create"\)/);
  assert.match(api,/authorizeGlobalRequest\(request,"production\.work_order\.approve"\)/);
  assert.equal((api.match(/assertSameOriginRequest\(request\)/g)||[]).length,2);
  assert.doesNotMatch(api,/export const runtime/);
});
test('migration retains machine uniqueness and historical default; no stock or attendance schema writes',()=>{
  const migration=read('prisma/migrations/20261125080000_production_managed_assignments/migration.sql');
  assert.match(migration,/DROP INDEX "ProductionMachineAssignment_sessionId_operatorUserId_key"/);
  assert.doesNotMatch(migration,/DROP (?:TABLE|INDEX).*machineId_key/);
  assert.match(migration,/DEFAULT 'LEGACY'/);
  assert.match(migration,/CHECK \(\("routingStepId" IS NULL\) = \("allocationMode" = 'LEGACY'\)\)/);
  assert.doesNotMatch(migration,/ALTER TABLE "(?:Stock|Attendance|MaterialIssueKit)/);
});

test('explicit match-only attendance is accepted only with policy opt-in and server marker',()=>{
  const e={...entry(),verifications:[proof[0],{...proof[1],provider:'SAHAND_LOCAL_SFACE',details:{mode:'FACE_MATCH_ONLY',livenessPerformed:false}}]};
  assert.equal(verifiedPresence([rec(e)],date('10:00')),false);
  assert.equal(verifiedPresence([rec(e)],date('10:00'),true),true);
  assert.equal(verifiedPresence([rec({...entry(),verifications:proof.slice(0,2)})],date('10:00'),true),false);
  assert.equal(verifiedPresence([rec({...e,verifications:[...e.verifications,{verificationType:'LIVENESS',status:'FAILED'}]})],date('10:00'),true),false);
});
