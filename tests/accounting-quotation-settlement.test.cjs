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
const policy=load('modules/accounting/quotation-settlement-policy.ts');
const pricing=load('modules/sales/quotation-pricing-policy.ts');
const id='c356e170-a92d-4c36-9fa3-80193a120005',pid='c356e170-a92d-4c36-9fa3-80193a120006',pid2='c356e170-a92d-4c36-9fa3-80193a120007',revision='2026-12-03T08:00:00.000Z';
const raw={id:pid,quotationId:id,revision,version:0,method:'BANK_TRANSFER',amount:'400',bank:'ملت',reference:'0123',branch:'',receivedDate:'2020-01-01',dueDate:'',note:''};
const cheque={...raw,id:pid2,version:1,method:'CHEQUE',amount:'600',reference:'456',branch:'تهران',dueDate:'2027-01-01'};
function quote(){
  const cmd={id,customerCode:'C1',notes:'',vatEnabled:false,lines:[{sku:'FG',quantity:'1',unitPrice:'1000',discountMode:'PERCENT',discountValue:'0'}]};
  return {id,quoteNumber:'PF1',status:'SENT',currencyCode:'IRR',notes:null,issueDate:new Date(revision),updatedAt:new Date(revision),vatRatePercent:0,customerId:'c1',salesOrder:null,lines:[{lineNumber:1,itemId:'item1',quantity:'1',unitPrice:'1000',discountPercent:'0',discountAmount:null}],pricingSnapshot:{version:1,createdBy:'author',fingerprint:'a'.repeat(64),customer:{code:'C1',name:'مشتری'},lines:[{...cmd.lines[0],itemId:'item1',name:'کابل',unit:'PIECE'}],pricing:pricing.calculateQuotation(cmd),issued:{at:revision,by:'issuer',notes:'',quoteNumber:'PF1',customerId:'c1'}}};
}
const validator=load('modules/sales/quotation-document-service.ts',{'server-only':{},'@/libs/prisma':{},'@/modules/permissions/access-control':{},'./quotation-pricing-policy':pricing});
function entry(input=raw){const p=policy.parsePayment(input);return {id:p.id,quotationId:p.quotationId,method:p.method,status:"REGISTERED",amount:p.amount,bank:p.bank,reference:p.reference,branch:p.branch,receivedDate:new Date(p.receivedDate+'T00:00:00Z'),dueDate:p.dueDate?new Date(p.dueDate+'T00:00:00Z'):null,note:p.note,createdById:'actor',createdAt:new Date(revision)};}
function financial(row=quote(),payments=[entry()]){const doc=validator.verifyQuotationDocumentRow(row);return{quotationId:id,quotationRevision:row.updatedAt,documentDigest:crypto.createHash('sha256').update(JSON.stringify({id,number:row.quoteNumber,customerId:row.customerId,doc})).digest('hex'),totalAmount:'1000',version:payments.length,decisionCount:0,approvedAt:null,approvedById:null,approvalNote:null,payments};}
function harness({row=quote(),caseRow=null,existing=null,invoice=null,deny=[],own=[],admin=false,cas=1,writeError,auditError,chequeImage=null,imageError,treasuryRows=[],treasuryStats=[],historyRows=[]}={}){
  const calls=[];const rec=(k,v)=>async arg=>{calls.push([k,arg]);return v;};
  const tx={salesFinalInvoice:{findUnique:rec('invoice',invoice)},quotation:{findUnique:rec('quote',row),count:rec('count',1),findMany:rec('list',[{id,quoteNumber:'PF1',issueDate:new Date(revision),financialCase:null}])},quotationFinancialCase:{findUnique:rec('case',caseRow),create:rec('createCase',{}),updateMany:rec('cas',{count:cas})},quotationPaymentEntry:{count:rec('treasuryCount',treasuryRows.length),findMany:rec('treasuryRows',treasuryRows),groupBy:rec('treasuryStats',treasuryStats),findUnique:rec('existing',existing),updateMany:rec('paymentStatus',{count:cas}),create:async arg=>{calls.push(['payment',arg]);if(writeError)throw writeError;}},quotationChequeImage:{create:async arg=>{calls.push(['imageCreate',arg]);if(imageError)throw imageError;},findUnique:rec('imageRead',chequeImage)},auditLog:{findMany:rec('history',historyRows),create:async arg=>{calls.push(['audit',arg]);if(auditError)throw auditError;}}};
  const service=load('modules/accounting/quotation-settlement-service.ts',{'server-only':{},'node:crypto':crypto,'@/libs/prisma':{prisma:{$transaction:async(fn,opts)=>{calls.push(['tx',opts]);return fn(tx);}}},'@/modules/permissions/access-control':{checkPermission:async({permission},client)=>{assert.equal(client,tx);calls.push(['grant',permission]);return{allowed:!deny.includes(permission),scopes:own.includes(permission)?['OWN']:['ALL'],isSystemAdmin:admin};}},'@/modules/sales/quotation-document-service':validator,'./quotation-settlement-policy':policy});
  return {calls,service};
}
const call=(h,key)=>h.calls.find(c=>c[0]===key)?.[1];
const noWrites=h=>assert.ok(h.calls.every(c=>!['createCase','cas','payment','paymentStatus','audit','imageCreate'].includes(c[0])));
const register=(h,input=raw)=>h.service.registerPayment('actor',input);
test('strict payment parser normalizes digits and distinguishes cheque dates',()=>{
  const parsed=policy.parsePayment({...raw,amount:'۴۰۰',reference:'۰۱۲۳'});assert.equal(parsed.amount,'400');assert.equal(parsed.reference,'0123');assert.equal(parsed.branch,null);assert.equal(parsed.dueDate,null);assert.equal(policy.parsePayment(cheque).dueDate,'2027-01-01');
  for(const patch of [{amount:'0'},{amount:'1.2'},{amount:'1e2'},{amount:'9'.repeat(19)},{method:'CASH'},{receivedDate:'2026-02-30'},{branch:'شعبه'},{dueDate:'2027-01-01'},{reference:'bad ref'},{version:-1},{revision:'bad'},{extra:true},{quotationId:'bad'}])assert.throws(()=>policy.parsePayment({...raw,...patch}));
  assert.throws(()=>policy.parsePayment({...cheque,branch:''}));assert.throws(()=>policy.parsePayment({...cheque,dueDate:''}));
});
test('exact totals separate reported bank and cheque; no overpayment',()=>{
  assert.deepEqual(policy.summarizePayments('1000',[raw,cheque]),{total:'1000',bank:'400',cheques:'600',registered:'1000',remaining:'0'});
  assert.equal(policy.summarizePayments('999999999999999999',[{method:'CHEQUE',amount:'999999999999999998'}]).remaining,'1');assert.throws(()=>policy.summarizePayments('999',[raw,cheque]));assert.throws(()=>policy.summarizePayments('1000',[{method:'CASH',amount:'1'}]));
});
test('independent financial permissions deny before entity reads, including implicit admin',async()=>{
  for(const options of [{deny:[policy.SETTLEMENT_VIEW]},{own:[policy.SETTLEMENT_VIEW]},{deny:[policy.SETTLEMENT_CREATE]},{own:[policy.SETTLEMENT_CREATE]},{admin:true}]){const h=harness(options);await assert.rejects(register(h),{statusCode:403});assert.ok(h.calls.every(c=>['grant','tx'].includes(c[0])));}
});
test('first payment creates one bound case and evidence and audit atomically',async()=>{
  const h=harness();assert.deepEqual(await register(h),{id});assert.equal(call(h,'createCase').data.totalAmount,'1000');assert.equal(call(h,'createCase').data.documentDigest.length,64);assert.equal(call(h,'payment').data.amount,'400');assert.equal(call(h,'payment').data.createdById,'actor');assert.equal(call(h,'audit').data.details.nextVersion,1);assert.equal(call(h,'tx').isolationLevel,'Serializable');
});
test('second payment uses CAS and same frozen case, no second create',async()=>{
  const h=harness({caseRow:financial()});await register(h,cheque);assert.equal(call(h,'cas').where.version,1);assert.equal(call(h,'cas').data.version.increment,1);assert.equal(call(h,'createCase'),undefined);assert.equal(call(h,'payment').data.method,'CHEQUE');assert.equal(call(h,'payment').data.dueDate.toISOString(),'2027-01-01T00:00:00.000Z');
});
test('draft, linked, corrupt, missing, stale or mismatched document cannot register',async()=>{
  for(const patch of [{status:'DRAFT'},{salesOrder:{id:'other'}},{pricingSnapshot:null},{currencyCode:'USD'},{updatedAt:new Date('2026-12-03T08:01:00Z')}]){const h=harness({row:{...quote(),...patch}});await assert.rejects(register(h));noWrites(h);}
  for(const patch of [{documentDigest:'x'},{totalAmount:'999'},{version:9}]){const h=harness({caseRow:{...financial(),...patch}});await assert.rejects(register(h,cheque));noWrites(h);}
});
test('stale version, future date, overpayment and exhausted balance do not write',async()=>{
  for(const input of [{...cheque,version:0},{...cheque,amount:'601'},{...cheque,receivedDate:'2099-01-01'}]){const h=harness({caseRow:financial()});await assert.rejects(register(h,input));noWrites(h);}
  const h=harness({caseRow:financial(quote(),[entry(),entry(cheque)])});await assert.rejects(register(h,{...raw,id:'c356e170-a92d-4c36-9fa3-80193a120009',version:2}));noWrites(h);
});
test('same actor exact retry is idempotent and changed or foreign replay rejected',async()=>{
  const h=harness({caseRow:financial(),existing:entry()});await register(h);noWrites(h);
  for(const existing of [{...entry(),createdById:'other'},{...entry(),amount:'401'},{...entry(),quotationId:'other'}]){const h2=harness({caseRow:financial(),existing});await assert.rejects(register(h2));noWrites(h2);}
});
test('CAS and duplicate database conflicts do not reach audit; audit failure propagates',async()=>{
  const h=harness({caseRow:financial(),cas:0});await assert.rejects(register(h,cheque));assert.equal(call(h,'payment'),undefined);assert.equal(call(h,'audit'),undefined);
  for(const code of ['P2002','P2003','P2034']){const h2=harness({writeError:{code}});await assert.rejects(register(h2),{statusCode:409});assert.equal(call(h2,'audit'),undefined);}
  const h3=harness({auditError:Error('audit failed')});await assert.rejects(register(h3),/audit failed/);
});
test('read only totals and independent create; bounded list never includes drafts',async()=>{
  const h=harness({caseRow:financial(),deny:[policy.SETTLEMENT_CREATE]});const result=await h.service.readSettlement('actor',id);assert.equal(result.canCreate,false);assert.equal(result.totals.remaining,'600');assert.equal(result.payments[0].createdById,undefined);noWrites(h);
  const h2=harness();const list=await h2.service.listSettlementQuotes('actor',99);assert.equal(list.page,1);assert.deepEqual(call(h2,'list').where.OR,[{status:'SENT',salesOrder:{is:null}},{status:'CONVERTED',salesOrder:{isNot:null},financialCase:{isNot:null},finalInvoice:{isNot:null}}]);assert.equal(call(h2,'list').take,25);noWrites(h2);
});
test('migration is additive, permissions explicit, routes and actions recheck, no operational writer',()=>{
  const migration=read('prisma/migrations/20261203140000_quotation_settlements/migration.sql');assert.match(migration,/CREATE TABLE "QuotationFinancialCase"/);assert.match(migration,/CREATE UNIQUE INDEX "QuotationPaymentEntry_method_bank_reference_key"/);assert.doesNotMatch(migration,/\b(?:DROP|TRUNCATE|UPDATE "Quotation"|DELETE FROM|RolePermission)\b/);
  assert.match(read('prisma/seed.ts'),/permission\.key\.startsWith\("accounting\.sales_settlement\."\)/);assert.match(read('modules/permissions/access-control.ts'),/!permission\.startsWith\("accounting\.sales_settlement\."\)/);
  assert.match(read('components/layout/erp-shell.tsx'),/href: "\/accounting\/settlements".*requiredGlobalPermissions: \["accounting\.sales_settlement\.view"\]/);
  const service=read('modules/accounting/quotation-settlement-service.ts');assert.doesNotMatch(service,/tx\.(?:salesOrder|workOrder|stockBalance|stockReservation|quotation)\.(?:create|update|delete|upsert)/);
  for(const file of ['app/(erp)/accounting/page.tsx','app/(erp)/accounting/settlements/page.tsx','app/(erp)/accounting/settlements/[id]/page.tsx','app/(erp)/accounting/settlements/[id]/payment-form.tsx','app/(erp)/accounting/settlements/actions.ts','prisma/seed.ts','modules/permissions/access-control.ts']){
    const source=read(file);const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017,jsx:ts.JsxEmit.ReactJSX},fileName:file,reportDiagnostics:true});assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
    if(file.endsWith('actions.ts')||file.includes('settlements')&&file.endsWith('page.tsx'))assert.match(source,/requirePagePermission\(SETTLEMENT_VIEW\)/);
  }
});
const decide=(h,action,paymentId='',version=1,reason='مستند بررسی حسابداری')=>h.service.decideSettlement('accountant',{quotationId:id,revision,version,action,paymentId,reason});
function covered(){return financial(quote(),[{...entry(),status:'CLEARED'},entry(cheque)]);}
function approved(){return {...covered(),version:3,decisionCount:1,approvedAt:new Date(revision),approvedById:'accountant',approvalNote:'شرایط مالی مصوب'};}
test('settlement coverage separates cleared cash, pending cheque, bounced and void entries',()=>{
  const rows=[{...entry(),status:'CLEARED'},{...entry(cheque),status:'REGISTERED'}];
  const a=policy.summarizeSettlement('1000',rows);assert.equal(a.collected,'400');assert.equal(a.pendingCheque,'600');assert.equal(a.eligible,true);
  assert.equal(policy.summarizeSettlement('1000',[entry(),entry(cheque)]).eligible,false);
  const b=policy.summarizeSettlement('1000',[rows[0],{...rows[1],status:'BOUNCED'}]);assert.equal(b.remaining,'600');assert.equal(b.bounced,'600');assert.equal(b.eligible,false);
  assert.equal(policy.summarizeSettlement('1000',[rows[0],{...rows[1],status:'VOIDED'}]).bounced,'0');
  assert.throws(()=>policy.summarizeSettlement('1000',[{...rows[0],status:'BOUNCED'}]));
});
test('approval permits pending cheque, not pending bank or incomplete coverage',async()=>{
  const h=harness({caseRow:covered()});await decide(h,'APPROVE','',2);assert.equal(call(h,'cas').data.approvedById,'accountant');assert.equal(call(h,'cas').data.decisionCount.increment,1);assert.equal(call(h,'paymentStatus'),undefined);assert.equal(call(h,'audit').data.action,'QUOTATION_SETTLEMENT_APPROVE');
  for(const c of [financial(),financial(quote(),[entry(),entry(cheque)]),financial(quote(),[{...entry(),status:'CLEARED'},{...entry(cheque),status:'BOUNCED'}])]){const h2=harness({caseRow:c});await assert.rejects(decide(h2,'APPROVE','',c.version));noWrites(h2);}
});
test('case and payment changes require their independent explicit grants before reads',async()=>{
  for(const [action,payment,key] of [['APPROVE','',policy.SETTLEMENT_APPROVE],['CLEAR',pid,policy.SETTLEMENT_UPDATE]])for(const options of [{deny:[key]},{own:[key]},{admin:true},{deny:[policy.SETTLEMENT_VIEW]}]){const h=harness(options);await assert.rejects(decide(h,action,payment),{statusCode:403});assert.ok(h.calls.every(c=>['grant','tx'].includes(c[0])));}
});
test('bank clearance is recorded using payment state CAS and a case decision version',async()=>{
  const h=harness({caseRow:financial()});await decide(h,'CLEAR',pid);assert.equal(call(h,'paymentStatus').where.status,'REGISTERED');assert.equal(call(h,'paymentStatus').data.status,'CLEARED');assert.equal(call(h,'audit').data.details.nextVersion,2);
});
test('bounce revokes approval atomically; later clearance keeps valid approval',async()=>{
  const h=harness({caseRow:approved()});await decide(h,'BOUNCE',pid2,3);assert.equal(call(h,'cas').data.approvedAt,null);assert.equal(call(h,'paymentStatus').data.status,'BOUNCED');assert.equal(call(h,'audit').data.details.approvalRevoked,true);
  const h2=harness({caseRow:approved()});await decide(h2,'CLEAR',pid2,3);assert.equal(Object.hasOwn(call(h2,'cas').data,'approvedAt'),false);assert.equal(call(h2,'paymentStatus').data.status,'CLEARED');
});
test('approved case blocks new payments and void until explicitly reopened',async()=>{
  const h=harness({caseRow:approved()});await assert.rejects(register(h,{...raw,version:3}));noWrites(h);
  const h2=harness({caseRow:approved()});await assert.rejects(decide(h2,'VOID',pid2,3));noWrites(h2);
  const h3=harness({caseRow:approved()});await decide(h3,'REOPEN','',3);assert.equal(call(h3,'cas').data.approvedById,null);assert.equal(call(h3,'audit').data.details.approvalRevoked,true);
});
test('void preserves payment row and allows replacement capacity; no void of cleared or foreign entry',async()=>{
  const h=harness({caseRow:financial()});await decide(h,'VOID',pid);assert.equal(call(h,'paymentStatus').data.status,'VOIDED');assert.equal(call(h,'audit').data.details.reason,'مستند بررسی حسابداری');
  const c=financial(quote(),[{...entry(),status:'VOIDED'}]);c.version=2;c.decisionCount=1;
  const h2=harness({caseRow:c});await register(h2,{...raw,id:pid2,version:2,amount:'1000'});assert.equal(call(h2,'payment').data.amount,'1000');
  for(const [row,action,payment] of [[covered(),'VOID',pid],[financial(),'BOUNCE',pid],[financial(),'CLEAR',pid2]]){const h3=harness({caseRow:row});await assert.rejects(decide(h3,action,payment,row.version));noWrites(h3);}
});
test('stale or inconsistent case and CAS conflict cannot reach payment or audit',async()=>{
  for(const c of [{...covered(),version:7},{...covered(),approvedAt:new Date(revision)},{...approved(),payments:[entry(),entry(cheque)]}]){const h=harness({caseRow:c});await assert.rejects(decide(h,'APPROVE','',c.version));noWrites(h);}
  const stale=harness({caseRow:covered()});await assert.rejects(decide(stale,'APPROVE','',1));noWrites(stale);
  const h=harness({caseRow:financial(),cas:0});await assert.rejects(decide(h,'CLEAR',pid));assert.equal(call(h,'paymentStatus'),undefined);assert.equal(call(h,'audit'),undefined);
  const h2=harness({caseRow:financial(),auditError:Error('audit fail')});await assert.rejects(decide(h2,'CLEAR',pid),/audit fail/);
});
test('sales sees only decision and approval time with independent quote read grants',async()=>{
  const h=harness({caseRow:approved()});const result=await h.service.readSalesSettlementStatus('sales',id);assert.deepEqual(result,{status:'APPROVED',approvedAt:revision});noWrites(h);
  for(const key of pricing.QUOTE_READ_GRANTS){const h2=harness({deny:[key]});await assert.rejects(h2.service.readSalesSettlementStatus('sales',id),{statusCode:403});assert.ok(h2.calls.every(c=>['grant','tx'].includes(c[0])));}
});
test('new migration preserves existing records and active reference uniqueness; sales page only shows status',()=>{
  const sql=read('prisma/migrations/20261203150000_quotation_settlement_decisions/migration.sql');assert.match(sql,/CREATE UNIQUE INDEX "QuotationPaymentEntry_active_reference_key".*WHERE "status" <> 'VOIDED'/);assert.doesNotMatch(sql,/DELETE FROM|DROP TABLE|UPDATE "Quotation"|RolePermission/);
  const sales=read('app/(erp)/sales/quotations/[id]/page.tsx');assert.match(sales,/readSalesSettlementStatus\(user.id,id\)/);assert.doesNotMatch(sales,/\.reference|\.bank|\.approvalNote/);
  for(const patch of [{reason:''},{paymentId:'bad'},{action:'DELETE'},{version:0}])assert.throws(()=>policy.parseSettlementDecision({quotationId:id,revision,version:1,action:'CLEAR',paymentId:pid,reason:'دلیل',...patch}));
});

