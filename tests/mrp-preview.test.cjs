/** Run in Node 22+: node --experimental-strip-types --test tests/mrp-preview.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const { previewMrp } = require('../modules/mrp/mrp-preview.ts');

const items = [
  {id:'CABLE',sku:'FINAL-USB',name:'USB Cable',itemType:'FINISHED_GOOD',baseUnit:'PIECE'},
  {id:'CUT',sku:'CUT-CABLE',name:'Cut cable',itemType:'SEMI_FINISHED',baseUnit:'PIECE'},
  {id:'WIRE',sku:'WIRE-RAW',name:'Raw wire',itemType:'RAW_MATERIAL',baseUnit:'METER'},
  {id:'A',sku:'USB-A',name:'Type A',itemType:'COMPONENT',baseUnit:'PIECE'},
  {id:'C',sku:'USB-C',name:'Type C',itemType:'COMPONENT',baseUnit:'PIECE'},
];
const bom = (productItemId,lines)=>({productItemId,versionId:`${productItemId}-v1`,status:'APPROVED',lines});
const line = (componentItemId, quantity, wastePercentage='0')=>({componentItemId,quantity,wastePercentage});
const boms=[
  bom('CABLE',[line('CUT','1'),line('A','1','2'),line('C','1')]),
  bom('CUT',[line('WIRE','1','3')]),
];
const stock=(itemId,quantity,confidence='VERIFIED',stockStatus='AVAILABLE',qualityApproved=true)=>({itemId,quantity,confidence,stockStatus,qualityApproved});
const make=(overrides={})=>({items,boms,stock:[],reservations:[],orderLines:[{itemId:'CABLE',quantity:'1000'}],asOf:'2026-11-23T00:00:00Z',...overrides});
const bySku=(result,sku)=>result.lines.find(x=>x.sku===sku);

test('nested BOM nets semi-finished stock before raw components',()=>{
 const r=previewMrp(make({stock:[stock('CUT','600'),stock('WIRE','100'),stock('A','1050'),stock('C','800')]}));
 assert.equal(r.complete,true);
 assert.equal(bySku(r,'CUT-CABLE').uncovered,'400');
 assert.equal(bySku(r,'WIRE-RAW').required,'412');
 assert.equal(bySku(r,'WIRE-RAW').uncovered,'312');
 assert.equal(bySku(r,'USB-A').required,'1020');
 assert.equal(bySku(r,'USB-A').uncovered,'0');
 assert.equal(bySku(r,'USB-C').uncovered,'200');
});

test('active reservations reduce verified free stock',()=>{
 const r=previewMrp(make({stock:[stock('CUT','1000')],reservations:[{itemId:'CUT',quantity:'250'}]}));
 assert.equal(bySku(r,'CUT-CABLE').uncovered,'250');
 assert.equal(bySku(r,'WIRE-RAW').required,'257.5');
});

test('declared roll length, quarantined and rejected stock are excluded',()=>{
 const r=previewMrp(make({stock:[stock('WIRE','5000','DECLARED'),stock('WIRE','50','VERIFIED','QUARANTINE'),stock('WIRE','20','VERIFIED','AVAILABLE',false)]}));
 assert.equal(bySku(r,'WIRE-RAW').uncovered,'1030');
 assert.equal(bySku(r,'WIRE-RAW').uncertainStockExcluded,'5000');
});

test('no BOM for manufactured item is blocking, not assumed purchased',()=>{
 const r=previewMrp(make({boms:[]}));
 assert.equal(r.complete,false);
 assert.equal(bySku(r,'FINAL-USB').type,'UNRESOLVED');
 assert.equal(bySku(r,'WIRE-RAW'),undefined);
});

test('optional unconfigured BOM blocks demand planning',()=>{
 const r=previewMrp(make({boms:[bom('CABLE',[{...line('A','1'),isOptional:true}])]}));
 assert.equal(r.complete,false);
 assert.match(r.issues[0],/Unresolved/);
});

test('ambiguous multiple approved BOMS fail closed',()=>{
 assert.throws(()=>previewMrp(make({boms:[...boms,bom('CABLE',[line('A','1')])]})),/Ambiguous/);
});

test('a cycle is detected without infinite loop',()=>{
 const cyc=[...boms,bom('WIRE',[line('CABLE','1')])];
 const r=previewMrp(make({boms:cyc}));
 assert.equal(r.complete,false);
 assert.match(r.issues.join(' '),/Cyclic/);
});

test('negative decimal and noninteger piece order are refused',()=>{
 assert.throws(()=>previewMrp(make({orderLines:[{itemId:'CABLE',quantity:'0.5'}]})),/Non-integer/);
 assert.throws(()=>previewMrp(make({stock:[stock('WIRE','-1')]})),/non-negative/);
});

test('a raw component is rounded up to whole piece when waste applies',()=>{
 const r=previewMrp(make({orderLines:[{itemId:'CABLE',quantity:'1'}]}));
 assert.equal(bySku(r,'USB-A').required,'2');
 assert.equal(bySku(r,'WIRE-RAW').required,'1.03');
});

test('does not mutate caller snapshot',()=>{
 const data=make({stock:[stock('WIRE','100')]});
 const inputBefore=JSON.stringify(data);
 previewMrp(data);
 assert.equal(JSON.stringify(data),inputBefore);
});


test('fractional inventory for countable items is refused',()=>{
 assert.throws(()=>previewMrp(make({stock:[stock('A','0.5')]})),/Fractional stock/);
 assert.throws(()=>previewMrp(make({reservations:[{itemId:'C',quantity:'1.2'}]})),/Fractional reservation/);
});
