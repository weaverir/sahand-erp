const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const yesterday = new Date(Date.now()+210*60000-86400000).toISOString().slice(0,10);
const date = new Date(`${yesterday}T00:00:00Z`);
const start = new Date(date.getTime()-210*60000);
const end = new Date(start.getTime()+86400000);
const scope = {periodId:'p',employeeUserId:'u',workDate:yesterday};
const key='a'.repeat(64);
const payload={...scope,revision:7,evidenceKey:key,action:'APPROVE',approvedMinutes:30,reason:'confirmed work'};
function fixture(){
  const state={period:{id:'p',status:'PENDING_REVIEW',revision:7,startsAt:start,endsAt:end},decision:null,history:[],audits:[]};
  const controls={actor:'hr',allow:true,hr:true,admin:false,registered:true,origin:true,outer:true,fail:null,employee:true,evidenceKey:key,status:'PENDING',hireDate:date,terminationDate:null};
  const calls=[];
  class KnownError extends Error { constructor(code){super(code);this.code=code;} }
  const db={
    permission:{findUnique:async()=>controls.registered?{id:'permission'}:null},
    user:{findFirst:async()=>controls.hr?{roles:[{id:'role'}],employeeAssignments:[]}:null},
    employeeProfile:{findUnique:async()=>controls.employee?{hireDate:controls.hireDate,terminationDate:controls.terminationDate}:null},
    attendanceMonthlyPeriod:{findUnique:async()=>state.period,updateMany:async({where,data})=>{
      calls.push('invalidate'); if(controls.fail==='invalidate')return {count:0};
      assert.equal(where.revision,state.period.revision);assert.equal(where.status,state.period.status);
      state.period={...state.period,revision:state.period.revision+1,status:data.status??state.period.status,calculatedAt:data.calculatedAt};return {count:1};
    }},
    scheduledOvertimeDecision:{findFirst:async()=>state.decision,create:async({data})=>{
      calls.push('create');if(controls.fail==='unique')throw new KnownError('P2002');
      if(state.decision&&data.previousDecisionId!==state.decision.id)throw Error('duplicate');state.decision={id:state.history.length?'d'+state.history.length:'d',...data};state.history.push(state.decision);return state.decision;
    }},
    auditLog:{create:async({data})=>{calls.push('audit');if(controls.fail==='audit')throw Error('injected audit failure');state.audits.push(data);}},
    $queryRaw:async(strings,...values)=>{calls.push(strings.join('?'));return [{id:values[0]}];},
    $transaction:async(fn,options)=>{calls.push(options.isolationLevel);const old=structuredClone(state);try{return await fn(db);}catch(e){Object.assign(state,old);throw e;}},
  };
  const cache=new Map();
  function load(file){
    if(cache.has(file))return cache.get(file);
    const result=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
    assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
    const mod={exports:{}};cache.set(file,mod.exports);
    new Function('require','module','exports',result.outputText)(name=>{
      if(name==='server-only')return {};
      if(name==='node:crypto')return require(name);
      if(name==='@/libs/prisma')return {prisma:db};
      if(name==='@/generated/prisma/client')return {Prisma:{PrismaClientKnownRequestError:KnownError}};
      if(name==='next/server')return {NextResponse:{json:(data,opts)=>Response.json(data,opts)}};
      if(name==='@/modules/auth/auth.middleware')return {assertSameOriginRequest:()=>{if(!controls.origin)throw Error('origin');},authorizeGlobalRequest:async(req,permission)=>{assert.equal(permission,'attendance.attendance.update');if(!controls.outer)throw Error('denied');return {user:{id:controls.actor},assignmentId:null};}};
      if(name==='@/modules/permissions/access-control')return {checkPermission:async(input,tx)=>{assert.equal(tx,db);assert.equal(input.permission,'attendance.attendance.update');return {allowed:controls.allow,isSystemAdmin:controls.admin,scopes:controls.allow?['ALL']:['OWN']};}};
      if(name==='./monthly-work-db')return {previewMonthlyWorkFromDatabase:async(p,u,tx,now)=>{
        assert.equal(tx,db);assert.ok(now instanceof Date);calls.push('fresh evidence');
        if(controls.omitPreview)return {periodId:p,employeeUserId:u};
        return {scheduledOvertimePreview:{rows:[{workDate:yesterday,status:controls.status,evidence:['PENDING','ZERO_CAPACITY'].includes(controls.status)?{schemaVersion:1,scope:{...scope,periodId:p,employeeUserId:u},evidenceKey:controls.evidenceKey,candidateMilliseconds:controls.status==='ZERO_CAPACITY'?0:3600000,compensatedMilliseconds:1800000,excludedMilliseconds:0,maxApprovalMinutes:controls.status==='ZERO_CAPACITY'?0:60}:null}]}};
      }};
      if(name.startsWith('@/'))return load(name.slice(2)+'.ts');
      if(name.startsWith('.'))return load(path.posix.normalize(path.posix.join(path.posix.dirname(file),name))+'.ts');
      throw Error(name);
    },mod,mod.exports);cache.set(file,mod.exports);return mod.exports;
  }
  const route=load('app/api/attendance/hr/monthly/scheduled-overtime/route.ts');
  const post=body=>route.POST({text:async()=>JSON.stringify(body)});
  const get=(query=new URLSearchParams(scope).toString())=>route.GET({nextUrl:new URL('https://erp.test/?'+query)});
  return {state,controls,calls,post,get};
}
test('actual POST stores partial decision, audit, reopens period and locks employee before period',async()=>{
  const f=fixture();const r=await f.post(payload);assert.equal(r.status,200);const b=await r.json();assert.equal(b.payrollIntegrated,false);assert.equal(b.revision,8);
  assert.equal(f.state.decision.status,'PARTIALLY_APPROVED');assert.equal(f.state.decision.compensatedMilliseconds,1800000);assert.equal(f.state.decision.rejectedMilliseconds,1800000);assert.equal(f.state.decision.reviewerUserId,'hr');assert.equal(f.state.period.status,'REOPENED');assert.equal(f.state.period.calculatedAt,null);assert.equal(f.state.audits.length,1);
  assert.equal(f.calls[0],'Serializable');assert.match(f.calls[1],/FROM "User".*FOR UPDATE/);assert.match(f.calls[2],/FROM "AttendanceMonthlyPeriod".*FOR UPDATE/);assert.ok(f.calls.indexOf('fresh evidence')<f.calls.indexOf('create'));
});
test('actual GET is read-only and distinguishes recorded and stale historical decisions',async()=>{
  const f=fixture();let r=await f.get();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal((await r.json()).decisionState,'UNDECIDED');assert.equal(f.calls[0],'RepeatableRead');assert.equal(f.state.decision,null);
  await f.post(payload);assert.equal((await (await f.get()).json()).decisionState,'RECORDED');f.controls.evidenceKey='b'.repeat(64);assert.equal((await (await f.get()).json()).decisionState,'STALE');f.controls.status='REVIEW_REQUIRED';assert.equal((await (await f.get()).json()).decisionState,'STALE');assert.equal(f.state.audits.length,1);
});
test('full and reject decisions conserve capacity; rejected hours never equal compensation',async()=>{
  const a=fixture(),b=fixture();assert.equal((await a.post({...payload,approvedMinutes:60})).status,200);assert.equal(a.state.decision.status,'APPROVED');assert.equal(a.state.decision.rejectedMilliseconds,0);
  assert.equal((await b.post({...payload,action:'REJECT',approvedMinutes:0})).status,200);assert.equal(b.state.decision.status,'REJECTED');assert.equal(b.state.decision.rejectedMilliseconds,3600000);
});
test('same-origin, explicit ALL, active HR, no admin bypass and no self-review',async()=>{
  for(const controls of [{origin:false},{outer:false},{allow:false},{hr:false},{admin:true},{registered:false},{actor:'u'}]){const f=fixture();Object.assign(f.controls,controls);assert.equal((await f.post(payload)).status,403);assert.equal(f.state.decision,null);assert.equal(f.calls.includes('fresh evidence'),false);}
});
test('invalid extra fields, duplicate query, fractional or forged scope rejected before writes',async()=>{
  const f=fixture();for(const body of [{...payload,reviewerUserId:'other'},{...payload,approvedMinutes:1.5},{...payload,workDate:'2026-02-30'},{...payload,revision:0}])assert.equal((await f.post(body)).status,400);
  assert.equal((await f.get(new URLSearchParams(scope).toString()+'&periodId=p')).status,400);assert.deepEqual(f.calls,[]);
});
test('closed/calculating, revision mismatch, stale key, invalid capacity, unresolved or employment mismatch deny',async()=>{
  for(const status of ['CLOSED','CALCULATING']){const f=fixture();f.state.period.status=status;assert.equal((await f.post(payload)).status,409);assert.equal(f.state.decision,null);}
  for(const patch of [{revision:6},{evidenceKey:'b'.repeat(64)},{approvedMinutes:61},{action:'REJECT',approvedMinutes:2}]){const f=fixture();assert.equal((await f.post({...payload,...patch})).status,409);assert.equal(f.state.decision,null);}
  for(const controls of [{status:'REVIEW_REQUIRED'},{hireDate:end},{terminationDate:start}]){const f=fixture();Object.assign(f.controls,controls);assert.equal((await f.post(payload)).status,409);assert.equal(f.state.decision,null);}
});
test('repeat or later changed evidence cannot create second decision',async()=>{
  const f=fixture();await f.post(payload);assert.equal((await f.post({...payload,revision:8})).status,409);f.controls.evidenceKey='b'.repeat(64);assert.equal((await f.post({...payload,revision:8,evidenceKey:f.controls.evidenceKey})).status,409);assert.equal(f.state.audits.length,1);
});
test('unique race, invalidation and audit failure rollback all writes in fixture',async()=>{
  for(const fail of ['unique','invalidate','audit']){const f=fixture();f.controls.fail=fail;assert.equal((await f.post(payload)).status,fail==='audit'?500:409);assert.equal(f.state.decision,null);assert.equal(f.state.period.revision,7);assert.equal(f.state.period.status,'PENDING_REVIEW');assert.equal(f.state.audits.length,0);}
});
test('additive migration protects immutable decisions, scope, conservation and unintegrated close',()=>{
  const sql=read('prisma/migrations/20261129080000_scheduled_overtime_decisions/migration.sql');assert.match(sql,/CREATE UNIQUE INDEX "ScheduledOvertimeDecision_employee_date_key"/);assert.match(sql,/FOR UPDATE/);assert.match(sql,/SCHEDULED_OVERTIME_DECISION_IMMUTABLE/);assert.match(sql,/"approvedMinutes"::bigint \* 60000 \+ "rejectedMilliseconds" = "candidateMilliseconds"/);assert.match(sql,/SCHEDULED_OVERTIME_NOT_INTEGRATED/);assert.doesNotMatch(sql,/DROP|INSERT INTO "Permission"/);assert.match(read('app/api/attendance/hr/monthly/status/route.ts'),/if \(overtimeDecision\) return fail/);
});