test('bounced evidence remains historical and replacement coverage can be approved',()=>{
  const rows=[{method:'BANK_TRANSFER',amount:'400',status:'CLEARED'},{method:'CHEQUE',amount:'600',status:'BOUNCED'},{method:'CHEQUE',amount:'600',status:'REGISTERED'}];
  const totals=policy.summarizeSettlement('1000',rows);assert.equal(totals.eligible,true);assert.equal(totals.bounced,'600');assert.throws(()=>policy.nextPaymentStatus('CHEQUE','BOUNCED','VOID',false));
});

function convertedFixture(f=approved()){
  const row={...quote(),status:'CONVERTED',salesOrder:{id:'order-1'}};
  const invoice={quotationId:id,invoiceNumber:`INV-${id.toUpperCase()}`,quotationRevision:row.updatedAt,documentDigest:f.documentDigest,snapshotJson:JSON.stringify(validator.verifyQuotationDocumentRow(row)),totalAmount:'1000',settlementVersion:3,financialApprovedAt:new Date(revision),issuedAt:new Date(revision)};
  return {row,caseRow:f,invoice};
}
test('converted case can be read and cleared while preserving financial approval and invoice',async()=>{
  const h=harness(convertedFixture());const result=await h.service.readSettlement('accountant',id);assert.equal(result.converted,true);assert.equal(result.canCreate,false);assert.equal(result.totals.pendingCheque,'600');noWrites(h);
  await decide(h,'CLEAR',pid2,3);assert.equal(call(h,'paymentStatus').data.status,'CLEARED');assert.equal(Object.hasOwn(call(h,'cas').data,'approvedAt'),false);assert.equal(call(h,'audit').data.details.converted,true);
});
test('post-release bounce revokes finance only and replacement can restore coverage',async()=>{
  const h=harness(convertedFixture());await decide(h,'BOUNCE',pid2,3);assert.equal(call(h,'cas').data.approvedAt,null);assert.equal(call(h,'paymentStatus').data.status,'BOUNCED');assert.equal(call(h,'audit').data.details.converted,true);
  const f={...approved(),approvedAt:null,approvedById:null,approvalNote:null,version:4,decisionCount:2,payments:[{...entry(),status:'CLEARED'},{...entry(cheque),status:'BOUNCED'}]};
  const h2=harness(convertedFixture(f));const r=await h2.service.readSettlement('accountant',id);assert.equal(r.totals.remaining,'600');assert.equal(r.canCreate,true);assert.equal((await h2.service.readSalesSettlementStatus('seller',id)).status,'PENDING');
  const replacement={...cheque,id:'c356e170-a92d-4c36-9fa3-80193a120009',reference:'NEW456',version:4};await register(h2,replacement);assert.equal(call(h2,'payment').data.amount,'600');assert.equal(call(h2,'createCase'),undefined);
  const restored={...f,version:5,payments:[...f.payments,entry(replacement)]};const h3=harness(convertedFixture(restored));await decide(h3,'APPROVE','',5);assert.equal(call(h3,'cas').data.approvedById,'accountant');
});
test('converted document without valid invoice, linked order or financial case cannot mutate',async()=>{
  const fixture=convertedFixture();for(const patch of [{invoice:null},{caseRow:null},{invoice:{...fixture.invoice,documentDigest:'wrong'}},{invoice:{...fixture.invoice,snapshotJson:'wrong'}},{invoice:{...fixture.invoice,settlementVersion:9}},{row:{...fixture.row,salesOrder:null}}]){const h=harness({...fixture,...patch});await assert.rejects(decide(h,'BOUNCE',pid2,3));noWrites(h);}
  for(const opt of [{deny:[policy.SETTLEMENT_UPDATE]},{own:[policy.SETTLEMENT_VIEW]},{admin:true}]){const h=harness({...fixture,...opt});await assert.rejects(decide(h,'BOUNCE',pid2,3),{statusCode:403});assert.equal(call(h,'quote'),undefined);}
});
test('post-release stale version and CAS conflict leave no payment decision or audit',async()=>{
  const h=harness(convertedFixture());await assert.rejects(decide(h,'BOUNCE',pid2,2));noWrites(h);
  const h2=harness({...convertedFixture(),cas:0});await assert.rejects(decide(h2,'BOUNCE',pid2,3));assert.equal(call(h2,'paymentStatus'),undefined);assert.equal(call(h2,'audit'),undefined);
});

