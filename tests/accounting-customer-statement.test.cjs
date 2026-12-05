const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const crypto=require('node:crypto');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
function load(file,imports={}){
 const out=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017,jsx:ts.JsxEmit.ReactJSX},fileName:file,reportDiagnostics:true});
 assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
 const loaded={exports:{}};new Function('require','module','exports',out.outputText)(k=>{assert.ok(Object.hasOwn(imports,k),k);return imports[k];},loaded,loaded.exports);return loaded.exports;
}
const settlement=load('modules/accounting/quotation-settlement-policy.ts');
const policy=load('modules/accounting/customer-statement-policy.ts',{'./quotation-settlement-policy':settlement});
const pricing=load('modules/sales/quotation-pricing-policy.ts');
const validator=load('modules/sales/quotation-document-service.ts',{'server-only':{},'@/libs/prisma':{},'@/modules/permissions/access-control':{},'./quotation-pricing-policy':pricing});
const print=load('modules/accounting/customer-statement-print.ts',{'server-only':{},'./customer-statement-policy':policy,'./quotation-settlement-policy':settlement});
const id='c356e170-a92d-4c36-9fa3-80193a120005',id2='c356e170-a92d-4c36-9fa3-80193a120006';
const rev='2025-12-03T08:00:00.000Z',customer={id:'c1',code:'C1',name:'<script>current</script>',nationalId:'123',partyKind:'COMPANY',economicCode:'456',registrationNumber:'12',phone:null,address:null,postalCode:null,isActive:false};
function fixture(qid=id,status='TRANSFERRED'){
 const cmd={id:qid,customerCode:'C1',notes:'',vatEnabled:false,lines:[{sku:'FG',quantity:'1',unitPrice:'1000',discountMode:'PERCENT',discountValue:'0'}]};
 const row={id:qid,quoteNumber:'PF1',status:'SENT',currencyCode:'IRR',notes:null,issueDate:new Date(rev),updatedAt:new Date(rev),vatRatePercent:0,customerId:'c1',salesOrder:null,lines:[{lineNumber:1,itemId:'item1',quantity:'1',unitPrice:'1000',discountPercent:'0',discountAmount:null}],pricingSnapshot:{version:1,createdBy:'author',fingerprint:'a'.repeat(64),customer:{code:'C1',name:'<img historical>'},lines:[{...cmd.lines[0],itemId:'item1',name:'کابل <b>',unit:'PIECE'}],pricing:pricing.calculateQuotation(cmd),issued:{at:rev,by:'issuer',notes:'',quoteNumber:'PF1',customerId:'c1'}}};
 const doc=validator.verifyQuotationDocumentRow(row),digest=crypto.createHash('sha256').update(JSON.stringify({id:qid,number:row.quoteNumber,customerId:row.customerId,doc})).digest('hex');
 const payment={id:qid+'-p',method:'CHEQUE',status,amount:'600',bank:'ملت',reference:'0123',branch:'تهران',receivedDate:new Date('2025-12-03'),dueDate:new Date('2025-12-31'),note:'SECRET',createdById:'actor',createdAt:new Date(rev),transferredTo:'<receiver>',transferredAt:new Date(rev),chequeImages:[{side:'FRONT'}]};
 const cash={...payment,id:qid+'-b',method:'BANK_TRANSFER',status:'CLEARED',amount:'400',dueDate:null,transferredTo:null,transferredAt:null,chequeImages:[]};
 const financial={quotationId:qid,quotationRevision:row.updatedAt,documentDigest:digest,totalAmount:'1000',version:3,decisionCount:1,approvedAt:null,approvedById:null,approvalNote:null,payments:[cash,payment]};
 const invoice={quotationId:qid,invoiceNumber:`INV-${qid.toUpperCase()}`,quotationRevision:row.updatedAt,documentDigest:digest,snapshotJson:JSON.stringify(doc),totalAmount:'1000',settlementVersion:2,financialApprovedAt:new Date(rev),issuedAt:new Date(rev)};
 return {row,financial,invoice};
}
function harness({fixtures=[fixture()],deny=[],own=[],admin=false,missing=false,rows=null}={}){
 const calls=[];const rec=(k,v)=>async arg=>{calls.push([k,arg]);return typeof v==='function'?v(arg):v;};
 const tx={customer:{findUnique:rec('customer',missing?null:customer),count:rec('count',1),findMany:rec('customers',[customer])},salesFinalInvoice:{findMany:rec('invoices',rows??fixtures.map(f=>f.invoice))},quotation:{findUnique:rec('quote',a=>fixtures.find(f=>f.row.id===a.where.id)?.row??null)},quotationFinancialCase:{findUnique:rec('case',a=>fixtures.find(f=>f.row.id===a.where.quotationId)?.financial??null)}};
 const prisma={prisma:{$transaction:async(fn,opts)=>{calls.push(['tx',opts]);return fn(tx);}}};
 const permissions={checkPermission:async({permission},client)=>{assert.equal(client,tx);calls.push(['grant',permission]);return {allowed:!deny.includes(permission),scopes:own.includes(permission)?['OWN']:['ALL'],isSystemAdmin:admin};}};
 const real=load('modules/accounting/quotation-settlement-service.ts',{'server-only':{},'node:crypto':crypto,'@/libs/prisma':prisma,'@/modules/permissions/access-control':permissions,'@/modules/sales/quotation-document-service':validator,'./quotation-settlement-policy':settlement});
 const service=load('modules/accounting/customer-statement-service.ts',{'server-only':{},'@/libs/prisma':prisma,'@/modules/permissions/access-control':permissions,'./quotation-settlement-service':real,'./quotation-settlement-policy':settlement,'./customer-statement-policy':policy});
 return {calls,service};
}
const call=(h,key)=>h.calls.find(c=>c[0]===key)?.[1];
test('range uses inclusive Tehran start and exclusive next day and rejects malformed or injected filters',()=>{
 const now=new Date('2025-12-05T05:00:00Z');const result=policy.parseStatementRange({mode:'range',from:'2025-12-01',to:'2025-12-05'},now);
 assert.equal(result.start.toISOString(),'2025-11-30T20:30:00.000Z');assert.equal(result.end.toISOString(),'2025-12-05T20:30:00.000Z');assert.equal(policy.parseStatementRange({}).mode,'all');
 for(const raw of [{mode:'all',from:'2025-01-01'},{mode:'range',from:'2025-02-30',to:'2025-12-05'},{mode:'range',from:'2025-12-05',to:'2025-12-01'},{mode:'range',from:'2025-12-01',to:'2025-12-06'},{mode:['range']},{from:'2025-12-01'},{actor:'admin'}])assert.throws(()=>policy.parseStatementRange(raw,now));
 assert.throws(()=>policy.customerStatementId('../x'));assert.equal(policy.customerStatementId('cuid-1'),'cuid-1');assert.equal(policy.parseCustomerDirectory({q:' ۱۲۳ ',page:'2'}).q,'123');assert.throws(()=>policy.parseCustomerDirectory({q:['a']}));
});
test('view and settlement permission enforced before any entity read; print is independent',async()=>{
 for(const opt of [{deny:[policy.STATEMENT_VIEW]},{deny:[settlement.SETTLEMENT_VIEW]},{own:[policy.STATEMENT_VIEW]},{admin:true}]){const h=harness(opt);await assert.rejects(h.service.readCustomerStatement('actor','c1',{}),{statusCode:403});await assert.rejects(h.service.listStatementCustomers('actor',{}),{statusCode:403});assert.ok(h.calls.every(c=>['grant','tx'].includes(c[0])));}
 const h=harness({deny:[policy.STATEMENT_PRINT]});await assert.rejects(h.service.readCustomerStatement('actor','c1',{},true),{statusCode:403});assert.ok(h.calls.every(c=>['grant','tx'].includes(c[0])));assert.equal((await h.service.readCustomerStatement('actor','c1',{})).canPrint,false);
});
test('directory uses bounded ordered customer query including inactive records',async()=>{
 const h=harness();const r=await h.service.listStatementCustomers('actor',{q:'۱۲۳'});assert.equal(r.q,'123');assert.equal(call(h,'customers').take,25);assert.equal(call(h,'customers').where.OR[2].nationalId.contains,'123');assert.equal(call(h,'customers').where.isActive,undefined);assert.equal(call(h,'tx').isolationLevel,'RepeatableRead');
});
test('actual invoice and financial context verifies immutable documents and aggregates noncash coverage without duplicate cash',async()=>{
 const h=harness({fixtures:[fixture(id,'TRANSFERRED'),fixture(id2,'BOUNCED')]});const r=await h.service.readCustomerStatement('actor','c1',{mode:'range',from:'2025-12-01',to:'2025-12-05'});
 assert.equal(r.rows.length,2);assert.equal(r.totals.total,'2000');assert.equal(r.totals.collected,'800');assert.equal(r.totals.transferred,'600');assert.equal(r.totals.bounced,'600');assert.equal(r.totals.registered,'1400');assert.equal(r.totals.remaining,'600');assert.equal(r.rows[0].customerName,'<img historical>');assert.equal(r.rows[0].legal,null);assert.ok(!JSON.stringify(r).includes('SECRET'));assert.ok(!JSON.stringify(r).includes('chequeImages'));
 assert.equal(call(h,'invoices').where.quotation.customerId,'c1');assert.equal(call(h,'invoices').where.issuedAt.gte.toISOString(),'2025-11-30T20:30:00.000Z');assert.equal(call(h,'invoices').take,policy.STATEMENT_LIMIT+1);assert.equal(call(h,'tx').isolationLevel,'RepeatableRead');
});
test('post-conversion invoice and recipient clearance are valid while corrupt and foreign evidence fail closed',async()=>{
 const f=fixture(id,'TRANSFERRED_CLEARED');f.row.status='CONVERTED';f.row.salesOrder={id:'order1'};
 const h=harness({fixtures:[f]});const r=await h.service.readCustomerStatement('actor','c1',{});assert.equal(r.totals.transferredCleared,'600');assert.equal(r.totals.collected,'400');assert.equal(r.totals.remaining,'0');
 for(const change of [f=>f.invoice.snapshotJson='{}',f=>f.invoice.documentDigest='bad',f=>f.invoice.totalAmount='999',f=>f.invoice.settlementVersion=99,f=>f.row.customerId='foreign',f=>f.financial=null,f=>f.invoice.issuedAt=new Date('2099-01-01')]){const broken=fixture();change(broken);await assert.rejects(harness({fixtures:[broken]}).service.readCustomerStatement('actor','c1',{}),{statusCode:409});}
});
test('capacity, missing customer and empty report are explicit; no truncated report',async()=>{
 const empty=harness({fixtures:[]});const report=await empty.service.readCustomerStatement('actor','c1',{});assert.equal(report.rows.length,0);assert.equal(report.totals.total,'0');assert.equal(call(empty,'invoices').where.issuedAt,undefined);
 const excess=harness({rows:Array.from({length:policy.STATEMENT_LIMIT+1},()=>fixture().invoice)});await assert.rejects(excess.service.readCustomerStatement('actor','c1',{}),{statusCode:422});assert.equal(call(excess,'quote'),undefined);await assert.rejects(harness({missing:true}).service.readCustomerStatement('actor','c1',{}),{statusCode:404});
});
test('aggregate uses exact integer totals beyond Number precision and rejects duplicate or mismatched invoices',()=>{
 const n='999999999999999999',totals=settlement.summarizeSettlement(n,[]),price={grossTotal:n,discountTotal:'0',netTotal:n,vatAmount:'0',total:n};
 const row={id:'1',pricing:price,totals};assert.equal(policy.aggregateStatements([row,{...row,id:'2'}]).total,'1999999999999999998');assert.throws(()=>policy.aggregateStatements([row,row]));assert.throws(()=>policy.aggregateStatements([{...row,pricing:{...price,total:'1'}}]));
});
test('print renders fixed logo, historical identity, safe escaped values, no private evidence or claim of ledger',async()=>{
 const data=await harness().service.readCustomerStatement('actor','c1',{},true),html=print.renderCustomerStatement(data);
 assert.match(html,/src="\/logo\.png"/);assert.match(html,/&lt;script&gt;current&lt;\/script&gt;/);assert.match(html,/&lt;img historical&gt;/);assert.match(html,/&lt;receiver&gt;/);assert.match(html,/در نسخه تاریخی سند ثبت نشده/);assert.match(html,/دفتر کل نیست/);assert.doesNotMatch(html,/<script>|<img historical>|SECRET/);assert.match(html,/thead\{display:table-header-group\}/);
});
test('print route rejects duplicate query before service, uses explicit print grant and private no-store headers',async()=>{
 let calls=0;const route=load('app/(erp)/accounting/counterparties/[id]/print/route.ts',{'@/modules/permissions/page-access':{requirePagePermission:async p=>{assert.equal(p,policy.STATEMENT_VIEW);return {id:'actor'};}},'@/modules/accounting/customer-statement-policy':policy,'@/modules/accounting/quotation-settlement-policy':settlement,'@/modules/accounting/customer-statement-service':{readCustomerStatement:async(a,b,c,d)=>{calls++;assert.equal(a,'actor');assert.equal(b,'c1');assert.equal(d,true);assert.equal(c.mode,'all');return {}; }},'@/modules/accounting/customer-statement-print':{renderCustomerStatement:()=>'<html></html>'}});
 const args={params:Promise.resolve({id:'c1'})};assert.equal((await route.GET(new Request('https://erp.test/print?mode=all&mode=range'),args)).status,400);assert.equal(calls,0);const r=await route.GET(new Request('https://erp.test/print?mode=all'),args);assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/private, no-store/);assert.match(r.headers.get('Content-Security-Policy'),/default-src 'none'/);assert.equal(calls,1);
});
test('migration grants no users, seed excludes automatic grants, page and navigation use independent permission and actual data',()=>{
 const sql=read('prisma/migrations/20261205140000_accounting_customer_statement/migration.sql');assert.match(sql,/INSERT INTO "Permission"/);assert.doesNotMatch(sql,/INSERT INTO "(?:RolePermission|UserPermission)"|ALTER TABLE|DELETE|UPDATE\s+"/i);const seed=read('prisma/seed.ts');assert.match(seed,/permission\.key\.startsWith\("accounting\.customer_statement\."\)/);const auth=read('modules/permissions/access-control.ts');assert.match(auth,/!permission\.startsWith\("accounting\.customer_statement\."\)/);const shell=read('components/layout/erp-shell.tsx');assert.match(shell,/href: "\/accounting\/counterparties"[^\n]+"accounting\.sales_settlement\.view", "accounting\.customer_statement\.view"/);const page=read('app/(erp)/accounting/counterparties/[id]/page.tsx');assert.match(page,/readCustomerStatement\(user\.id/);assert.match(page,/data\.canPrint&&/);assert.match(read('app/(erp)/accounting/counterparties/[id]/range-form.tsx'),/JalaliDatePicker/);
});