test('missing optional monthly preview returns controlled conflict and never writes a decision',async()=>{
  const f=fixture();f.controls.omitPreview=true;
  assert.equal((await f.get()).status,409);
  assert.equal((await f.post(payload)).status,409);
  assert.equal(f.state.decision,null);assert.equal(f.state.period.revision,7);assert.equal(f.state.audits.length,0);
  assert.equal(f.calls.includes('create'),false);assert.equal(f.calls.includes('invalidate'),false);
});

test('GET exposes server-derived decision availability and scope, without writes',async()=>{
  const f=fixture();let b=await (await f.get()).json();assert.deepEqual(b.scope,scope);assert.equal(b.canDecide,true);
  f.state.period.status='CLOSED';b=await (await f.get()).json();assert.equal(b.canDecide,false);
  f.state.period.status='CALCULATING';b=await (await f.get()).json();assert.equal(b.canDecide,false);
  f.state.period.status='OPEN';f.controls.status='REVIEW_REQUIRED';b=await (await f.get()).json();assert.equal(b.canDecide,false);
  f.controls.status='PENDING';await f.post(payload);b=await (await f.get()).json();assert.equal(b.canDecide,false);assert.equal(b.decisionState,'RECORDED');
  f.controls.evidenceKey='b'.repeat(64);b=await (await f.get()).json();assert.equal(b.canDecide,true);assert.equal(b.decisionState,'STALE');
});

