const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  encodeBomNotes, decodeBomNotes, toDisplayBom, toBomWrite,
} = require('../modules/mrp/items-bom-ui.ts');
const { parseDraftBom } = require('../modules/mrp/bom-draft-policy.ts');

const catalog = [
  { id: 'prod1', sku: 'USB-001', name: 'کابل شارژ', itemType: 'FINISHED_GOOD', baseUnit: 'PIECE', isActive: true, createdAt: '2026-01-01' },
  { id: 'wire1', sku: 'WR-01', name: 'سیم', itemType: 'RAW_MATERIAL', baseUnit: 'METER', isActive: true, createdAt: '2026-01-01' },
  { id: 'conn1', sku: 'CON-01', name: 'کانکتور', itemType: 'COMPONENT', baseUnit: 'PIECE', isActive: true, createdAt: '2026-01-01' },
];
const form = {
  productId: 'prod1', name: 'نسخه استاندارد', description: 'کابل یک متری', outputQuantity: 1, outputUnit: 'PIECE',
  components: [
    { id:'a', itemId:'wire1', unit:'METER', quantity:1.05, wastePercent:2, description:'سیم مرحله بافت' },
    { id:'b', itemId:'conn1', unit:'PIECE', quantity:2, wastePercent:1, description:'کانکتورهای دو سر' },
  ],
};
test('name and description are preserved through real notes field', () => {
  const notes=encodeBomNotes('ساختار A', 'توضیح آزمایشی');
  assert.deepEqual(decodeBomNotes(notes,'fallback'),{name:'ساختار A',description:'توضیح آزمایشی'});
});
test('old free-form notes are not destroyed',()=>{
  assert.deepEqual(decodeBomNotes('یادداشت قدیمی','BOM'),{name:'BOM',description:'یادداشت قدیمی'});
});
test('BOM writes use one output unit, correct base units and line details',()=>{
  const write=toBomWrite(form,catalog);
  assert.equal(write.productItemId,'prod1');
  assert.equal(write.lines[0].quantity,'1.05');
  assert.equal(write.lines[1].quantity,'2');
  assert.equal(write.lines[0].notes,'سیم مرحله بافت');
  assert.equal(parseDraftBom(write).ok,true);
});
test('rejects wrong output batch quantity instead of silently corrupting MRP',()=>{
  assert.throws(()=>toBomWrite({...form,outputQuantity:100},catalog),/یک واحد/);
});
test('rejects counted fractional parts and unit mismatch',()=>{
  assert.throws(()=>toBomWrite({...form,components:[{...form.components[1],quantity:1.5}]},catalog),/صحیح/);
  assert.throws(()=>toBomWrite({...form,components:[{...form.components[0],unit:'PIECE'}]},catalog),/واحد/);
});
test('rejects repeated input material and self consumption',()=>{
  assert.throws(()=>toBomWrite({...form,components:[form.components[0],form.components[0]]},catalog),/تکراری/);
  assert.throws(()=>toBomWrite({...form,components:[{...form.components[0],itemId:'prod1',unit:'PIECE'}]},catalog),/خود محصول/);
});
test('roundtrip maps actual API status and line provenance',()=>{
  const raw = {
    id:'bom1', versionNumber:2, status:'APPROVED', notes:encodeBomNotes(form.name,form.description),
    createdAt:'2026-11-01T00:00:00.000Z',updatedAt:'2026-11-02T00:00:00.000Z',
    product:{id:'prod1',sku:'USB-001',name:'کابل شارژ',baseUnit:'PIECE'},
    lines:[{id:'line1',componentItemId:'wire1',quantity:'1.0500',wastePercentage:'2.0000',notes:'سیم مرحله بافت',component:{sku:'WR-01',name:'سیم',baseUnit:'METER'}}],
  };
  const actual=toDisplayBom(raw);
  assert.equal(actual.status,'ACTIVE');
  assert.equal(actual.name,form.name);
  assert.equal(actual.outputQuantity,1);
  assert.equal(actual.components[0].description,'سیم مرحله بافت');
  assert.equal(actual.components[0].unit,'METER');
  assert.equal(actual.updatedAt,raw.updatedAt);
});
test('still forbids unrecognized line keys and excessive descriptions',()=>{
  const write=toBomWrite(form,catalog);
  assert.equal(parseDraftBom({...write,lines:[{...write.lines[0],forged:'x'}]}).ok,false);
  assert.equal(parseDraftBom({...write,lines:[{...write.lines[0],notes:'x'.repeat(201)}]}).ok,false);
});