const transfer=(h,version=3,recipient='طرف حساب آزمایشی')=>h.service.decideSettlement('accountant',{quotationId:id,revision,version,action:'TRANSFER',paymentId:pid2,reason:'واگذاری مستند',recipient});
function transferred(){const f=approved();return {...f,version:4,decisionCount:2,payments:[f.payments[0],{...f.payments[1],status:'TRANSFERRED',transferredTo:'طرف حساب آزمایشی',transferredAt:new Date(revision)}]};}
test('transferred coverage never counts as cash, including clearance by recipient',()=>{for(const status of ['TRANSFERRED','TRANSFERRED_CLEARED']){const rows=[{method:'BANK_TRANSFER',amount:'400',status:'CLEARED'},{method:'CHEQUE',amount:'600',status}];const r=policy.summarizeSettlement('1000',rows);assert.equal(r.collected,'400');assert.equal(r.registered,'1000');assert.equal(r.remaining,'0');assert.equal(r.eligible,true);assert.equal(r.pendingCheque,'0');assert.equal(r.transferred,status==='TRANSFERRED'?'600':'0');assert.equal(r.transferredCleared,status==='TRANSFERRED_CLEARED'?'600':'0');assert.throws(()=>policy.summarizeSettlement('1000',[{...rows[1],method:'BANK_TRANSFER'}]));}});
test('transfer requires independent update and transfer grants and recipient, never changes approval',async()=>{const h=harness({caseRow:approved()});await transfer(h);const changed=call(h,'paymentStatus');assert.equal(changed.where.status,'REGISTERED');assert.equal(changed.data.status,'TRANSFERRED');assert.equal(changed.data.transferredTo,'طرف حساب آزمایشی');assert.ok(changed.data.transferredAt instanceof Date);assert.ok(!Object.hasOwn(call(h,'cas').data,'approvedAt'));assert.equal(call(h,'audit').data.details.recipient,'طرف حساب آزمایشی');for(const opt of [{deny:[policy.CHEQUE_TRANSFER]},{own:[policy.CHEQUE_TRANSFER]},{deny:[policy.SETTLEMENT_UPDATE]},{admin:true}]){const n=harness({...opt,caseRow:approved()});await assert.rejects(transfer(n),{statusCode:403});assert.ok(!call(n,'quote'));noWrites(n);}const n=harness({caseRow:approved()});await assert.rejects(transfer(n,3,''));noWrites(n);});
test('transferred clearance is noncash and post-conversion bounce revokes financial approval only',async()=>{const f=transferred();const h=harness(convertedFixture(f));await decide(h,'TRANSFER_CLEAR',pid2,4);assert.deepEqual(call(h,'paymentStatus').data,{status:'TRANSFERRED_CLEARED'});assert.ok(!Object.hasOwn(call(h,'cas').data,'approvedAt'));const n=harness(convertedFixture(f));await decide(n,'TRANSFER_BOUNCE',pid2,4);assert.equal(call(n,'paymentStatus').data.status,'BOUNCED');assert.equal(call(n,'cas').data.approvedAt,null);assert.equal(call(n,'audit').data.details.converted,true);});
test('cannot transfer bank, transfer twice, use ordinary clear or void after transfer, or mutate stale case',async()=>{for(const action of ['CLEAR','BOUNCE','VOID']){const h=harness({caseRow:transferred()});await assert.rejects(decide(h,action,pid2,4));noWrites(h);}const h=harness({caseRow:transferred()});await assert.rejects(transfer(h,4));noWrites(h);const n=harness({caseRow:approved(),cas:0});await assert.rejects(transfer(n));assert.ok(!call(n,'paymentStatus'));assert.ok(!call(n,'audit'));assert.throws(()=>policy.nextPaymentStatus('BANK_TRANSFER','REGISTERED','TRANSFER',false));});
const evidence={quotationId:id,paymentId:pid2,revision,version:3,sayadId:'۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶',issuerName:'صادرکننده آزمایشی'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
const image={side:'FRONT',mime:'image/png',content:png};
test('cheque evidence accepts normalized Sayad and only bounded JPEG PNG signatures',()=>{assert.equal(policy.parseChequeEvidence(evidence).sayadId,'1234567890123456');assert.throws(()=>policy.parseChequeEvidence({...evidence,sayadId:'123'}));assert.throws(()=>policy.parseChequeEvidence({...evidence,extra:'bad'}));assert.equal(policy.validateChequeImage(image.side,image.mime,image.content).side,'FRONT');for(const [side,mime,content] of [['X','image/png',png],['FRONT','image/svg+xml',png],['FRONT','image/png',Buffer.alloc(400000)],['FRONT','image/jpeg',png],['BACK','image/png',Buffer.alloc(30)]])assert.throws(()=>policy.validateChequeImage(side,mime,content));});
test('evidence writes identity, image digest and audit in same serializable case version, does not alter money',async()=>{const h=harness({caseRow:approved()});await h.service.saveChequeEvidence('accountant',evidence,[image]);assert.equal(call(h,'cas').data.decisionCount.increment,1);assert.deepEqual(call(h,'paymentStatus').data,{sayadId:'1234567890123456',issuerName:'صادرکننده آزمایشی'});const x=call(h,'imageCreate').data;assert.equal(x.digest,crypto.createHash('sha256').update(png).digest('hex'));assert.equal(x.paymentId,pid2);assert.equal(call(h,'audit').data.action,'QUOTATION_CHEQUE_EVIDENCE');assert.equal(call(h,'tx').isolationLevel,'Serializable');assert.doesNotMatch(JSON.stringify(call(h,'audit')),/1234567890123456|content|issuerName/);});
test('evidence rejects unauthorized, duplicate side and field overwrite; stale case and failed image cannot report success',async()=>{for(const opt of [{deny:[policy.CHEQUE_EVIDENCE]},{own:[policy.CHEQUE_EVIDENCE]},{admin:true}]){const h=harness({...opt,caseRow:approved()});await assert.rejects(h.service.saveChequeEvidence('accountant',evidence,[image]),{statusCode:403});assert.ok(!call(h,'quote'));noWrites(h);}const h=harness({caseRow:approved()});await assert.rejects(h.service.saveChequeEvidence('accountant',evidence,[image,image]));noWrites(h);const f=approved();f.payments[1].sayadId='1111111111111111';const n=harness({caseRow:f});await assert.rejects(n.service.saveChequeEvidence('accountant',evidence,[image]));noWrites(n);const stale=harness({caseRow:approved(),cas:0});await assert.rejects(stale.service.saveChequeEvidence('accountant',evidence,[image]));assert.ok(!call(stale,'imageCreate'));const failed=harness({caseRow:approved(),imageError:Error('storage failure')});await assert.rejects(failed.service.saveChequeEvidence('accountant',evidence,[image]),/storage failure/);assert.ok(!call(failed,'audit'));});
test('image read rechecks permission and payment ownership before reading private bytes and digest',async()=>{const stored={content:png,mime:'image/png',digest:crypto.createHash('sha256').update(png).digest('hex')};const h=harness({caseRow:approved(),chequeImage:stored});assert.deepEqual((await h.service.readChequeImage('accountant',id,pid2,'FRONT')).content,png);assert.deepEqual(call(h,'imageRead').where,{paymentId_side:{paymentId:pid2,side:'FRONT'}});for(const opt of [{deny:[policy.CHEQUE_IMAGE_VIEW]},{own:[policy.CHEQUE_IMAGE_VIEW]},{admin:true}]){const n=harness({caseRow:approved(),chequeImage:stored,...opt});await assert.rejects(n.service.readChequeImage('accountant',id,pid2,'FRONT'),{statusCode:403});assert.ok(!call(n,'quote'));assert.ok(!call(n,'imageRead'));}const n=harness({caseRow:approved(),chequeImage:stored});await assert.rejects(n.service.readChequeImage('accountant',id,pid,'FRONT'),{statusCode:404});assert.ok(!call(n,'imageRead'));const corrupt=harness({caseRow:approved(),chequeImage:{...stored,digest:'bad'}});await assert.rejects(corrupt.service.readChequeImage('accountant',id,pid2,'FRONT'));});
test('cheque reminder stages are Tehran civil dates and no reminder before seven days',()=>{const today='2026-12-05';for(const [due,stage] of [['2026-12-04','OVERDUE'],[today,'TODAY'],['2026-12-06','ONE'],['2026-12-08','THREE'],['2026-12-12','SEVEN'],['2026-12-13',null]])assert.equal(policy.chequeDueStage(due,today),stage);assert.equal(policy.tehranToday(new Date('2026-12-04T20:30:00Z')),today);});
test('cheque migration is additive, images are private, direct grants and UI are wired',()=>{const sql=read('prisma/migrations/20261205130000_accounting_cheque_treasury/migration.sql');assert.match(sql,/ADD VALUE 'TRANSFERRED'/);assert.match(sql,/CREATE TABLE "QuotationChequeImage"/);assert.match(sql,/octet_length/);assert.doesNotMatch(sql,/DELETE FROM|DROP TABLE|INSERT INTO "RolePermission"/);assert.match(read('modules/permissions/access-control.ts'),/!permission.startsWith\("accounting.cheque."\)/);const route=read('app/api/accounting/cheques/[quotationId]/[paymentId]/[side]/route.ts');assert.match(route,/private, no-store/);assert.match(route,/authenticateRequest/);assert.match(route,/readChequeImage/);assert.match(read('app/(erp)/accounting/settlements/[id]/payment-form.tsx'),/JalaliDatePicker/);assert.match(read('components/layout/erp-shell.tsx'),/accounting.cheque.view/);});

test('treasury list uses independent grant and bounded rows, exact totals across all statuses without image bytes',async()=>{const rows=[{id:pid2,quotationId:id,amount:'600',dueDate:new Date('2027-01-01T00:00:00Z'),status:'TRANSFERRED',financialCase:{quotation:{quoteNumber:'PF1',customer:{name:'C'}}}}];const stats=[{status:'TRANSFERRED',_count:{_all:1},_sum:{amount:'600'}}];const h=harness({treasuryRows:rows,treasuryStats:stats});const r=await h.service.listTreasuryCheques('actor',1,'OPEN');assert.equal(r.rows[0].dueDate,'2027-01-01');assert.equal(r.stats[0].amount,'600');assert.deepEqual(call(h,'treasuryRows').where,{method:'CHEQUE',status:{in:['REGISTERED','TRANSFERRED']}});assert.equal(call(h,'treasuryRows').take,25);assert.equal(call(h,'treasuryRows').select.content,undefined);assert.deepEqual(call(h,'treasuryStats').where,{method:'CHEQUE'});for(const opts of [{deny:[policy.CHEQUE_VIEW]},{own:[policy.CHEQUE_VIEW]},{admin:true}]){const n=harness(opts);await assert.rejects(n.service.listTreasuryCheques('actor',1,'OPEN'),{statusCode:403});assert.ok(!call(n,'treasuryRows'));}await assert.rejects(h.service.listTreasuryCheques('actor',1,'INJECT'));});
test('reject image header with pathological dimensions even when magic bytes match',()=>{const bad=Buffer.from(png);bad.writeUInt32BE(500000,16);assert.throws(()=>policy.validateChequeImage('FRONT','image/png',bad));});

test('settlement read projects only bounded cheque history with no raw audit payload or foreign payment',async()=>{const row={id:'a1',action:'QUOTATION_SETTLEMENT_TRANSFER',details:{paymentId:pid2,reason:'مستند',secret:'private'},createdAt:new Date(revision),actor:{fullName:'حسابدار'}};const h=harness({caseRow:transferred(),historyRows:[row,{...row,id:'foreign',details:{paymentId:'foreign'}},{...row,id:'bank',details:{paymentId:pid}}]});const r=await h.service.readSettlement('actor',id);assert.deepEqual(r.history,[{id:'a1',paymentId:pid2,action:row.action,at:revision,actor:'حسابدار',reason:'مستند'}]);assert.doesNotMatch(JSON.stringify(r.history),/private|foreign/);assert.equal(call(h,'history').take,101);assert.equal(call(h,'history').where.entityId,id);noWrites(h);});