test('stale ordinary decision can be superseded only with explicit latest identity; history retained',async()=>{
 const f=fixture();assert.equal((await f.post(payload)).status,200);f.controls.evidenceKey='b'.repeat(64);
 const b=await (await f.get()).json();assert.equal(b.canDecide,true);assert.equal(b.decisionState,'STALE');
 const replacement={...payload,revision:8,evidenceKey:f.controls.evidenceKey,previousDecisionId:'d',approvedMinutes:20};
 assert.equal((await f.post({...replacement,previousDecisionId:'wrong'})).status,409);
 f.controls.fail='audit';assert.equal((await f.post(replacement)).status,500);assert.equal(f.state.history.length,1);f.controls.fail=null;
 assert.equal((await f.post(replacement)).status,200);assert.equal(f.state.history.length,2);assert.equal(f.state.history[0].approvedMinutes,30);assert.equal(f.state.decision.previousDecisionId,'d');assert.equal(f.state.decision.approvedMinutes,20);assert.equal(f.state.period.revision,9);assert.equal((await (await f.get()).json()).decisionState,'RECORDED');
 assert.equal((await f.post({...replacement,revision:9})).status,409);
});

test('zero capacity requires a stale predecessor and explicit rejection; rollback and new capacity remain safe',async()=>{
 const f=fixture();f.controls.status='ZERO_CAPACITY';const zero={...payload,action:'REJECT',approvedMinutes:0};
 assert.equal((await (await f.get()).json()).canDecide,false);assert.equal((await f.post(zero)).status,409);
 f.controls.status='PENDING';assert.equal((await f.post(payload)).status,200);
 f.controls.status='ZERO_CAPACITY';f.controls.evidenceKey='b'.repeat(64);const retire={...zero,revision:8,evidenceKey:f.controls.evidenceKey,previousDecisionId:'d'};
 const view=await (await f.get()).json();assert.equal(view.canDecide,true);assert.equal(view.decisionState,'STALE');
 for(const patch of [{previousDecisionId:'bad'},{action:'APPROVE',approvedMinutes:1},{revision:7},{approvedMinutes:1}])assert.equal((await f.post({...retire,...patch})).status,409);
 f.controls.fail='audit';assert.equal((await f.post(retire)).status,500);assert.equal(f.state.history.length,1);f.controls.fail=null;
 assert.equal((await f.post(retire)).status,200);assert.equal(f.state.history.length,2);assert.equal(f.state.history[0].approvedMinutes,30);assert.equal(f.state.decision.candidateMilliseconds,0);assert.equal(f.state.decision.approvedMinutes,0);assert.equal(f.state.decision.rejectedMilliseconds,0);assert.equal((await (await f.get()).json()).decisionState,'RECORDED');
 f.controls.status='PENDING';f.controls.evidenceKey='c'.repeat(64);assert.equal((await (await f.get()).json()).canDecide,true);
 assert.equal((await f.post({...payload,revision:9,evidenceKey:f.controls.evidenceKey,previousDecisionId:'d1'})).status,200);assert.equal(f.state.history.length,3);
});
