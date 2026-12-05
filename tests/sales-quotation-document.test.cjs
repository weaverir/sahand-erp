const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
function load(file,imports={}){
  const out=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017,jsx:ts.JsxEmit.ReactJSX},fileName:file,reportDiagnostics:true});
  assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
  const loaded={exports:{}};new Function('require','module','exports',out.outputText)(k=>{assert.ok(Object.hasOwn(imports,k),k);return imports[k];},loaded,loaded.exports);return loaded.exports;
}
const policy=load('modules/sales/quotation-pricing-policy.ts');
const id='c356e170-a92d-4c36-9fa3-80193a120005', revision='2026-12-03T08:00:00.000Z';
const cmd={id,customerCode:'C-01',notes:'',vatEnabled:true,lines:[{sku:'FG-01',quantity:'100',unitPrice:'10000',discountMode:'PERCENT',discountValue:'5'},{sku:'FG-02',quantity:'2',unitPrice:'50000',discountMode:'AMOUNT',discountValue:'10000'}]};
const customer={id:'customer1',code:'C-01',name:'مشتری',nationalId:'1234567890',partyKind:'INDIVIDUAL',economicCode:null,registrationNumber:null,phone:null,address:null,postalCode:null};
const products=[{id:'item1',sku:'FG-01',name:'کابل',baseUnit:'PIECE'},{id:'item2',sku:'FG-02',name:'محصول',baseUnit:'PIECE'}];
function fixture(raw=cmd){
  const lines=raw.lines.map((l,i)=>({...l,itemId:products[i].id,name:products[i].name,unit:products[i].baseUnit}));
  return {id,quoteNumber:'PF-'+id.toUpperCase(),status:'DRAFT',currencyCode:'IRR',notes:raw.notes||null,issueDate:new Date(revision),updatedAt:new Date(revision),vatRatePercent:raw.vatEnabled?10:0,customerId:customer.id,salesOrder:null,pricingSnapshot:{version:1,createdBy:'author',fingerprint:'a'.repeat(64),customer:{code:customer.code,name:customer.name},lines,pricing:policy.calculateQuotation(raw)},lines:lines.map((l,i)=>({lineNumber:i+1,itemId:l.itemId,quantity:l.quantity,unitPrice:l.unitPrice,discountPercent:l.discountMode==='PERCENT'?l.discountValue:'0',discountAmount:l.discountMode==='AMOUNT'?l.discountValue:null}))};
}
function harness({row=fixture(),deny=[],own=[],found=customer,items=products,cas=1,writeError,auditError}={}){
  const calls=[];
  const rec=(key,value)=>async arg=>{calls.push([key,arg]);return value;};
  const tx={quotation:{findUnique:rec('row',row),updateMany:async arg=>{calls.push(['update',arg]);if(writeError)throw writeError;return{count:cas};},count:rec('count',1),findMany:rec('list',[{id,quoteNumber:'PF',issueDate:new Date(revision)}])},quotationLine:{deleteMany:rec('deleteLines',{count:2}),createMany:rec('createLines',{count:2})},customer:{findFirst:rec('customer',found),findMany:rec('customerSearch',[customer])},accountingCompanyProfile:{findUnique:rec('company',{nationalId:'12345678901',economicCode:'123456',registrationNumber:'123',phone:null,address:null,postalCode:null})},item:{findMany:rec('items',items)},auditLog:{create:async arg=>{calls.push(['audit',arg]);if(auditError)throw auditError;}}};
  const service=load('modules/sales/quotation-document-service.ts',{'server-only':{},'@/libs/prisma':{prisma:{$transaction:async(fn,opts)=>{calls.push(['tx',opts]);return fn(tx);}}},'@/modules/permissions/access-control':{checkPermission:async({permission},client)=>{assert.equal(client,tx);calls.push(['grant',permission]);return{allowed:!deny.includes(permission),scopes:own.includes(permission)?['OWN']:['ALL']};}},'./quotation-pricing-policy':policy});
  return {calls,service};
}
const call=(h,key)=>h.calls.find(c=>c[0]===key)?.[1];
const noWrites=h=>assert.ok(h.calls.every(c=>!['update','deleteLines','createLines','audit'].includes(c[0])));
const edit=h=>h.service.updateQuotationDraft('seller',cmd,revision);
const issue=h=>h.service.issueQuotation('issuer',id,revision);
function issuedFixture(){const row=fixture();row.status='SENT';row.pricingSnapshot.issued={at:row.issueDate.toISOString(),by:'issuer',notes:'',quoteNumber:row.quoteNumber,customerId:row.customerId};return row;}
test('all three read grants and independent update or issue grant checked before reads',async()=>{
  for(const [operation,key] of [[edit,'sales.quotation.update'],[issue,'sales.quotation.approve']])for(const perm of [...policy.QUOTE_READ_GRANTS,key])for(const option of ['deny','own']){const h=harness({[option]:[perm]});await assert.rejects(operation(h),{statusCode:403});assert.ok(h.calls.every(c=>['tx','grant'].includes(c[0])));}
});
test('read verifies actual stored quantities, prices, discount modes and totals; grants remain independent',async()=>{
  const h=harness({deny:['sales.quotation.update']});const doc=await h.service.readQuotationDocument('seller',id);assert.equal(doc.canEdit,false);assert.equal(doc.canIssue,true);assert.equal(doc.pricing.total,'1144000');assert.equal(doc.issuedAt,null);assert.equal(call(h,'tx').isolationLevel,'RepeatableRead');noWrites(h);
  const h2=harness({own:['sales.quotation.approve']});const d=await h2.service.readQuotationDocument('seller',id);assert.equal(d.canEdit,true);assert.equal(d.canIssue,false);
});
test('malformed or inconsistent stored documents fail closed',async()=>{
  for(const corrupt of [r=>r.lines[0].quantity='99',r=>r.lines[0].unitPrice='9',r=>r.lines[1].discountAmount=null,r=>r.lines[0].itemId='other',r=>r.lines[0].lineNumber=2,r=>r.pricingSnapshot.pricing.total='7',r=>r.pricingSnapshot.pricing.lines[0].net='1',r=>r.pricingSnapshot=null,r=>r.vatRatePercent=5,r=>r.lines.push(r.lines[0]),r=>r.pricingSnapshot.issued={}]){const row=fixture();corrupt(row);const h=harness({row});await assert.rejects(issue(h));noWrites(h);assert.equal(call(h,'customer'),undefined);}
});
test('editing uses CAS, re-resolves active entities, replaces draft lines and audits both versions atomically',async()=>{
  const h=harness();const next={...cmd,vatEnabled:false,notes:'تغییر',lines:[{...cmd.lines[0],quantity:'200'},cmd.lines[1]]};await h.service.updateQuotationDraft('seller',next,revision);
  const update=call(h,'update');assert.deepEqual(update.where,{id,status:'DRAFT',updatedAt:new Date(revision),salesOrder:{is:null}});assert.ok(update.data.updatedAt>new Date(revision));assert.equal(update.data.pricingSnapshot.createdBy,'author');assert.equal(update.data.pricingSnapshot.fingerprint,'a'.repeat(64));assert.equal(update.data.vatRatePercent,0);assert.equal(update.data.pricingSnapshot.pricing.total,'1990000');assert.equal(call(h,'customer').where.isActive,true);assert.equal(call(h,'items').where.itemType,'FINISHED_GOOD');assert.deepEqual(call(h,'deleteLines').where,{quotationId:id});assert.equal(call(h,'createLines').data[0].quantity,'200');assert.equal(call(h,'audit').data.details.previousPricing.total,'1144000');assert.equal(call(h,'audit').data.details.nextPricing.total,'1990000');assert.equal(call(h,'tx').isolationLevel,'Serializable');
});
test('stale, issued, converted and linked documents cannot be modified or issued',async()=>{
  for(const modify of [r=>r.updatedAt=new Date('2026-12-03T08:01:00Z'),r=>r.status='SENT',r=>r.status='CONVERTED',r=>r.salesOrder={id:'order1'}])for(const operation of [edit,issue]){const row=fixture();modify(row);const h=harness({row});await assert.rejects(operation(h),{statusCode:409});noWrites(h);}
});
test('issue locks exact stored commercial terms and audit, no order, stock or payment operation',async()=>{
  const h=harness();assert.deepEqual(await issue(h),{id});const {where,data}=call(h,'update');assert.equal(where.status,'DRAFT');assert.equal(data.status,'SENT');assert.equal(data.pricingSnapshot.pricing.total,'1144000');assert.equal(data.pricingSnapshot.issued.at,data.issueDate.toISOString());assert.equal(data.pricingSnapshot.issued.by,'issuer');assert.equal(call(h,'audit').data.action,'QUOTATION_ISSUE');assert.equal(call(h,'deleteLines'),undefined);assert.equal(call(h,'createLines'),undefined);assert.equal(call(h,'tx').isolationLevel,'Serializable');
});
test('issue refuses changed master data, inactive parties, missing item and zero total before writes',async()=>{
  for(const options of [{found:null},{found:{...customer,name:'changed'}},{found:{...customer,id:'other'}},{items:[]},{items:[{...products[0],name:'changed'},products[1]]},{items:[{...products[0],baseUnit:'METER'},products[1]]},{row:fixture({...cmd,lines:cmd.lines.map(l=>({...l,discountMode:'PERCENT',discountValue:'100'}))})}]){const h=harness(options);await assert.rejects(issue(h));noWrites(h);}
});
test('CAS conflicts never replace lines or audit; transaction conflicts and audit failures propagate safely',async()=>{
  for(const operation of [edit,issue]){const h=harness({cas:0});await assert.rejects(operation(h),{statusCode:409});assert.equal(call(h,'deleteLines'),undefined);assert.equal(call(h,'audit'),undefined);for(const code of ['P2002','P2003','P2034']){const h2=harness({writeError:{code}});await assert.rejects(operation(h2),{statusCode:409});assert.equal(call(h2,'audit'),undefined);}const h3=harness({auditError:Error('audit failed')});await assert.rejects(operation(h3),/audit failed/);assert.equal(call(h3,'tx').isolationLevel,'Serializable');}
});
test('issued read uses frozen names, requires issuance evidence and never exposes edit or issue',async()=>{
  const row=issuedFixture();const h=harness({row});const doc=await h.service.readQuotationDocument('seller',id);assert.equal(doc.canEdit,false);assert.equal(doc.canIssue,false);assert.equal(doc.issuedAt,revision);assert.equal(doc.customerName,'مشتری');assert.equal(doc.lines[0].name,'کابل');noWrites(h);row.pricingSnapshot.issued.notes='different';await assert.rejects(harness({row}).service.readQuotationDocument('seller',id),{statusCode:409});
});
test('bounded search requires all read permissions plus create or update; only active customers and finished goods',async()=>{
  const h=harness({deny:['sales.quotation.create']});assert.deepEqual(await h.service.searchQuotationOptions('seller','item','FG'),products.map(p=>({code:p.sku,name:p.name})));assert.equal(call(h,'items').take,20);assert.equal(call(h,'items').where.isActive,true);assert.equal(call(h,'items').where.itemType,'FINISHED_GOOD');noWrites(h);
  const h2=harness();await h2.service.searchQuotationOptions('seller','customer','C-');assert.equal(call(h2,'customerSearch').take,20);assert.equal(call(h2,'customerSearch').where.isActive,true);
  for(const options of [{deny:['sales.quotation.create','sales.quotation.update']},{own:['sales.customer.view']}]){const h3=harness(options);await assert.rejects(h3.service.searchQuotationOptions('seller','item','FG'),{statusCode:403});assert.equal(call(h3,'items'),undefined);}
  for(const args of [['other','FG'],['item','a'],['item','x'.repeat(101)],['item','a\nb']])await assert.rejects(h.service.searchQuotationOptions('seller',...args),{statusCode:400});
});
test('issued list is bounded and excludes historical unpriced documents',async()=>{
  const h=harness();const r=await h.service.readIssuedQuotations('seller',99);assert.equal(r.page,1);assert.deepEqual(call(h,'list').where,{status:{in:['SENT','CONVERTED']},vatRatePercent:{not:null}});assert.equal(call(h,'list').take,25);noWrites(h);
});
test('standalone print is frozen, escaped, uses exact amounts and rejects draft',async()=>{
  const print=load('modules/sales/quotation-print.ts',{'server-only':{},'./quotation-pricing-policy':policy});const row=issuedFixture();row.pricingSnapshot.customer.name='<script>alert(1)</script>';row.pricingSnapshot.lines[0].name='<img src=x onerror=alert(1)>';const doc=await harness({row}).service.readQuotationDocument('seller',id);const html=print.renderQuotationPrint(doc);assert.match(html,/&lt;script&gt;/);assert.match(html,/&lt;img/);assert.equal((html.match(/<img\b/g)||[]).length,1);assert.match(html,/<img class="logo" src="\/logo\.png" alt="لوگوی شرکت">/);assert.doesNotMatch(html.replace('<img class="logo" src="/logo.png" alt="لوگوی شرکت">',""),/<script|<img/i);assert.match(html,/شرکت سهند پیشرو ارتباطات کیان/);assert.ok(html.includes(new Intl.NumberFormat('fa-IR').format(BigInt('1144000'))));assert.match(html,/@page\{size:A4/);assert.throws(()=>print.renderQuotationPrint({...doc,status:'DRAFT',issuedAt:null}),{statusCode:409});
});
test('all updated TS/TSX parse, direct print and actions authenticate, and no new operational writer',()=>{
  const base='app/(erp)/sales/quotations/';const files=['actions.ts','form.tsx','lookup.tsx','page.tsx','issued/page.tsx','[id]/page.tsx','[id]/issue-form.tsx','[id]/print/route.ts'].map(f=>base+f).concat(['modules/sales/quotation-document-service.ts','modules/sales/quotation-print.ts']);
  for(const file of files){const out=ts.transpileModule(read(file),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX},fileName:file,reportDiagnostics:true});assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);}
  const actions=read(base+'actions.ts');assert.equal((actions.match(/requirePagePermission\(QUOTE_VIEW\)/g)||[]).length,4);assert.match(actions,/form.get\("confirm"\)!=="yes"/);const route=read(base+'[id]/print/route.ts');assert.match(route,/requirePagePermission\(QUOTE_VIEW\)/);assert.match(route,/private, no-store/);assert.match(route,/default-src 'none'/);assert.doesNotMatch(route,/export async function (POST|PATCH|DELETE)/);assert.doesNotMatch(read('modules/sales/quotation-document-service.ts'),/tx\.(?:salesOrder|stockBalance|stockReservation|workOrder|delivery|materialIssueKit|payment)\b/);
});

