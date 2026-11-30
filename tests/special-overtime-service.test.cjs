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
const scope = {periodId:'p',employeeUserId:'u',workDate:yesterday,recordId:'r',civilDate:yesterday};
const interval={startAt:new Date(+start+3600000).toISOString(),endAt:new Date(+start+7200000).toISOString()};
const key='a'.repeat(64);
const payload={...scope,revision:7,evidenceKey:key,selection:[interval],previousDecisionId:null,reason:'confirmed work'};
function fixture(){
  const state={originPeriod:null,period:{id:'p',status:'PENDING_REVIEW',revision:7,startsAt:start,endsAt:end},decision:null,audits:[]};
  const controls={actor:'hr',allow:true,hr:true,admin:false,registered:true,origin:true,outer:true,fail:null,employee:true,evidenceKey:key,status:'PENDING',hireDate:date,terminationDate:null};
  const calls=[];
  class KnownError extends Error { constructor(code){super(code);this.code=code;} }
  const db={
    permission:{findUnique:async()=>controls.registered?{id:'permission'}:null},
    user:{findFirst:async()=>controls.hr?{roles:[{id:'role'}],employeeAssignments:[]}:null},
    employeeProfile:{findUnique:async()=>controls.employee?{hireDate:controls.hireDate,terminationDate:controls.terminationDate}:null},
    attendanceMonthlyPeriod:{findUnique:async()=>state.period,findMany:async()=>state.originPeriod?[state.originPeriod]:[],updateMany:async({where,data})=>{
      calls.push('invalidate'); if(controls.fail==='invalidate')return {count:0};
      if(state.originPeriod&&where.id===state.originPeriod.id){if(controls.fail==='originInvalidate')return {count:0};assert.equal(where.revision,state.originPeriod.revision);assert.equal(where.status,state.originPeriod.status);state.originPeriod={...state.originPeriod,revision:state.originPeriod.revision+1,status:data.status??state.originPeriod.status};return {count:1};}
      assert.equal(where.revision,state.period.revision);assert.equal(where.status,state.period.status);
      state.period={...state.period,revision:state.period.revision+1,status:data.status??state.period.status,calculatedAt:data.calculatedAt};return {count:1};
    }},
    specialOvertimeDecision:{create:async({data})=>{
      calls.push('create');if(controls.fail==='unique')throw new KnownError('P2002');
      state.decision={id:state.decision?'d2':'d',...data};return state.decision;
    }},
    auditLog:{create:async({data})=>{calls.push('audit');if(controls.fail==='audit')throw Error('injected audit failure');state.audits.push(data);}},
    $queryRaw:async(strings,...values)=>{calls.push(strings.join('?'));return strings.join('?').includes('ORDER BY "startsAt",id FOR UPDATE')&&state.originPeriod?[{id:values[0]},{id:state.originPeriod.id}]:[{id:values[0]}];},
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
        const effectiveScope={...scope,...(controls.carryDate?{workDate:controls.carryDate}:{})};
        const e={schemaVersion:1,scope:{...effectiveScope,periodId:p,employeeUserId:u,employeeAssignmentId:'as'},civilDate:yesterday,dayKind:controls.carryDate?'REGULAR':'FRIDAY',evidenceKey:controls.evidenceKey,candidateMilliseconds:controls.status==='ZERO_CAPACITY'?0:3600000,maxWholeMinutes:controls.status==='ZERO_CAPACITY'?0:60,eligiblePaidIntervals:controls.status==='ZERO_CAPACITY'?[]:[interval],eligibleNetIntervals:controls.status==='ZERO_CAPACITY'?[]:[interval],eligibleNightNetIntervals:controls.status==='ZERO_CAPACITY'?[]:[interval]};
        return {specialOvertimeDecisionPreview:{rows:[{...effectiveScope,state:state.decision?(state.decision.evidenceKey===controls.evidenceKey?'RECORDED':'STALE'):'UNDECIDED',decision:state.decision,evidence:['PENDING','ZERO_CAPACITY'].includes(controls.status)?e:null}]}};
      }};
      if(name.startsWith('@/'))return load(name.slice(2)+'.ts');
      if(name.startsWith('.'))return load(path.posix.normalize(path.posix.join(path.posix.dirname(file),name))+'.ts');
      throw Error(name);
    },mod,mod.exports);cache.set(file,mod.exports);return mod.exports;
  }
  const route=load('app/api/attendance/hr/monthly/special-overtime/route.ts');
  const post=body=>route.POST({text:async()=>JSON.stringify(body)});
  const get=(query=new URLSearchParams(scope).toString())=>route.GET({nextUrl:new URL('https://erp.test/?'+query)});
  return {state,controls,calls,post,get};
}
test('special API records exact intervals and audit and invalidates the period atomically',async()=>{const f=fixture();const r=await f.post(payload);assert.equal(r.status,200);assert.equal(f.state.decision.selectedMilliseconds,3600000);assert.equal(f.state.decision.selectedNightNetMilliseconds,3600000);assert.equal(f.state.period.revision,8);assert.equal(f.state.period.status,'REOPENED');assert.equal(f.state.audits.length,1);assert.equal((await f.post(payload)).status,409);});
test('special API refuses invalid actor, stale revision, altered key, fabricated interval and closed period',async()=>{for(const [change,p] of [[f=>f.controls.actor='u',payload],[f=>f.controls.hr=false,payload],[f=>f.controls.admin=true,payload],[f=>f.state.period.status='CLOSED',payload],[()=>{}, {...payload,revision:8}],[()=>{}, {...payload,evidenceKey:'b'.repeat(64)}],[()=>{}, {...payload,selection:[{...interval,endAt:new Date(+end).toISOString()}]}]]){const f=fixture();change(f);const r=await f.post(p);assert.ok([403,409].includes(r.status),await r.text());assert.equal(f.state.decision,null);assert.equal(f.state.audits.length,0);}});
test('special API preserves history on stale replacement, explicit prior identity and rollback',async()=>{const f=fixture();assert.equal((await f.post(payload)).status,200);f.controls.evidenceKey='b'.repeat(64);const next={...payload,revision:8,evidenceKey:f.controls.evidenceKey,previousDecisionId:'d',selection:[]};assert.equal((await f.post({...next,previousDecisionId:null})).status,409);f.controls.fail='audit';assert.equal((await f.post(next)).status,500);assert.equal(f.state.decision.evidenceKey,key);f.controls.fail=null;assert.equal((await f.post(next)).status,200);assert.equal(f.state.decision.selectedMilliseconds,0);assert.equal(f.state.period.revision,9);});
test('special GET verifies scope and read only permission; SQL remains additive and blocks close',async()=>{const f=fixture();assert.equal((await f.get()).status,200);assert.equal(f.state.decision,null);f.controls.outer=false;assert.equal((await f.get()).status,403);const sql=read('prisma/migrations/20261130050100_special_overtime_decisions/migration.sql');assert.match(sql,/SPECIAL_OVERTIME_IMMUTABLE/);assert.match(sql,/SPECIAL_OVERTIME_NOT_INTEGRATED/);assert.doesNotMatch(sql,/DROP TRIGGER|DELETE FROM|UPDATE "AttendanceMonthlyPeriod"/);});

