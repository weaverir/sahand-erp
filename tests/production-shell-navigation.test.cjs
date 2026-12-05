const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
function load(p, imports, appended='') {
  const result=ts.transpileModule(read(p)+appended,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},reportDiagnostics:true});
  assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
  const m={exports:{}};
  new Function('require','module','exports',result.outputText)(id=>{assert.ok(Object.hasOwn(imports,id),`Unexpected import: ${id}`);return imports[id];},m,m.exports);
  return m.exports;
}
const jsx=(type,props,key)=>({type,props:props??{},key});
let state=null;
const react={useState(initial){return [state??(typeof initial==='function'?initial():initial),v=>{state=v;}];}};
const icons=new Proxy({}, {get:(_,key)=>String(key)});
const shell=load('components/layout/erp-shell.tsx',{'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'next/link':{__esModule:true,default:'Link'},'next/navigation':{},'lucide-react':icons,'@/stores/theme.store':{},'@/stores/ui.store':{},'@/components/notifications/notification-bell':{__esModule:true,default:'NotificationBell'},'@/components/orders/schedule-notification-bell':{__esModule:true,default:'ScheduleNotificationBell'}},'\nexport {productionNavigation, productionGroups, parseNavigationPermissions, hasNavigationPermission, AnimatedNavSection, ProductionNavGroup, SidebarNavLink, mainNavigation, hrNavigation, salesNavigation, warehouseNavigation, accountingNavigation, organizationNavigation};');
const production='production.work_order.view', stock='warehouse.stock.view', items='items.items.view';
const additions={
 '/production/stock-requests':{all:[production,'production.stock_production_request.view',items]},
 '/production/product-requests':{all:[production,'production.product_request.view',items]},
 '/production/incoming-orders':{all:[production,'production.sales_review.view']},
 '/production/shifts/planning':{all:[production]},
 '/production/inspections':{all:[production],any:['production.quality.plan.approve','production.quality.approve']},
 '/production/material-variance':{all:[production,stock,items]},
 '/production/daily-targets':{all:[production,'production.performance.target.view']},
 '/production/daily-performance':{all:[production,'production.performance.target.view','production.performance.view']},
 '/production/operator-performance':{all:[production,'production.performance.view']},
 '/production/finished-receipts':{all:[production,stock,items],any:['production.finished_receipt.request','production.finished_receipt.receive','production.finished_receipt.quality']},
 '/production/aps':{all:[production,'production.aps.view']},
 '/production/aps/center':{all:[production]},
 '/production/maintenance':{all:[production,'production.maintenance.view']},
 '/production/device-telemetry':{all:[production,'production.telemetry.view']},
};
const keys=[...new Set([...Object.values(additions).flatMap(x=>[...x.all,...(x.any??[])])])];
const permissions=(global=keys,all=keys)=>shell.parseNavigationPermissions({permissions:all,globalPermissions:global});
const nav=href=>shell.productionNavigation.find(x=>x.href===href);
for(const [href,required] of Object.entries(additions)) test(`${href}: exact global AND/OR policy and existing page`,()=>{
  const entry=nav(href);assert.ok(entry);assert.ok(fs.existsSync(path.join(root,'app/(erp)',href.slice(1),'page.tsx')));
  assert.equal(shell.hasNavigationPermission(entry,permissions()),true);
  assert.equal(shell.hasNavigationPermission(entry,permissions([])),false);
  for(const p of required.all) assert.equal(shell.hasNavigationPermission(entry,permissions(keys.filter(k=>k!==p))),false);
  if(required.any){assert.equal(shell.hasNavigationPermission(entry,permissions(required.all)),false);for(const p of required.any) assert.equal(shell.hasNavigationPermission(entry,permissions([...required.all,p])),true);}
});
test('27 production links have distinct routes and valid group ids; legacy routes remain',()=>{
  assert.equal(shell.productionNavigation.length,27);assert.equal(new Set(shell.productionNavigation.map(n=>n.href)).size,27);
  for(const item of shell.productionNavigation){if(item.href==='/production')assert.equal(item.group,undefined);else assert.ok(shell.productionGroups.some(g=>g.id===item.group));}
  for(const p of ['/production','/items','/production/mrp','/production/machines','/production/shifts','/production/routings','/production/stations','/production/consumption','/production/quality','/production/overview','/production/standards','/production/returns'])assert.ok(nav(p));
});
test('legacy response still allows old links but not new global-only pages; malformed scope cannot create grants',()=>{
  const old=shell.parseNavigationPermissions({permissions:[production,stock,items,null,1]});
  assert.equal(shell.hasNavigationPermission(nav('/production'),old),true);
  assert.equal(shell.hasNavigationPermission(nav('/production/mrp'),old),true);
  for(const href of Object.keys(additions))assert.equal(shell.hasNavigationPermission(nav(href),old),false);
  assert.equal(shell.parseNavigationPermissions({permissions:[],globalPermissions:keys}).global.size,0);
  assert.equal(shell.parseNavigationPermissions(null).keys.size,0);
});
const walk=(node,predicate)=>{if(Array.isArray(node))return node.flatMap(x=>walk(x,predicate));if(!node||typeof node!=='object')return[];return [...(predicate(node)?[node]:[]),...walk(node.props?.children,predicate)];};
const renderSection=(pathname,search='',p=permissions())=>shell.AnimatedNavSection({id:'erp-production-submenu',title:'تولید',icon:'Factory',items:shell.productionNavigation,pathname,search,permissions:p,onNavigate:()=>{}});
test('deep route selects planning link once, not /production or /production/shifts; correct subgroup auto opens',()=>{
  state=null;const tree=renderSection('/production/shifts/planning');const groups=walk(tree,n=>n.type===shell.ProductionNavGroup);
  assert.equal(groups.length,4);assert.equal(groups[0].props.activeHref,'/production/shifts/planning');
  const parentLink=walk(tree,n=>n.type===shell.SidebarNavLink)[0];assert.equal(parentLink.props.active,false);
  const ops=groups.find(g=>g.props.group.id==='planning');const groupTree=shell.ProductionNavGroup(ops.props);
  assert.equal(walk(groupTree,n=>n.type==='button')[0].props['aria-expanded'],true);
  const links=walk(groupTree,n=>n.type===shell.SidebarNavLink);assert.equal(links.filter(n=>n.props.active).length,1);assert.equal(links.find(n=>n.props.active).props.item.href,'/production/shifts/planning');
});
test('search matches nested page and group without bypassing permission; empty groups return null',()=>{
  state=null;const tree=renderSection('/dashboard','تجهیزات',permissions([production]));
  assert.ok(tree);const restricted=walk(tree,n=>n.type===shell.ProductionNavGroup).find(g=>g.props.group.id==='equipment');assert.deepEqual(restricted.props.items.map(x=>x.href).sort(),['/items','/production/machines','/production/routings','/production/standards'].sort());
  const withRights=renderSection('/dashboard','تجهیزات');const groups=walk(withRights,n=>n.type===shell.ProductionNavGroup);
  const equipment=groups.find(g=>g.props.group.id==='equipment');assert.equal(equipment.props.items.length,6);assert.equal(equipment.props.searching,true);
  assert.equal(walk(shell.ProductionNavGroup(equipment.props),n=>n.type==='button')[0].props['aria-expanded'],true);
  const empty=groups.find(g=>g.props.group.id==='quality');assert.equal(shell.ProductionNavGroup(empty.props),null);
});
test('closed parent and subgroup cannot focus hidden links; clicking link preserves mobile-close callback',()=>{
  state=null;const tree=renderSection('/dashboard');const panel=walk(tree,n=>n.props.id==='erp-production-submenu')[0];assert.equal(panel.props.inert,true);
  const ops=walk(tree,n=>n.type===shell.ProductionNavGroup).find(g=>g.props.group.id==='operations');
  const subgroup=shell.ProductionNavGroup(ops.props);const btn=walk(subgroup,n=>n.type==='button')[0];assert.equal(btn.props.tabIndex,-1);
  assert.ok(walk(subgroup,n=>n.type===shell.SidebarNavLink).every(n=>n.props.focusable===false));
  let called=0;const link=shell.SidebarNavLink({item:nav('/production/aps'),active:true,focusable:true,onNavigate:()=>called++});assert.equal(link.props['aria-current'],'page');link.props.onClick();assert.equal(called,1);
});
test('manual group toggle closes current group and route change opens active group again',()=>{
  state=null;const tree=renderSection('/production/aps');const group=walk(tree,n=>n.type===shell.ProductionNavGroup).find(g=>g.props.group.id==='planning');const button=t=>walk(t,n=>n.type==='button')[0];
  assert.equal(button(shell.ProductionNavGroup(group.props)).props['aria-expanded'],true);
  button(shell.ProductionNavGroup(group.props)).props.onClick();
  assert.equal(button(shell.ProductionNavGroup(group.props)).props['aria-expanded'],false);
  assert.equal(button(shell.ProductionNavGroup({...group.props,pathname:'/production/shifts',activeHref:'/production/shifts'})).props['aria-expanded'],true);
});
test('server snapshot preserves old keys, explicit denial and OWN scope; one check per permission',async()=>{
  const entries=['pAll','pOwn','pDeny','pMissing'];let reads=0;
  const prisma={permission:{findMany:async()=>entries.map(key=>({key}))},user:{findFirst:async args=>{reads++;const key=args.select.roles.select.role.select.permissions.where.permission.key;const grants={pAll:[{isAllowed:true,scope:'ALL'}],pOwn:[{isAllowed:true,scope:'OWN'}],pDeny:[{isAllowed:true,scope:'ALL'},{isAllowed:false,scope:'ALL'}],pMissing:[]}[key];return{id:'user01',accessLevel:'ERP',roles:[{role:{key:'worker',isSystem:false,permissions:grants}}],employeeAssignments:[]};}}};
  const access=load('modules/permissions/access-control.ts',{'server-only':{},'@/libs/prisma':{prisma},'@/generated/prisma/client':{DataScope:{ALL:'ALL',OWN:'OWN'}}});
  assert.deepEqual(await access.getUserPermissionSnapshot('user01'),{permissions:['pAll','pOwn'],globalPermissions:['pAll']});assert.equal(reads,4);
  assert.deepEqual(await access.getUserPermissions('user01'),['pAll','pOwn']);assert.equal(reads,8);
  prisma.permission.findMany=async()=>[];assert.deepEqual(await access.getUserPermissionSnapshot('user01'),{permissions:[],globalPermissions:[]});assert.equal(reads,8);
});
test('permissions endpoint retains authentication, old response field and private cache; no writes',async()=>{
  let calls=0;class AuthError extends Error{};
  const api=load('app/api/auth/permissions/route.ts',{'next/server':{NextResponse:{json:(body,options)=>({body,...options})}},'@/modules/auth/auth.service':{AuthError,getAuthenticatedUser:async token=>{assert.equal(token,'token');return{id:'user01'};}},'@/modules/auth/auth.cookies':{AUTH_COOKIE_NAMES:{access:'access'}},'@/modules/permissions/access-control':{getUserPermissionSnapshot:async id=>{assert.equal(id,'user01');calls++;return{permissions:['x','y'],globalPermissions:['x']};}}});
  const unauthorized=await api.GET({cookies:{get:()=>undefined}});assert.equal(unauthorized.status,401);assert.equal(calls,0);
  const r=await api.GET({cookies:{get:()=>({value:'token'})}});assert.equal(r.status,200);assert.deepEqual(r.body.data,{permissions:['x','y'],globalPermissions:['x']});assert.match(r.headers['Cache-Control'],/private, no-store/);assert.equal(calls,1);
});

test('warehouse groups preserve exact active route and hide unauthorized nested links',()=>{
  const p=shell.parseNavigationPermissions({permissions:[stock,production,items],globalPermissions:[stock,production,items]});
  state=null;const tree=shell.AnimatedNavSection({id:'erp-warehouse-submenu',title:'انبار',icon:'Warehouse',items:shell.warehouseNavigation,pathname:'/warehouse/material-kits/scan',search:'',permissions:p,onNavigate:()=>{}});
  const groups=walk(tree,n=>n.type===shell.ProductionNavGroup);assert.equal(groups.length,5);
  const kits=groups.find(g=>g.props.group.id==='kits');assert.equal(kits.props.activeHref,'/warehouse/material-kits');
  const expanded=shell.ProductionNavGroup(kits.props);assert.equal(walk(expanded,n=>n.type==='button')[0].props['aria-expanded'],true);
  assert.equal(walk(expanded,n=>n.type===shell.SidebarNavLink&&n.props.active).length,1);
  assert.ok(!groups.flatMap(g=>g.props.items).some(i=>i.href==='/warehouse/purchase-orders'));
  assert.equal(shell.hasNavigationPermission(shell.warehouseNavigation.find(i=>i.href==='/warehouse/material-kits'),shell.parseNavigationPermissions({permissions:[stock,production],globalPermissions:[stock]})),false);
});
test('operator scope exposes direct scan but not global station or material-kit management',()=>{
  const p=shell.parseNavigationPermissions({permissions:[production,stock],globalPermissions:[]});
  assert.equal(shell.hasNavigationPermission(nav('/production/stations/scan'),p),true);
  assert.equal(shell.hasNavigationPermission(nav('/production/stations'),p),false);
  assert.equal(shell.hasNavigationPermission(nav('/production/stations/scan'),shell.parseNavigationPermissions(null)),false);
});
