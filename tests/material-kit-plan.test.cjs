const test=require('node:test'),assert=require('node:assert/strict');
const {planWorkOrderKits}=require('../modules/production/material-kit-plan.ts');
const base={workOrderId:'work_order_1234',orderNumber:'MO-12',status:'RELEASED',bomStatus:'APPROVED',plannedQuantity:'250',materials:[
{itemId:'A',sku:'A',name:'A',unit:'PIECE',perFinishedUnit:'1',wastePercentage:'0'},
{itemId:'C',sku:'C',name:'C',unit:'PIECE',perFinishedUnit:'1',wastePercentage:'2'},
{itemId:'WIRE',sku:'WIRE',name:'سیم',unit:'METER',perFinishedUnit:'1.2',wastePercentage:'0'},
]};
test('splits order into 100+100+50 planned kits',()=>{const r=planWorkOrderKits(base);assert.deepEqual(r.kits.map(x=>x.targetFinishedPieces),[100,100,50]);assert.equal(r.kits[0].materials[0].required,'100');assert.equal(r.kits[0].materials[1].required,'102');assert.equal(r.kits[2].materials[1].required,'51');assert.equal(r.kits[0].materials[2].required,'120');assert.equal(r.kits[2].materials[2].handling,'MEASURED_BULK')});
test('never generates an issued/QR code',()=>{const r=planWorkOrderKits(base);assert.equal(r.kits[0].status,'PLAN_ONLY');assert.equal('qrId' in r.kits[0],false)});
test('blocks draft orders',()=>assert.throws(()=>planWorkOrderKits({...base,status:'DRAFT'})));
test('blocks unapproved BOM',()=>assert.throws(()=>planWorkOrderKits({...base,bomStatus:'DRAFT'})));
test('blocks fractional final item and invalid percent',()=>{assert.throws(()=>planWorkOrderKits({...base,plannedQuantity:'99.5'}));assert.throws(()=>planWorkOrderKits({...base,materials:[{...base.materials[0],wastePercentage:'101'}]}))});
test('blocks duplicated raw material instead of double counting',()=>assert.throws(()=>planWorkOrderKits({...base,materials:[base.materials[0],base.materials[0]]})));
test('does not mutate source',()=>{const before=JSON.stringify(base);planWorkOrderKits(base);assert.equal(JSON.stringify(base),before)});
