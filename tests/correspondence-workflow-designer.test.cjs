const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function load(file, imports = {}) {
  const result = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true });
  assert.deepEqual(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), []);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', result.outputText)(id => { assert.ok(Object.hasOwn(imports, id), id); return imports[id]; }, mod, mod.exports);
  return mod.exports;
}
const policy = load('modules/correspondence/workflow-template-policy.ts');
const view = load('modules/correspondence/workflow-designer-view.ts', { './workflow-template-policy': policy });
const fixed = assignmentId => ({ kind: 'FIXED', assignmentId });
const stage = (title, recipients, dueHours = 24) => ({ title, action: 'APPROVAL', dueHours, recipients });
const definition = stages => ({ schemaVersion: 1, priority: 'NORMAL', returnMode: 'DIRECT', stages });
const draft = stages => ({ name: 'گردش عمومی', definition: definition(stages) });
const ids = new Set(['a','b','c']);
const a = stage('A', [fixed('a')]);
const b = stage('B', [fixed('b'), fixed('c')], 12);
const c = stage('C', [{ kind: 'PREVIOUS_MANAGER' }]);
test('graph move preserves exact stage content and selection; original definition unchanged', () => {
  const stages = [a,b,c];
  const before = structuredClone(stages);
  const result = view.moveWorkflowStage(stages, 2, 1);
  assert.deepEqual(result, { stages: [a,c,b], selectedIndex: 1 });
  assert.deepEqual(stages, before);
  assert.equal(view.moveWorkflowStage(stages,1,1),null);
  for (const [from,to] of [[-1,0],[0,3],[0,0.5],[NaN,1]]) assert.equal(view.moveWorkflowStage(stages,from,to),null);
});
test('new stages and recipients respect existing limits; first and later defaults match server contract', () => {
  assert.deepEqual(view.appendWorkflowStage([]).stages[0].recipients,[{kind:'SENDER_MANAGER'}]);
  assert.deepEqual(view.appendWorkflowStage([a]),{stages:[a,{title:'مرحله 2',action:'APPROVAL',dueHours:null,recipients:[fixed('')]}],selectedIndex:1});
  const maxStages = Array.from({length:policy.MAX_STAGES},()=>a);
  assert.equal(view.appendWorkflowStage(maxStages),null);
  const wide = stage('Wide',Array.from({length:policy.MAX_STAGE_RECIPIENTS},(_,i)=>fixed(`x${i}`)));
  assert.equal(view.canAppendRecipient([wide],0),false);
  const maxRecipients=Array.from({length:5},()=>wide);
  assert.equal(view.recipientCount(maxRecipients),50);
  assert.equal(view.canAppendStage(maxRecipients),false);
  assert.equal(view.canAppendRecipient([a],-1),false);
  assert.equal(view.canAppendRecipient([a],0),true);
});
test('deletion selects nearest surviving stage without rewriting dynamic references', () => {
  assert.deepEqual(view.removeWorkflowStage([a,c,b],1),{stages:[a,b],selectedIndex:1});
  assert.deepEqual(view.removeWorkflowStage([a,c],0),{stages:[c],selectedIndex:0});
  assert.deepEqual(view.removeWorkflowStage([a],0),{stages:[],selectedIndex:-1});
  assert.equal(view.removeWorkflowStage([a],1),null);
  assert.ok(view.inspectWorkflowDraft(draft([c]),ids).byStage[0].length);
});
test('dynamic selector errors follow actual positions and parallel predecessor changes', () => {
  const manager=stage('Manager',[{kind:'SENDER_MANAGER'}]);
  assert.deepEqual(view.inspectWorkflowDraft(draft([manager,c]),ids).errors,[]);
  assert.ok(view.inspectWorkflowDraft(draft([a,manager]),ids).byStage[1].length);
  assert.ok(view.inspectWorkflowDraft(draft([b,c]),ids).byStage[1].length);
  assert.deepEqual(view.inspectWorkflowDraft(draft([a,c,b]),ids).errors,[]);
});
test('invalid titles, missing fixed assignments, duplicate recipients and invalid deadlines are flagged', () => {
  const result=view.inspectWorkflowDraft(draft([stage('',[fixed('x'),fixed('x')],0)]),ids);
  assert.equal(result.byStage[0].length,4);
  assert.ok(result.errors.length);
  assert.ok(view.inspectWorkflowDraft({...draft([a]),name:''},ids).errors.length);
  assert.ok(view.inspectWorkflowDraft(draft([stage('B',[fixed('')])]),ids).errors.length);
});
test('empty draft can save but not publish; repeated fixed assignment across stages blocks publication only', () => {
  const empty=view.inspectWorkflowDraft(draft([]),ids);
  assert.deepEqual(empty.errors,[]);assert.equal(empty.publishErrors.length,1);
  const repeated=view.inspectWorkflowDraft(draft([a,stage('again',[fixed('a')])]),ids);
  assert.deepEqual(repeated.errors,[]);assert.equal(repeated.publishErrors.length,1);
  assert.deepEqual(view.inspectWorkflowDraft(draft([a,b]),ids),{byStage:[[],[]],errors:[],publishErrors:[]});
});
const jsx=(type,props)=>({type,props});
const iconNames=['ArrowDown','ArrowUp','CheckCircle2','Clock3','GitBranch','Play','Plus','RotateCcw','UserRound','Users','AlertCircle'];
const graph=load('components/correspondence/workflow-designer-canvas.tsx',{
  'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},
  'lucide-react':Object.fromEntries(iconNames.map(name=>[name,name])),
  '@/modules/correspondence/workflow-designer-view':view,
});
const assignments=[{id:'a',responsibilityTitle:'کارشناس',user:{fullName:'شخص الف'},organizationUnit:{name:'واحد الف'}}];
function flatten(node) {
  if(Array.isArray(node))return node.flatMap(flatten);
  if(!node||typeof node!=='object')return [];
  return [node,...flatten(node.props?.children)];
}
const props={definition:definition([a,b]),assignments,issues:[[],[]],selectedIndex:1,editable:true,readOnly:false};
test('actual canvas shows selectable stages, correct boundary controls, and wires move/add to draft callbacks', () => {
  const calls=[];
  const nodes=flatten(graph.WorkflowDesignerCanvas({...props,onSelect:i=>calls.push(['select',i]),onMove:(from,to)=>calls.push(['move',from,to]),onAdd:()=>calls.push(['add'])}));
  const buttons=nodes.filter(n=>n.type==='button');
  const select=buttons.filter(n=>n.props['aria-label']?.startsWith('انتخاب مرحله'));
  assert.equal(select.length,2);assert.equal(select[0].props['aria-pressed'],false);assert.equal(select[1].props['aria-pressed'],true);
  select[0].props.onClick();
  const moves=buttons.filter(n=>n.props['aria-label']?.startsWith('انتقال مرحله'));
  assert.deepEqual(moves.map(n=>n.props.disabled),[true,false,false,true]);
  moves[1].props.onClick();moves[2].props.onClick();buttons.at(-1).props.onClick();
  assert.deepEqual(calls,[['select',0],['move',0,1],['move',1,0],['add']]);
});
test('published graph has no editing or selection controls even if editable is accidentally passed', () => {
  const nodes=flatten(graph.WorkflowDesignerCanvas({...props,readOnly:true,onSelect:()=>assert.fail(),onMove:()=>assert.fail(),onAdd:()=>assert.fail()}));
  assert.equal(nodes.filter(n=>n.type==='button').length,0);
  const reader=flatten(graph.WorkflowDesignerCanvas({...props,editable:false,onSelect:()=>{},onMove:()=>assert.fail(),onAdd:()=>assert.fail()}));
  assert.equal(reader.filter(n=>n.type==='button').length,2);
});
test('recipient labels distinguish current directory, missing assignment and both dynamic selectors', () => {
  assert.match(graph.recipientLabel(fixed('a'),assignments),/شخص الف.*واحد الف.*کارشناس/);
  assert.match(graph.recipientLabel(fixed('x'),assignments),/ناموجود یا غیرفعال/);
  assert.equal(graph.recipientLabel(fixed(''),assignments),'گیرنده تعیین نشده');
  assert.equal(graph.recipientLabel({kind:'SENDER_MANAGER'},assignments),'مدیر مستقیم فرستنده');
  assert.equal(graph.recipientLabel({kind:'PREVIOUS_MANAGER'},assignments),'مدیر مستقیم گیرنده مرحله قبل');
});
test('page shares draft with graph and inspector, blocks writes for historical or invalid draft, preserves exact API revision', () => {
  const page=read('app/(erp)/correspondence/workflows/page.tsx');
  assert.match(page,/definition=\{historical\?historical\.definition:draft\.definition\}/);
  assert.match(page,/readOnly=\{!!historical\} editable=\{editing\}/);
  assert.match(page,/const editing=!!directory\?\.canEdit&&!busy&&!historical/);
  assert.match(page,/if\(locked\.current\|\|!directory\|\|historical\|\|inspection\.errors\.length/);
  assert.match(page,/expectedRevision:selected\.revision/);
  assert.match(page,/onMove=\{moveStage\}/);
  assert.match(page,/updateDefinition\(\{stages:result\.stages\}\)/);
  assert.match(page,/window\.confirm\("ترتیب مراحل تغییر می‌کند/);
  assert.match(page,/request<Template>\("\/api\/correspondence\/workflows"/);
  assert.doesNotMatch(page,/\/api\/correspondence\/workflows\/execute/);
  const result=ts.transpileModule(page,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
});
test('conditional stage remains conditional during move and relative successor is invalid; designer and preview display decision',()=>{
 const optional={...a,condition:{kind:'SENDER_UNIT',unitId:'alpha'}};
 assert.deepEqual(view.moveWorkflowStage([b,optional],1,0).stages[0],optional);assert.ok(view.stageIssues([optional,b],ids)[0].length);assert.ok(view.stageIssues([b,optional,c],ids)[2].length);
 const page=read('app/(erp)/correspondence/workflows/page.tsx');assert.match(page,/شرط اجرای مرحله/);assert.match(page,/directory.units.map/);assert.match(page,/delete next.condition/);assert.match(read('components/correspondence/workflow-designer-canvas.tsx'),/stage.condition/);assert.match(read('components/correspondence/workflow-preview-panel.tsx'),/conditionContext.decisions/);assert.match(read('app/(erp)/correspondence/page.tsx'),/conditionContext.decisions/);
});
