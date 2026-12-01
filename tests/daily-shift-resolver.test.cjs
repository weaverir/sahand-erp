const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function loadServices(db, overrides = {}, clock = Date) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const m = { exports: {} }; cache.set(file, m);
    const result = ts.transpileModule(read(file), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true,
    });
    assert.equal(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    new Function('require', 'module', 'exports', 'Date', result.outputText)(key => {
      if (Object.hasOwn(overrides, key)) return overrides[key];
      if (key === '@/libs/prisma') return { prisma: db };
      if (key.startsWith('@/')) return load(key.slice(2) + '.ts');
      if (key.startsWith('.')) return load(path.join(path.dirname(file), key + '.ts'));
      if (key === 'server-only') return {};
      if (key === 'node:crypto') return require(key);
      throw Error(key);
    }, m, m.exports, file.endsWith('/verify/route.ts') ? clock : Date);
    return m.exports;
  }
  return { ...load('modules/attendance/daily-shift-resolver.ts'), ...load('modules/attendance/leave-schedule-resolver.ts'), load };
}
const date = key => new Date(key + 'T00:00:00Z');
const local = (key, time = '00:00') => new Date(key + 'T' + time + ':00+03:30');
const sat = '2026-11-28', fri = '2026-11-27', sun = '2026-11-29';
const assignment = { id: 'primary', organizationUnitId: 'unit', isPrimary: true, assignmentType: 'PRIMARY', status: 'ACTIVE', startDate: date('2026-01-01'), endDate: null };
const day = (dayOfWeek, startMinute = 420, endMinute = 900) => ({ dayOfWeek, dayType: 'NORMAL', isWorkingDay: true, startMinute, endMinute, requiredMinutes: (endMinute - startMinute + 1440) % 1440 });
const shift = (targetType, days) => ({ id: targetType, targetType, employeeAssignmentId: targetType === 'EMPLOYEE' ? assignment.id : null, organizationUnitId: targetType === 'UNIT' ? assignment.organizationUnitId : null, validFrom: date('2026-01-01'), validTo: null, isActive: true, shift: { isActive: true, days } });
const company = shift('COMPANY', Array.from({length: 7}, (_, i) => day(i)));
const weekly = (segments = []) => ({ id: 'week', version: 1, weekStartDate: date(sat), segments });
const segment = (start, end, requiredMinutes) => ({ workDate: date(sat), startsAt: local(sat, start), endsAt: local(sat, end), requiredMinutes });
const holiday = { date: date(sat), isHoliday: true, isWorkingDayOverride: true };
const exceptional = { id: 'exception', employeeAssignmentId: assignment.id, workDate: date(fri), startsAt: local(fri, '08:00'), endsAt: local(fri, '14:00'), mandatory: true, status: 'APPROVED', version: 2, reviewedAt: local('2026-11-26'), reviewedByUserId: 'hr' };
function fixture({ assignments = [assignment], schedules = [], holidays = [], shifts = [company], exceptions = [] } = {}) {
  const calls = [];
  const model = (name, rows, filter = () => true) => ({ findMany: async q => { calls.push({name, q}); return rows.filter(r => filter(r, q)); } });
  const tx = {
    employeeAssignment: model('assignments', assignments),
    employeeShiftSchedule: model('schedules', schedules, (r,q) => q.where.weekStartDate.in.some(d => +d === +r.weekStartDate)),
    holidayCalendarDay: model('holidays', holidays, (r,q) => r.date >= q.where.date.gte && r.date <= q.where.date.lte),
    shiftAssignment: model('shifts', shifts),
    exceptionalShift: model('exceptions', exceptions, (r,q) => r.status === q.where.status && q.where.employeeAssignmentId.in.includes(r.employeeAssignmentId) && q.where.workDate.in.some(d => +d === +r.workDate)),
  };
  const services = loadServices({ $transaction: () => { throw Error('unexpected standalone transaction'); } });
  return { ...services, tx, calls, daily: (key = sat, time = '08:00', id = assignment.id) => services.resolveDailyAttendanceShift(tx, 'employee', id, date(key), local(key, time)), leave: (key = sat, end = sun) => services.resolveLeaveSchedule('employee', local(key), local(end), tx) };
}
test('daily and leave share exact employee, unit and company precedence and paid required minutes', async () => {
  const unit = shift('UNIT', [day(0, 480, 840)]), employee = shift('EMPLOYEE', [day(0, 360, 1080)]);
  for (const [shifts, source, minutes, start, end] of [
    [[company], 'COMPANY', 480, '07:00', '15:00'],
    [[company, unit], 'UNIT', 360, '08:00', '14:00'],
    [[employee, company, unit], 'EMPLOYEE', 720, '06:00', '18:00'],
  ]) {
    const f = fixture({shifts}); const r = await f.daily();
    assert.equal(r.scheduleSource, 'LEGACY_SHIFT');
    assert.deepEqual(r.snapshot, {shiftAssignmentId: source, exceptionalShiftId: null, requiredMinutes: minutes, scheduledStartAt: local(sat,start), scheduledEndAt: local(sat,end)});
    assert.equal((await f.leave()).minutes, minutes);
    assert.equal(f.calls[0].q.where.userId, 'employee');
    assert.equal(f.calls.find(c=>c.name==='schedules').q.where.status, 'APPROVED');
  }
});
test('ordinary approved weekly split shift uses actual duration rather than elapsed envelope; explicit rest suppresses fallback', async () => {
  const f = fixture({schedules: [weekly([segment('07:00','11:00',240),segment('13:00','15:00',120)])]});
  const r = await f.daily(); assert.equal(r.scheduleSource,'APPROVED_WEEKLY_SCHEDULE');
  assert.deepEqual(r.snapshot,{shiftAssignmentId:null,exceptionalShiftId:null,requiredMinutes:360,scheduledStartAt:local(sat,'07:00'),scheduledEndAt:local(sat,'15:00')});
  assert.equal((await f.leave()).minutes,360);
  const rest = await fixture({schedules:[weekly()]}).daily();
  assert.equal(rest.scheduleSource,'APPROVED_WEEKLY_SCHEDULE'); assert.equal(rest.snapshot.requiredMinutes,0);assert.equal(rest.snapshot.scheduledStartAt,null);
});
test('calendar and Friday override ordinary weekly and legacy holiday templates; no fictional minutes', async () => {
  const holidayTemplate = shift('COMPANY',[{...day(0),dayType:'HOLIDAY'},{...day(6),dayType:'HOLIDAY'}]);
  const f = fixture({schedules:[weekly([segment('07:00','15:00',480)])],holidays:[holiday],shifts:[holidayTemplate]});
  for (const key of [sat,fri]) {
    const r = await f.daily(key); assert.equal(r.scheduleSource,'NO_SHIFT');
    assert.deepEqual(r.snapshot,{shiftAssignmentId:null,exceptionalShiftId:null,requiredMinutes:0,scheduledStartAt:null,scheduledEndAt:null});
  }
  assert.equal((await f.leave()).minutes,0);
  assert.equal((await fixture({holidays:[{...holiday,isHoliday:false,isWorkingDayOverride:false}]}).daily()).snapshot.requiredMinutes,0);
});
test('approved mandatory holiday has exact minutes and ID, optional preserves ID with zero obligation, cancelled and pending cannot create duty', async () => {
  for (const [exception,status,minutes,id] of [[exceptional,'EXCEPTIONAL_SHIFT',360,'exception'],[{...exceptional,mandatory:false},'EXCEPTIONAL_SHIFT',0,'exception'],[{...exceptional,status:'PENDING'},'NO_SHIFT',0,null],[{...exceptional,status:'CANCELLED'},'NO_SHIFT',0,null]]) {
    const f = fixture({exceptions:[exception]}); const r=await f.daily(fri);
    assert.equal(r.scheduleSource,status); assert.equal(r.snapshot.exceptionalShiftId,id); assert.equal(r.snapshot.requiredMinutes,minutes);
    assert.equal(+r.snapshot.scheduledStartAt,minutes?+exceptional.startsAt:0); assert.equal(+r.snapshot.scheduledEndAt,minutes?+exceptional.endsAt:0);
    assert.equal((await f.leave(fri,sat)).minutes,minutes);
  }
});
test('missing recurring shift permits zero-obligation attendance but missing leave evidence stays an error', async () => {
  const f=fixture({shifts:[]}); const r=await f.daily(); assert.equal(r.scheduleSource,'NO_SHIFT');assert.equal(r.snapshot.requiredMinutes,0);
  assert.equal(r.snapshot.scheduledStartAt,null);await assert.rejects(f.leave(),/شیفت/);
});
test('duplicate calendar, weekly or same-rank recurring and invalid duration do not become approved zero-shift attendance', async () => {
  for (const opts of [{holidays:[holiday,holiday]},{schedules:[weekly(),{...weekly(),id:'duplicate'}]},{shifts:[company,{...company,id:'duplicate'}]},{shifts:[shift('COMPANY',[{...day(0),requiredMinutes:1}])]}, {assignments:[assignment,{...assignment,id:'duplicate'}]}]) {
    const f=fixture(opts); await assert.rejects(f.daily(),f.DailyShiftResolutionError);
  }
});
test('new record rechecks authenticated assignment and Tehran workDate inside the write transaction', async () => {
  for (const a of [{...assignment,status:'SUSPENDED'},{...assignment,startDate:local(sat,'09:00')},{...assignment,endDate:local(sat,'08:00')}]) {
    const f=fixture({assignments:[a]});await assert.rejects(f.daily(),f.DailyShiftResolutionError);
  }
  const f=fixture();await assert.rejects(f.daily(sat,'08:00','foreign'),f.DailyShiftResolutionError);
  await assert.rejects(f.resolveDailyAttendanceShift(f.tx,'employee',assignment.id,date(sat),local(sun)),f.DailyShiftResolutionError);
  assert.equal((await f.daily(sat,'00:00')).snapshot.requiredMinutes,480);
});
test('exception on another assignment cannot authorize current attendance, even for same employee', async () => {
  const other={...assignment,id:'secondary',isPrimary:false,assignmentType:'SECONDARY'};
  const f=fixture({assignments:[assignment,other],exceptions:[exceptional]});await assert.rejects(f.daily(fri,'08:00','secondary'),f.DailyShiftResolutionError);
});
test('overnight origin preserves real next-day end without truncating obligation', async () => {
  const f=fixture({shifts:[shift('COMPANY',[day(0,1200,240)])]}); const r=await f.daily(sat,'20:00');
  assert.equal(r.snapshot.requiredMinutes,480);assert.equal(+r.snapshot.scheduledStartAt,+local(sat,'20:00'));assert.equal(+r.snapshot.scheduledEndAt,+local(sun,'04:00'));
});
test('actual verify route resolves check-in origin before selecting record and never rewrites existing schedule', () => {
  const source=read('app/api/attendance/challenges/[challengeId]/verify/route.ts');
  assert.match(source,/challenge\.action === "CHECK_IN"[\s\S]*?resolveDailyAttendanceShift\(tx, auth\.user\.id, assignment\.id, today, now\)[\s\S]*?today: targetDate[\s\S]*?workDate: targetDate[\s\S]*?\.\.\.resolved\.snapshot[\s\S]*?scheduleSource = "EXISTING_RECORD"/);
  assert.ok(source.indexOf('await verifyLiveFace(')<source.indexOf('await resolveDailyAttendanceShift('));
  assert.ok(source.indexOf('await assertAttendanceIntervalWritable(')<source.indexOf('await tx.attendanceRecord.create('));
  assert.ok(source.indexOf('await resolveDailyAttendanceShift(')<source.indexOf('await tx.attendanceEvent.create('));
  assert.match(source,/isolationLevel:\s*Prisma\.TransactionIsolationLevel\.Serializable/);
  assert.match(source,/await applyVerifiedLeaveReturn\(tx, auth\.user\.id, event\)/);
  assert.doesNotMatch(source,/getScheduleSnapshot|getLegacyRequiredMinutes|employeeShiftSchedule\.findFirst/);
  assert.match(source,/if \(error instanceof DailyShiftResolutionError\) throw new VerifyError\(error\.message, 409\)/);
});

