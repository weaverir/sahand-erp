const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const d = s => new Date(s);
const root = path.resolve(__dirname,'..');
const routePath = 'app/api/attendance/me/corrections/route.ts';
const boundary = d('2026-11-21T20:30:00Z');
function fixture(){
  const state = { periods:[
    {id:'p1',status:'OPEN',revision:3,calculatedAt:d('2026-11-21T18:00:00Z'),startsAt:d('2026-10-22T20:30:00Z'),endsAt:boundary},
    {id:'p2',status:'PENDING_REVIEW',revision:7,calculatedAt:d('2026-11-22T12:00:00Z'),startsAt:boundary,endsAt:d('2026-12-21T20:30:00Z')},
    {id:'p3',status:'CLOSED',revision:9,calculatedAt:null,startsAt:d('2026-12-21T20:30:00Z'),endsAt:d('2027-01-20T20:30:00Z')}
  ], adjustment:{id:'req',attendanceRecordId:'rec',attendanceEventId:'out',proposedEventType:null,proposedOccurredAt:d('2026-11-22T02:30:00Z'),reason:'correction',status:'PENDING',requestedByUserId:'emp',reviewedByUserId:null,reviewedAt:null,reviewerComment:null}, record:{id:'rec',workDate:d('2026-11-21T00:00:00Z'),employeeAssignment:{userId:'emp'},events:[{id:'in',eventType:'CHECK_IN',occurredAt:d('2026-11-21T18:30:00Z')},{id:'out',eventType:'CHECK_OUT',occurredAt:d('2026-11-21T19:30:00Z')}],adjustments:[],requiredMinutes:480,scheduledStartAt:d('2026-11-21T18:30:00Z'),scheduledEndAt:d('2026-11-22T02:30:00Z'),firstCheckInAt:d('2026-11-21T18:30:00Z'),lastCheckOutAt:d('2026-11-21T19:30:00Z'),approvedAt:d('2026-11-21T20:00:00Z'),approvedByUserId:'hr',status:'APPROVED',workAllocation:{old:true}} };
  const calls=[]; const controls={actor:'emp',active:true,origin:true,authenticated:true,ownerChanges:false,fail:null};let reads=0;
  state.record.adjustments=[];delete state.adjustment;
  class AuthError extends Error {constructor(){super('unauthenticated');this.statusCode=401;}}
  class RequestOriginError extends Error {constructor(){super('foreign origin');this.statusCode=403;}}
  class KnownError extends Error {constructor(code){super(code);this.code=code;}}
  const db={attendanceAdjustment:{create:async({data})=>{calls.push('create');state.record.adjustments.push({...data,id:'new',createdAt:d('2026-11-23T10:00:00Z')});return {id:'new',status:data.status,createdAt:d('2026-11-23T10:00:00Z')};}},
    attendanceRecord:{findFirst:async({where,select})=>{calls.push('read owner');assert.equal(where.employeeAssignment.userId,controls.actor);reads++;if(where.id!==state.record.id||state.record.employeeAssignment.userId!==controls.actor||(reads===2&&controls.ownerChanges))return null;return select.workDate?state.record:{id:state.record.id};}},
    attendanceMonthlyPeriod:{updateMany:async({where,data})=>{calls.push('invalidate');if(controls.fail==='invalidate')throw Error('injected invalidation');let count=0;for(const p of state.periods){if(p.startsAt<where.startsAt.lt&&p.endsAt>where.endsAt.gt&&where.status.in.includes(p.status)){p.revision+=data.revision.increment;p.calculatedAt=data.calculatedAt;p.status=data.status??p.status;count++;}}return {count};}},
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');calls.push(sql);if(controls.fail==='race')throw new KnownError('P2034');if(sql.includes('FROM "User"')&&!controls.active)return [];if(sql.includes('FROM "AttendanceMonthlyPeriod"'))return state.periods.filter(p=>p.startsAt<values[0]&&p.endsAt>values[1]);return [{id:values[0]}];},
    $transaction:async(fn,options)=>{calls.push(options.isolationLevel);const old=structuredClone(state);try{return await fn(db);}catch(e){Object.assign(state,old);throw e;}}
  };
  const cache=new Map();function load(file){if(cache.has(file))return cache.get(file);const result=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.deepEqual(result.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error),[]);const mod={exports:{}};cache.set(file,mod.exports);new Function('require','module','exports',result.outputText)(name=>{
    if(name==='server-only')return {};
    if(name==='next/server')return {NextResponse:{json:(body,opts)=>Response.json(body,opts)}};
    if(name==='@/generated/prisma/client')return {Prisma:{DbNull:null,TransactionIsolationLevel:{Serializable:'Serializable'},PrismaClientKnownRequestError:KnownError}};
    if(name==='@/libs/prisma')return {prisma:db};
    if(name==='@/modules/auth/auth.middleware')return {RequestOriginError,assertSameOriginRequest:()=>{if(!controls.origin)throw new RequestOriginError();},authenticateRequest:async()=>{if(!controls.authenticated)throw new AuthError();return {id:controls.actor};}};
    if(name==='@/modules/auth/auth.service')return {AuthError};
    if(name==='@/modules/attendance/attendance-hr-edit-window')return {evaluateHrAttendanceEditWindow:()=>({allowed:controls.window})};
    if(name.startsWith('@/'))return load(name.slice(2)+'.ts');
    if(name.startsWith('.'))return load(path.posix.normalize(path.posix.join(path.posix.dirname(file),name))+'.ts');
    return require(name);
  },mod,mod.exports);cache.set(file,mod.exports);return mod.exports;}
  const route=load(routePath);const post=(overrides={})=>{reads=0;return route.POST({headers:new Headers(),json:async()=>({recordId:'rec',attendanceEventId:'out',proposedOccurredAt:'2026-11-22T02:30:00Z',reason:'please correct my exit',...overrides})});};return {state,calls,controls,post};
}
test('actual submission locks employee then owned record then periods; creates pending only and invalidates current evidence once',async()=>{
  const f=fixture(),record=structuredClone(f.state.record);assert.equal((await f.post()).status,201);assert.equal(f.state.record.adjustments.length,1);assert.equal(f.state.record.adjustments[0].status,'PENDING');assert.equal(f.state.record.adjustments[0].requestedByUserId,'emp');assert.deepEqual({...f.state.record,adjustments:[]},record);assert.deepEqual(f.state.periods.map(p=>[p.status,p.revision]),[['OPEN',4],['REOPENED',8],['CLOSED',9]]);assert.equal(f.calls[0],'Serializable');assert.match(f.calls[1],/FROM "User"/);assert.match(f.calls[3],/FROM "AttendanceRecord"/);assert.match(f.calls[5],/ORDER BY "startsAt", "id"\s+FOR UPDATE/);assert.ok(f.calls.indexOf('create')>5);
});
test('proposed-only month is locked but not invalidated before approval',async()=>{
  const f=fixture();f.state.record.scheduledEndAt=boundary;assert.equal((await f.post()).status,201);assert.deepEqual(f.state.periods.map(p=>p.revision),[4,7,9]);
});
test('closed old, proposed, or conservative adjacent scope denies with no writes',async()=>{
  for(const variant of ['old','proposed','adjacent']){const f=fixture();let data={};if(variant==='old')f.state.record.adjustments.push({status:'APPROVED',attendanceEventId:'in',proposedOccurredAt:d('2026-12-22T00:00:00Z')});if(variant==='proposed')data={proposedOccurredAt:'2026-12-22T00:00:00Z'};if(variant==='adjacent')f.state.periods[1].status='CLOSED';const old=structuredClone(f.state);assert.equal((await f.post(data)).status,409);assert.deepEqual(f.state,old);assert.ok(!f.calls.includes('create'));}
});
test('ownership rechecked under lock; foreign, inactive, unauthenticated and cross-origin requests denied',async()=>{
  for(const [variant,expected] of [['foreign',404],['changed',404],['inactive',403],['unauthenticated',401],['origin',403]]){const f=fixture();if(variant==='foreign')f.controls.actor='other';if(variant==='changed')f.controls.ownerChanges=true;if(variant==='inactive')f.controls.active=false;if(variant==='unauthenticated')f.controls.authenticated=false;if(variant==='origin')f.controls.origin=false;const old=structuredClone(f.state);assert.equal((await f.post()).status,expected);assert.deepEqual(f.state,old);assert.ok(!f.calls.includes('create'));}
});
test('duplicate and foreign event validation happen on locked evidence; no approval cleared',async()=>{
  const f=fixture();assert.equal((await f.post({attendanceEventId:'foreign'})).status,400);assert.equal((await f.post()).status,201);const old=structuredClone(f.state);assert.equal((await f.post()).status,409);assert.deepEqual(f.state,old);
});
test('invalidation failure rolls back creation; serialization conflict returns 409 without retry',async()=>{
  for(const variant of ['invalidate','race']){const f=fixture();f.controls.fail=variant;const old=structuredClone(f.state);assert.equal((await f.post()).status,variant==='race'?409:500);assert.deepEqual(f.state,old);assert.equal(f.calls.filter(c=>c==='Serializable').length,1);}
});
