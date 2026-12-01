const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const d = s => new Date(s);
const root = path.resolve(__dirname,'..');
const routePath = 'app/api/attendance/hr/corrections/[id]/review/route.ts';
const boundary = d('2026-11-21T20:30:00Z');
function fixture(){
  const state = { periods:[
    {id:'p1',status:'OPEN',revision:3,calculatedAt:d('2026-11-21T18:00:00Z'),startsAt:d('2026-10-22T20:30:00Z'),endsAt:boundary},
    {id:'p2',status:'PENDING_REVIEW',revision:7,calculatedAt:d('2026-11-22T12:00:00Z'),startsAt:boundary,endsAt:d('2026-12-21T20:30:00Z')},
    {id:'p3',status:'CLOSED',revision:9,calculatedAt:null,startsAt:d('2026-12-21T20:30:00Z'),endsAt:d('2027-01-20T20:30:00Z')}
  ], adjustment:{id:'req',attendanceRecordId:'rec',attendanceEventId:'out',proposedEventType:null,proposedOccurredAt:d('2026-11-22T02:30:00Z'),reason:'correction',status:'PENDING',requestedByUserId:'emp',reviewedByUserId:null,reviewedAt:null,reviewerComment:null}, record:{id:'rec',workDate:d('2026-11-21T00:00:00Z'),employeeAssignment:{userId:'emp'},events:[{id:'in',eventType:'CHECK_IN',occurredAt:d('2026-11-21T18:30:00Z')},{id:'out',eventType:'CHECK_OUT',occurredAt:d('2026-11-21T19:30:00Z')}],adjustments:[],requiredMinutes:480,scheduledStartAt:d('2026-11-21T18:30:00Z'),scheduledEndAt:d('2026-11-22T02:30:00Z'),firstCheckInAt:d('2026-11-21T18:30:00Z'),lastCheckOutAt:d('2026-11-21T19:30:00Z'),approvedAt:d('2026-11-21T20:00:00Z'),approvedByUserId:'hr',status:'APPROVED',workAllocation:{old:true}} };
  const calls=[]; const controls={hr:true,actor:'hr',refund:false,fail:null,window:true};
  class KnownError extends Error {constructor(code){super(code);this.code=code;}}
  const db={user:{findUnique:async()=>({isActive:true,isSystem:false,roles:controls.hr?[{role:{key:'hr_manager'}}]:[],employeeAssignments:[]})},
    attendanceAdjustment:{findUnique:async({select})=>select?{attendanceRecordId:state.adjustment.attendanceRecordId,attendanceRecord:{employeeAssignment:{userId:'emp'}}}:state.adjustment,update:async({data})=>{calls.push('adjustment write');Object.assign(state.adjustment,data);return state.adjustment;}},
    attendanceRecord:{findUnique:async()=>state.record,update:async({data})=>{calls.push('record write');Object.assign(state.record,data);return state.record;}},
    leaveRequest:{findFirst:async()=>controls.refund?{id:'leave'}:null},
    attendanceMonthlyPeriod:{updateMany:async({where,data})=>{calls.push('invalidate');if(controls.fail==='invalidate')throw Error('injected invalidation');let count=0;for(const p of state.periods){if(p.startsAt<where.startsAt.lt&&p.endsAt>where.endsAt.gt&&where.status.in.includes(p.status)){p.revision+=data.revision.increment;p.calculatedAt=data.calculatedAt;p.status=data.status??p.status;count++;}}return {count};}},
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');calls.push(sql);if(controls.fail==='race')throw new KnownError('P2034');if(sql.includes('FROM "AttendanceMonthlyPeriod"'))return state.periods.filter(p=>p.startsAt<values[0]&&p.endsAt>values[1]);return [{id:values[0]}];},
    $transaction:async(fn,options)=>{calls.push(options.isolationLevel);const old=structuredClone(state);try{return await fn(db);}catch(e){Object.assign(state,old);throw e;}}
  };
  const cache=new Map();function load(file){if(cache.has(file))return cache.get(file);const result=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.deepEqual(result.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error),[]);const mod={exports:{}};cache.set(file,mod.exports);new Function('require','module','exports',result.outputText)(name=>{
    if(name==='server-only')return {};
    if(name==='next/server')return {NextResponse:{json:(body,opts)=>Response.json(body,opts)}};
    if(name==='@/generated/prisma/client')return {Prisma:{DbNull:null,TransactionIsolationLevel:{Serializable:'Serializable'},PrismaClientKnownRequestError:KnownError}};
    if(name==='@/libs/prisma')return {prisma:db};
    if(name==='@/modules/auth/auth.middleware')return {assertSameOriginRequest:()=>{},authorizeGlobalRequest:async(req,permission)=>{assert.equal(permission,'attendance.attendance.update');return {user:{id:controls.actor},permission:{allowed:true,scopes:["ALL"],isSystemAdmin:false}};}};
    if(name==='@/modules/attendance/attendance-hr-edit-window')return {evaluateHrAttendanceEditWindow:()=>({allowed:controls.window})};
    if(name.startsWith('@/'))return load(name.slice(2)+'.ts');
    if(name.startsWith('.'))return load(path.posix.normalize(path.posix.join(path.posix.dirname(file),name))+'.ts');
    return require(name);
  },mod,mod.exports);cache.set(file,mod.exports);return mod.exports;}
  const route=load(routePath);const post=(decision='APPROVED')=>route.POST({headers:new Headers(),json:async()=>({decision,comment:'confirmed correction'})},{params:Promise.resolve({id:'req'})});return {state,calls,controls,post};
}
test('actual review locks employee then record, request and all periods; clears approval and invalidates both affected months once',async()=>{
  const f=fixture(),raw=structuredClone(f.state.record.events);assert.equal((await f.post()).status,200);assert.equal(f.state.adjustment.status,'APPROVED');assert.equal(f.state.record.status,'PENDING_REVIEW');assert.equal(f.state.record.approvedAt,null);assert.equal(f.state.record.workAllocation,null);assert.equal(f.state.record.workedMinutes,480);assert.deepEqual(f.state.record.events,raw);
  assert.deepEqual(f.state.periods.map(p=>[p.status,p.revision]),[['OPEN',4],['REOPENED',8],['CLOSED',9]]);assert.equal(f.state.periods[0].calculatedAt,null);assert.equal(f.state.periods[1].calculatedAt,null);assert.equal(f.calls[0],'Serializable');assert.match(f.calls[1],/FROM "User"/);assert.match(f.calls[2],/FROM "AttendanceRecord"/);assert.match(f.calls[3],/FROM "AttendanceAdjustment"/);assert.match(f.calls[4],/ORDER BY "startsAt", "id"\s+FOR UPDATE/);assert.ok(f.calls.indexOf('adjustment write')>4);
});
test('closed adjacent or more distant old or proposed period refuses before any mutation',async()=>{
  for(const variant of ['adjacent','old','proposed']){const f=fixture();if(variant==='adjacent')f.state.periods[1].status='CLOSED';if(variant==='old')f.state.record.adjustments=[{...f.state.adjustment,id:'prior',status:'APPROVED',proposedOccurredAt:d('2026-12-22T02:30:00Z')}];if(variant==='proposed')f.state.adjustment.proposedOccurredAt=d('2026-12-22T02:30:00Z');const old=structuredClone(f.state);assert.equal((await f.post()).status,409);assert.deepEqual(f.state,old);assert.ok(!f.calls.includes('adjustment write'));}
});
test('rejection does not apply a proposed distant timestamp, invalidates current evidence only',async()=>{
  const f=fixture();f.state.record.scheduledEndAt=d('2026-11-21T20:30:00Z');f.state.adjustment.proposedOccurredAt=d('2026-12-22T02:30:00Z');const record=structuredClone(f.state.record);assert.equal((await f.post('REJECTED')).status,200);assert.equal(f.state.adjustment.status,'REJECTED');assert.deepEqual(f.state.record,record);assert.deepEqual(f.state.periods.map(p=>p.revision),[4,7,9]);
});
test('refund proof, repeated review, expired window, non-HR and serialization conflict preserve state',async()=>{
  for(const variant of ['refund','repeat','window','hr','race']){const f=fixture();if(variant==='refund')f.controls.refund=true;if(variant==='repeat')f.state.adjustment.status='APPROVED';if(variant==='window')f.controls.window=false;if(variant==='hr')f.controls.hr=false;if(variant==='race')f.controls.fail='race';const old=structuredClone(f.state);assert.equal((await f.post()).status,variant==='hr'?403:409);assert.deepEqual(f.state,old);}
});
test('failed invalidation rolls back both adjustment and record for approval and rejection',async()=>{
  for(const decision of ['APPROVED','REJECTED']){const f=fixture();f.controls.fail='invalidate';const old=structuredClone(f.state);assert.equal((await f.post(decision)).status,500);assert.deepEqual(f.state,old);}
});