// Exercise the actual POST handler, real schedule resolver, punch state machine,
// calculator and geofence policy. External face/auth and DB are test doubles.
function verifyFixture({ action = 'CHECK_IN', key = fri, time = '08:00', schedule = {}, existing = null, latitude = 35, closed = false, closedOrigin = null, rejectFace = false, profileChanged = false } = {}) {
  const f = fixture(schedule), now = local(key,time), writes = [], guards = [];
  const location = {id:'loc',status:'ACTIVE',geofenceEnabled:true,latitude:35,longitude:51,geofenceRadiusMeters:50,updatedAt:now};
  const nonce = 'nonce'.repeat(8), challenge = {id:'challenge',userId:'employee',employeeAssignmentId:assignment.id,status:'OPEN',consumedAt:null,expiresAt:new Date(+now+60000),action,nonceHash:require('node:crypto').createHash('sha256').update(nonce).digest('hex')};
  const events = existing?.events ? [...existing.events] : [];
  let record = existing, txOptions, profileReads = 0;
  class FaceRejected extends Error { constructor(){super("face mismatch");this.statusCode=403;} }
  const db = Object.assign(f.tx, {
    employeeAssignment: {...f.tx.employeeAssignment,findFirst:async()=>({...assignment,location,organizationUnit:{location}})},
    attendanceChallenge:{findUnique:async()=>challenge,updateMany:async q=>{writes.push(['challenge',q.data]);return {count:1};}},
    faceIdentityProfile:{findUnique:async()=>({id:"profile",updatedAt:++profileReads>1&&profileChanged?new Date(+now+1):now,isActive:true,consentAcceptedAt:now,consentVersion:"attendance-face-v1",referenceImageMimeType:"image/jpeg"})},
    attendanceRecord:{findMany:async()=>record?[{...record,events:[...events]}]:[],create:async q=>{writes.push(['create',q.data]);record={id:'record',approvedAt:null,approvedByUserId:null,...q.data};return record;},update:async q=>{writes.push(['update',q.data]);record={...record,...q.data};return record;}},
    attendanceEvent:{findFirst:async()=>events.at(-1)||null,create:async q=>{writes.push(['event',q.data]);const e={id:'event',...q.data};events.push(e);return e;},findMany:async()=>events},
    attendanceVerification:{createMany:async q=>{writes.push(['verifications',q.data]);return {count:3};}},
    $queryRaw:async()=>[{id:'employee'}],
    $transaction:async(fn,opts)=>{txOptions=opts;const before=writes.length,previousRecord=record,previousEvents=[...events];try{return await fn(db);}catch(e){writes.length=before;record=previousRecord;events.splice(0,events.length,...previousEvents);throw e;}},
  });
  class Closed extends Error { constructor(){super('closed');this.statusCode=409;} }
  class FixedDate extends Date { constructor(...args){super(...(args.length?args:[+now]));} static now(){return +now;} }
  const types = {
    AttendanceChallengeStatus:{OPEN:'OPEN',CONSUMED:'CONSUMED',FAILED:'FAILED',EXPIRED:'EXPIRED'},
    AttendanceEventType:{CHECK_IN:'CHECK_IN',CHECK_OUT:'CHECK_OUT',AUTO_CHECK_OUT:'AUTO_CHECK_OUT',BREAK_END:'BREAK_END'},
    AttendanceVerificationStatus:{PASSED:'PASSED'},AttendanceVerificationType:{GPS:'GPS',FACE:'FACE',LIVENESS:'LIVENESS'},
    Prisma:{TransactionIsolationLevel:{Serializable:'Serializable'},PrismaClientKnownRequestError:class extends Error{}},
  };
  const response=(data,status=200)=>({data,status,headers:new Headers()});
  const {load}=loadServices(db,{
    '@/generated/prisma/client':types,
    '@/libs/attendance/biometric-crypto':{decryptReferenceImage:()=>Buffer.from('reference')},
    '@/libs/attendance/face-match-policy':{faceMatchEnabled:()=>true,secureAttendanceRequest:()=>true},
    '@/libs/attendance/face-verification':{FaceProviderUnavailableError:class extends Error{},FaceVerificationRejectedError:FaceRejected,verifyLiveFace:async()=>{guards.push('face');if(rejectFace)throw new FaceRejected();return {provider:'SAHAND_LOCAL_SFACE',mode:'FACE_MATCH_ONLY',verificationId:'verified',similarityScore:.9,livenessPassed:false};}},
    '@/libs/api-response':{successResponse:response,errorResponse:(message,status)=>response({message},status)},
    '@/modules/auth/auth.middleware':{assertSameOriginRequest:()=>guards.push('origin'),authorizeRequest:async()=>({user:{id:'employee'}}),RequestOriginError:class extends Error{}},
    '@/modules/auth/auth.service':{AuthError:class extends Error{}},
    '@/modules/permissions/access-control':{PermissionDeniedError:class extends Error{}},
    '@/modules/attendance/monthly-period-write-guard':{assertAttendanceIntervalWritable:async(_tx,start)=>{guards.push('period');if(closed || (closedOrigin && +start===+local(closedOrigin)))throw new Closed();}},
    '@/modules/attendance/monthly-period-lock-policy':{ClosedMonthlyPeriodError:Closed},
    '@/modules/attendance/leave-early-return-service':{applyVerifiedLeaveReturn:async(_db,user,event)=>{assert.equal(user,'employee');assert.ok(event.id);guards.push('leave-return');return null;}},
    // Actual civil day for fixed Tehran fixture; no dependence on a user's env.
    '@/modules/attendance/attendance-utils':{...loadServices(db).load('modules/attendance/attendance-utils.ts'),getWorkDate:()=>date(key)},
  },FixedDate);
  const route=load('app/api/attendance/challenges/[challengeId]/verify/route.ts');
  return {...f,writes,guards,options:()=>txOptions,run:()=>route.POST(new Request('http://localhost/api/attendance',{method:'POST',body:JSON.stringify({nonce,latitude,longitude:51,accuracyMeters:5,gpsTimestamp:+now,liveSessionToken:'token'.repeat(8)})}),{params:Promise.resolve({challengeId:'challenge'})})};
}
test('actual verify POST persists approved mandatory holiday snapshot and verified event atomically',async()=>{
  const f=verifyFixture({schedule:{exceptions:[exceptional]}});const r=await f.run();assert.equal(r.status,200);assert.equal(r.data.scheduleSource,'EXCEPTIONAL_SHIFT');
  const created=f.writes.find(([kind])=>kind==='create')[1];assert.equal(created.requiredMinutes,360);assert.equal(created.exceptionalShiftId,'exception');assert.equal(+created.scheduledStartAt,+exceptional.startsAt);assert.equal(+created.scheduledEndAt,+exceptional.endsAt);assert.equal(created.requiredShiftSnapshot.sourceVersion,2);assert.equal(created.requiredShiftSnapshot.sourceId,'exception');
  assert.deepEqual(f.guards,['origin','face','period','leave-return']);assert.equal(f.options().isolationLevel,'Serializable');assert.equal(f.writes.find(([kind])=>kind==='verifications')[1].length,2);assert.equal(r.data.calculation.proposedOvertimeMinutes,0);
});
test('actual verify POST allows unscheduled entry and keeps prior snapshot for checkout after midnight without rereading schedule',async()=>{
  const f=verifyFixture({key:sat,schedule:{shifts:[]}});const r=await f.run();assert.equal(r.status,200);assert.equal(r.data.scheduleSource,'NO_SHIFT');assert.equal(r.data.record.requiredMinutes,0);assert.equal(r.data.calculation.requiresAllocation,true);
  const start=local(sat,'20:00'),end=local(sun,'04:00');const old={id:'old',workDate:date(sat),requiredMinutes:480,scheduledStartAt:start,scheduledEndAt:end,status:'OPEN',approvedAt:null,approvedByUserId:null,events:[{eventType:'CHECK_IN',occurredAt:start}]};
  const g=verifyFixture({action:'CHECK_OUT',key:sun,time:'04:00',existing:old,schedule:{shifts:[]}});const out=await g.run();assert.equal(out.status,200);assert.equal(out.data.scheduleSource,'EXISTING_RECORD');assert.equal(out.data.calculation.presenceMinutes,480);assert.equal(out.data.record.requiredMinutes,480);assert.equal(g.calls.length,0);assert.equal(g.writes.some(([kind])=>kind==='create'),false);
});
test('actual verify POST denies conflicting schedule, closed period or GPS outside 25m without creating attendance',async()=>{
  for(const [options,expected] of [[{key:sat,schedule:{holidays:[holiday,holiday]}},409],[{closed:true},409],[{latitude:35.001},403]]){
    const f=verifyFixture(options), r=await f.run();assert.equal(r.status,expected);assert.equal(f.writes.some(([kind])=>kind==='create'||kind==='event'||kind==='verifications'),false);assert.equal(f.guards.includes('leave-return'),false);
  }
});

