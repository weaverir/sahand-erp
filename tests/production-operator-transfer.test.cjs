const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const read = p => fs.readFileSync(path.join(__dirname,'..',p),'utf8');
let rules, routing, execution;
test.before(async () => {
  rules = await import(pathToFileURL(path.join(__dirname,'../modules/production/operator-transfer-policy.ts')).href);
  routing = await import(pathToFileURL(path.join(__dirname,'../modules/production/routing-policy.ts')).href);
  execution = await import(pathToFileURL(path.join(__dirname,'../modules/production/execution-policy.ts')).href);
});
const initial = {actor:'sup',kitReceiver:'sup',destinationSupervisor:'sup',destinationOperator:'op1',previous:null};
const onward = {...initial,actor:'op1',destinationOperator:'op2',previous:{acceptedByUserId:'op1',operatorUserId:'op1'}};
test('first issue is still controlled by the warehouse receiver and not the receiving operator',()=>{
  assert.equal(rules.canOfferStation(initial),true);
  for (const actor of ['op1','other']) assert.equal(rules.canOfferStation({...initial,actor}),false);
  assert.equal(rules.canOfferStation({...initial,destinationSupervisor:'other'}),false);
});
test('onward transfer belongs only to the previously accepted assigned operator',()=>{
  assert.equal(rules.canOfferStation(onward),true);
  for (const actor of ['sup','op2','other']) assert.equal(rules.canOfferStation({...onward,actor}),false);
  assert.equal(rules.canOfferStation({...onward,previous:{acceptedByUserId:null,operatorUserId:'op1'}}),false);
  assert.equal(rules.canOfferStation({...onward,previous:{acceptedByUserId:'op1',operatorUserId:'other'}}),false);
  assert.equal(rules.canOfferStation({...onward,destinationOperator:'op1'}),false);
});
test('only independent destination operator reviews an explicitly enabled non-QC intermediate step',()=>{
  const base={operatorReview:true,requiresQC:false,hasNext:true,actor:'op2',sourceOperator:'op1',destinationOperator:'op2'};
  assert.equal(rules.canPeerReview(base),true);
  for (const patch of [{operatorReview:false},{requiresQC:true},{hasNext:false},{actor:'other'},{sourceOperator:'op2'},{sourceOperator:null}]) assert.equal(rules.canPeerReview({...base,...patch}),false);
});
const step = (code, patch={})=>({operationCode:code,operationName:'عملیات',workCenterCode:'WC-1',inputUnit:'PIECE',outputUnit:'PIECE',requiresQC:false,...patch});
const draft = steps=>routing.parseRoutingDraft({productProfileId:'profile12345',steps});
test('legacy drafts preserve supervisor approval, opt-in is per versioned intermediate operation',()=>{
  assert.equal(draft([step('AA'),step('BB')]).steps[0].operatorReview,false);
  assert.equal(draft([step('AA',{operatorReview:true}),step('BB')]).steps[0].operatorReview,true);
  assert.throws(()=>draft([step('AA',{operatorReview:true,requiresQC:true}),step('BB')]));
  assert.throws(()=>draft([step('AA',{operatorReview:true})]));
  assert.throws(()=>draft([step('AA',{operatorReview:'yes'}),step('BB')]));
});
test('offer request validates QR without permitting unknown fields',()=>{
  const raw={kitId:'kit12345678',routingStepId:'step12345678',assignmentId:'assign12345678',inputUnit:'PIECE',inputQuantity:'8',outputUnit:'PIECE'};
  const qr='KIT-12345678-1234-1234-1234-123456789abc';
  assert.equal(execution.parseHandoff(raw).qrCode,null);
  assert.equal(execution.parseHandoff({...raw,qrCode:qr}).qrCode,qr);
  assert.throws(()=>execution.parseHandoff({...raw,qrCode:'wrong'}));
  assert.throws(()=>execution.parseHandoff({...raw,actor:'sup'}));
});
test('peer review stays transaction-only, independent, exact and audit recorded without accepting custody',()=>{
  const s=read('modules/production/execution-service.ts').split('export async function peerVerifyStationHandoff')[1];
  for(const check of ['return serializable','handoff.kit.qrCode !== qrCode','latest?.id !== id','assignment.session.workOrderId !== handoff.kit.workOrderId','assignment.session.endsAt <= now','canPeerReview(','if (review.corrected)','status: "SUBMITTED"','STATION_HANDOFF_PEER_VERIFIED']) assert.ok(s.includes(check),check);
  assert.doesNotMatch(s,/status: "ACCEPTED"|stockBalance\.update|productionMaterialReport\.update/);
  const api=read('app/api/production/execution/handoffs/[id]/peer-verify/route.ts');
  assert.match(api,/assertSameOriginRequest\(request\)/);
  assert.match(api,/authorizeRequest\(request, "production\.work_order\.view"\)/);
});
test('onward offers preserve all material and routing gates; initial QR is optional only for old initial UI',()=>{
  const s=read('modules/production/execution-service.ts').split('export async function offerStationHandoff')[1].split('export async function acceptStationHandoff')[0];
  for(const check of ['previous.length !== previousStepIndex','p.routingStepId !== steps[i].id','p.status !== "VERIFIED"','previousStepIndex > 0 && qrCode !== kit.qrCode','signedIds.has(p.id)','exactTransfer(','canOfferStation(','assignment.session.endsAt <= now']) assert.ok(s.includes(check),check);
  assert.match(s,/offeredByUserId: actor/);
  const scan=read('app/api/production/execution/scan/route.ts');
  assert.match(scan,/canSend && ready && signed/);
  const ui=read('app/(erp)/production/stations/scan/scan-client.tsx');
  assert.match(ui,/scan.canSend && scan.nextStep/);
  assert.match(ui,/qrCode: scan.qrCode/);
  assert.match(ui,/peer-verify/);
});
test('new migration is additive and old routing policy does not change',()=>{
  const sql=read('prisma/migrations/20261124223000_operator_station_transfer/migration.sql');
  assert.match(sql,/ADD COLUMN "operatorReview" BOOLEAN NOT NULL DEFAULT false/);
  assert.doesNotMatch(sql,/DROP|UPDATE |DELETE |ALTER TABLE "(?:WorkOrder|StockBalance|StockMovement|MaterialIssueKit)"/);
});