test('special zero capacity rejects a root and invented interval, then records a zero successor',async()=>{
 const f=fixture();f.controls.status='ZERO_CAPACITY';assert.equal((await (await f.get()).json()).canDecide,false);assert.equal((await f.post({...payload,selection:[]})).status,409);
 f.controls.status='PENDING';assert.equal((await f.post(payload)).status,200);f.controls.status='ZERO_CAPACITY';f.controls.evidenceKey='c'.repeat(64);const next={...payload,revision:8,evidenceKey:f.controls.evidenceKey,previousDecisionId:'d',selection:[]};
 assert.equal((await (await f.get()).json()).canDecide,true);assert.equal((await f.post({...next,selection:[interval]})).status,409);assert.equal((await f.post({...next,previousDecisionId:null})).status,409);
 assert.equal((await f.post(next)).status,200);assert.equal(f.state.decision.candidateMilliseconds,0);assert.equal(f.state.decision.selectedMilliseconds,0);assert.equal(f.state.decision.selectedNightNetMilliseconds,0);assert.equal(f.state.audits[1].details.previousDecisionId,'d');assert.equal((await (await f.get()).json()).canDecide,false);
});

test('cross-period API locks both periods and invalidates both, refuses closed or missing origin and rolls back on source failure',async()=>{
 const prior=new Date(+date-86400000).toISOString().slice(0,10),input={...payload,workDate:prior};
 function carry(){const f=fixture();f.controls.carryDate=prior;f.controls.hireDate=new Date(+date-86400000);f.state.originPeriod={id:'old',status:'OPEN',revision:3};return f;}
 const f=carry();assert.equal((await f.post(input)).status,200);assert.equal(f.state.decision.dayKind,'REGULAR');assert.equal(f.state.originPeriod.revision,4);assert.equal(f.state.period.revision,8);assert.equal(f.state.audits[0].details.originPeriodId,'old');assert.ok(f.calls.some(c=>c.includes('ORDER BY "startsAt",id FOR UPDATE')));
 for(const change of [x=>x.state.originPeriod.status='CLOSED',x=>x.state.originPeriod=null,x=>x.controls.fail='originInvalidate']){const x=carry();change(x);const response=await x.post(input);assert.ok([404,409].includes(response.status),await response.text());assert.equal(x.state.decision,null);assert.equal(x.state.period.revision,7);assert.equal(x.state.audits.length,0);}
});
