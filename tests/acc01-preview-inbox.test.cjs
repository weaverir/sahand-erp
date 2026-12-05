const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const read=f=>fs.readFileSync(path.resolve(__dirname,"..",f),"utf8");
function load(file,imports={}){
 const code=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const loaded={exports:{}};new Function("require","module","exports",code)(key=>{assert.ok(Object.hasOwn(imports,key),key);return imports[key];},loaded,loaded.exports);return loaded.exports;
}
const pricing=load("modules/sales/quotation-pricing-policy.ts");
const settlement=load("modules/accounting/quotation-settlement-policy.ts");
const stock=load("modules/sales/stock-production-request-policy.ts");
const id="c356e170-a92d-4c36-9fa3-80193a120005";
const revision="2026-12-05T05:00:00.000Z";
const command={id,customerCode:"C1",notes:"",vatEnabled:false,lines:[{sku:"FG1",quantity:"100",unitPrice:"1000",discountMode:"PERCENT",discountValue:"0"}]};
const doc={cmd:command,pricing:pricing.calculateQuotation(command),lines:[{...command.lines[0],name:"<script>bad</script>",unit:"PIECE",itemId:"i1"}],customerName:"مشتری",quoteNumber:"PF1",status:"DRAFT",revision,issuedAt:null};
const row={id,quoteNumber:"PF1",status:"DRAFT",currencyCode:"IRR",notes:null,issueDate:new Date(revision),updatedAt:new Date(revision),vatRatePercent:0,customerId:"c1",salesOrder:null,pricingSnapshot:{version:1,createdBy:"actor",fingerprint:"a".repeat(64),customer:{code:"C1",name:"مشتری"},lines:doc.lines,pricing:doc.pricing},lines:[{lineNumber:1,itemId:"i1",quantity:"100",unitPrice:"1000",discountPercent:"0",discountAmount:null}]};
function quoteHarness(deny=[],source=row){const calls=[];const tx={quotation:{findUnique:async arg=>{calls.push(arg);return source;}},customer:{findFirst:async()=>({name:"مشتری",partyKind:"COMPANY",nationalId:"12345678901",economicCode:"123",registrationNumber:"456",phone:null,address:null,postalCode:null})},accountingCompanyProfile:{findUnique:async()=>null}};const svc=load("modules/sales/quotation-document-service.ts",{"server-only":{},"@/libs/prisma":{prisma:{$transaction:fn=>fn(tx)}},"@/modules/permissions/access-control":{checkPermission:async({permission})=>({allowed:!deny.includes(permission),scopes:["ALL"]})},"./quotation-pricing-policy":pricing});return{svc,calls};}
test("draft preview requires independent export, uses read snapshot, cannot formally print or mutate",async()=>{
 const denied=quoteHarness(["sales.quotation.export"]);await assert.rejects(denied.svc.readQuotationDocument("actor",id,"preview"),{statusCode:403});assert.equal(denied.calls.length,0);
 const h=quoteHarness();const result=await h.svc.readQuotationDocument("actor",id,"preview");assert.equal(result.canPreview,true);assert.equal(result.canPrint,false);assert.equal(result.issuedAt,null);assert.equal(h.calls.length,1);await assert.rejects(h.svc.readQuotationDocument("actor",id,true),{statusCode:409});
 const linked=quoteHarness([],{...row,salesOrder:{id:"order"}});await assert.rejects(linked.svc.readQuotationDocument("actor",id,"preview"),{statusCode:409});
});
test("draft print is explicitly nonfinal and escaped; only fixed logo source",()=>{
 const print=load("modules/sales/quotation-print.ts",{"server-only":{},"./quotation-pricing-policy":pricing});const html=print.renderQuotationPrint(doc,undefined,true);assert.match(html,/قبل از ارجاع/);assert.match(html,/هنوز به حسابداری ارجاع نشده/);assert.match(html,/src="\/logo.png"/);assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);assert.throws(()=>print.renderQuotationPrint(doc));assert.throws(()=>print.renderQuotationPrint(doc,{number:"INV",issuedAt:revision},true));assert.throws(()=>print.renderQuotationPrint({...doc,status:"SENT",issuedAt:revision},undefined,true));
});
test("financial inbox strict filters reject injection and retain historical page parser",()=>{assert.deepEqual(settlement.parseSettlementDesk({status:"UNREVIEWED",page:"2"}),{filter:"UNREVIEWED",page:2});for(const q of [{status:["ALL"]},{status:"DRAFT"},{page:"0"},{actor:"other"}])assert.throws(()=>settlement.parseSettlementDesk(q));});
test("inbox actual query excludes drafts, filters new referrals and does not expose snapshots",async()=>{
 const calls=[];const tx={quotation:{count:async arg=>{calls.push(arg);return 1;},findMany:async arg=>{calls.push(arg);return [{...row,status:"SENT",financialCase:null}];}}};
 const svc=load("modules/accounting/quotation-settlement-service.ts",{"server-only":{},"node:crypto":require("node:crypto"),"@/libs/prisma":{prisma:{$transaction:fn=>fn(tx)}},"@/modules/permissions/access-control":{checkPermission:async()=>({allowed:true,scopes:["ALL"],isSystemAdmin:false})},"@/modules/sales/quotation-document-service":{quotationDocumentSelect:{id:true},verifyQuotationDocumentRow:()=>{throw Error("invalid");}},"./quotation-settlement-policy":settlement});
 const result=await svc.listSettlementQuotes("actor",1,"UNREVIEWED");assert.deepEqual(calls[1].where.AND[1],{status:"SENT",financialCase:{is:null}});assert.equal(calls[1].take,25);assert.equal(result.rows[0].summary,null);assert.ok(!("pricingSnapshot" in result.rows[0]));assert.equal(result.rows[0].status,"SENT");
});
test("stock request search requires exact existing create and read grants, bounded counted active goods",async()=>{
 const calls=[];let denied="";const tx={item:{findMany:async arg=>{calls.push(arg);return [{sku:"FG1",name:"کابل"}];}}};
 const svc=load("modules/sales/stock-production-request-service.ts",{"server-only":{},"@/libs/prisma":{prisma:{$transaction:fn=>fn(tx)}},"@/modules/permissions/access-control":{checkPermission:async({permission})=>({allowed:permission!==denied,scopes:["ALL"]})},"./production-release-policy":{},"./stock-production-request-policy":stock});
 for(const key of [stock.STOCK_REQUEST_GRANTS.sales.base,stock.STOCK_REQUEST_GRANTS.sales.view,stock.STOCK_REQUEST_GRANTS.sales.write,"items.items.view"]){denied=key;await assert.rejects(svc.searchStockRequestProducts("actor","کابل"),{statusCode:403});}assert.equal(calls.length,0);denied="";assert.deepEqual(await svc.searchStockRequestProducts("actor"," کابل "),[{sku:"FG1",name:"کابل"}]);assert.equal(calls[0].take,20);assert.equal(calls[0].where.itemType,"FINISHED_GOOD");assert.equal(calls[0].where.baseUnit,"PIECE");assert.equal(calls[0].where.isActive,true);assert.deepEqual(calls[0].select,{sku:true,name:true});await assert.rejects(svc.searchStockRequestProducts("actor","a"),{statusCode:400});
});
