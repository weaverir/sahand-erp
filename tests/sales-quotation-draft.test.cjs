const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
function load(file, imports={}) {
  const out=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file});
  assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
  const loaded={exports:{}};
  new Function('require','module','exports',out.outputText)(k=>{assert.ok(Object.hasOwn(imports,k),k);return imports[k];},loaded,loaded.exports);
  return loaded.exports;
}
const policy=load('modules/sales/quotation-pricing-policy.ts');
const id='c356e170-a92d-4c36-9fa3-80193a120005';
const line={sku:'FG-01',quantity:'100',unitPrice:'10000',discountMode:'PERCENT',discountValue:'5'};
const draft={id,customerCode:'C-01',notes:'',vatEnabled:true,lines:[line,{...line,sku:'FG-02',quantity:'2',unitPrice:'50000',discountMode:'AMOUNT',discountValue:'10000'}]};
const priced=()=>policy.calculateQuotation(draft);
const calc=overrides=>policy.calculateQuotation({...draft,...overrides});
const customer={id:'customer1',code:'C-01',name:'مشتری'};
const items=[{id:'item1',sku:'FG-01',name:'کابل',baseUnit:'PIECE'},{id:'item2',sku:'FG-02',name:'محصول',baseUnit:'PIECE'}];
function harness({deny=[],own=[],previous=null,found=customer,products=items,writeError=null,auditError=null,rows=[]}={}) {
  const calls=[];
  const rec=(key,value)=>async arg=>{calls.push([key,arg]);return value;};
  const tx={quotation:{findUnique:rec('previous',previous),create:async arg=>{calls.push(['create',arg]);if(writeError)throw writeError;return{id};},count:rec('count',rows.length),findMany:rec('rows',rows)},customer:{findFirst:rec('customer',found)},item:{findMany:rec('items',products)},auditLog:{create:async arg=>{calls.push(['audit',arg]);if(auditError)throw auditError;}}};
  const service=load('modules/sales/quotation-draft-service.ts',{'server-only':{},'node:crypto':crypto,'@/libs/prisma':{prisma:{$transaction:async(fn,opts)=>{calls.push(['transaction',opts]);return fn(tx);}}},'@/modules/permissions/access-control':{checkPermission:async({permission},client)=>{assert.equal(client,tx);calls.push(['grant',permission]);return{allowed:!deny.includes(permission),scopes:own.includes(permission)?['OWN']:['ALL']};}},'./quotation-pricing-policy':policy});
  return {calls,service};
}
const call=(h,key)=>h.calls.find(c=>c[0]===key)?.[1];
test('discount modes calculate independently then optional VAT on net',()=>{
  assert.deepEqual(priced(),{lines:[{gross:'1000000',discount:'50000',net:'950000'},{gross:'100000',discount:'10000',net:'90000'}],grossTotal:'1100000',discountTotal:'60000',netTotal:'1040000',vatRate:10,vatAmount:'104000',total:'1144000'});
  assert.equal(calc({vatEnabled:false}).total,'1040000');
  assert.equal(calc({vatEnabled:false}).vatAmount,'0');
});
test('exact decimal and half-up Rial rounding, including beyond JS safe integer',()=>{
  assert.deepEqual(calc({lines:[{...line,quantity:'1.5',unitPrice:'3',discountValue:'10'}]}).lines,[{gross:'5',discount:'1',net:'4'}]);
  assert.equal(calc({lines:[{...line,quantity:'1000',unitPrice:'99999999999999',discountValue:'0'}],vatEnabled:false}).total,'99999999999999000');
  assert.equal(calc({lines:[{...line,quantity:'1',unitPrice:'5',discountValue:'0'}]}).vatAmount,'1');
});
test('invalid shape, excess discounts, zero prices and out-of-range amounts reject',()=>{
  for(const x of [{...draft,vatEnabled:'true'},{...draft,id:'bad'},{...draft,extra:1},{...draft,lines:[]},{...draft,lines:Array(21).fill(line)},...[
    {quantity:'0'},{quantity:'1e2'},{quantity:'1.00001'},{unitPrice:'-1'},{unitPrice:'0'},{unitPrice:'10.01'},{discountMode:'BOTH'},{discountValue:'101'},{discountValue:'-1'},{discountMode:'AMOUNT',discountValue:'1000001'},{quantity:'99999999999999',unitPrice:'99999999999999'},{quantity:'0.0001',unitPrice:'1'}].map(x=>({...draft,lines:[{...line,...x}]}))])assert.throws(()=>policy.calculateQuotation(x),policy.QuotationError);
  assert.equal(calc({lines:[{...line,discountValue:'100'}]}).total,'0');
});
test('counted units reject fraction, measured units accept, page strictly bounded',()=>{
  for(const unit of ['PIECE','BOX','ROLL','SET'])assert.throws(()=>policy.validateQuoteUnit('1.5',unit));
  assert.doesNotThrow(()=>policy.validateQuoteUnit('1.5','METER'));
  assert.throws(()=>policy.validateQuoteUnit('1','OTHER'));
  assert.equal(policy.parseQuotationPage({}),1);assert.equal(policy.parseQuotationPage({page:'9999'}),9999);
  for(const x of [{page:'0'},{page:'10000'},{page:['1','2']},{page:'1.5'},{unknown:'x'}])assert.throws(()=>policy.parseQuotationPage(x));
});
test('pricing snapshot totals fail closed when missing or internally inconsistent',()=>{
  const snapshot={version:1,pricing:priced()};assert.equal(policy.quoteSummary(snapshot).total,'1144000');
  for(const x of [null,{},[],{...snapshot,version:2},{...snapshot,pricing:{...snapshot.pricing,vatAmount:'0'}},{...snapshot,pricing:{...snapshot.pricing,total:'1'}},{...snapshot,pricing:{...snapshot.pricing,netTotal:'-10'}}])assert.equal(policy.quoteSummary(x),null);
});
test('all read and create permissions checked before any DB entity lookup',async()=>{
  for(const key of [...policy.QUOTE_READ_GRANTS,policy.QUOTE_CREATE])for(const kind of ['deny','own']){
    const h=harness({[kind]:[key]});await assert.rejects(h.service.createQuotationDraft('seller',draft),{statusCode:403});assert.ok(h.calls.every(c=>['transaction','grant'].includes(c[0])));
  }
});
test('creates only existing quotation and lines with server amounts and audit in same serializable transaction',async()=>{
  const h=harness();assert.deepEqual(await h.service.createQuotationDraft('seller',draft),{id});
  const data=call(h,'create').data;assert.equal(data.status,'DRAFT');assert.equal(data.currencyCode,'IRR');assert.equal(data.customerId,'customer1');assert.equal(data.vatRatePercent,10);assert.equal(data.pricingSnapshot.pricing.total,'1144000');assert.equal(data.pricingSnapshot.createdBy,'seller');assert.equal(data.lines.create[0].discountPercent,'5');assert.equal(data.lines.create[0].discountAmount,null);assert.equal(data.lines.create[1].discountPercent,'0');assert.equal(data.lines.create[1].discountAmount,'10000');assert.equal(call(h,'items').where.itemType,'FINISHED_GOOD');assert.equal(call(h,'items').where.isActive,true);assert.equal(call(h,'customer').where.isActive,true);assert.equal(call(h,'audit').data.actorUserId,'seller');assert.equal(call(h,'transaction').isolationLevel,'Serializable');
});
test('inactive or missing customer, unknown item, counted fraction stop before write',async()=>{
  for(const [options,raw] of [[{found:null},draft],[{products:[]},draft],[{}, {...draft,lines:[{...line,quantity:'1.5'}]}]]){const h=harness(options);await assert.rejects(h.service.createQuotationDraft('seller',raw));assert.equal(call(h,'create'),undefined);assert.equal(call(h,'audit'),undefined);}
});
test('identical retry only; changed or foreign replay rejected',async()=>{
  const first=harness();await first.service.createQuotationDraft('seller',draft);const previous={id,pricingSnapshot:call(first,'create').data.pricingSnapshot};
  const h=harness({previous});assert.deepEqual(await h.service.createQuotationDraft('seller',draft),{id});assert.equal(call(h,'create'),undefined);assert.equal(call(h,'audit'),undefined);
  await assert.rejects(h.service.createQuotationDraft('other',draft),{statusCode:409});await assert.rejects(h.service.createQuotationDraft('seller',{...draft,vatEnabled:false}),{statusCode:409});
});
test('known concurrency errors are safe conflicts; audit failure propagates',async()=>{
  for(const code of ['P2002','P2003','P2034']){const h=harness({writeError:{code}});await assert.rejects(h.service.createQuotationDraft('seller',draft),{statusCode:409});assert.equal(call(h,'audit'),undefined);}
  const h=harness({auditError:Error('audit unavailable')});await assert.rejects(h.service.createQuotationDraft('seller',draft),/audit unavailable/);assert.equal(call(h,'transaction').isolationLevel,'Serializable');
});
test('bounded list refuses unauthorized queries and hides create without write permission',async()=>{
  for(const key of policy.QUOTE_READ_GRANTS){const h=harness({deny:[key]});await assert.rejects(h.service.readQuotationDrafts('seller',1),{statusCode:403});assert.equal(call(h,'rows'),undefined);}
  const h=harness({deny:[policy.QUOTE_CREATE],rows:[{id,vatRatePercent:10,pricingSnapshot:{version:1,pricing:priced()},lines:[]}]});const r=await h.service.readQuotationDrafts('seller',50);assert.equal(r.writable,false);assert.equal(r.page,1);assert.equal(r.rows[0].summary.total,'1144000');assert.equal(call(h,'rows').take,25);assert.equal(call(h,'rows').where.status,'DRAFT');assert.deepEqual(call(h,'rows').where.vatRatePercent,{not:null});assert.equal(call(h,'transaction').isolationLevel,'RepeatableRead');assert.equal(r.rows[0].pricingSnapshot,undefined);
});
test('additive schema migration, existing independent grants, navigation and no order or stock writer',()=>{
  const schema=read('prisma/schema.prisma');const sql=read('prisma/migrations/20261203130000_quotation_draft_pricing/migration.sql');const svc=read('modules/sales/quotation-draft-service.ts');
  assert.match(schema,/vatRatePercent Int\?/);assert.match(schema,/pricingSnapshot Json\?/);assert.match(schema,/discountAmount Decimal\? @db.Decimal\(18, 4\)/);assert.doesNotMatch(sql,/\b(?:UPDATE|DELETE|DROP|TRUNCATE|INSERT)\b/i);assert.match(sql,/ALTER TABLE "QuotationLine" ADD COLUMN/);
  assert.doesNotMatch(svc,/tx\.(?:salesOrder|stockBalance|stockReservation|workOrder|delivery|materialIssueKit)\b/);
  const nav=read('components/layout/erp-shell.tsx');assert.match(nav,/href: "\/sales\/quotations".*requiredGlobalPermissions: \["sales\.quotation\.view", "sales\.customer\.view", "items\.items\.view"\]/);
  const action=read('app/(erp)/sales/quotations/actions.ts');assert.match(action,/requirePagePermission\(QUOTE_VIEW\)/);assert.match(action,/createQuotationDraft\(user\.id,raw\)/);
  for(const f of ['actions.ts','form.tsx','page.tsx']){const file=`app/(erp)/sales/quotations/${f}`;const out=ts.transpileModule(read(file),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX},fileName:file,reportDiagnostics:true});assert.deepEqual(out.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error),[],file);}
});

test('new write cap matches production while legacy pricing remains readable',async()=>{
 const eleven=Array.from({length:11},(_,i)=>({...line,sku:`FG-${i}`}));assert.equal(policy.calculateQuotation({...draft,lines:eleven}).lines.length,11);assert.doesNotThrow(()=>policy.validateReleaseQuoteLines(eleven.slice(0,10)));
 for(const lines of [eleven,[line,line]]){assert.throws(()=>policy.validateReleaseQuoteLines(lines));const h=harness();await assert.rejects(h.service.createQuotationDraft('seller',{...draft,lines}));assert.equal(call(h,'create'),undefined);assert.equal(call(h,'customer'),undefined);}
});