const night = shift('COMPANY',[day(0,1320,360),day(1,420,900)]);
const nightRecord = (overrides={})=>({id:'night-record',employeeAssignmentId:assignment.id,workDate:date(sat),shiftAssignmentId:'COMPANY',exceptionalShiftId:null,requiredMinutes:480,scheduledStartAt:local(sat,'22:00'),scheduledEndAt:local(sun,'06:00'),status:'COMPLETED',approvedAt:null,approvedByUserId:null,events:[{eventType:'CHECK_IN',occurredAt:local(sat,'22:00')},{eventType:'CHECK_OUT',occurredAt:local(sun,'01:00')}],...overrides});
test('first late night check-in uses prior origin and exact full shift, end boundary belongs to today',async()=>{
  const f=fixture({shifts:[night]});
  for(const time of ['00:00','02:00','05:59']){const r=await f.daily(sun,time);assert.equal(+r.workDate,+date(sat));assert.equal(r.snapshot.requiredMinutes,480);assert.equal(+r.snapshot.scheduledEndAt,+local(sun,'06:00'));}
  for(const time of ['06:00','07:00']){const r=await f.daily(sun,time);assert.equal(+r.workDate,+date(sun));assert.equal(+r.snapshot.scheduledStartAt,+local(sun,'07:00'));}
});
test('weekly night uses exact segment; ordinary gap or rest does not make a fictional prior duty',async()=>{
  const f=fixture({schedules:[weekly([{workDate:date(sat),startsAt:local(sat,'22:00'),endsAt:local(sun,'04:00'),requiredMinutes:360}])],shifts:[]});
  assert.equal(+((await f.daily(sun,'02:00')).workDate),+date(sat));assert.equal(+((await f.daily(sun,'04:00')).workDate),+date(sun));
});
test('previous-origin overlap, ambiguous prior schedule and assignment transfer fail closed',async()=>{
  const conflict=shift('COMPANY',[day(0,1320,360),day(1,300,900)]);
  for(const schedule of [{shifts:[conflict]},{shifts:[night,{...night,id:'duplicate'}]},{shifts:[night],assignments:[{...assignment,startDate:local(sun)}]}]){
    const f=fixture(schedule);await assert.rejects(f.daily(sun,'02:00'),f.DailyShiftResolutionError);
  }
});
test('actual POST late first entry writes previous origin with unchanged civil event timestamp and respects closed origin period',async()=>{
  const opts={key:sun,time:'02:00',schedule:{shifts:[night]}};
  const f=verifyFixture(opts), r=await f.run();assert.equal(r.status,200);assert.equal(+r.data.record.workDate,+date(sat));assert.equal(+r.data.event.occurredAt,+local(sun,'02:00'));assert.equal(r.data.record.requiredMinutes,480);
  const locked=verifyFixture({...opts,closedOrigin:sat});const denied=await locked.run();assert.equal(denied.status,409);assert.equal(locked.writes.some(([kind])=>kind==='create'||kind==='event'),false);
});
test('actual POST reentry after midnight reuses original completed record; locked or changed prior evidence refuses without new record',async()=>{
  const opts={key:sun,time:'02:00',schedule:{shifts:[night]}};
  const f=verifyFixture({...opts,existing:nightRecord()});const r=await f.run();assert.equal(r.status,200);assert.equal(r.data.record.id,'night-record');assert.equal(r.data.scheduleSource,'EXISTING_RECORD');assert.equal(f.writes.some(([kind])=>kind==='create'),false);
  for(const extra of [{existing:nightRecord({approvedAt:local(sun,'01:30')})},{existing:nightRecord({requiredMinutes:420})},{existing:nightRecord(),schedule:{shifts:[company]}},{existing:nightRecord({workDate:date(sun)})}]){
    const g=verifyFixture({...opts,...extra}), denied=await g.run();assert.equal(denied.status,409);assert.equal(g.writes.some(([kind])=>kind==='create'||kind==='event'),false);
  }
});
test('Thursday-origin approved night retains original duty on Friday without creating a Friday obligation',async()=>{
  const thurs='2026-11-26', f=fixture({shifts:[shift('COMPANY',[day(5,1320,360),day(6,420,900)])]});
  const r=await f.daily(fri,'02:00');assert.equal(+r.workDate,+date(thurs));assert.equal(r.snapshot.requiredMinutes,480);
  const end=await f.daily(fri,'06:00');assert.equal(+end.workDate,+date(fri));assert.equal(end.snapshot.requiredMinutes,0);
});

