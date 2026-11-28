const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseDraftBom, verifyBomApproval, quantityFitsUnit } = require('../modules/mrp/bom-draft-policy.ts');
const valid = {productItemId:'prod1', notes:'sample', lines:[
  {componentItemId:'wire1', quantity:'1.0200', wastePercentage:'2.5000'},
  {componentItemId:'connA', quantity:'1', wastePercentage:'0'},
]};
test('accepts strict valid BOM draft',()=>{ const r=parseDraftBom(valid);assert.equal(r.ok,true); assert.equal(r.value.lines.length,2);});
test('rejects duplicate components',()=>assert.equal(parseDraftBom({...valid,lines:[valid.lines[0],valid.lines[0]]}).ok,false));
test('rejects direct self consumption',()=>assert.equal(parseDraftBom({...valid,lines:[{...valid.lines[0],componentItemId:'prod1'}]}).ok,false));
test('rejects unknown fields',()=>assert.equal(parseDraftBom({...valid,foo:1}).ok,false));
test('rejects negative and oversized decimals',()=>{
 assert.equal(parseDraftBom({...valid,lines:[{...valid.lines[0],quantity:'-1'}]}).ok,false);
 assert.equal(parseDraftBom({...valid,lines:[{...valid.lines[0],quantity:'1.00001'}]}).ok,false);
 assert.equal(parseDraftBom({...valid,lines:[{...valid.lines[0],quantity:'999999999999999999'}]}).ok,false);
});
test('rejects more than 100 percent waste',()=>assert.equal(parseDraftBom({...valid,lines:[{...valid.lines[0],wastePercentage:'100.0001'}]}).ok,false));
test('rejects empty BOM or more than 50 lines',()=>assert.equal(parseDraftBom({...valid,lines:[]}).ok,false));
test('blocks fractional piece consumption',()=>{
 assert.equal(quantityFitsUnit('0.5','PIECE'),false);
 assert.equal(quantityFitsUnit('1','PIECE'),true);
 assert.equal(quantityFitsUnit('0.5','METER'),true);
});
test('rejects existing approved BOM on product',()=>assert.match(verifyBomApproval({productItemId:'p',componentItemIds:['c']},[{productItemId:'p',componentItemIds:['d']}]), /قبلاً/));
test('detects graph cycle through existing approved BOM',()=>assert.match(verifyBomApproval({productItemId:'a',componentItemIds:['b']},[{productItemId:'b',componentItemIds:['c']},{productItemId:'c',componentItemIds:['a']}]), /چرخه/));
test('accepts acyclic multi-level BOM',()=>assert.equal(verifyBomApproval({productItemId:'a',componentItemIds:['b']},[{productItemId:'b',componentItemIds:['c']}]),null));
test('rejects duplicate approved BOMS in graph',()=>assert.match(verifyBomApproval({productItemId:'a',componentItemIds:['b']},[{productItemId:'b',componentItemIds:['c']},{productItemId:'b',componentItemIds:['d']}]), /چند/));