test('print requires independent global export before reading the document',async()=>{
  for(const option of ['deny','own']){const h=harness({row:issuedFixture(),[option]:['sales.quotation.export']});await assert.rejects(h.service.readQuotationDocument('seller',id,true),{statusCode:403});assert.equal(call(h,'row'),undefined);const doc=await h.service.readQuotationDocument('seller',id);assert.equal(doc.canPrint,false);}
  const h=harness({row:issuedFixture()});const doc=await h.service.readQuotationDocument('seller',id,true);assert.equal(doc.canPrint,true);noWrites(h);await assert.rejects(harness().service.readQuotationDocument('seller',id,true),{statusCode:409});
});

test('historical repeated-product draft remains readable but cannot issue or save invalid edits',async()=>{
 const repeated={...cmd,lines:[cmd.lines[0],cmd.lines[0]]};const row=fixture(repeated);row.lines[1].itemId=row.lines[0].itemId;row.pricingSnapshot.lines[1].itemId=row.pricingSnapshot.lines[0].itemId;row.pricingSnapshot.lines[1].name=row.pricingSnapshot.lines[0].name;
 const h=harness({row});const r=await h.service.readQuotationDocument('seller',id);assert.equal(r.releaseCompatible,false);assert.equal(r.canIssue,false);assert.equal(r.canEdit,true);await assert.rejects(h.service.issueQuotation('seller',id,revision));noWrites(h);
 const e=harness();await assert.rejects(e.service.updateQuotationDraft('seller',repeated,revision));noWrites(e);
});

test('new issue freezes buyer and seller legal identity without changing historical digest shape',async()=>{
 const old=issuedFixture();const historical=await harness({row:old}).service.readQuotationDocument('seller',id);assert.equal(Object.hasOwn(historical,'legal'),false);
 const h=harness();await issue(h);const data=call(h,'update').data;assert.equal(data.pricingSnapshot.legal.buyer.nationalId,'1234567890');assert.equal(data.pricingSnapshot.legal.seller.economicCode,'123456');
 const issued={...fixture(),...data,pricingSnapshot:data.pricingSnapshot};const doc=await harness({row:issued,found:{...customer,nationalId:'9999999999'}}).service.readQuotationDocument('seller',id,true);assert.equal(doc.legal.buyer.nationalId,'1234567890');assert.equal(doc.legal.seller.economicCode,'123456');
 const bad={...issued,pricingSnapshot:{...issued.pricingSnapshot,legal:{version:2}}};await assert.rejects(harness({row:bad}).service.readQuotationDocument('seller',id,true),{statusCode:409});
});
