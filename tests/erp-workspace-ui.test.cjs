const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = p => fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
const jsx = (type, props, key) => ({type,props:props??{},key});
const icons = new Proxy({}, {get:(_,k)=>String(k)});
let effects, currentSearch, open, closeCalls, stateIndex, searchWrites;
const react = {
  useState(initial) {
    const i = stateIndex++;
    const value = i === 0 ? currentSearch : typeof initial === 'function' ? initial() : initial;
    return [value, v => { if (i === 0) searchWrites.push(v); }];
  },
  useEffect(fn){effects.push(fn);}, useCallback:fn=>fn, useMemo:fn=>fn()
};
const ui = {mobileMenuOpen:false,closeMobileMenu:()=>closeCalls++,toggleMobileMenu:()=>{}};
function load(file, appended='') {
  const r=ts.transpileModule(read(file)+appended,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},reportDiagnostics:true});
  assert.deepEqual(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
  const imports={'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'next/link':{__esModule:true,default:'Link'},'next/navigation':{usePathname:()=>'/attendance/my',useRouter:()=>({})},'lucide-react':icons,'@/stores/theme.store':{useThemeStore:fn=>fn({theme:'dark',toggleTheme:()=>{}})},'@/stores/ui.store':{useUIStore:fn=>fn({...ui,mobileMenuOpen:open})},'@/components/notifications/notification-bell':{__esModule:true,default:'NotificationBell'},'@/components/orders/schedule-notification-bell':{__esModule:true,default:'ScheduleNotificationBell'}};
  const m={exports:{}};
  new Function('require','module','exports',r.outputText)(id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id]},m,m.exports);
  return m.exports;
}
const shell=load('components/layout/erp-shell.tsx','\nexport {normalizeNavSearch,matchesNavSearch,productionNavigation,mainNavigation,hasNavigationPermission,parseNavigationPermissions};');
const landing=load('components/layout/erp-section-home.tsx').default;
const workspace=load('components/orders/production-workspace.tsx').default;
function walk(n,pred) { if(Array.isArray(n))return n.flatMap(x=>walk(x,pred)); if(!n||typeof n!=='object'||!n.props)return []; return [...(pred(n)?[n]:[]),...walk(n.props.children,pred)]; }
function render(search='',mobile=false) {effects=[];currentSearch=search;open=mobile;closeCalls=0;stateIndex=0;searchWrites=[];return shell.default({children:'PAGE'});}
test('Persian keyboard variants and whitespace normalize without changing the navigation catalog',()=>{
 assert.equal(shell.normalizeNavSearch('  كيفيت‌ و  راندمان '),'کیفیت و راندمان');
 assert.equal(shell.matchesNavSearch({title:'کنترل کیفیت'},'كنترل كيفيت'),true);
 assert.equal(shell.matchesNavSearch({title:'نامه‌نگاری سازمانی'},'نامه نگاري'),true);
 assert.equal(shell.matchesNavSearch({title:'تردد'},'کیفیت'),false);
});
test('group search matches only applicable entries; no permission granted by search',()=>{
 const entry=shell.productionNavigation.find(x=>x.href==='/production/daily-performance');
 assert.equal(shell.matchesNavSearch(entry,'كيفيت و راندمان'),true);
 assert.equal(shell.hasNavigationPermission(entry,shell.parseNavigationPermissions(null)),false);
 assert.equal(shell.matchesNavSearch(entry,'تجهیزات'),false);
});
test('one shared search in sidebar on all viewports, real no-results state and clears search',()=>{
 const tree=render('no-match',true);
 const fields=walk(tree,n=>n.props.id==='erp-navigation-search');assert.equal(fields.length,1);
 assert.equal(fields[0].props.value,'no-match');
 assert.equal(walk(tree,n=>n.props.id==='erp-main-sidebar').length,1);
 assert.ok(walk(tree,n=>n.props.role==='status').some(n=>String(n.props.children).includes('پیدا نشد')));
 // callback is tested with no browser global because clear calls focus.
 global.document={getElementById:()=>null};
 try {walk(tree,n=>n.props['aria-label']==='پاک کردن جستجو')[0].props.onClick();assert.deepEqual(searchWrites,['']);}finally{delete global.document;}
});
test('drawer modal semantics and background isolation only when open, skip target is present',()=>{
 for(const mobile of [false,true]) {
   const tree=render('',mobile); const sidebar=walk(tree,n=>n.props.id==='erp-main-sidebar')[0];
   assert.equal(sidebar.props['aria-modal'],mobile?true:undefined);
   assert.equal(walk(tree,n=>n.type==='main')[0].props.inert,mobile);
   assert.equal(walk(tree,n=>n.props.id==='erp-page-content')[0].props.tabIndex,-1);
   assert.equal(walk(tree,n=>n.props.href==='#erp-page-content').length,mobile?0:1);
   assert.equal(walk(tree,n=>n.props.id==='erp-mobile-menu-trigger')[0].props['aria-controls'],'erp-main-sidebar');
 }
});
test('menu navigation clears query and closes drawer without changing target href',()=>{
 const tree=render('تردد',true);const link=walk(tree,n=>n.type==='Link'&&n.props.href==='/attendance/my')[0];assert.ok(link);link.props.onClick();assert.deepEqual(searchWrites,['']);assert.equal(closeCalls,1);
});
test('mobile drawer traps Tab both directions, escape closes and cleanup restores scroll and focus',()=>{
 render('',true);const effect=effects.find(fn=>String(fn).includes('querySelectorAll'));assert.ok(effect);
 const listeners={};let modal=true;
 const element=()=>({tabIndex:0,matches:()=>false,closest:()=>null,getClientRects:()=>[{}],focus(){document.activeElement=this;}});
 const first=element(),last=element(),trigger=element(),hidden={...element(),closest:()=>({})};
 const drawer={querySelectorAll:()=>[first,hidden,last],contains:n=>[first,last].includes(n),getAttribute:()=>modal?'true':null,focus(){}};
 global.document={body:{style:{overflow:'auto'}},activeElement:trigger,getElementById:id=>({'erp-main-sidebar':drawer,'erp-mobile-menu-close':first,'erp-mobile-menu-trigger':trigger})[id]};
 global.window={innerWidth:390,getComputedStyle:()=>({visibility:'visible'}),addEventListener:(k,fn)=>listeners[k]=fn,removeEventListener:k=>delete listeners[k],requestAnimationFrame:fn=>fn()};
 try {
  const cleanup=effect();assert.equal(document.activeElement,first);assert.equal(document.body.style.overflow,'hidden');
  let prevented=0;listeners.keydown({key:'Tab',shiftKey:true,preventDefault:()=>prevented++});assert.equal(document.activeElement,last);
  listeners.keydown({key:'Tab',shiftKey:false,preventDefault:()=>prevented++});assert.equal(document.activeElement,first);
  listeners.keydown({key:'Escape',preventDefault:()=>prevented++});assert.equal(closeCalls,1);assert.equal(prevented,3);
  modal=false;cleanup();assert.equal(document.activeElement,trigger);assert.equal(document.body.style.overflow,'auto');assert.deepEqual(listeners,{});
 } finally {delete global.document;delete global.window;}
});
test('desktop never enables mobile scroll lock',()=>{
 render('',true);const effect=effects.find(fn=>String(fn).includes('querySelectorAll'));
 global.document={getElementById:()=>({}),body:{style:{overflow:'auto'}}};global.window={innerWidth:1200};
 try {assert.equal(effect(),undefined);assert.equal(closeCalls,1);assert.equal(document.body.style.overflow,'auto');}finally{delete global.document;delete global.window;}
});
test('section home preserves labels, descriptions and only supplied links, even when unavailable',()=>{
 const cards=[{title:'One',description:'desc1',href:'/warehouse/stock',label:'open'},{title:'Two',description:'desc2'}];
 const before=structuredClone(cards);const tree=landing({title:'Test',description:'Intro',cards});const links=walk(tree,n=>n.type==='Link');assert.equal(links.length,1);assert.equal(links[0].props.href,cards[0].href);assert.deepEqual(cards,before);
 assert.equal(walk(landing({title:'Empty',description:'Intro',cards:[]}),n=>n.type==='Link').length,0);
 assert.equal(walk(landing({title:'Empty',description:'Intro',cards:[]}),n=>n.props.role==='status').length,1);
});
test('daily target performance is grouped under quality, no additional links created',()=>{
 currentSearch='';stateIndex=0;
 const cards=[{title:'Daily',description:'description',href:'/production/daily-performance'}];const tree=workspace({cards});
 assert.equal(walk(tree,n=>n.type==='Link').length,1);
 const headings=walk(tree,n=>n.type==='h2').map(n=>n.props.children);assert.deepEqual(headings,['کیفیت و عملکرد']);
 stateIndex=0;assert.equal(walk(workspace({cards:[]}),n=>n.type==='Link').length,0);
});
test('workspace styles are scoped and support both themes, reduced motion, responsive layout',()=>{
 const css=read('app/globals.css').split('/* Phase 34A: shared ERP workspace only. Keep legacy page and authentication styles intact. */')[1];assert.ok(css);assert.match(css,/\.erp-workspace\[data-theme="dark"\]/);assert.match(css,/prefers-reduced-motion: reduce/);assert.match(css,/100dvh/);assert.match(css,/max-width: 420px/);
 for(const block of css.matchAll(/([^{}]+)\{[^{}]*\}/g)){const selector=block[1].trim();if(selector.startsWith('@media'))continue;assert.ok(selector.startsWith('.erp-workspace'),selector);}
});
