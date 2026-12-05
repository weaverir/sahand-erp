const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const compiled = new Map();
function compile(file) {
  if (!compiled.has(file)) {
    const result = ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},reportDiagnostics:true,fileName:file});
    assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
    compiled.set(file,result.outputText);
  }
  return compiled.get(file);
}
function load(file,imports={}) {
  const m={exports:{}};
  new Function('require','module','exports',compile(file))(id=>{assert.ok(Object.hasOwn(imports,id),`Unexpected import ${id}`);return imports[id];},m,m.exports);
  return m.exports;
}
const policy=load('modules/warehouse/item-label-policy.ts');
const id='cm1234abc',code='SH-ITEM-V1:'+id;
const item={id,sku:'CON-1',name:'کانکتور',itemType:'COMPONENT',baseUnit:'PIECE'};
function harness(options={}) {
  const calls=[];
  const tx={item:{count:async args=>{calls.push(['count',args]);return options.total??1;},findMany:async args=>{calls.push(['list',args]);return options.rows??[item];},findFirst:async args=>{calls.push(['lookup',args]);return options.missing?null:options.item??item;}}};
  const prisma={$transaction:async(fn,config)=>{calls.push(['transaction',config]);return fn(tx);}};
  const service=load('modules/warehouse/item-label-service.ts',{'server-only':{},'@/libs/prisma':{prisma},'@/modules/permissions/access-control':{checkPermission:async({userId,permission},t)=>{assert.equal(t,tx);assert.equal(userId,'actor');calls.push(['grant',permission]);return{allowed:!options.deny?.includes(permission),scopes:options.own?.includes(permission)?['OWN']:['ALL']};}},'./item-label-policy':policy});
  return {calls,service};
}
const get=(h,name)=>h.calls.filter(c=>c[0]===name).map(c=>c[1]);
test('item QR identity is stable across SKU changes and native camera URL round trips',()=>{
  assert.equal(policy.itemLabelCode(id),code);
  assert.equal(policy.parseItemLabel(code),id);
  const url=policy.itemLabelUrl('https://erp.example',code);
  assert.equal(url,'https://erp.example/warehouse/item-labels?code=SH-ITEM-V1%3Acm1234abc');
  assert.equal(policy.parseItemLabel(url),id);
  assert.equal(policy.itemLabelHref(url),'/warehouse/item-labels?code=SH-ITEM-V1%3Acm1234abc');
  assert.notEqual(policy.itemLabelCode('other'),code);
  for(const origin of ['javascript:alert(1)','https://erp.example/path','https://user@erp.example','https://erp.example/'])assert.throws(()=>policy.itemLabelUrl(origin,code),policy.ItemLabelError);
});
test('pack, kit, unsafe or ambiguous scan input rejected without following external URL',()=>{
  for(const input of [null,[],{},'',id,'KIT-01','PACK-01','SH-ITEM-V2:'+id,'SH-ITEM-V1:../x','SH-ITEM-V1:'+id+'\n','SH-ITEM-V1:'+'x'.repeat(81),'https://erp.example/warehouse/material-kits/scan?code='+code,'https://erp.example/warehouse/item-labels?code='+code+'&code='+code,'https://erp.example/warehouse/item-labels?code='+code+'&page=2','https://user@erp.example/warehouse/item-labels?code='+code,'https://erp.example/warehouse/item-labels?code='+code+'#x','javascript:'+code])assert.throws(()=>policy.parseItemLabel(input),policy.ItemLabelError);
});
test('query is bounded, separates lookup and catalog and rejects duplicate or unknown input',()=>{
  assert.deepEqual(policy.parseItemLabelQuery({}),{mode:'list',page:1,search:''});
  assert.deepEqual(policy.parseItemLabelQuery({page:'2',search:'  کابل '}),{mode:'list',page:2,search:'کابل'});
  assert.deepEqual(policy.parseItemLabelQuery({code}),{mode:'scan',id});
  for(const raw of [{code:[code,code]},{code,search:''},{code,page:'1'},{extra:'a'},{page:'0'},{page:'100000'},{page:'1e2'},{search:'x'.repeat(101)}])assert.throws(()=>policy.parseItemLabelQuery(raw),policy.ItemLabelError);
});
test('independent global item and warehouse read grants precede every entity read',async()=>{
  for(const permission of policy.ITEM_LABEL_READ)for(const kind of ['deny','own'])for(const query of [{},{code}]){
    const h=harness({[kind]:[permission]});await assert.rejects(h.service.readItemLabels('actor',query),{statusCode:403});assert.ok(h.calls.every(c=>['grant','transaction'].includes(c[0])));
  }
});
test('catalog lists only active items, bounded and stable, export permission independent',async()=>{
  const h=harness({total:54,deny:[policy.ITEM_LABEL_PRINT]});const r=await h.service.readItemLabels('actor',{page:'99',search:'CON'});
  assert.equal(r.mode,'list');assert.equal(r.page,3);assert.equal(r.canPrint,false);assert.equal(r.rows[0].code,code);
  assert.deepEqual(get(h,'list')[0],{where:{isActive:true,OR:[{sku:{contains:'CON',mode:'insensitive'}},{name:{contains:'CON',mode:'insensitive'}}]},select:{id:true,sku:true,name:true,itemType:true,baseUnit:true},orderBy:[{sku:'asc'},{id:'asc'}],skip:50,take:25});
  assert.equal(get(h,'transaction')[0].isolationLevel,'RepeatableRead');
  assert.equal((await harness({own:[policy.ITEM_LABEL_PRINT]}).service.readItemLabels('actor',{})).canPrint,false);
});
test('lookup selects exact active item only, changed SKU retains code, no stock or batch evidence',async()=>{
  const h=harness({item:{...item,sku:'NEW'}});const r=await h.service.readItemLabels('actor',{code});
  assert.deepEqual(r,{mode:'scan',item:{...item,sku:'NEW',code},canPrint:true});
  assert.deepEqual(get(h,'lookup')[0],{where:{id,isActive:true},select:{id:true,sku:true,name:true,itemType:true,baseUnit:true}});assert.equal(get(h,'count').length,0);
  await assert.rejects(harness({missing:true}).service.readItemLabels('actor',{code}),{statusCode:404});
  const bad=harness();await assert.rejects(bad.service.readItemLabels('actor',{code:'PACK-01'}),{statusCode:400});assert.equal(get(bad,'lookup').length,0);
});
test('warehouse navigation, protected page and print use existing QR library with no operational writer',()=>{
  const base='app/(erp)/warehouse/item-labels/';
  const page=read(base+'page.tsx'),print=read(base+'label-print.tsx'),service=read('modules/warehouse/item-label-service.ts');
  assert.match(page,/requirePagePermission\(ITEM_LABEL_READ\[0\]\)/);assert.match(page,/redirect\('\/forbidden'\)/);assert.match(page,/canPrint&&<LabelPrint/);
  assert.match(print,/QRCode\.toDataURL\(url/);assert.match(print,/itemLabelUrl\(window\.location\.origin,item\.code\)/);assert.match(print,/textContent/);assert.doesNotMatch(print,/innerHTML|document\.write|window\.location\.assign/);
  assert.match(read('components/layout/erp-shell.tsx'),/href: "\/warehouse\/item-labels".*requiredGlobalPermissions: \["warehouse.stock.view", "items.items.view"\]/);
  assert.match(read('app/(erp)/warehouse/page.tsx'),/canTrace \? \[\{ title: "QR و برچسب نوع کالا"/);
  assert.doesNotMatch(service,/\.(create|update|delete|upsert|createMany|updateMany|deleteMany|executeRaw|queryRaw)\s*\(/);
  for(const file of [base+'page.tsx',base+'label-print.tsx','modules/warehouse/item-label-service.ts','components/layout/erp-shell.tsx','app/(erp)/warehouse/page.tsx'])compile(file);
});