test('verified new split shift captures precise segments and approved weekly version, not just envelope', async()=>{
  const segments=[segment('07:00','11:00',240),segment('13:00','15:00',120)];
  const f=verifyFixture({key:sat,schedule:{schedules:[{...weekly(segments),version:4}]}});
  const r=await f.run();assert.equal(r.status,200);
  const data=f.writes.find(([kind])=>kind==='create')[1];
  assert.deepEqual(data.requiredShiftSnapshot,{schemaVersion:1,employeeAssignmentId:assignment.id,workDate:sat,source:'WEEKLY',sourceId:'week',sourceVersion:4,requiredMinutes:360,intervals:segments.map(s=>({startAt:s.startsAt.toISOString(),endAt:s.endsAt.toISOString()}))});
  assert.ok(f.writes.filter(([kind])=>kind==='update').every(([,data])=>!Object.hasOwn(data,'requiredShiftSnapshot')));
});
test('record distinguishes missing shift, explicit day off, holiday, and optional exceptional source',async()=>{
  for(const [key,options,source,id] of [[sat,{shifts:[]},'NONE',null],[sat,{schedules:[weekly()]},'WEEKLY','week'],[fri,{},'HOLIDAY',null],[fri,{exceptions:[{...exceptional,mandatory:false}]},'EXCEPTIONAL','exception']]){
    const f=verifyFixture({key,schedule:options});const r=await f.run();assert.equal(r.status,200);
    const s=f.writes.find(([kind])=>kind==='create')[1].requiredShiftSnapshot;
    assert.equal(s.source,source);assert.equal(s.sourceId,id);assert.equal(s.requiredMinutes,0);assert.deepEqual(s.intervals,[]);
  }
});
test('prior origin reentry rejects a changed split schedule with identical envelope, total, source and version',async()=>{
  const a=[{workDate:date(sat),startsAt:local(sat,'20:00'),endsAt:local(sat,'22:00'),requiredMinutes:120},{workDate:date(sat),startsAt:local(sat,'23:00'),endsAt:local(sun,'05:00'),requiredMinutes:360}];
  const b=[{...a[0],endsAt:local(sat,'21:00'),requiredMinutes:60},{...a[1],startsAt:local(sat,'22:00'),requiredMinutes:420}];
  const old=await fixture({schedules:[weekly(a)]}).daily(sun,'02:00');
  const record=nightRecord({...old.snapshot,requiredShiftSnapshot:old.requiredShiftSnapshot});
  const f=verifyFixture({key:sun,time:'02:00',existing:record,schedule:{schedules:[weekly(b)]}});
  const r=await f.run();assert.equal(r.status,409);assert.ok(f.writes.every(([kind,data])=>kind==='challenge' && data.status==='FAILED'));
  const good=verifyFixture({key:sun,time:'02:00',existing:record,schedule:{schedules:[weekly(a)]}});
  const accepted=await good.run();assert.equal(accepted.status,200);assert.deepEqual(accepted.data.record.requiredShiftSnapshot,old.requiredShiftSnapshot);
});
test('checkout preserves snapshot and daily deficit compensation; no plan reread after change',async()=>{
  const old=await fixture().daily(sat,'07:30');
  const record=nightRecord({...old.snapshot,requiredShiftSnapshot:old.requiredShiftSnapshot,status:'OPEN',events:[{eventType:'CHECK_IN',occurredAt:local(sat,'07:30')}]});
  const f=verifyFixture({key:sat,time:'15:30',action:'CHECK_OUT',existing:record,schedule:{shifts:[]}});
  const r=await f.run();assert.equal(r.status,200);assert.equal(r.data.record.workedMinutes,480);assert.equal(r.data.record.overtimeMinutes,0);assert.deepEqual(r.data.record.requiredShiftSnapshot,old.requiredShiftSnapshot);assert.equal(f.calls.length,0);
});

test('real verify POST does not create records on mismatch or a revoked/replaced reference',async()=>{for(const [opt,code] of [[{rejectFace:true},403],[{profileChanged:true},409]]){const f=verifyFixture({...opt,key:sat});const result=await f.run();assert.equal(result.status,code);assert.equal(f.writes.some(([kind])=>['create','update','event','verifications'].includes(kind)),false);}});
