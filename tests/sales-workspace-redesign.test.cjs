const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const jsx=(type,props,key)=>({type,props:props??{},key});
function load(file,imports={},extra=''){
 const result=ts.transpileModule(read(file)+extra,{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
 assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
 const m={exports:{}};
 new Function('require','module','exports',result.outputText)(id=>{if(id==='react/jsx-runtime')return {jsx,jsxs:jsx,Fragment:'Fragment'};if(Object.hasOwn(imports,id))return imports[id];throw Error('Unexpected import: '+id);},m,m.exports);return m.exports;
}
const policy=load('modules/sales/workspace-navigation.ts',{'./customer-directory-policy':load('modules/sales/customer-directory-policy.ts')});
const all=()=>Object.fromEntries(policy.salesWorkspaceKeys.map(key=>[key,{allowed:true,scopes:['ALL']}]));
const paths=g=>policy.salesWorkspaceLinks(g).map(x=>x.href);
test('all navigation links are unique real pages and exact global grant requirements are preserved',()=>{
 const grants=all(),links=paths(grants);assert.equal(links.length,12);assert.equal(new Set(links).size,12);
 for(const href of links)assert.ok(fs.existsSync(path.join(root,'app/(erp)',href.slice(1),'page.tsx')),href);
 const requirements={'/sales/quotations':['sales.quotation.view','sales.customer.view','items.items.view'],'/sales/catalog':['sales.sales_order.view','items.items.view','production.work_order.view'],'/sales/production':['sales.sales_order.view','items.items.view','production.work_order.view'],'/sales/stock-requests':['sales.sales_order.view','sales.stock_production_request.view','items.items.view'],'/sales/product-requests':['sales.sales_order.view','sales.product_request.view','items.items.view'],'/sales/orders':['sales.sales_order.view']};
 for(const [href,keys] of Object.entries(requirements))for(const key of keys){assert.ok(!paths({...all(),[key]:{allowed:true,scopes:['OWN']}}).includes(href));assert.ok(!paths({...all(),[key]:{allowed:false,scopes:['ALL']}}).includes(href));}
 assert.deepEqual(paths({}),[]);
});
test('CRM-only user sees only intersecting customer scopes; no widening or department shortcut',()=>{
 const grants={'sales.customer.view':{allowed:true,scopes:['OWN']},'sales.customer_followup.view':{allowed:true,scopes:['ASSIGNED']},'sales.customer_opportunity.view':{allowed:true,scopes:['ALL']}};
 assert.deepEqual(paths(grants),['/sales/customers','/sales/opportunities']);
 assert.deepEqual(paths({...grants,'sales.customer.view':{allowed:true,scopes:['DEPARTMENT']}}),[]);
});
test('deep routes match only the most specific accessible tab, not another module',()=>{
 const links=policy.salesWorkspaceLinks(all());
 for(const [pathname,expected] of [['/sales','/sales'],['/sales/quotations/new','/sales/quotations'],['/sales/quotations/issued','/sales/quotations/issued'],['/sales/customers/follow-ups','/sales/customers/follow-ups'],['/sales/orders/changes','/sales/orders/changes'],['/sales/unknown',undefined],['/warehouse',undefined]])assert.equal(policy.activeSalesWorkspaceLink(pathname,links),expected);
});
function newPage(writable,deny=false){const calls=[];class QuotationError extends Error{constructor(){super('denied');this.statusCode=403;}};
 const page=load('app/(erp)/sales/quotations/new/page.tsx',{'react':{Suspense:'Suspense'},'node:crypto':{randomUUID:()=>{calls.push('uuid');return 'id';}},'next/link':{__esModule:true,default:'Link'},'next/navigation':{redirect:href=>{throw Error('redirect:'+href)}},'@/modules/permissions/page-access':{requirePagePermission:async key=>{calls.push(key);if(deny)throw Error('redirect:/forbidden');return{id:'actor'};}},'@/modules/sales/quotation-pricing-policy':{QUOTE_VIEW:'sales.quotation.view',QuotationError},'@/modules/sales/quotation-draft-service':{readQuotationDrafts:async(actor,page)=>{calls.push([actor,page]);return{writable};}},'@/components/orders/order-ui':{},'../form':{__esModule:true,default:'QuoteForm'}},'\nexport {Workspace};');return {page,calls};}
test('new quote route denies read-only and unauthorized users before generating a form id',async()=>{const readOnly=newPage(false);await assert.rejects(readOnly.page.Workspace(),/forbidden/);assert.deepEqual(readOnly.calls,['sales.quotation.view',['actor',1]]);const denied=newPage(true,true);await assert.rejects(denied.page.Workspace(),/forbidden/);assert.deepEqual(denied.calls,['sales.quotation.view']);const allowed=newPage(true);const tree=await allowed.page.Workspace();assert.deepEqual(allowed.calls,['sales.quotation.view',['actor',1],'uuid']);assert.equal(tree.props.children[1].type,'QuoteForm');assert.equal(tree.props.children[1].props.id,'id');});
test('saving a draft opens only the returned persisted document; failure stays in the form',async()=>{const calls=[];let fail=false;class QuotationError extends Error{};const m=load('app/(erp)/sales/quotations/actions.ts',{'next/navigation':{redirect:href=>{throw Error('redirect:'+href)}},'next/cache':{revalidatePath:href=>calls.push(href)},'@/modules/permissions/page-access':{requirePagePermission:async()=>({id:'actor'})},'@/modules/sales/quotation-pricing-policy':{QUOTE_VIEW:'sales.quotation.view',QuotationError},'@/modules/sales/quotation-draft-service':{createQuotationDraft:async(actor,raw)=>{calls.push([actor,raw]);if(fail)throw new QuotationError('invalid');return{id:'persisted-id'};}},'@/modules/sales/quotation-document-service':{}});const form=new FormData();form.append('payload',JSON.stringify({id:'input-id'}));await assert.rejects(m.saveQuotationDraft({error:''},form),/redirect:\/sales\/quotations\/persisted-id/);assert.deepEqual(calls,[['actor',{id:'input-id'}],'/sales/quotations']);fail=true;assert.deepEqual(await m.saveQuotationDraft({error:''},form),{error:'invalid'});assert.equal(calls.length,3);});
test('shared document table preserves exact price and discount beyond Number precision',()=>{const {default:Lines}=load('app/(erp)/sales/quotations/document-lines.tsx');const tree=Lines({lines:[{name:'کابل',sku:'A',quantity:'1.25',unit:'METER',unitPrice:'12345678901234567'}],prices:[{discount:'1',net:'12345678901234566'}]});const flatten=n=>Array.isArray(n)?n.flatMap(flatten):n&&typeof n==='object'?flatten(n.props?.children):[n];const value=flatten(tree).join(' ');assert.match(value,/۱۲٬۳۴۵٬۶۷۸٬۹۰۱٬۲۳۴٬۵۶۷/);assert.match(value,/۱۲٬۳۴۵٬۶۷۸٬۹۰۱٬۲۳۴٬۵۶۶/);assert.match(value,/1.25/);});
test('layout uses current authenticated actor, navigation does not become an authorization bypass, and sales forms retain existing actions',()=>{const layout=read('app/(erp)/sales/layout.tsx');assert.match(layout,/getAuthenticatedUser\(token\)/);assert.match(layout,/checkPermission\(\{userId:user.id,permission\}\)/);assert.match(read('app/(erp)/sales/quotations/page.tsx'),/result.writable&&<Link href="\/sales\/quotations\/new"/);for(const file of ['app/(erp)/sales/stock-requests/workspace.tsx','app/(erp)/sales/product-requests/workspace.tsx']){const source=read(file);assert.match(source,/desk==="sales"&&result.writable/);assert.match(source,/requirePagePermission/);assert.match(source,/<details/);}assert.match(read('app/(erp)/sales/quotations/form.tsx'),/useActionState\(initial\?saveEditedQuotation:saveQuotationDraft/);});

test('navigation renders outside try/catch and preserves explicit CRM label',()=>{
 const file='app/(erp)/sales/layout.tsx';
 const source=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const walk=(node,inTry=false)=>{
  if(inTry) assert.ok(!ts.isJsxElement(node)&&!ts.isJsxSelfClosingElement(node)&&!ts.isJsxFragment(node),'JSX inside try/catch');
  ts.forEachChild(node,child=>walk(child,inTry||ts.isTryStatement(node)));
 };
 walk(source);
 assert.match(read('components/layout/erp-shell.tsx'),/title: "سفارش‌های مشتری \(CRM\) و تغییر موعد", href: "\/sales\/orders"/);
});
test('navigation uses real permission results and fails closed on permission lookup error',async()=>{
 const calls=[];
 const fixture=(failure,token='session')=>load('app/(erp)/sales/layout.tsx',{
  react:{Suspense:'Suspense'},
  'next/headers':{cookies:async()=>({get:()=>token?{value:token}:undefined})},
  'next/navigation':{redirect:href=>{throw Error('redirect:'+href);}},
  '@/modules/auth/auth.cookies':{AUTH_COOKIE_NAMES:{access:'access'}},
  '@/modules/auth/auth.service':{getAuthenticatedUser:async value=>{assert.equal(value,token);return {id:'actor'};}},
  '@/modules/permissions/access-control':{checkPermission:async input=>{calls.push(input);if(input.permission==='sales.sales_order.view'&&failure)throw Error('permission read');return {allowed:input.permission==='sales.customer.view',scopes:['OWN']};}},
  '@/modules/sales/workspace-navigation':policy,
  './workspace-nav':{__esModule:true,default:'WorkspaceNav'},
 },'\nexport {Navigation};');
 const good=await fixture(false).Navigation();assert.equal(good.type,'WorkspaceNav');assert.deepEqual(good.props.links.map(link=>link.href),['/sales/customers']);
 assert.equal(calls.length,policy.salesWorkspaceKeys.length);assert.ok(calls.every(call=>call.userId==='actor'));
 calls.length=0;const bad=await fixture(true).Navigation();assert.equal(bad.type,'p');assert.equal(bad.props.role,'alert');assert.equal(bad.props.links,undefined);
 calls.length=0;await assert.rejects(fixture(false,'').Navigation(),/redirect:\/login/);assert.deepEqual(calls,[]);
});
