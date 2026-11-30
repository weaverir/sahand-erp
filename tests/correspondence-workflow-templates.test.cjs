const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
function load(f,imports={}){
 const out=ts.transpileModule(read(f),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
 const m={exports:{}};new Function('require','module','exports',out.outputText)(id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id];},m,m.exports);return m.exports;
}
const p=load('modules/correspondence/workflow-template-policy.ts');
const fixed=id=>({kind:'FIXED',assignmentId:id});
const stage=(recipients,title='بررسی')=>({title,action:'APPROVAL',dueHours:24,recipients});
const definition={schemaVersion:1,priority:'NORMAL',returnMode:'DIRECT',stages:[stage([{kind:'SENDER_MANAGER'}]),stage([fixed('a'),fixed('b')])]};
const create={kind:'CREATE',name:'  گردش نمونه  ',definition};
test('general staged definitions retain parallel groups, exact selectors, deadlines and return policy',()=>{
 assert.deepEqual(p.parseWorkflowCommand(create),{...create,name:'گردش نمونه'});
 assert.deepEqual(p.fixedAssignmentIds(definition),['a','b']);
 assert.doesNotThrow(()=>p.assertPublishable(definition,new Map([['a','u1'],['b','u2']])));
 assert.doesNotThrow(()=>p.parseWorkflowDefinition({...definition,stages:[stage([fixed('a')]),stage([{kind:'PREVIOUS_MANAGER'}])]}));
});
test('strict schemas reject injection, duplicate recipients, malformed ids, impossible manager selectors and excessive limits',()=>{
 for(const d of [{...definition,schemaVersion:2},{...definition,priority:'EMERGENCY'},{...definition,returnMode:'ANY'},{...definition,actorId:'admin'},{...definition,stages:[stage([fixed('a'),fixed('a')])]},{...definition,stages:[stage([fixed('../a')])]},{...definition,stages:[stage([{kind:'SENDER_MANAGER',assignmentId:'a'}])]},{...definition,stages:[stage([{kind:'PREVIOUS_MANAGER'}])]},{...definition,stages:[stage([fixed('a'),fixed('b')]),stage([{kind:'PREVIOUS_MANAGER'}])]},{...definition,stages:[stage([fixed('a')]),stage([{kind:'SENDER_MANAGER'}])]},{...definition,stages:[{...stage([fixed('a')]),dueHours:0}]},{...definition,stages:[{...stage([fixed('a')]),dueHours:1.5}]},{...definition,stages:Array.from({length:21},()=>stage([fixed('a')]))},{...definition,stages:Array.from({length:6},()=>stage(Array.from({length:10},(_,i)=>fixed('a'+i))))}])assert.throws(()=>p.parseWorkflowDefinition(d));
 for(const c of [{...create,actor:'admin'},{...create,name:' '},{kind:'PUBLISH',id:'a',expectedRevision:0},{kind:'PUBLISH',id:'a',expectedRevision:1,definition},{kind:'DELETE',id:'a'}])assert.throws(()=>p.parseWorkflowCommand(c));
});
test('publication denies empty, inactive and repeated actual identities including alternate assignments',()=>{
 assert.throws(()=>p.assertPublishable({...definition,stages:[]},new Map()));
 assert.throws(()=>p.assertPublishable(definition,new Map([['a','u1']])));
 assert.throws(()=>p.assertPublishable(definition,new Map([['a','same'],['b','same']])));
});
function fixture(flags={}){
 let state={templates:[],versions:[],audits:[]};
 const prisma={$transaction:async(fn,options)=>{
  assert.ok(['RepeatableRead','Serializable'].includes(options.isolationLevel));const d=structuredClone(state);
  const byId=id=>d.templates.find(t=>t.id===id)??null;
  const tx={permission:{findFirst:async({where})=>flags.unregistered===where.key?null:{id:where.key}},
   organizationUnit:{findMany:async({where})=>{assert.equal(where.status,"ACTIVE");return ["alpha","beta"].filter(id=>!flags.inactiveUnit||id!=="beta").filter(id=>!where.id||where.id.in.includes(id)).map(id=>({id,name:id,code:id}));}},
   employeeAssignment:{findMany:async({where})=>{assert.equal(where.status,'ACTIVE');assert.equal(where.user.accessLevel,'ERP');return ['a','b'].filter(id=>!flags.inactive||id!=='b').filter(id=>!where.id||where.id.in.includes(id)).map(id=>({id,userId:flags.sameUser?'same':'u'+id}));}},
   correspondenceWorkflowTemplate:{count:async()=>d.templates.length,findMany:async()=>d.templates,findUnique:async({where})=>structuredClone(byId(where.id)),findUniqueOrThrow:async({where})=>structuredClone(byId(where.id)),create:async({data})=>{const row={...data,id:'t'+(d.templates.length+1),revision:1,publishedVersion:0,updatedAt:'now'};d.templates.push(row);return row;},updateMany:async({where,data})=>{const t=byId(where.id);if(flags.cas||!t||t.revision!==where.revision)return{count:0};const old=t.publishedVersion;Object.assign(t,data,{revision:t.revision+1,publishedVersion:old+(data.publishedVersion?1:0)});return{count:1};}},
   correspondenceWorkflowVersion:{findMany:async({where})=>d.versions.filter(v=>v.templateId===where.templateId).reverse(),findUnique:async({where})=>d.versions.find(v=>v.templateId===where.templateId_version.templateId&&v.version===where.templateId_version.version)??null,create:async({data})=>{if(flags.versionFail)throw Error('version failure');d.versions.push(data);}},
   organizationAuditLog:{create:async({data})=>{if(flags.auditFail)throw Error('audit failure');d.audits.push(data);}}
  };const result=await fn(tx);state=d;return structuredClone(result);
 }};
 const service=load('modules/correspondence/workflow-template-service.ts',{'server-only':{},'@/libs/prisma':{prisma},'@/generated/prisma/client':{Prisma:{JsonNull:null}},'@/modules/permissions/access-control':{checkPermission:async({userId,permission},tx)=>{assert.equal(userId,'actor');assert.ok(tx);return{allowed:flags.denied!==permission,scopes:flags.narrow===permission?['OWN']:['ALL'],isSystemAdmin:flags.admin===permission};}},'./workflow-template-policy':p});
 const response=(body,options={})=>({body,status:options.status??200,headers:options.headers});
 const api=load('app/api/correspondence/workflows/route.ts',{'next/server':{NextResponse:{json:response}},'@/modules/auth/auth.middleware':{assertSameOriginRequest:()=>{if(flags.origin){const e=Error('origin');e.statusCode=403;throw e;}},authenticateRequest:async()=>{if(flags.unauth){const e=Error('auth');e.statusCode=401;throw e;}return{id:'actor'};}},'@/modules/correspondence/workflow-template-policy':p,'@/modules/correspondence/workflow-template-service':service});
 return {flags,state:()=>structuredClone(state),post:body=>api.POST({json:async()=>body}),get:(query='')=>api.GET({nextUrl:{searchParams:new URLSearchParams(query)}})};
}
const publish=(revision=1)=>({kind:'PUBLISH',id:'t1',expectedRevision:revision});
const save=(revision=1,name='ویرایش')=>({kind:'SAVE',id:'t1',expectedRevision:revision,name,definition});
test('real route creates draft without execution, publishes immutable snapshot, edits independently and appends next version',async()=>{
 const h=fixture();assert.equal((await h.post(create)).status,201);assert.equal(h.state().versions.length,0);
 assert.equal((await h.post(publish())).status,200);const first=h.state().versions[0];assert.equal(first.version,1);assert.equal(first.publishedByUserId,'actor');
 assert.equal((await h.post(save(2))).status,200);assert.deepEqual(h.state().versions[0],first);
 assert.equal((await h.post(publish(3))).status,200);assert.equal(h.state().versions[1].version,2);assert.deepEqual(h.state().versions[0],first);assert.equal(h.state().audits.length,4);
 const response=await h.get('id=t1');assert.equal(response.status,200);assert.equal(response.headers['Cache-Control'],'private, no-store');assert.equal(response.body.data.versions.length,2);
});
test('view, edit and publish require independent explicit registered ALL grants, no implicit administrator',async()=>{
 for(const flag of ['denied','unregistered','narrow','admin']){const h=fixture({[flag]:p.WORKFLOW_VIEW});assert.equal((await h.get()).status,403);assert.equal((await h.post(create)).status,403);assert.equal(h.state().templates.length,0);}
 const h=fixture({denied:p.WORKFLOW_EDIT});assert.equal((await h.get()).body.data.canEdit,false);assert.equal((await h.post(create)).status,403);
 const q=fixture({denied:p.WORKFLOW_PUBLISH});await q.post(create);const before=q.state();assert.equal((await q.post(publish())).status,403);assert.deepEqual(q.state(),before);
});
test('publication revalidates actual active assignments and refuses an unchanged or stale version',async()=>{
 const h=fixture();await h.post(create);const before=h.state();h.flags.inactive=true;assert.equal((await h.post(publish())).status,409);assert.deepEqual(h.state(),before);h.flags.inactive=false;h.flags.sameUser=true;assert.equal((await h.post(publish())).status,409);h.flags.sameUser=false;assert.equal((await h.post(publish())).status,200);const after=h.state();assert.equal((await h.post(publish())).status,409);assert.equal((await h.post(publish(2))).status,409);assert.deepEqual(h.state(),after);
});
test('empty draft can be saved but never published; invalid target cannot be saved',async()=>{
 const h=fixture();assert.equal((await h.post({...create,definition:{...definition,stages:[]}})).status,201);assert.equal((await h.post(publish())).status,409);assert.equal(h.state().versions.length,0);
 const q=fixture({inactive:true});assert.equal((await q.post(create)).status,409);assert.equal(q.state().templates.length,0);
});
test('stale version, CAS, snapshot insert or audit failure rolls back entire operation',async()=>{
 const h=fixture();await h.post(create);const before=h.state();assert.equal((await h.post(save(2))).status,409);
 for(const flag of ['cas','versionFail','auditFail']){h.flags[flag]=true;assert.equal((await h.post(publish())).status,flag==='cas'?409:500);assert.deepEqual(h.state(),before);h.flags[flag]=false;}
 const q=fixture({auditFail:true});assert.equal((await q.post(create)).status,500);assert.equal(q.state().templates.length,0);
});
test('authentication and origin are checked before access; malformed query and foreign id rejected',async()=>{
 for(const [flag,status] of [['unauth',401],['origin',403]]){const h=fixture({[flag]:true});assert.equal((await h.post(create)).status,status);assert.equal(h.state().templates.length,0);}
 const h=fixture();assert.equal((await h.get('actor=other')).status,400);assert.equal((await h.get('id=a&id=b')).status,400);assert.equal((await h.get('id=missing')).status,404);
});
test('migration additive, preserves CRM, grants no roles; UI uses exact revision and no execution endpoint',()=>{
 const sql=read('prisma/migrations/20261128180000_correspondence_workflow_templates/migration.sql');assert.match(sql,/CREATE TABLE "CorrespondenceWorkflowVersion"/);assert.doesNotMatch(sql,/\b(?:DROP|TRUNCATE|DELETE FROM|UPDATE ")|INSERT INTO "(?:RolePermission|EmployeeAssignmentPermission)"/i);
 const schema=read('prisma/schema.prisma');assert.match(schema,/model CustomerCrmAssignment/);assert.match(schema,/model CustomerCrmShare/);assert.match(schema,/revisionPending/);
 const service=read('modules/correspondence/workflow-template-service.ts');assert.doesNotMatch(service,/tx\.correspondenceLetter|tx\.correspondenceReferral|correspondenceWorkflowVersion\.(?:update|delete|upsert)/);
 const ui=read('app/(erp)/correspondence/workflows/page.tsx');assert.match(ui,/expectedRevision:selected.revision/);assert.match(ui,/directory.canPublish/);assert.match(ui,/historical.definition/);assert.match(read('app/(erp)/correspondence/page.tsx'),/<WorkflowTemplateLink/);
 for(const file of ['app/(erp)/correspondence/workflows/page.tsx','components/correspondence/workflow-template-link.tsx']){const result=ts.transpileModule(read(file),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);}
});
test('sender-unit condition is optional, strict, never accepted on first stage or before relative manager',()=>{
 const conditional={...definition,stages:[definition.stages[0],{...definition.stages[1],condition:{kind:'SENDER_UNIT',unitId:'alpha'}}]};
 assert.deepEqual(p.parseWorkflowDefinition(conditional),conditional);assert.deepEqual(p.conditionUnitIds(conditional),['alpha']);
 for(const condition of [null,{}, {kind:'OTHER',unitId:'alpha'},{kind:'SENDER_UNIT',unitId:'../alpha'},{kind:'SENDER_UNIT',unitId:'alpha',included:true}])assert.throws(()=>p.parseWorkflowDefinition({...definition,stages:[definition.stages[0],{...definition.stages[1],condition}]}));
 assert.throws(()=>p.parseWorkflowDefinition({...conditional,stages:[conditional.stages[1]]}));
 const single={...stage([fixed('a')]),condition:{kind:'SENDER_UNIT',unitId:'alpha'}};
 assert.throws(()=>p.parseWorkflowDefinition({...definition,stages:[definition.stages[0],single,stage([{kind:'PREVIOUS_MANAGER'}])]}));
 assert.deepEqual(p.parseWorkflowDefinition(definition),definition);
});
test('unit directory is authorized and invalid or deactivated conditional unit cannot save or publish',async()=>{
 const h=fixture();const conditional={...create,definition:{...definition,stages:[definition.stages[0],{...definition.stages[1],condition:{kind:'SENDER_UNIT',unitId:'beta'}}]}};
 assert.deepEqual((await h.get()).body.data.units.map(u=>u.id),['alpha','beta']);
 assert.equal((await h.post(conditional)).status,201);const before=h.state();h.flags.inactiveUnit=true;assert.equal((await h.post(publish())).status,409);assert.deepEqual(h.state(),before);h.flags.inactiveUnit=false;assert.equal((await h.post(publish())).status,200);assert.deepEqual(h.state().versions[0].definition,conditional.definition);
 const q=fixture();assert.equal((await q.post({...conditional,definition:{...conditional.definition,stages:[definition.stages[0],{...definition.stages[1],condition:{kind:'SENDER_UNIT',unitId:'unknown'}}]}})).status,409);assert.equal(q.state().templates.length,0);
});

test('review-dependent group is strict, follows a singleton REVIEW and cannot mix with sender-unit conditions',()=>{const d={...definition,stages:[{...definition.stages[0],action:'REVIEW'},{...definition.stages[1],reviewGate:true}]};assert.deepEqual(p.parseWorkflowDefinition(d),d);for(const stages of [[d.stages[1]],definition.stages.map((s,i)=>i===1?{...s,reviewGate:true}:s),[d.stages[0],{...d.stages[1],recipients:[fixed('a')]}],[d.stages[0],{...d.stages[1],reviewGate:false}],[d.stages[0],{...d.stages[1],condition:{kind:'SENDER_UNIT',unitId:'alpha'}}],[d.stages[0],d.stages[1],{...d.stages[0],recipients:[fixed('c')]},{...d.stages[1],recipients:[fixed('d'),fixed('e')]}]])assert.throws(()=>p.parseWorkflowDefinition({...d,stages}));});
