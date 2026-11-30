const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const read = f => fs.readFileSync(path.join(__dirname,'..',f),'utf8');
function makeLoader(db, overrides={}) {
  const cache = new Map();
  function load(file) {
    if(cache.has(file)) return cache.get(file);
    const result = ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
    assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
    const mod={exports:{}};
    new Function('require','module','exports',result.outputText)(id=>{
      if(Object.hasOwn(overrides,id))return overrides[id];
      if(id==='server-only')return {};
      if(id==='node:crypto')return require(id);
      if(id==='@/libs/prisma')return {prisma:db};
      if(id==='next/server')return {NextResponse:{json:(data,opts)=>Response.json(data,opts)}};
      if(id==='@/modules/auth/auth.middleware')return {authorizeGlobalRequest:async()=>{if(db.deny)throw Error('denied')},authenticateRequest:async()=>{if(db.deny)throw Error('denied');return {id:'u'};}};
      if(id.startsWith('@/')) return load(id.slice(2)+'.ts');
      if(id.startsWith('.')) return load(path.posix.normalize(path.posix.join(path.posix.dirname(file),id))+'.ts');
      throw Error(id);
    },mod,mod.exports);cache.set(file,mod.exports);return mod.exports;
  }
  return load;
}
const at=(date,time)=>new Date(`${date}T${time}+03:30`), date=d=>new Date(`${d}T00:00:00Z`);
const approvedAt=new Date('2026-11-29T00:00:00Z');
function fixture() {
  const calls=[];
  const period={id:'p',status:'OPEN',revision:1,startsAt:at('2026-11-28','00:00:00'),endsAt:at('2026-11-30','00:00:00')};
  function events(id,d,items){return items.map(([eventType,time],i)=>({id:id+i,eventType,occurredAt:at(d,time)}))}
  const allocated={id:'a',employeeAssignmentId:'as',workDate:date('2026-11-28'),status:'APPROVED',requiredMinutes:0,shiftAssignmentId:null,approvedAt,approvedByUserId:'hr',events:events('a','2026-11-28',[['CHECK_IN','07:00:10'],['BREAK_START','10:00:10'],['BREAK_END','11:00:10'],['CHECK_OUT','16:00:10']]),adjustments:[],workAllocation:{schemaVersion:1,evidenceKey:'a'.repeat(64),reason:'approved by HR',approvedAt:approvedAt.toISOString(),approvedByUserId:'hr',days:[{date:'2026-11-28',dayKind:'OFFICIAL_HOLIDAY',availableMinutes:540,regularMinutes:420,overtimeMinutes:60,rejectedMinutes:60}]}};
  const scheduled={id:'b',employeeAssignmentId:'as',workDate:date('2026-11-29'),status:'APPROVED',requiredMinutes:480,shiftAssignmentId:'s',approvedAt,approvedByUserId:'hr',events:events('b','2026-11-29',[['CHECK_IN','07:00:00'],['BREAK_START','10:00:10'],['BREAK_END','11:00:10'],['CHECK_OUT','14:00:00']]),adjustments:[{id:'c',status:'APPROVED',attendanceEventId:'b3',proposedOccurredAt:at('2026-11-29','15:00:00'),reviewedAt:approvedAt}],workAllocation:null};
  const records=[allocated,scheduled], holidays=[{date:date('2026-11-28'),isHoliday:true,isWorkingDayOverride:null}];
  const decisions=[];
  const db={specialOvertimeDecision:{findMany:async()=>[]},scheduledOvertimeDecision:{findMany:async()=>decisions},attendanceMonthlyPeriod:{findUnique:async()=>period,findMany:async()=>[],updateMany:async({data})=>{calls.push(['lock',data]);return {count:1}}},employeeProfile:{findUnique:async()=>({userId:'u',hireDate:date('2024-01-01'),terminationDate:null})},employeeAssignment:{findMany:async()=>[{id:'as',organizationUnitId:'unit',isPrimary:true,assignmentType:'PRIMARY',status:'ACTIVE',startDate:date('2026-01-01'),endDate:null}]},exceptionalShift:{findMany:async()=>[]},shiftAssignment:{findMany:async()=>[]},employeeShiftSchedule:{findMany:async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-29'),startsAt:at('2026-11-29','07:00:00'),endsAt:at('2026-11-29','15:00:00'),requiredMinutes:480}]}]},attendanceRecord:{findMany:async()=>records},leaveRequest:{findMany:async()=>[]},holidayCalendarDay:{findMany:async()=>holidays},monthlyWorkSummary:{upsert:async args=>{calls.push(['upsert',args]);return args.create}},$transaction:async(fn,opts)=>{calls.push(['transaction',opts]);return fn(db)}};
  return {db,records,holidays,period,calls,allocated,scheduled,decisions,load:makeLoader(db)};
}
test('actual monthly database preview transfers approved holiday allocation once and uses corrected paid presence for scheduled work',async()=>{const h=fixture(), p=h.load('modules/attendance/monthly-work-db.ts');const result=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(result.totals.requiredMinutes,480);assert.equal(result.totals.workedMinutes,480);assert.equal(result.totals.holidayWorkMinutes,0);assert.equal(result.totals.holidayOvertimeMinutes,0);assert.equal(result.totals.unresolvedCount,0);assert.deepEqual(result.classifiedAllocation.byKind.OFFICIAL_HOLIDAY,{regularMinutes:420,overtimeMinutes:60});assert.equal(result.classifiedAllocation.rejectedMinutes,60);assert.deepEqual(h.calls,[]);assert.equal(h.scheduled.events[3].occurredAt.toISOString(),at('2026-11-29','14:00:00').toISOString());});
test('actual preview flags changed calendar and excludes pending allocation, and isolates unrelated buffer records',async()=>{const h=fixture();h.holidays[0].isHoliday=false;const p=h.load('modules/attendance/monthly-work-db.ts');const x=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(x.classifiedAllocation.pendingMinutes,540);assert.equal(x.totals.unresolvedCount,1);assert.equal(x.classifiedAllocation.byKind.REGULAR.regularMinutes,0);});
test('actual internal save persists both representations under Serializable, refuses closed period and denied actor',async()=>{const h=fixture();const s=h.load('modules/attendance/monthly-work-save.ts');const input={periodId:'p',employeeUserId:'u',actorUserId:'hr',authorizeCalculation:async id=>assert.equal(id,'hr')};await s.saveEmployeeMonthlyCalculation(input);assert.equal(h.calls[0][1].isolationLevel,'Serializable');const write=h.calls.find(x=>x[0]==='upsert')[1];assert.deepEqual(write.create.classifiedAllocation,write.update.classifiedAllocation);assert.equal(write.create.classifiedAllocation.byKind.OFFICIAL_HOLIDAY.overtimeMinutes,60);assert.equal(write.create.workedMinutes,480);h.calls.length=0;h.period.status='CLOSED';await assert.rejects(s.saveEmployeeMonthlyCalculation(input));assert.equal(h.calls.some(x=>x[0]==='upsert'),false);h.calls.length=0;await assert.rejects(s.saveEmployeeMonthlyCalculation({...input,authorizeCalculation:async()=>{throw Error('denied')}}));assert.deepEqual(h.calls,[]);});
test('actual preview endpoint requires existing global read permission, strict ids, repeatable snapshot, private response and no writes',async()=>{const h=fixture(), route=h.load('app/api/attendance/hr/monthly/preview/route.ts');const request=query=>({nextUrl:new URL('https://erp.test/api?'+query)});h.db.deny=true;assert.equal((await route.GET(request('periodId=p&employeeUserId=u'))).status,403);assert.deepEqual(h.calls,[]);h.db.deny=false;assert.equal((await route.GET(request('periodId=p&employeeUserId=u&actor=hr'))).status,400);assert.deepEqual(h.calls,[]);const response=await route.GET(request('periodId=p&employeeUserId=u'));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');const body=await response.json();assert.equal(body.previewOnly,true);assert.equal(body.scheduledOvertimePreview.schemaVersion,1);assert.equal(body.scheduledOvertimePreview.previewOnly,true);assert.equal(body.scheduledOvertimePreview.rows.length,2);assert.equal(body.scheduledPremiumPreview.schemaVersion,1);assert.equal("reviewRecordStates" in body,false);assert.equal("reviewExactEvidence" in body,false);assert.equal("scheduledDecisionHistory" in body,false);assert.equal(body.scheduledPremiumPreview.previewOnly,true);assert.equal(h.calls[0][1].isolationLevel,'RepeatableRead');assert.equal(h.calls.length,1);});
test('migration additive nullable snapshot, persisted report distinct and close guard remains',()=>{assert.equal(read('prisma/migrations/20261129030000_monthly_classified_allocation/migration.sql').trim(),'ALTER TABLE "MonthlyWorkSummary" ADD COLUMN "classifiedAllocation" JSONB;');assert.match(read('app/api/attendance/hr/monthly/route.ts'),/classifiedAllocation: true/);assert.match(read('app/(erp)/hr/attendance/monthly/page.tsx'),/تعیین تکلیف بدون شیفت \(جداگانه\)/);assert.match(read('app/api/attendance/hr/monthly/status/route.ts'),/if \(unintegrated\) return fail/);});
test('zero-shift overnight allocation suppresses fictional default shift on both civil dates',async()=>{const h=fixture();h.db.employeeShiftSchedule.findMany=async()=>[];h.records.splice(1,1);h.allocated.events=[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','20:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','04:00:00')}];h.allocated.workAllocation.days=[{date:'2026-11-28',dayKind:'OFFICIAL_HOLIDAY',availableMinutes:240,regularMinutes:240,overtimeMinutes:0,rejectedMinutes:0},{date:'2026-11-29',dayKind:'REGULAR',availableMinutes:240,regularMinutes:180,overtimeMinutes:60,rejectedMinutes:0}];const p=h.load('modules/attendance/monthly-work-db.ts');const r=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(r.totals.requiredMinutes,0);assert.equal(r.totals.unresolvedCount,0);assert.equal(r.classifiedAllocation.presenceMinutes,480);assert.equal(r.classifiedAllocation.byKind.REGULAR.overtimeMinutes,60);});
test('missing shift produces zero fictional minutes and an unresolved ordinary day',async()=>{const h=fixture();h.db.employeeShiftSchedule.findMany=async()=>[];h.records.splice(0);const p=h.load('modules/attendance/monthly-work-db.ts');const r=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(r.totals.requiredMinutes,0);assert.equal(r.totals.unresolvedCount,1);assert.match(r.totals.issues[0].reason,/موظفی فرضی/);});

function recurring(id,targetType,days,extra={}) {return {id,targetType,employeeAssignmentId:targetType==='EMPLOYEE'?'as':null,organizationUnitId:targetType==='UNIT'?'unit':null,validFrom:date('2026-01-01'),validTo:null,isActive:true,shift:{isActive:true,days},...extra};}
function shiftDay(dayOfWeek,startMinute,endMinute,dayType='NORMAL'){return {dayOfWeek,startMinute,endMinute,dayType,isWorkingDay:true,requiredMinutes:(endMinute-startMinute+1440)%1440};}
test('actual monthly preview reads real company shift without punches and uses explicit unit and employee priority',async()=>{
  const h=fixture();h.records.splice(0);h.holidays.splice(0);h.db.employeeShiftSchedule.findMany=async()=>[];
  const company=recurring('company','COMPANY',[shiftDay(0,420,900),shiftDay(1,420,900)]);
  const unit=recurring('unit-shift','UNIT',[shiftDay(0,480,960),shiftDay(1,480,900)]);
  const employee=recurring('employee','EMPLOYEE',[shiftDay(0,600,840)],{validTo:date('2026-11-28')});
  h.db.shiftAssignment.findMany=async({where})=>{assert.equal(where.isActive,true);assert.equal(where.shift.isActive,true);assert.deepEqual(where.AND[1].OR[0].employeeAssignmentId.in,['as']);assert.deepEqual(where.AND[1].OR[1].organizationUnitId.in,['unit']);return [company,unit,employee]};
  const r=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u');
  assert.equal(r.totals.requiredMinutes,660);assert.equal(r.totals.uncoveredMinutes,660);assert.equal(r.totals.unresolvedCount,0);
  assert.deepEqual(r.scheduleEvidence.map(x=>[x.source,x.requiredMinutes]),[['EMPLOYEE',240],['UNIT',420]]);
});
test('approved week day off overrides recurring company shifts even without attendance',async()=>{
  const h=fixture();h.records.splice(0);h.holidays.splice(0);h.db.shiftAssignment.findMany=async()=>[recurring('co','COMPANY',[shiftDay(0,420,900),shiftDay(1,420,900)])];
  const r=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u');assert.equal(r.totals.requiredMinutes,480);assert.equal(r.totals.unresolvedCount,0);assert.deepEqual(r.scheduleEvidence.map(x=>[x.source,x.requiredMinutes]),[['WEEKLY',0],['WEEKLY',480]]);
});
test('legacy holiday template never creates holiday obligation; ordinary day retains actual obligation',async()=>{
  const h=fixture();h.records.splice(1);h.db.employeeShiftSchedule.findMany=async()=>[];
  h.db.shiftAssignment.findMany=async()=>[recurring('co','COMPANY',[shiftDay(0,420,900,'HOLIDAY'),shiftDay(1,420,900)])];
  const r=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u');assert.equal(r.totals.requiredMinutes,480);assert.equal(r.classifiedAllocation.pendingMinutes,0);assert.equal(r.classifiedAllocation.byKind.OFFICIAL_HOLIDAY.regularMinutes,420);assert.equal(r.totals.unresolvedCount,0);
});
test('actual legacy record matches recurring intervals; changed required minutes block transfer',async()=>{
  const h=fixture();h.records.splice(0,1);h.holidays.splice(0);h.db.employeeShiftSchedule.findMany=async()=>[];const shift=recurring('s','COMPANY',[shiftDay(1,420,900)]);h.db.shiftAssignment.findMany=async()=>[shift];
  const p=h.load('modules/attendance/monthly-work-db.ts');const a=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(a.totals.requiredMinutes,480);assert.equal(a.totals.workedMinutes,480);assert.equal(a.totals.unresolvedCount,0);
  shift.shift.days=[shiftDay(1,420,840)];const b=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(b.totals.requiredMinutes,420);assert.equal(b.totals.workedMinutes,0);assert.ok(b.totals.unresolvedCount>0);
});
test('conflicting overnight origin shifts are unresolved rather than counting the same hours twice',async()=>{
  const h=fixture();h.records.splice(0);h.holidays.splice(0);h.db.employeeShiftSchedule.findMany=async()=>[];
  h.db.shiftAssignment.findMany=async()=>[recurring('co','COMPANY',[shiftDay(0,1200,240),shiftDay(1,180,600)])];
  const r=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u');assert.equal(r.totals.requiredMinutes,0);assert.equal(r.totals.unresolvedCount,2);assert.deepEqual(r.scheduleEvidence.map(x=>x.source),['INVALID','INVALID']);
});
test('ambiguous historical primary and duplicate active calendars fail closed without invented hours',async()=>{
  const h=fixture();h.records.splice(0);h.holidays.push({...h.holidays[0]});h.db.employeeShiftSchedule.findMany=async()=>[];
  const primary=(await h.db.employeeAssignment.findMany())[0];h.db.employeeAssignment.findMany=async()=>[primary,{...primary,id:'other'}];
  h.db.shiftAssignment.findMany=async()=>[recurring('co','COMPANY',[shiftDay(1,420,900)])];
  const r=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u');assert.equal(r.totals.requiredMinutes,0);assert.equal(r.totals.unresolvedCount,2);assert.deepEqual(r.scheduleEvidence.map(x=>x.source),['INVALID','INVALID']);
});
test('approved mandatory exceptional shift creates exact holiday obligation without punches; optional and pending do not',async()=>{
  const h=fixture();h.records.splice(0);const day=date('2026-11-28');const row={id:'exception',employeeAssignmentId:'as',workDate:day,startsAt:at('2026-11-28','07:00:00'),endsAt:at('2026-11-28','15:00:00'),mandatory:true,status:'APPROVED',reviewedAt:at('2026-11-27','12:00:00'),reviewedByUserId:'hr'};
  h.db.exceptionalShift.findMany=async()=>[row];const p=h.load('modules/attendance/monthly-work-db.ts');
  const a=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(a.totals.requiredMinutes,960);assert.equal(a.totals.uncoveredMinutes,960);assert.equal(a.totals.unresolvedCount,0);assert.equal(a.scheduleEvidence[0].source,'EXCEPTIONAL');
  row.mandatory=false;const b=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(b.totals.requiredMinutes,480);assert.equal(b.totals.uncoveredMinutes,480);
  row.status='PENDING';const c=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(c.totals.requiredMinutes,480);assert.equal(c.scheduleEvidence[0].source,'HOLIDAY');
});
test('mandatory holiday work requires exact exception reference and paid presence only overlaps scheduled obligation',async()=>{
  const h=fixture();h.records.splice(1);const record=h.allocated;record.requiredMinutes=480;record.workAllocation=null;record.exceptionalShiftId='exception';record.events=[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','07:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-28','15:00:00')}];
  h.db.exceptionalShift.findMany=async()=>[{id:'exception',employeeAssignmentId:'as',workDate:date('2026-11-28'),startsAt:at('2026-11-28','07:00:00'),endsAt:at('2026-11-28','15:00:00'),mandatory:true,status:'APPROVED',reviewedAt:at('2026-11-27','12:00:00'),reviewedByUserId:'hr'}];
  const p=h.load('modules/attendance/monthly-work-db.ts');const a=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(a.totals.workedMinutes,480);assert.equal(a.totals.holidayWorkMinutes,480);assert.equal(a.totals.holidayOvertimeMinutes,0);assert.equal(a.totals.unresolvedCount,0);
  record.events=[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','15:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-28','23:00:00')}];const outside=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(outside.totals.workedMinutes,0);assert.equal(outside.totals.holidayWorkMinutes,0);assert.equal(outside.totals.holidayOvertimeMinutes,480);
  record.exceptionalShiftId='foreign';const b=await p.previewMonthlyWorkFromDatabase('p','u');assert.equal(b.totals.workedMinutes,0);assert.ok(b.totals.unresolvedCount>0);
});
test('early return shortened interval counts only actual consumed leave; still-approved overlap and legacy review flag are unresolved',async()=>{
  const h=fixture();h.scheduled.events=[{id:'in',eventType:'CHECK_IN',occurredAt:at('2026-11-29','11:00:00')},{id:'out',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','15:00:00')}];h.scheduled.adjustments=[];
  let leave={startAt:at('2026-11-29','07:00:00'),endAt:at('2026-11-29','11:00:00'),earlyReturn:{status:'APPLIED'}};h.db.leaveRequest.findMany=async()=>[leave];const svc=h.load('modules/attendance/monthly-work-db.ts');let r=await svc.previewMonthlyWorkFromDatabase('p','u');assert.equal(r.totals.approvedLeaveMinutes,240);assert.equal(r.totals.workedMinutes,240);assert.equal(r.totals.uncoveredMinutes,0);assert.equal(r.totals.unresolvedCount,0);
  leave={...leave,endAt:at('2026-11-29','15:00:00'),earlyReturn:{status:'REVIEW_REQUIRED'}};r=await svc.previewMonthlyWorkFromDatabase('p','u');assert.ok(r.totals.unresolvedCount>0);assert.ok(r.totals.issues.some(x=>x.reason.includes('بازگشت')));
});
test('deficit preview uses exact effective attendance, approved leave and paid rest, without altering stored totals',async()=>{
  const h=fixture();h.scheduled.adjustments=[];h.scheduled.events=[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-29','08:00:00')},{id:'b',eventType:'BREAK_START',occurredAt:at('2026-11-29','10:00:00')},{id:'e',eventType:'BREAK_END',occurredAt:at('2026-11-29','11:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','14:30:00')}];
  h.db.leaveRequest.findMany=async()=>[{startAt:at('2026-11-29','07:00:00'),endAt:at('2026-11-29','07:30:00'),earlyReturn:null}];
  const p=h.load('modules/attendance/monthly-work-db.ts');const x=await p.previewMonthlyWorkFromDatabase('p','u',h.db,at('2026-11-30','00:00:00'));const row=x.deficitPreview.rows[1];
  assert.equal(x.deficitPreview.previewOnly,true);assert.equal(row.status,'CALCULATED');assert.equal(row.detail.milliseconds.late,1800000);assert.equal(row.detail.milliseconds.early,1800000);assert.equal(row.detail.milliseconds.internalGap,0);assert.equal(row.detail.milliseconds.inShiftPresence,390*60000);assert.equal(row.detail.legacyUncoveredMinutes,60);assert.equal(x.totals.uncoveredMinutes,60);assert.deepEqual(h.calls,[]);
  const pending=await p.previewMonthlyWorkFromDatabase('p','u',h.db,at('2026-11-29','12:00:00'));assert.equal(pending.deficitPreview.rows[1].status,'NOT_ELAPSED');assert.equal(pending.deficitPreview.rows[1].detail,null);
  h.scheduled.status='PENDING_REVIEW';const unresolved=await p.previewMonthlyWorkFromDatabase('p','u',h.db,at('2026-11-30','00:00:00'));assert.equal(unresolved.deficitPreview.rows[1].status,'REVIEW_REQUIRED');assert.equal(unresolved.deficitPreview.rows[1].detail,null);
});
test('cross-origin presence overlapping overnight duty is flagged in diagnostic, not reassigned or saved',async()=>{
  const h=fixture();h.records.splice(0);h.holidays.splice(0);h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-28'),startsAt:at('2026-11-28','20:00:00'),endsAt:at('2026-11-29','04:00:00'),requiredMinutes:480}]}];
  h.records.push({...h.scheduled,requiredMinutes:0,shiftAssignmentId:null,adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-29','01:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','03:00:00')}],workAllocation:null});
  const x=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,at('2026-11-30','00:00:00'));assert.equal(x.deficitPreview.rows[0].status,'REVIEW_REQUIRED');assert.ok(x.deficitPreview.rows[0].reasons.some(s=>s.includes('تاریخ کاری دیگر')));assert.equal(x.deficitPreview.rows[0].detail,null);assert.deepEqual(h.calls,[]);
});
test('existing protected GET includes preview only, no new mutation or saved deficit fields',async()=>{
  const h=fixture(),route=h.load('app/api/attendance/hr/monthly/preview/route.ts');const response=await route.GET({nextUrl:new URL('https://erp.test/api?periodId=p&employeeUserId=u')});assert.equal(response.status,200);const body=await response.json();assert.equal(body.deficitPreview.previewOnly,true);assert.equal(body.deficitPreview.rows.length,2);assert.equal(h.calls.length,1);assert.equal(h.calls[0][0],'transaction');
  const s=h.load('modules/attendance/monthly-work-save.ts');await s.saveEmployeeMonthlyCalculation({periodId:'p',employeeUserId:'u',actorUserId:'hr',authorizeCalculation:async()=>{}});const write=h.calls.find(x=>x[0]==='upsert')[1];assert.equal('deficitPreview' in write.create,false);assert.equal('deficitPreview' in write.update,false);
});
test('correctly attributed late night entry produces one origin-day deficit and no fictional next-day absence',async()=>{
  const h=fixture();h.records.splice(0);h.holidays.splice(0);
  h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-28'),startsAt:at('2026-11-28','22:00:00'),endsAt:at('2026-11-29','06:00:00'),requiredMinutes:480}]}];
  h.records.push({...h.scheduled,workDate:date('2026-11-28'),shiftAssignmentId:null,requiredMinutes:480,scheduledStartAt:at('2026-11-28','22:00:00'),scheduledEndAt:at('2026-11-29','06:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-29','02:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','06:00:00')}],workAllocation:null});
  const x=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,at('2026-11-30','00:00:00'));
  assert.equal(x.totals.requiredMinutes,480);assert.equal(x.totals.workedMinutes,240);assert.equal(x.totals.uncoveredMinutes,240);assert.equal(x.totals.unresolvedCount,0);
  const [prior,today]=x.deficitPreview.rows;assert.equal(prior.status,'CALCULATED');assert.equal(prior.detail.milliseconds.late,240*60000);assert.equal(prior.detail.milliseconds.uncovered,240*60000);assert.equal(today.status,'NO_OBLIGATION');assert.equal(today.detail.milliseconds.required,0);assert.equal(today.detail.milliseconds.uncovered,0);assert.deepEqual(h.calls,[]);
});

function captureWeeklyBasis(h, segments, version=1) {
  const rec=h.scheduled;rec.employeeAssignmentId='as';rec.shiftAssignmentId=null;rec.exceptionalShiftId=null;
  rec.scheduledStartAt=segments[0].startsAt;rec.scheduledEndAt=segments.at(-1).endsAt;
  rec.requiredMinutes=segments.reduce((n,s)=>n+s.requiredMinutes,0);
  rec.requiredShiftSnapshot={schemaVersion:1,employeeAssignmentId:'as',workDate:'2026-11-29',source:'WEEKLY',sourceId:'week',sourceVersion:version,requiredMinutes:rec.requiredMinutes,intervals:segments.map(s=>({startAt:s.startsAt.toISOString(),endAt:s.endsAt.toISOString()}))};
  h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version,weekStartDate:date('2026-11-28'),segments}];
}
const splitSegment=(a,b,requiredMinutes)=>({workDate:date('2026-11-29'),startsAt:at('2026-11-29',a),endsAt:at('2026-11-29',b),requiredMinutes});
test('monthly preview preserves exact matching historical weekly segments and detects same-envelope changes',async()=>{
  const h=fixture();const original=[splitSegment('07:00:00','10:00:00',180),splitSegment('11:00:00','15:00:00',240)];captureWeeklyBasis(h,original,3);
  const p=h.load('modules/attendance/monthly-work-db.ts');const good=await p.previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);
  assert.equal(good.totals.workedMinutes,420);assert.equal(good.totals.unresolvedCount,0);
  h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:3,weekStartDate:date('2026-11-28'),segments:[splitSegment('07:00:00','11:00:00',240),splitSegment('12:00:00','15:00:00',180)]}];
  const changed=await p.previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);
  assert.equal(changed.totals.workedMinutes,0);assert.ok(changed.totals.issues.some(x=>x.reason.includes('شواهد تاریخی')));assert.equal(changed.deficitPreview.rows.find(x=>x.workDate==='2026-11-29').status,'REVIEW_REQUIRED');
  assert.equal(h.scheduled.requiredShiftSnapshot.intervals[0].endAt,original[0].endsAt.toISOString());
});
test('monthly preview rejects changed version, forged identity, and corrupt historical snapshot instead of fallback',async()=>{
  for(const modify of [s=>({...s,sourceVersion:99}),s=>({...s,employeeAssignmentId:'other'}),s=>({...s,schemaVersion:2}),s=>({...s,intervals:[]}),()=>[]]){
    const h=fixture();captureWeeklyBasis(h,[splitSegment('07:00:00','15:00:00',480)]);h.scheduled.requiredShiftSnapshot=modify(h.scheduled.requiredShiftSnapshot);
    const r=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);assert.equal(r.totals.workedMinutes,0);assert.ok(r.totals.issues.some(x=>x.reason.includes('شواهد تاریخی')));
  }
});
test('zero-duty snapshot mismatch never transfers classified holiday minutes',async()=>{
  const h=fixture();Object.assign(h.allocated,{employeeAssignmentId:'as',exceptionalShiftId:null,scheduledStartAt:null,scheduledEndAt:null,requiredShiftSnapshot:{schemaVersion:1,employeeAssignmentId:'as',workDate:'2026-11-28',source:'NONE',sourceId:null,sourceVersion:null,requiredMinutes:0,intervals:[]}});
  const r=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u');assert.equal(r.classifiedAllocation.byKind.OFFICIAL_HOLIDAY.regularMinutes,0);assert.equal(r.classifiedAllocation.pendingMinutes,540);assert.ok(r.totals.issues.some(x=>x.reason.includes('شواهد تاریخی')));
});
test('new migration is additive, protects snapshot and basis without replacing monthly guard',()=>{
  const sql=read('prisma/migrations/20261129070000_attendance_required_shift_snapshot/migration.sql');assert.match(sql,/ADD COLUMN "requiredShiftSnapshot" JSONB;/);assert.match(sql,/BEFORE UPDATE ON "AttendanceRecord"/);assert.match(sql,/NEW\."requiredShiftSnapshot" IS DISTINCT FROM OLD\."requiredShiftSnapshot"/);assert.match(sql,/NEW\."workDate" IS DISTINCT FROM OLD\."workDate"/);assert.doesNotMatch(sql,/DROP|TRUNCATE|UPDATE "AttendanceRecord" SET/);assert.match(read('prisma/schema.prisma'),/requiredShiftSnapshot Json\?/);assert.match(read('prisma/migrations/20261122140000_monthly_close_database_guards/migration.sql'),/HR_MONTHLY_PERIOD_CLOSED/);
});

test('actual monthly preview reconciles approved corrected paid presence with same-day deficit, without changing stored totals',async()=>{
  const h=fixture();captureWeeklyBasis(h,[splitSegment('07:00:00','15:00:00',480)]);
  h.scheduled.events[0].occurredAt=at('2026-11-29','07:30:00');h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:00:00');
  const result=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);
  const row=result.deficitPreview.rows[1];assert.equal(row.status,'CALCULATED');assert.equal(row.detail.milliseconds.uncovered,30*60000);assert.deepEqual(row.detail.compensation,{eligibleOutside:60*60000,compensated:30*60000,remainingDeficit:0,remainingCandidateOvertime:30*60000,excludedOutside:0});assert.equal(result.totals.uncoveredMinutes,30);assert.deepEqual(h.calls,[]);
});
test('monthly compensation excludes outside-period and rest-day presence on overnight origin',async()=>{
  for(const endDate of ['2026-11-29','2026-11-30']){
    const h=fixture();h.records.splice(0);h.holidays.splice(0);h.period.endsAt=at(endDate,'00:00:00');
    h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-28'),startsAt:at('2026-11-28','22:00:00'),endsAt:at('2026-11-29','06:00:00'),requiredMinutes:480}]}];
    h.records.push({...h.scheduled,workDate:date('2026-11-28'),shiftAssignmentId:null,scheduledStartAt:at('2026-11-28','22:00:00'),scheduledEndAt:at('2026-11-29','06:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','22:30:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','07:00:00')}],workAllocation:null});
    const x=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,at('2026-11-30','00:00:00'));const row=x.deficitPreview.rows[0];assert.equal(row.status,'CALCULATED');assert.deepEqual(row.detail.compensation,{eligibleOutside:0,compensated:0,remainingDeficit:30*60000,remainingCandidateOvertime:0,excludedOutside:60*60000});
    const reconciled=x.scheduledOvertimeReconciliation.rows[0];assert.equal(reconciled.status,'OUT_OF_SCOPE');assert.equal(reconciled.detail.compensated,0);assert.equal(reconciled.detail.approvedOrdinaryOvertime,0);assert.equal(reconciled.detail.excludedOutsideDuty,endDate==='2026-11-29'?0:60*60000);
  }
});
test('outside-duty approved leave conflict withholds compensation even when check-in preceded leave',async()=>{
  const h=fixture();h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:00:00');h.db.leaveRequest.findMany=async()=>[{startAt:at('2026-11-29','15:30:00'),endAt:at('2026-11-29','16:00:00'),earlyReturn:null}];
  const x=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);assert.equal(x.deficitPreview.rows[1].status,'REVIEW_REQUIRED');assert.equal(x.deficitPreview.rows[1].detail,null);
});

test('mandatory holiday attendance never offsets deficit in ordinary compensation preview',async()=>{
  const h=fixture();h.records.splice(1);const record=h.allocated;record.requiredMinutes=480;record.workAllocation=null;record.exceptionalShiftId='exception';record.events=[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','07:30:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-28','16:00:00')}];
  h.db.exceptionalShift.findMany=async()=>[{id:'exception',employeeAssignmentId:'as',workDate:date('2026-11-28'),startsAt:at('2026-11-28','07:00:00'),endsAt:at('2026-11-28','15:00:00'),mandatory:true,status:'APPROVED',reviewedAt:at('2026-11-27','12:00:00'),reviewedByUserId:'hr'}];
  const x=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);const row=x.deficitPreview.rows[0];assert.equal(row.status,'CALCULATED');assert.deepEqual(row.detail.compensation,{eligibleOutside:0,compensated:0,remainingDeficit:30*60000,remainingCandidateOvertime:0,excludedOutside:60*60000});assert.equal(x.totals.holidayOvertimeMinutes,60);const reconciliation=x.scheduledOvertimeReconciliation.rows[0];assert.equal(reconciliation.status,'OUT_OF_SCOPE');assert.equal(reconciliation.detail.excludedOutsideDuty,60*60000);assert.equal(reconciliation.detail.compensated,0);assert.equal(reconciliation.detail.approvedOrdinaryOvertime,0);
});
test('outside shift presence overlapping a second origin duty cannot be consumed as compensation',async()=>{
  const h=fixture();h.records.splice(0);h.holidays.splice(0);
  h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-28'),startsAt:at('2026-11-28','22:00:00'),endsAt:at('2026-11-29','06:00:00'),requiredMinutes:480},splitSegment('07:00:00','15:00:00',480)]}];
  h.records.push({...h.scheduled,workDate:date('2026-11-28'),shiftAssignmentId:null,scheduledStartAt:at('2026-11-28','22:00:00'),scheduledEndAt:at('2026-11-29','06:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','22:30:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','08:00:00')}],workAllocation:null});
  const x=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);assert.equal(x.deficitPreview.rows[0].status,'REVIEW_REQUIRED');assert.equal(x.deficitPreview.rows[1].status,'REVIEW_REQUIRED');assert.equal(x.deficitPreview.rows[0].detail,null);
});

test('actual monthly reader exposes only pending ordinary surplus after compensation; saved totals remain untouched',async()=>{
  const h=fixture();captureWeeklyBasis(h,[splitSegment('07:00:00','15:00:00',480)]);
  h.scheduled.events[0].occurredAt=at('2026-11-29','07:30:00');h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:00:00');
  const reader=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
  const result=await reader('p','u',h.db,h.period.endsAt), pending=result.scheduledOvertimePreview.rows[1];
  assert.equal(result.scheduledOvertimePreview.previewOnly,true);assert.equal(result.scheduledOvertimePreview.rows[0].status,'OUT_OF_SCOPE');
  assert.equal(pending.status,'PENDING');assert.equal(pending.evidence.compensatedMilliseconds,30*60000);assert.equal(pending.evidence.candidateMilliseconds,30*60000);assert.equal(pending.evidence.maxApprovalMinutes,30);assert.match(pending.evidence.evidenceKey,/^[a-f0-9]{64}$/);
  assert.equal(result.totals.overtimeMinutes,0);assert.equal(result.totals.uncoveredMinutes,30);assert.deepEqual(h.calls,[]);
  const saved=await reader('p','u',h.db);assert.equal(saved.scheduledOvertimePreview,undefined);assert.deepEqual(saved.totals,result.totals);
  h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:15:00');const changed=await reader('p','u',h.db,h.period.endsAt);assert.notEqual(changed.scheduledOvertimePreview.rows[1].evidence.evidenceKey,pending.evidence.evidenceKey);
  h.scheduled.adjustments[0].status='PENDING';const unresolved=await reader('p','u',h.db,h.period.endsAt);assert.equal(unresolved.scheduledOvertimePreview.rows[1].status,'REVIEW_REQUIRED');assert.equal(unresolved.scheduledOvertimePreview.rows[1].evidence,null);
});

test('premium preview splits Thursday origin into Friday without duplicating duty, excludes paid break from night',async()=>{
 const h=fixture();h.holidays.splice(0);h.records.splice(0);
 h.period.startsAt=at('2026-11-26','00:00:00');h.period.endsAt=at('2026-11-28','00:00:00');
 h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-21'),segments:[{workDate:date('2026-11-26'),startsAt:at('2026-11-26','22:00:00'),endsAt:at('2026-11-27','06:00:00'),requiredMinutes:480}]}];
 h.records.push({...h.scheduled,workDate:date('2026-11-26'),shiftAssignmentId:null,scheduledStartAt:at('2026-11-26','22:00:00'),scheduledEndAt:at('2026-11-27','06:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-26','22:00:00')},{id:'bs',eventType:'BREAK_START',occurredAt:at('2026-11-27','02:00:00')},{id:'be',eventType:'BREAK_END',occurredAt:at('2026-11-27','02:30:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-27','07:00:00')}]});
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt), r=x.scheduledPremiumPreview.rows[0];assert.equal(r.status,'CALCULATED');assert.equal(r.workDate,'2026-11-26');assert.deepEqual(r.slices.map(s=>[s.dayKind,s.paidPresence/60000,s.inDutyPresence/60000,s.outsideDutyPresence/60000,s.nightNetWork/60000]),[['REGULAR',120,120,0,120],['FRIDAY',420,360,60,330]]);assert.equal(x.totals.requiredMinutes,480);assert.equal(x.deficitPreview.rows[0].detail.compensation.remainingCandidateOvertime,0);assert.deepEqual(h.calls,[]);
 const saved=await read('p','u',h.db);assert.equal(saved.scheduledPremiumPreview,undefined);assert.deepEqual(saved.totals,x.totals);
 h.holidays.push({date:date('2026-11-27'),isHoliday:true,isWorkingDayOverride:true});const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.scheduledPremiumPreview.rows[0].slices[1].dayKind,'OFFICIAL_HOLIDAY');
 h.holidays.push({...h.holidays[0]});const z=await read('p','u',h.db,h.period.endsAt);assert.equal(z.scheduledPremiumPreview.rows[0].status,'REVIEW_REQUIRED');assert.equal(z.scheduledPremiumPreview.rows[0].slices,null);
});
test('premium preview keeps zero-duty allocation separate and uses effective corrected paid time',async()=>{
 const h=fixture(), read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 h.scheduled.events[0].occurredAt=at('2026-11-29','07:30:00');h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:00:00');
 const x=await read('p','u',h.db,h.period.endsAt);assert.equal(x.scheduledPremiumPreview.rows.length,1);const r=x.scheduledPremiumPreview.rows[0];assert.equal(r.status,'CALCULATED');assert.equal(r.slices[0].paidPresence,510*60000);assert.equal(r.slices[0].netWork,450*60000);assert.equal(r.slices[0].outsideDutyPresence,60*60000);assert.equal(x.scheduledOvertimePreview.rows[1].evidence.candidateMilliseconds,30*60000);assert.equal(x.classifiedAllocation.presenceMinutes,540);
 h.scheduled.adjustments[0].status='PENDING';const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.scheduledPremiumPreview.rows[0].status,'REVIEW_REQUIRED');assert.equal(y.scheduledPremiumPreview.rows[0].slices,null);
});
test('premium preview withholds not elapsed and rejected attendance, never emits zero as valid',async()=>{
 const h=fixture(), read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,at('2026-11-29','12:00:00'));assert.equal(x.scheduledPremiumPreview.rows[0].status,'NOT_ELAPSED');assert.equal(x.scheduledPremiumPreview.rows[0].slices,null);
 h.scheduled.status='REJECTED';const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.scheduledPremiumPreview.rows[0].status,'REVIEW_REQUIRED');assert.equal(y.scheduledPremiumPreview.rows[0].slices,null);
});

test('premium preview attributes previous-origin carry to current civil period and explicit rest without extra duty',async()=>{
 const h=fixture();h.records.splice(0);h.holidays.splice(0);h.period.startsAt=at('2026-11-29','00:00:00');h.period.endsAt=at('2026-11-30','00:00:00');
 h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-28'),startsAt:at('2026-11-28','22:00:00'),endsAt:at('2026-11-29','06:00:00'),requiredMinutes:480}]}];
 h.records.push({...h.scheduled,workDate:date('2026-11-28'),shiftAssignmentId:null,scheduledStartAt:at('2026-11-28','22:00:00'),scheduledEndAt:at('2026-11-29','06:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','22:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','06:00:30')}]});
 const x=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,h.period.endsAt);assert.equal(x.totals.requiredMinutes,0);const r=x.scheduledPremiumPreview.rows[0];assert.equal(r.workDate,'2026-11-28');assert.equal(r.status,'CALCULATED');assert.deepEqual(r.slices.map(s=>[s.civilDate,s.dayKind,s.inDutyPresence,s.outsideDutyPresence,s.nightNetWork]),[['2026-11-29','REST_DAY',360*60000,30000,360*60000]]);assert.equal(x.scheduledOvertimeReconciliation.rows[0].status,'OUTSIDE_ORIGIN_PERIOD');assert.equal(x.scheduledOvertimeReconciliation.rows[0].detail.excludedOutsideDuty,30000);
});

test('actual monthly preview reconciles clean in-duty carry without inventing overtime or altering legacy totals',async()=>{
 const h=fixture();h.records.splice(0);h.holidays.splice(0);h.period.startsAt=at('2026-11-29','00:00:00');h.period.endsAt=at('2026-11-30','00:00:00');
 h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-28'),startsAt:at('2026-11-28','22:00:00'),endsAt:at('2026-11-29','06:00:00'),requiredMinutes:480}]}];
 h.records.push({...h.scheduled,workDate:date('2026-11-28'),shiftAssignmentId:null,scheduledStartAt:at('2026-11-28','22:00:00'),scheduledEndAt:at('2026-11-29','06:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','22:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','06:00:00')}]});
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const clean=await read('p','u',h.db,h.period.endsAt);assert.equal(clean.specialOvertimeEvidencePreview.rows[0].status,'NO_CANDIDATE');assert.equal(clean.finalCandidate.boundary.incomingDuty,360*60000);assert.equal(clean.finalCandidate.boundary.verified,true);assert.deepEqual(clean.finalCandidate.blockers,[]);assert.equal(clean.finalCandidate.approvedOvertime,0);assert.equal(clean.unifiedWorkPreview.origin.required,0);assert.equal(clean.unifiedWorkPreview.civil.REST_DAY.inDutyPresence,360*60000);assert.deepEqual(clean.totals,(await read('p','u',h.db)).totals);
 h.records[0].events[1].occurredAt=at('2026-11-29','06:30:00');const extra=await read('p','u',h.db,h.period.endsAt);assert.equal(extra.finalCandidate.boundary.incomingOutside,30*60000);assert.ok(extra.finalCandidate.blockers.includes('CROSS_PERIOD_OUTSIDE_DUTY'));assert.equal(extra.specialOvertimeEvidencePreview.rows[0].status,'EVIDENCE_READY');assert.equal(extra.specialOvertimeEvidencePreview.rows[0].evidence[0].candidateMilliseconds,30*60000);assert.deepEqual(h.calls,[]);
});

test('scheduled reconciliation reads actual immutable decisions once; compensation and classified zero-duty remain separate',async()=>{
 const h=fixture(), read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 h.scheduled.events[0].occurredAt=at('2026-11-29','07:30:00');h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:30:00');
 let reads=0;h.db.scheduledOvertimeDecision.findMany=async q=>{reads++;assert.equal(q.where.employeeUserId,'u');assert.deepEqual(q.where.workDate.in,[date('2026-11-28'),date('2026-11-29')]);return h.decisions;};
 const x=await read('p','u',h.db,h.period.endsAt), e=x.scheduledOvertimePreview.rows[1].evidence;
 assert.equal(reads,1);assert.equal(x.scheduledOvertimeReconciliation.rows[0].status,'UNDECIDED');assert.equal(x.scheduledOvertimeReconciliation.rows[0].detail.compensated,30*60000);assert.equal(x.scheduledOvertimeReconciliation.rows[0].detail.pendingOrdinaryOvertime,60*60000);
 h.decisions.push({periodId:'p',employeeUserId:'u',workDate:date('2026-11-29'),schemaVersion:1,evidenceKey:e.evidenceKey,candidateMilliseconds:e.candidateMilliseconds,compensatedMilliseconds:e.compensatedMilliseconds,excludedMilliseconds:e.excludedMilliseconds,approvedMinutes:20,rejectedMilliseconds:40*60000,status:'PARTIALLY_APPROVED',reviewerUserId:'hr',reason:'Reviewed actual work',decidedAt:h.period.endsAt,periodRevision:1});
 const y=await read('p','u',h.db,h.period.endsAt);assert.equal(reads,2);assert.deepEqual(y.scheduledOvertimeReconciliation.rows[0],{workDate:'2026-11-29',status:'RECORDED',detail:{rawOutsideDuty:90*60000,compensated:30*60000,pendingOrdinaryOvertime:0,approvedOrdinaryOvertime:20*60000,rejectedOrdinaryOvertime:40*60000,excludedOutsideDuty:0}});assert.deepEqual(y.classifiedAllocation,x.classifiedAllocation);assert.deepEqual(y.totals,x.totals);assert.deepEqual(h.calls,[]);
 const saved=await read('p','u',h.db);assert.equal(reads,2);assert.equal(saved.scheduledOvertimeReconciliation,undefined);assert.deepEqual(saved.totals,x.totals);
 h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:31:00');const z=await read('p','u',h.db,h.period.endsAt);assert.equal(z.scheduledOvertimeReconciliation.rows[0].status,'STALE');assert.equal(z.scheduledOvertimeReconciliation.rows[0].detail,null);assert.ok(z.reconciliationReview.issues.some(i=>i.code==='STALE_OVERTIME'&&i.workDate==='2026-11-29'));
 h.records.splice(1,1);const missing=await read('p','u',h.db,h.period.endsAt);assert.equal(missing.scheduledOvertimeReconciliation.rows[0].status,'STALE');
});

test('zero-duty premium preview uses corrected actual net night and keeps existing allocation separate',async()=>{
 const h=fixture();h.records.splice(1,1);h.db.employeeShiftSchedule.findMany=async()=>[];
 h.allocated.events=[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','21:00:30')},{id:'b',eventType:'BREAK_START',occurredAt:at('2026-11-29','02:00:00')},{id:'e',eventType:'BREAK_END',occurredAt:at('2026-11-29','02:30:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','07:00:00')}];
 h.allocated.adjustments=[{id:'c',status:'APPROVED',attendanceEventId:'o',proposedOccurredAt:at('2026-11-29','07:00:30'),reviewedAt:approvedAt}];
 h.allocated.approvedAt=at('2026-11-29','09:00:00');h.allocated.workAllocation={...h.allocated.workAllocation,approvedAt:h.allocated.approvedAt.toISOString(),days:[{date:'2026-11-28',dayKind:'OFFICIAL_HOLIDAY',availableMinutes:179,regularMinutes:60,overtimeMinutes:30,rejectedMinutes:89},{date:'2026-11-29',dayKind:'REGULAR',availableMinutes:420,regularMinutes:300,overtimeMinutes:60,rejectedMinutes:60}]};
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt), r=x.unscheduledPremiumPreview.rows[0];assert.equal(r.status,'CALCULATED');assert.equal(x.scheduledPremiumPreview.rows.length,0);assert.equal(x.scheduledOvertimeReconciliation.rows.length,0);
 assert.deepEqual(r.slices.map(s=>[s.civilDate,s.dayKind,s.paidPresence,s.nightNetWork,s.allocationStatus,s.allocation.overtimeMinutes,s.approvedNightNetWork]),[['2026-11-28','OFFICIAL_HOLIDAY',179*60000+30000,120*60000,'RECORDED',30,null],['2026-11-29','REGULAR',420*60000+30000,330*60000,'RECORDED',60,null]]);
 assert.equal(x.classifiedAllocation.presenceMinutes,599);const saved=await read('p','u',h.db);assert.equal(saved.unscheduledPremiumPreview,undefined);assert.deepEqual(saved.classifiedAllocation,x.classifiedAllocation);assert.deepEqual(saved.totals,x.totals);assert.deepEqual(h.calls,[]);
 h.period.startsAt=at('2026-11-29','00:00:00');const carry=await read('p','u',h.db,h.period.endsAt);assert.equal(carry.unscheduledPremiumPreview.rows[0].slices.length,1);assert.equal(carry.unscheduledPremiumPreview.rows[0].slices[0].nightNetWork,330*60000);assert.equal(carry.classifiedAllocation.presenceMinutes,420);
 h.db.leaveRequest.findMany=async()=>[{startAt:at('2026-11-29','03:00:00'),endAt:at('2026-11-29','04:00:00'),earlyReturn:null}];const conflict=await read('p','u',h.db,h.period.endsAt);assert.equal(conflict.unscheduledPremiumPreview.rows[0].status,'REVIEW_REQUIRED');assert.equal(conflict.unscheduledPremiumPreview.rows[0].slices,null);
});

test('zero-duty preview distinguishes pending raw night from invalid allocation and unresolved evidence',async()=>{
 const h=fixture(), read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 h.allocated.status='COMPLETED';h.allocated.approvedAt=null;h.allocated.approvedByUserId=null;h.allocated.workAllocation=null;
 const x=await read('p','u',h.db,h.period.endsAt);assert.equal(x.unscheduledPremiumPreview.rows[0].slices[0].allocationStatus,'PENDING');assert.equal(x.unscheduledPremiumPreview.rows[0].slices[0].allocation,null);
 h.allocated.status='APPROVED';const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.unscheduledPremiumPreview.rows[0].slices[0].allocationStatus,'REVIEW_REQUIRED');
 h.allocated.events.pop();const z=await read('p','u',h.db,h.period.endsAt);assert.equal(z.unscheduledPremiumPreview.rows[0].status,'REVIEW_REQUIRED');assert.equal(z.unscheduledPremiumPreview.rows[0].slices,null);
});

test('special overtime evidence uses actual scheduled special-day surplus, never zero-duty or ordinary compensation',async()=>{
 const h=fixture();h.records.splice(0);h.period.startsAt=at('2026-11-26','00:00:00');h.period.endsAt=at('2026-11-28','00:00:00');h.holidays.splice(0);
 h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-21'),segments:[{workDate:date('2026-11-26'),startsAt:at('2026-11-26','20:00:00'),endsAt:at('2026-11-27','02:00:00'),requiredMinutes:360}]}];
 h.records.push({...h.scheduled,workDate:date('2026-11-26'),requiredMinutes:360,shiftAssignmentId:null,scheduledStartAt:at('2026-11-26','20:00:00'),scheduledEndAt:at('2026-11-27','02:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-26','20:30:00')},{id:'b',eventType:'BREAK_START',occurredAt:at('2026-11-27','02:30:00')},{id:'e',eventType:'BREAK_END',occurredAt:at('2026-11-27','03:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-27','04:00:30')}]});
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt);const row=x.specialOvertimeEvidencePreview.rows[0];assert.equal(row.status,'EVIDENCE_READY');const e=row.evidence[0];assert.equal(e.dayKind,'FRIDAY');assert.equal(e.candidateMilliseconds,120*60000+30000);assert.equal(e.eligibleNightNetIntervals.length,2);assert.equal(x.deficitPreview.rows[0].detail.compensation.compensated,0);assert.equal(x.deficitPreview.rows[0].detail.compensation.remainingDeficit,30*60000);assert.equal(x.unscheduledPremiumPreview.rows.length,0);assert.ok(x.reconciliationReview.issues.some(i=>i.code==='SPECIAL_UNDECIDED'&&i.civilDate==='2026-11-27'));
 const decision={id:'sd',periodId:'p',employeeUserId:'u',recordId:'b',workDate:date('2026-11-26'),civilDate:date('2026-11-27'),reviewerUserId:'hr',periodRevision:1,evidenceKey:e.evidenceKey,dayKind:e.dayKind,selectedIntervals:[{startAt:at('2026-11-27','02:00:00').toISOString(),endAt:at('2026-11-27','03:00:00').toISOString()}],candidateMilliseconds:e.candidateMilliseconds,selectedMilliseconds:3600000,selectedNetMilliseconds:1800000,selectedNightNetMilliseconds:1800000,reason:'reviewed evidence',decidedAt:h.period.endsAt};
 h.db.specialOvertimeDecision.findMany=async()=>[decision];const decided=await read('p','u',h.db,h.period.endsAt);assert.equal(decided.specialOvertimeDecisionPreview.rows[0].state,'RECORDED');assert.equal(decided.unifiedWorkPreview.specialPending.FRIDAY,0);assert.equal(decided.finalCandidate.special.FRIDAY.approved,3600000);assert.equal(decided.finalCandidate.special.FRIDAY.approvedNightNet,1800000);assert.equal(decided.finalCandidate.special.FRIDAY.rejected,e.candidateMilliseconds-3600000);assert.equal(decided.finalCandidate.approvedOvertime,3600000);assert.ok(!decided.reconciliationReview.issues.some(i=>i.code==='SPECIAL_UNDECIDED'));assert.deepEqual(decided.totals,x.totals);
 decision.selectedNightNetMilliseconds++;const stale=await read('p','u',h.db,h.period.endsAt);assert.equal(stale.specialOvertimeDecisionPreview.rows[0].state,'STALE');assert.ok(stale.reconciliationReview.issues.some(i=>i.code==='SPECIAL_REVIEW'));assert.ok(stale.unifiedWorkPreview);assert.equal(stale.finalCandidate.totals.specialApproved,0);assert.ok(stale.finalCandidate.blockers.includes("UNRESOLVED_EVIDENCE"));h.db.specialOvertimeDecision.findMany=async()=>[];
 const saved=await read('p','u',h.db);assert.equal(saved.specialOvertimeEvidencePreview,undefined);assert.deepEqual(saved.totals,x.totals);assert.deepEqual(h.calls,[]);
 h.period.startsAt=at('2026-11-27','00:00:00');const carry=await read('p','u',h.db,h.period.endsAt);assert.equal(carry.specialOvertimeEvidencePreview.rows[0].status,'EVIDENCE_READY');assert.equal(carry.specialOvertimeEvidencePreview.rows[0].evidence[0].dayKind,'FRIDAY');
});

test('reconciliation review detects approved leave conflict, pending correction and unresolved return without altering persistence',async()=>{
 const h=fixture(), read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 h.scheduled.adjustments[0].status='PENDING';h.db.leaveRequest.findMany=async()=>[{startAt:at('2026-11-28','08:00:00'),endAt:at('2026-11-28','09:00:00'),earlyReturn:{status:'REVIEW_REQUIRED'}},{startAt:at('2026-11-28','08:30:00'),endAt:at('2026-11-28','10:00:00'),earlyReturn:null}];
 const x=await read('p','u',h.db,h.period.endsAt), issues=x.reconciliationReview.issues;
 assert.ok(issues.some(i=>i.code==='PENDING_CORRECTION'&&i.recordId==='b'));assert.ok(issues.some(i=>i.code==='LEAVE_PRESENCE_CONFLICT'&&i.recordId==='a'));assert.ok(issues.some(i=>i.code==='LEAVE_RETURN_REVIEW'));assert.ok(issues.some(i=>i.code==='OVERLAPPING_LEAVE'));
 const saved=await read('p','u',h.db);assert.equal(saved.reconciliationReview,undefined);assert.deepEqual(saved.totals,x.totals);assert.deepEqual(saved.classifiedAllocation,x.classifiedAllocation);assert.deepEqual(h.calls,[]);
});

test('unified preview separates origin obligation from civil paid presence and zero-duty decisions; legacy save untouched',async()=>{
 const h=fixture(), read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt), u=x.unifiedWorkPreview;
 assert.ok(u);assert.equal(u.previewOnly,true);assert.equal(u.payrollIntegrated,false);assert.equal(u.periodElapsed,true);
 assert.equal(u.origin.required,u.origin.inShiftPresence+u.origin.approvedLeave+u.origin.rawDeficit);assert.equal(u.origin.rawDeficit,u.origin.compensated+u.origin.remainingDeficit);
 const sum=k=>Object.values(u.civil).reduce((n,b)=>n+b[k],0);
 const slices=[...x.scheduledPremiumPreview.rows,...x.unscheduledPremiumPreview.rows].flatMap(r=>r.slices??[]);
 for(const k of ['paidPresence','netWork','nightNetWork','outsideDutyPresence','inDutyPresence'])assert.equal(sum(k),slices.reduce((n,s)=>n+s[k],0));
 const allocations=x.unscheduledPremiumPreview.rows.flatMap(r=>r.slices??[]).filter(s=>s.allocationStatus==='RECORDED');
 assert.equal(sum('allocatedOvertime'),allocations.reduce((n,s)=>n+s.allocation.overtimeMinutes*60000,0));
 assert.equal(u.reviewIssueCount,x.reconciliationReview.reviewIssueCount);assert.equal(u.notElapsedIssueCount,x.reconciliationReview.notElapsedIssueCount);
 const saved=await read('p','u',h.db);assert.equal(saved.unifiedWorkPreview,undefined);assert.deepEqual(saved.totals,x.totals);assert.deepEqual(saved.classifiedAllocation,x.classifiedAllocation);assert.deepEqual(h.calls,[]);
});
test('shared calendar uses approved corrected effective punches and personal endpoint returns only own calendar and aggregates',async()=>{
 const h=fixture();const p=h.load('modules/attendance/monthly-work-db.ts');const r=await p.previewMonthlyWorkFromDatabase('p','u',h.db,new Date('2026-11-30T12:00:00Z'));
 assert.equal(r.calendarPreview.days[1].exits[0],at('2026-11-29','15:00:00').toISOString());assert.equal(r.calendarPreview.days[0].entries[0],at('2026-11-28','07:00:10').toISOString());
 const jalali=h.load('modules/attendance/jalali-monthly-period.ts');const route=h.load('app/api/attendance/me/calendar/route.ts');const current=jalali.currentJalaliMonth();const bounds=jalali.getJalaliMonthBounds(current.year,current.month);h.period.startsAt=bounds.startsAt;h.period.endsAt=bounds.endsAt;
 let owner;const find=h.db.employeeAssignment.findMany;h.db.employeeAssignment.findMany=async args=>{owner=args.where.userId;return find(args);};const request=query=>({nextUrl:new URL('https://erp.test/api?'+query)});const q=`year=${current.year}&month=${current.month}`;
 h.db.deny=true;assert.equal((await route.GET(request(q))).status,401);h.db.deny=false;assert.equal((await route.GET(request(q+'&employeeUserId=foreign'))).status,400);
 const response=await route.GET(request(q));assert.equal(response.status,200);assert.equal(owner,'u');assert.equal(response.headers.get('cache-control'),'private, no-store');const body=await response.json();assert.deepEqual(Object.keys(body).sort(),['calendar','month','previewOnly','totals','year']);assert.equal(body.calendar.days.length,Math.round((+bounds.endsAt-+bounds.startsAt)/86400000));assert.equal(h.calls.some(c=>c[0]==='upsert'||c[0]==='lock'),false);
});

test('review snapshot stores exact clean candidate evidence only, hash ignores calculation clock and retains changed punches',async()=>{
 const h=fixture(), read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const snapshot=h.load('modules/attendance/monthly-review-snapshot.ts').buildReviewSnapshot;
 const scope={periodId:'p',employeeUserId:'u',periodRevision:1,firstDate:'2026-11-28',lastDate:'2026-11-29'};
 const first=await read('p','u',h.db,h.period.endsAt);assert.deepEqual(first.finalCandidate.blockers,[]);
 const one=snapshot(first,scope),two=snapshot(await read('p','u',h.db,new Date(+h.period.endsAt+60000)),scope);
 assert.equal(one.evidenceKey,two.evidenceKey);assert.equal(one.payload.reviewOnly,true);assert.equal(one.payload.payrollIntegrated,false);
 assert.equal(one.metrics.approvedOvertime,60*60000);assert.equal(one.metrics.compensated,0);
 assert.notEqual(snapshot(first,{...scope,periodRevision:2}).evidenceKey,one.evidenceKey);
 assert.throws(()=>snapshot(first,{...scope,firstDate:'2026-11-27'}));assert.throws(()=>snapshot(first,{...scope,employeeUserId:'other'}));
 const altered=structuredClone(first);altered.calendarPreview.days[0].entries[0]=at('2026-11-28','07:00:20').toISOString();assert.notEqual(snapshot(altered,scope).evidenceKey,one.evidenceKey);
 const changedPlan=structuredClone(first);changedPlan.reviewExactEvidence.plans[1].weeklyVersion=2;assert.notEqual(snapshot(changedPlan,scope).evidenceKey,one.evidenceKey);
 h.scheduled.status='COMPLETED';const pending=await read('p','u',h.db,h.period.endsAt);assert.throws(()=>snapshot(pending,scope),/Unapproved attendance/);
 assert.deepEqual(h.calls,[]);
});

test('review snapshot actual endpoint requires authorized HR, revalidates exact basis, saves once, and rolls back audit failure',async()=>{
 const h=fixture(), baseLoad=h.load;
 const month=baseLoad('modules/attendance/jalali-monthly-period.ts').getJalaliMonthBounds(1404,8);
 const dayKeys=[];for(let t=+month.startsAt+210*60000;t<+month.endsAt;t+=86400000)dayKeys.push(new Date(t).toISOString().slice(0,10));
 const scope={periodId:'p',employeeUserId:'u'};
 const state={period:{id:'p',status:'OPEN',revision:7,...month},saved:null,audit:[]};
 const controls={allowed:true,actor:'hr',pending:false,fail:false,changed:false};
 const calls=[];
 const db={attendanceMonthlyPeriod:{findUnique:async()=>state.period},employeeProfile:{findUnique:async()=>({hireDate:date('2024-01-01'),terminationDate:null})},leaveRequest:{findFirst:async()=>controls.pending?{id:'leave'}:null},monthlyWorkReviewSnapshot:{findFirst:async()=>state.saved?{id:state.saved.id,calculatedAt:state.saved.calculatedAt,payload:state.saved.payload,reviewerUserId:state.saved.reviewerUserId}:null,create:async({data})=>{state.saved={id:'snapshot',...data};calls.push('save');return {id:state.saved.id,calculatedAt:state.saved.calculatedAt};}},auditLog:{create:async({data})=>{if(controls.fail)throw Error('injected review audit');state.audit.push(data);}},$queryRaw:async(strings,...values)=>{calls.push(strings.join('?'));return [{id:values[0]}];},$transaction:async(fn,opts)=>{calls.push(opts.isolationLevel);const previous=structuredClone(state);try{return await fn(db);}catch(e){Object.assign(state,previous);throw e;}}};
 function preview(p,u,_tx,now){
  const dayRows=dayKeys.map((workDate,i)=>({workDate,required:controls.changed&&i===0?[{startAt:`${workDate}T07:00:00+03:30`,endAt:`${workDate}T08:00:00+03:30`}]:[],attendance:[],approvedLeave:[]}));
  const d=baseLoad('modules/attendance/daily-deficit-policy.ts').previewDailyDeficits(dayRows,now);
  const review={schemaVersion:1,previewOnly:true,asOf:now.toISOString(),issues:[],reviewIssueCount:0,notElapsedIssueCount:0};
  const empty={schemaVersion:1,previewOnly:true,rows:[]};
  const summary=baseLoad('modules/attendance/monthly-work-unified-preview.ts').buildUnifiedMonthlyPreview({asOf:now,periodEndsAt:month.endsAt,deficits:d.rows,scheduled:[],unscheduled:[],ordinary:[],special:[],review});
  const candidate=baseLoad('modules/attendance/monthly-final-candidate.ts').buildMonthlyFinalCandidate(summary,[]);
  return {periodId:p,employeeUserId:u,periodStatus:state.period.status,deficitPreview:d,unifiedWorkPreview:summary,reconciliationReview:review,finalCandidate:candidate,calendarPreview:{schemaVersion:1,days:dayKeys.map(date=>({date,entries:[],exits:[]}))},reviewRecordStates:[],reviewExactEvidence:{days:dayRows,plans:[],records:[],leaves:[]},scheduledDecisionHistory:[],scheduleEvidence:[],scheduledOvertimePreview:empty,scheduledOvertimeReconciliation:empty,scheduledPremiumPreview:empty,unscheduledPremiumPreview:empty,specialOvertimeDecisionPreview:empty};
 }
 class OvertimeError extends Error{constructor(message,status=409){super(message);this.status=status;}}
 const auth={assertSameOriginRequest:()=>{if(!controls.allowed)throw Error('denied');},authorizeGlobalRequest:async()=>{if(!controls.allowed)throw Error('denied');return {user:{id:controls.actor},assignmentId:null};}};
 const reviewer={OvertimeError,requireReviewer:async(_tx,actor,target)=>{if(actor.userId!=='hr'||actor.userId===target.employeeUserId)throw new OvertimeError('denied',403);}};
 const load=makeLoader(db,{'@/generated/prisma/client':{Prisma:{PrismaClientKnownRequestError:class extends Error{}}},'@/modules/auth/auth.middleware':auth,'@/modules/attendance/scheduled-overtime-service':reviewer,'./scheduled-overtime-service':reviewer,'./monthly-work-db':{previewMonthlyWorkFromDatabase:preview}});
 const route=load('app/api/attendance/hr/monthly/review-snapshot/route.ts');
 const get=()=>route.GET({nextUrl:new URL('https://erp.test/?'+new URLSearchParams(scope))});
 const post=body=>route.POST({text:async()=>JSON.stringify(body)});
 controls.allowed=false;assert.equal((await get()).status,403);controls.allowed=true;controls.actor='u';assert.equal((await get()).status,403);controls.actor='hr';
 let response=await get();assert.equal(response.status,200,await response.clone().text());const b=await response.json();assert.equal(b.reviewOnly,true);assert.equal(state.saved,null);assert.equal(response.headers.get('cache-control'),'private, no-store');
 const body={...scope,revision:b.revision,evidenceKey:b.evidenceKey};
 assert.equal((await post({...body,revision:6})).status,409);assert.equal((await post({...body,approvedOvertime:999})).status,400);
 controls.changed=true;assert.equal((await post(body)).status,409);controls.changed=false;
 controls.pending=true;assert.equal((await post(body)).status,409);controls.pending=false;
 controls.fail=true;assert.equal((await post(body)).status,500);assert.equal(state.saved,null);controls.fail=false;
 response=await post(body);assert.equal(response.status,200,await response.clone().text());assert.equal(state.saved.payload.reviewOnly,true);assert.equal(state.audit.length,1);assert.equal(state.period.revision,7);assert.equal(state.period.status,'OPEN');
 assert.equal((await post(body)).status,200);assert.equal(state.audit.length,1);state.period.status='CLOSED';assert.equal((await post(body)).status,409);assert.ok(calls.some(c=>c==='Serializable'));
});


test('HR preview fails closed when extended review fields are missing, never returning internal evidence', async()=>{
 const h=fixture();
 const full=await h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase('p','u',h.db,new Date('2026-12-01T00:00:00Z'));
 for(const missing of ['reviewRecordStates','reviewExactEvidence','scheduledDecisionHistory']) {
   const incomplete={...full};delete incomplete[missing];
   const load=makeLoader(h.db,{'@/modules/attendance/monthly-work-db':{previewMonthlyWorkFromDatabase:async()=>incomplete}});
   const response=await load('app/api/attendance/hr/monthly/preview/route.ts').GET({nextUrl:new URL('https://erp.test/?periodId=p&employeeUserId=u')});
   assert.equal(response.status,500);
   assert.equal(response.headers.get('cache-control'),'private, no-store');
   const body=await response.json();assert.deepEqual(Object.keys(body),['error']);
 }
 assert.equal(h.calls.every(c=>c[0]==='transaction'),true);
});

function batchFixture(){
 const h=fixture(), baseLoad=h.load;
 const month=baseLoad('modules/attendance/jalali-monthly-period.ts').getJalaliMonthBounds(1404,8);
 const dayKeys=[];for(let t=+month.startsAt+210*60000;t<+month.endsAt;t+=86400000)dayKeys.push(new Date(t).toISOString().slice(0,10));
 const people=['a','b','hr','new','former','future','old'].map(userId=>({userId,personnelCode:`code-${userId}`,user:{fullName:`Employee ${userId}`},hireDate:date(userId==='new'?dayKeys[1]:userId==='future'?'2026-12-01':'2024-01-01'),terminationDate:userId==='former'?date(dayKeys.at(-1)):userId==='old'?date('2024-12-01'):null}));
 const state={period:{id:'p',status:'OPEN',revision:7,...month},saved:[],audit:[]};
 const controls={actor:'hr',allow:true,hr:true,changed:new Set(),pending:new Set(),failOn:null,readError:false};const calls=[];
 const inRoster=p=>p.hireDate<new Date(+month.endsAt+210*60000)&&(!p.terminationDate||p.terminationDate>=new Date(+month.startsAt+210*60000));
 const db={attendanceMonthlyPeriod:{findUnique:async({where})=>where.id==='p'?state.period:null},employeeProfile:{findUnique:async({where})=>people.find(p=>p.userId===where.userId),count:async({where})=>{assert.equal(+where.hireDate.lt,+month.endsAt+210*60000);assert.equal(+where.OR[1].terminationDate.gte,+month.startsAt+210*60000);return people.filter(inRoster).length;},findMany:async({skip,take})=>people.filter(inRoster).sort((a,b)=>a.userId.localeCompare(b.userId)).slice(skip,skip+take)},leaveRequest:{findFirst:async({where})=>controls.pending.has(where.employeeUserId)?{id:'pending'}:null},monthlyWorkReviewSnapshot:{findFirst:async({where})=>state.saved.find(s=>Object.entries(where).every(([k,v])=>s[k]===v))??null,create:async({data})=>{const row={id:`s${state.saved.length+1}`,...data};state.saved.push(row);calls.push(['save',data.employeeUserId]);return row;}},auditLog:{create:async({data})=>{if(data.details.employeeUserId===controls.failOn)throw Error('injected batch audit');state.audit.push(data);}},$queryRaw:async(strings,...values)=>{calls.push([strings.join('?'),values[0]]);return [{id:values[0]}];},$transaction:async(fn,opts)=>{calls.push(['transaction',opts.isolationLevel]);const previous=structuredClone(state);try{return await fn(db);}catch(e){Object.assign(state,previous);throw e;}}};
 function preview(p,u,_tx,now){
  if(controls.readError)throw Error('injected read');
  const dayRows=dayKeys.map((workDate,i)=>({workDate,required:controls.changed.has(u)&&i===0?[{startAt:`${workDate}T07:00:00+03:30`,endAt:`${workDate}T08:00:00+03:30`}]:[],attendance:[],approvedLeave:[]}));
  const d=baseLoad('modules/attendance/daily-deficit-policy.ts').previewDailyDeficits(dayRows,now);
  const review={schemaVersion:1,previewOnly:true,asOf:now.toISOString(),issues:[],reviewIssueCount:0,notElapsedIssueCount:0};const empty={schemaVersion:1,previewOnly:true,rows:[]};
  const summary=baseLoad('modules/attendance/monthly-work-unified-preview.ts').buildUnifiedMonthlyPreview({asOf:now,periodEndsAt:month.endsAt,deficits:d.rows,scheduled:[],unscheduled:[],ordinary:[],special:[],review});
  const candidate=baseLoad('modules/attendance/monthly-final-candidate.ts').buildMonthlyFinalCandidate(summary,[]);
  return {periodId:p,employeeUserId:u,periodStatus:state.period.status,deficitPreview:d,unifiedWorkPreview:summary,reconciliationReview:review,finalCandidate:candidate,calendarPreview:{schemaVersion:1,days:dayKeys.map(date=>({date,entries:[],exits:[]}))},reviewRecordStates:[],reviewExactEvidence:{days:dayRows,plans:[],records:[],leaves:[],...((()=>{const e=baseLoad('modules/attendance/monthly-employment-scope.ts').monthlyEmploymentScope(people.find(p=>p.userId===u),dayKeys[0],dayKeys.at(-1));return e.boundary?{employment:e.evidence}:{};})())},scheduledDecisionHistory:[],scheduleEvidence:[],scheduledOvertimePreview:empty,scheduledOvertimeReconciliation:empty,scheduledPremiumPreview:empty,unscheduledPremiumPreview:empty,specialOvertimeDecisionPreview:empty};
 }
 class OvertimeError extends Error{constructor(message,status=409){super(message);this.status=status;}}
 const auth={assertSameOriginRequest:()=>{if(!controls.allow)throw Error('denied');},authorizeGlobalRequest:async()=>{if(!controls.allow)throw Error('denied');return {user:{id:controls.actor},assignmentId:null};}};
 const reviewer={OvertimeError,requireHrReviewer:async()=>{if(!controls.hr)throw new OvertimeError('denied',403);}};
 const load=makeLoader(db,{'@/generated/prisma/client':{Prisma:{PrismaClientKnownRequestError:class extends Error{}}},'@/modules/auth/auth.middleware':auth,'@/modules/attendance/scheduled-overtime-service':reviewer,'./scheduled-overtime-service':reviewer,'./monthly-work-db':{previewMonthlyWorkFromDatabase:preview}});
 const route=load('app/api/attendance/hr/monthly/review-batch/route.ts');
 const get=(query='periodId=p&page=1')=>route.GET({nextUrl:new URL('https://erp.test/?'+query)});
 const post=body=>route.POST({text:async()=>JSON.stringify(body)});
 const input=async()=>{const res=await get();assert.equal(res.status,200,await res.clone().text());const data=await res.json();return {periodId:'p',revision:data.revision,entries:data.rows.filter(x=>['READY','STALE'].includes(x.state)&&['a','b'].includes(x.employeeUserId)).map(x=>({employeeUserId:x.employeeUserId,evidenceKey:x.evidenceKey}))};};
 return {state,controls,calls,db,get,post,input,load};
}
test('batch review roster uses civil hire and termination dates, protects authorization and reports per-employee blockers without writes',async()=>{
 const f=batchFixture();f.controls.allow=false;assert.equal((await f.get()).status,403);f.controls.allow=true;f.controls.hr=false;assert.equal((await f.get()).status,403);f.controls.hr=true;
 for(const q of ['periodId=p&page=0','periodId=p&page=1&page=2','periodId=p&page=1&other=x'])assert.equal((await f.get(q)).status,400);
 f.controls.pending.add('b');const response=await f.get();assert.equal(response.status,200,await response.clone().text());assert.equal(response.headers.get('cache-control'),'private, no-store');const data=await response.json();assert.equal(data.total,5);assert.equal(data.canClose,false);assert.deepEqual(data.rows.map(x=>[x.employeeUserId,x.state]),[['a','READY'],['b','BLOCKED'],['former','READY'],['hr','SELF_REVIEW'],['new','READY']]);assert.equal(data.rows[0].metrics.required,0);assert.equal(data.rows[1].metrics,null);assert.equal(data.rows[1].evidenceKey,null);assert.equal(f.state.saved.length,0);assert.equal(f.state.audit.length,0);assert.equal((await f.get('periodId=p&page=2')).status,200);
 f.controls.readError=true;assert.equal((await f.get()).status,500);
});
test('batch locks sorted employees before period and stores matching snapshots once, with no period or payroll update',async()=>{
 const f=batchFixture(),input=await f.input();assert.equal(input.entries.length,2);input.entries.reverse();f.calls.length=0;
 const r=await f.post(input);assert.equal(r.status,200,await r.clone().text());const receipt=await r.json();assert.equal(receipt.payrollIntegrated,false);assert.deepEqual(receipt.rows.map(x=>x.employeeUserId),['a','b']);assert.equal(f.state.audit.length,2);assert.equal(f.state.saved.length,2);assert.equal(f.state.period.revision,7);assert.equal(f.state.period.status,'OPEN');assert.deepEqual(f.calls.filter(c=>c[0].includes('FOR UPDATE')).map(c=>c[1]),['a','b','p']);
 assert.equal((await f.post(input)).status,200);assert.equal(f.state.audit.length,2);assert.equal(f.state.saved.length,2);
 let data=await (await f.get()).json();assert.deepEqual(data.rows.slice(0,2).map(x=>x.state),['SAVED','SAVED']);
 f.controls.changed.add('b');data=await (await f.get()).json();assert.equal(data.rows[1].state,'STALE');assert.equal(data.rows[1].snapshotId,'s2');assert.equal(data.rows[1].metrics.required,3600000);
 const next=await f.input();assert.equal(next.entries.length,1);assert.equal((await f.post(next)).status,200);assert.equal(f.state.saved.length,3);assert.equal(f.state.saved[1].id,'s2');
});
test('batch validates entire selection before writes and rolls back every snapshot on audit failure',async()=>{
 const f=batchFixture(),input=await f.input();f.controls.changed.add('b');assert.equal((await f.post(input)).status,409);assert.equal(f.state.saved.length,0);assert.equal(f.calls.filter(c=>c[0]==='save').length,0);f.controls.changed.clear();
 f.controls.pending.add('b');assert.equal((await f.post(input)).status,409);f.controls.pending.clear();
 assert.equal((await f.post({...input,revision:6})).status,409);assert.equal((await f.post({...input,entries:[input.entries[0],input.entries[0]]})).status,400);assert.equal((await f.post({...input,entries:[{...input.entries[0],employeeUserId:'hr'}]})).status,403);
 f.controls.failOn='b';assert.equal((await f.post(input)).status,500);assert.equal(f.state.saved.length,0);assert.equal(f.state.audit.length,0);f.controls.failOn=null;
 f.state.period.status='CLOSED';assert.equal((await f.post(input)).status,409);assert.equal(f.state.saved.length,0);
});
test('current snapshot payload hash is revalidated; corrupt matching version is blocked and cannot be silently reused',async()=>{
 const f=batchFixture(),input=await f.input();assert.equal((await f.post(input)).status,200);f.state.saved[0].payload.summary.origin.required=123;
 const data=await (await f.get()).json();assert.equal(data.rows[0].state,'BLOCKED');assert.equal(data.rows[0].snapshotId,null);assert.equal((await f.post(input)).status,409);assert.equal(f.state.saved.length,2);assert.equal(f.state.audit.length,2);
});
test('batch response and receipt validate exact selected scope and do not permit legacy period close with review artifacts',async()=>{
 const f=batchFixture(),contract=f.load('modules/attendance/monthly-review-batch-contract.ts');const page=await (await f.get()).json();assert.equal(contract.parseReviewBatchPage(page,'p',7,1).rows.length,5);
 for(const change of [x=>x.revision=8,x=>x.canClose=true,x=>x.rows[1].employeeUserId=x.rows[0].employeeUserId,x=>x.rows[0].metrics.required=-1,x=>x.rows[0].evidenceKey=null,x=>x.rows[3].metrics=x.rows[0].metrics]){const bad=structuredClone(page);change(bad);assert.throws(()=>contract.parseReviewBatchPage(bad,'p',7,1));}
 const input=await f.input(),result=await (await f.post(input)).json();contract.parseReviewBatchReceipt(result,input);assert.throws(()=>contract.parseReviewBatchReceipt({...result,rows:[result.rows[0],result.rows[0]]},input));
 const route=read('app/api/attendance/hr/monthly/status/route.ts');assert.match(route,/if \(reviewSnapshot\) return fail/);assert.match(read('app/(erp)/hr/attendance/monthly/page.tsx'),/<MonthlyReviewBatch key=/);
});

test('personal calendar without a payroll period reads only own effective punches and never invents monthly totals',async()=>{
 const h=fixture(), jalali=h.load('modules/attendance/jalali-monthly-period.ts');
 const current=jalali.currentJalaliMonth(),bounds=jalali.getJalaliMonthBounds(current.year,current.month);
 const first=new Date(+bounds.startsAt+210*60000).toISOString().slice(0,10);
 h.db.attendanceMonthlyPeriod.findUnique=async()=>null;
 let query;h.db.attendanceRecord.findMany=async args=>{query=args;return [{events:[{id:'i',eventType:'CHECK_IN',occurredAt:bounds.startsAt}],adjustments:[{id:'c',status:'APPROVED',attendanceEventId:'i',proposedOccurredAt:bounds.startsAt,reviewedAt:bounds.startsAt}]}]};
 const route=h.load('app/api/attendance/me/calendar/route.ts');
 const result=await route.GET({nextUrl:new URL(`https://erp.test/api?year=${current.year}&month=${current.month}`)});assert.equal(result.status,200);
 const body=await result.json();assert.equal(body.totals,null);assert.deepEqual(query.where.employeeAssignment,{userId:'u'});assert.equal(body.calendar.days[0].date,first);assert.deepEqual(body.calendar.days[0].entries,[bounds.startsAt.toISOString()]);assert.equal(body.calendar.days.length,(+bounds.endsAt-+bounds.startsAt)/86400000);assert.deepEqual(Object.keys(body).sort(),['calendar','month','previewOnly','totals','year']);assert.equal(h.calls.length,1);assert.equal(h.calls[0][1].isolationLevel,'RepeatableRead');
});

test('whole-period readiness reads all eligible employees in one snapshot, detects stale and corrupt versions and never closes',async()=>{
 const f=batchFixture(),q='periodId=p&mode=readiness',contract=f.load('modules/attendance/monthly-review-batch-contract.ts');
 f.controls.hr=false;assert.equal((await f.get(q)).status,403);f.controls.hr=true;
 assert.equal((await f.get(q+'&page=1')).status,400);
 const first=await (await f.get(q)).json();assert.deepEqual(first.counts,{READY:4,SAVED:0,STALE:0,BLOCKED:0,SELF_REVIEW:1});assert.equal(first.allCurrent,false);assert.equal(f.state.saved.length,0);assert.equal(f.state.audit.length,0);assert.equal(first.canClose,false);assert.equal(f.calls.at(-1)[1],'RepeatableRead');
 const input=await f.input();assert.equal((await f.post(input)).status,200);
 const original=f.db.employeeProfile.findMany;f.db.employeeProfile.count=async()=>2;f.db.employeeProfile.findMany=async args=>(await original(args)).filter(e=>['a','b'].includes(e.userId));
 const ready=await (await f.get(q)).json();assert.equal(ready.allCurrent,true);assert.equal(ready.counts.SAVED,2);assert.equal(ready.canClose,false);assert.equal(contract.parsePeriodReviewReadiness(ready,'p',7).total,2);assert.throws(()=>contract.parsePeriodReviewReadiness({...ready,canClose:true},'p',7));assert.throws(()=>contract.parsePeriodReviewReadiness({...ready,counts:{...ready.counts,SAVED:1}},'p',7));
 f.controls.changed.add('b');const stale=await (await f.get(q)).json();assert.equal(stale.allCurrent,false);assert.equal(stale.counts.STALE,1);f.state.saved[0].payload.summary.origin.required=123;assert.equal((await (await f.get(q)).json()).counts.BLOCKED,1);
 f.db.employeeProfile.count=async()=>101;assert.equal((await f.get(q)).status,409);f.db.employeeProfile.count=async()=>3;assert.equal((await f.get(q)).status,409);assert.equal(f.state.period.status,'OPEN');assert.equal(f.state.audit.length,2);
});

test('actual monthly engine retires ordinary history only on verified zero capacity, preserves compensation and old decision',async()=>{
 const h=fixture(),read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 h.scheduled.events[0].occurredAt=at('2026-11-29','07:30:00');h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','16:30:00');
 const x=await read('p','u',h.db,h.period.endsAt), e=x.scheduledOvertimePreview.rows[1].evidence;
 const prior={id:'old',previousDecisionId:null,periodId:'p',employeeUserId:'u',workDate:date('2026-11-29'),schemaVersion:1,evidenceKey:e.evidenceKey,candidateMilliseconds:e.candidateMilliseconds,compensatedMilliseconds:e.compensatedMilliseconds,excludedMilliseconds:e.excludedMilliseconds,approvedMinutes:20,rejectedMilliseconds:40*60000,status:'PARTIALLY_APPROVED',reviewerUserId:'hr',reason:'Reviewed actual work',decidedAt:h.period.endsAt,periodRevision:1};h.decisions.push(prior);
 h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','15:30:00');const stale=await read('p','u',h.db,h.period.endsAt), row=stale.scheduledOvertimePreview.rows[1];assert.equal(row.status,'ZERO_CAPACITY');assert.equal(row.evidence.candidateMilliseconds,0);assert.equal(stale.scheduledOvertimeReconciliation.rows[0].status,'STALE');
 h.decisions.push({...prior,id:'new',previousDecisionId:'old',periodRevision:2,evidenceKey:row.evidence.evidenceKey,candidateMilliseconds:0,compensatedMilliseconds:row.evidence.compensatedMilliseconds,excludedMilliseconds:row.evidence.excludedMilliseconds,approvedMinutes:0,rejectedMilliseconds:0,status:'REJECTED'});
 const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.scheduledOvertimeReconciliation.rows[0].status,'RECORDED');assert.equal(y.scheduledOvertimeReconciliation.rows[0].detail.approvedOrdinaryOvertime,0);assert.equal(y.scheduledOvertimeReconciliation.rows[0].detail.compensated,30*60000);assert.ok(!y.reconciliationReview.issues.some(i=>i.code==='STALE_OVERTIME'));assert.equal(h.decisions[0].approvedMinutes,20);assert.deepEqual(h.calls,[]);
 h.scheduled.adjustments[0].proposedOccurredAt=at('2026-11-29','15:29:00');const changed=await read('p','u',h.db,h.period.endsAt);assert.equal(changed.scheduledOvertimeReconciliation.rows[0].status,'STALE');
});

test('actual monthly special history retires only a verified zero slice and preserves night and deficit separation',async()=>{
 const h=fixture();h.records.splice(0);h.period.startsAt=at('2026-11-26','00:00:00');h.period.endsAt=at('2026-11-28','00:00:00');h.holidays.splice(0);
 h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-21'),segments:[{workDate:date('2026-11-26'),startsAt:at('2026-11-26','20:00:00'),endsAt:at('2026-11-27','02:00:00'),requiredMinutes:360}]}];
 h.records.push({...h.scheduled,workDate:date('2026-11-26'),requiredMinutes:360,shiftAssignmentId:null,scheduledStartAt:at('2026-11-26','20:00:00'),scheduledEndAt:at('2026-11-27','02:00:00'),adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-26','20:30:00')},{id:'b',eventType:'BREAK_START',occurredAt:at('2026-11-27','02:30:00')},{id:'e',eventType:'BREAK_END',occurredAt:at('2026-11-27','03:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-27','04:00:30')}]});
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt),e=x.specialOvertimeEvidencePreview.rows[0].evidence[0];
 const prior={id:'sd',periodId:'p',employeeUserId:'u',recordId:'b',workDate:date('2026-11-26'),civilDate:date('2026-11-27'),reviewerUserId:'hr',periodRevision:1,evidenceKey:e.evidenceKey,dayKind:e.dayKind,selectedIntervals:[],candidateMilliseconds:e.candidateMilliseconds,selectedMilliseconds:0,selectedNetMilliseconds:0,selectedNightNetMilliseconds:0,reason:'reviewed evidence',decidedAt:h.period.endsAt};
 const decisions=[prior];h.db.specialOvertimeDecision.findMany=async()=>decisions;
 h.records[0].events=[h.records[0].events[0],{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-27','02:00:00')}];
 const stale=await read('p','u',h.db,h.period.endsAt),r=stale.specialOvertimeDecisionPreview.rows[0];assert.equal(r.state,'STALE');assert.equal(r.evidence.candidateMilliseconds,0);assert.equal(r.evidence.dayKind,'FRIDAY');
 decisions.push({...prior,id:'new',periodRevision:2,evidenceKey:r.evidence.evidenceKey,candidateMilliseconds:0});
 const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.specialOvertimeDecisionPreview.rows[0].state,'RECORDED');assert.equal(y.finalCandidate.approvedOvertime,0);assert.equal(y.finalCandidate.special.FRIDAY.approvedNightNet,0);assert.equal(y.deficitPreview.rows[0].detail.compensation.remainingDeficit,30*60000);assert.ok(!y.reconciliationReview.issues.some(i=>i.code==='SPECIAL_REVIEW'));assert.equal(decisions[0].candidateMilliseconds,e.candidateMilliseconds);
 h.records[0].events[1].occurredAt=at('2026-11-26','23:00:00');const missing=await read('p','u',h.db,h.period.endsAt);assert.equal(missing.specialOvertimeDecisionPreview.rows[0].state,'STALE');assert.equal(missing.specialOvertimeDecisionPreview.rows[0].evidence,null);
});

 test('cross-period overtime is credited only in the receiving month; exact destination decision releases origin blocker and stale evidence reblocks both',async()=>{
  for(const regular of [true,false]){
   const h=fixture();h.records.splice(0);h.holidays.splice(0);
   const source={...h.period,id:'p',startsAt:at('2026-11-28','00:00:00'),endsAt:at('2026-11-29','00:00:00')},dest={...h.period,id:'q',startsAt:source.endsAt,endsAt:at('2026-11-30','00:00:00')};
   h.db.attendanceMonthlyPeriod.findUnique=async({where})=>where.id==='p'?source:dest;
   h.db.attendanceMonthlyPeriod.findMany=async({where})=>where.startsAt?.getTime()===+dest.startsAt?[dest]:[];
   const shift={workDate:date('2026-11-28'),startsAt:at('2026-11-28','22:00:00'),endsAt:at('2026-11-29','06:00:00'),requiredMinutes:480};
   h.db.employeeShiftSchedule.findMany=async()=>[{id:'week',version:1,weekStartDate:date('2026-11-28'),segments:[shift,...(regular?[{workDate:date('2026-11-29'),startsAt:at('2026-11-29','12:00:00'),endsAt:at('2026-11-29','20:00:00'),requiredMinutes:480}]:[])]}];
   h.records.push({...h.scheduled,workDate:shift.workDate,shiftAssignmentId:null,scheduledStartAt:shift.startsAt,scheduledEndAt:shift.endsAt,adjustments:[],events:[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','22:30:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','06:30:00')}]});
   const history=[];h.db.specialOvertimeDecision.findMany=async({where})=>history.filter(d=>d.periodId===where.periodId);
   const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase,now=dest.endsAt;
   const a=await read('p','u',h.db,now),b=await read('q','u',h.db,now);
   assert.equal(a.finalCandidate.boundary.outgoingOutside,30*60000);assert.ok(a.finalCandidate.blockers.includes('CROSS_PERIOD_OUTSIDE_DUTY'));
   assert.equal(a.deficitPreview.rows[0].detail.compensation.remainingDeficit,30*60000);
   const e=b.specialOvertimeDecisionPreview.rows[0].evidence;assert.equal(e.dayKind,regular?'REGULAR':'REST_DAY');assert.equal(e.candidateMilliseconds,30*60000);
   history.push({id:'carry',periodId:'q',employeeUserId:'u',recordId:'b',workDate:shift.workDate,civilDate:date('2026-11-29'),reviewerUserId:'hr',periodRevision:1,evidenceKey:e.evidenceKey,dayKind:e.dayKind,selectedIntervals:e.eligiblePaidIntervals,candidateMilliseconds:e.candidateMilliseconds,selectedMilliseconds:e.candidateMilliseconds,selectedNetMilliseconds:e.candidateMilliseconds,selectedNightNetMilliseconds:0,reason:'reviewed carry',decidedAt:now});
   const c=await read('p','u',h.db,now),d=await read('q','u',h.db,now);
   assert.equal(c.finalCandidate.boundary.outgoingResolved,30*60000);assert.equal(d.finalCandidate.boundary.incomingResolved,30*60000);assert.equal(c.finalCandidate.approvedOvertime,0);assert.equal(d.finalCandidate.approvedOvertime,30*60000);assert.ok(!c.finalCandidate.blockers.includes('CROSS_PERIOD_OUTSIDE_DUTY'));assert.ok(!d.finalCandidate.blockers.includes('CROSS_PERIOD_OUTSIDE_DUTY'));assert.equal(c.deficitPreview.rows[0].detail.compensation.remainingDeficit,30*60000);assert.equal(c.reviewExactEvidence.outgoingProof[0].decision.id,'carry');
   const parser=h.load('modules/attendance/monthly-final-candidate-view.ts').parseFinalCandidate;assert.equal(parser(d.finalCandidate,d.unifiedWorkPreview).approvedOvertime,30*60000);
   // Explicit rejection also resolves the boundary, without crediting any extra time.
   history[0].selectedIntervals=[];history[0].selectedMilliseconds=0;history[0].selectedNetMilliseconds=0;
   const rejectedA=await read('p','u',h.db,now),rejectedB=await read('q','u',h.db,now);assert.equal(rejectedA.finalCandidate.boundary.outgoingResolved,30*60000);assert.equal(rejectedB.finalCandidate.boundary.incomingResolved,30*60000);assert.equal(rejectedB.finalCandidate.approvedOvertime,0);
   h.records[0].events[1].occurredAt=at('2026-11-29','06:31:00');const staleA=await read('p','u',h.db,now),staleB=await read('q','u',h.db,now);assert.ok(staleA.finalCandidate.blockers.includes('CROSS_PERIOD_OUTSIDE_DUTY'));assert.ok(staleB.finalCandidate.blockers.includes('CROSS_PERIOD_OUTSIDE_DUTY'));assert.equal(staleB.finalCandidate.approvedOvertime,0);assert.deepEqual(h.calls,[]);
  }
 });

test('partial employment keeps complete calendar, does not invent absence before hire or after termination, and binds evidence',async()=>{
 const h=fixture();h.records.splice(0);h.holidays.splice(0);h.db.employeeShiftSchedule.findMany=async()=>[];
 h.db.shiftAssignment.findMany=async()=>[recurring('co','COMPANY',[shiftDay(0,420,900),shiftDay(1,420,900)])];
 const profile={hireDate:date('2026-11-29'),terminationDate:null};h.db.employeeProfile.findUnique=async()=>profile;
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt);
 assert.equal(x.deficitPreview.rows[0].status,'NO_OBLIGATION');assert.equal(x.deficitPreview.rows[1].detail.milliseconds.required,480*60000);
 assert.equal(x.unifiedWorkPreview.origin.remainingDeficit,480*60000);assert.equal(x.reviewExactEvidence.employment.hireDate,'2026-11-29');assert.equal(x.calendarPreview.days.length,2);
 const snapshot=h.load('modules/attendance/monthly-review-snapshot.ts').buildReviewSnapshot;
 const scope={periodId:'p',employeeUserId:'u',periodRevision:1,firstDate:'2026-11-28',lastDate:'2026-11-29'};
 const s=snapshot(x,scope);assert.equal(s.payload.evidence.exact.employment.hireDate,'2026-11-29');
 const forged=structuredClone(x);forged.reviewExactEvidence.employment.hireDate='2026-11-30';assert.throws(()=>snapshot(forged,scope),/Invalid employment evidence/);
 profile.hireDate=date('2026-11-28');profile.terminationDate=date('2026-11-28');
 const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.deficitPreview.rows[0].detail.milliseconds.required,480*60000);assert.equal(y.deficitPreview.rows[1].status,'NO_OBLIGATION');assert.notEqual(snapshot(y,scope).evidenceKey,s.evidenceKey);
 const legacy=await read('p','u',h.db);assert.equal(legacy.totals.requiredMinutes,960);assert.deepEqual(h.calls,[]);
});
test('contradictory historical attendance, leave and explicit shifts outside employment fail closed',async()=>{
 const h=fixture();h.db.employeeProfile.findUnique=async()=>({hireDate:date('2026-11-29'),terminationDate:null});
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt);assert.equal(x.deficitPreview.rows[0].status,'REVIEW_REQUIRED');assert.equal(x.unscheduledPremiumPreview.rows[0].status,'REVIEW_REQUIRED');assert.ok(x.finalCandidate===null||x.finalCandidate.blockers.includes('UNRESOLVED_EVIDENCE'));
 h.records.splice(0);h.db.leaveRequest.findMany=async()=>[{startAt:at('2026-11-28','08:00:00'),endAt:at('2026-11-28','09:00:00'),earlyReturn:null}];
 const y=await read('p','u',h.db,h.period.endsAt);assert.equal(y.deficitPreview.rows[0].status,'REVIEW_REQUIRED');
 h.db.leaveRequest.findMany=async()=>[];h.db.employeeShiftSchedule.findMany=async()=>[{id:'w',version:1,weekStartDate:date('2026-11-28'),segments:[{workDate:date('2026-11-28'),startsAt:at('2026-11-28','07:00:00'),endsAt:at('2026-11-28','15:00:00'),requiredMinutes:480}]}];
 const z=await read('p','u',h.db,h.period.endsAt);assert.equal(z.deficitPreview.rows[0].status,'REVIEW_REQUIRED');assert.deepEqual(h.calls,[]);
});

test('actual monthly reader proves full zero-duty night allocation while retaining paid break, legacy report and partial ambiguity',async()=>{
 const h=fixture();h.records.splice(1,1);h.db.employeeShiftSchedule.findMany=async()=>[];
 h.allocated.events=[{id:'i',eventType:'CHECK_IN',occurredAt:at('2026-11-28','20:00:00')},{id:'b',eventType:'BREAK_START',occurredAt:at('2026-11-28','22:30:00')},{id:'e',eventType:'BREAK_END',occurredAt:at('2026-11-28','23:00:00')},{id:'o',eventType:'CHECK_OUT',occurredAt:at('2026-11-29','04:00:00')}];
 h.allocated.approvedAt=at('2026-11-29','09:00:00');h.allocated.workAllocation={...h.allocated.workAllocation,approvedAt:h.allocated.approvedAt.toISOString(),days:[{date:'2026-11-28',dayKind:'OFFICIAL_HOLIDAY',availableMinutes:240,regularMinutes:0,overtimeMinutes:240,rejectedMinutes:0},{date:'2026-11-29',dayKind:'REGULAR',availableMinutes:240,regularMinutes:240,overtimeMinutes:0,rejectedMinutes:0}]};
 const read=h.load('modules/attendance/monthly-work-db.ts').previewMonthlyWorkFromDatabase;
 const x=await read('p','u',h.db,h.period.endsAt);
 assert.deepEqual(x.unifiedWorkPreview.quantityNightExact,{ordinary:0,allocatedRegular:240*60000,allocatedOvertime:90*60000});
 assert.equal(x.finalCandidate.totals.actualNightNetWork,330*60000);assert.equal(x.finalCandidate.totals.paidPresence,480*60000);assert.equal(x.finalCandidate.approvedOvertime,240*60000);assert.ok(!x.finalCandidate.blockers.includes('QUANTITY_ONLY_NIGHT_ALLOCATION'));
 assert.deepEqual(x.totals,(await read('p','u',h.db)).totals);
 h.allocated.workAllocation.days[0].overtimeMinutes=120;h.allocated.workAllocation.days[0].rejectedMinutes=120;
 const y=await read('p','u',h.db,h.period.endsAt);assert.deepEqual(y.unifiedWorkPreview.quantityNightExact,{ordinary:0,allocatedRegular:240*60000,allocatedOvertime:null});assert.ok(y.finalCandidate.blockers.includes('QUANTITY_ONLY_NIGHT_ALLOCATION'));assert.deepEqual(h.calls,[]);
});


test('final worktime release validates full roster and current review snapshots, preserves history and refuses stale export',async()=>{
 const f=batchFixture();const find=f.db.employeeProfile.findMany;f.db.employeeProfile.count=async()=>2;f.db.employeeProfile.findMany=async args=>(await find(args)).filter(e=>['a','b'].includes(e.userId));
 const create=f.db.auditLog.create;f.db.auditLog.findMany=async()=>f.state.audit.filter(a=>a.action==='MONTHLY_WORK_FINAL_RELEASE_V1');
 const query=f.db.$queryRaw;let guardEnabled=true;f.db.$queryRaw=async(strings,...values)=>strings.join('?').includes('pg_catalog.pg_trigger')?[{enabled:guardEnabled}]:query(strings,...values);
 f.db.auditLog.create=async args=>{if(args.data.action!=='MONTHLY_WORK_FINAL_RELEASE_V1')return create(args);if(f.controls.failOn==='release')throw Error('injected final release');const row={...args.data,id:`release-${f.state.audit.length}`,createdAt:new Date()};f.state.audit.push(row);return row;};
 const route=f.load('app/api/attendance/hr/monthly/final-release/route.ts');
 const get=(q='periodId=p')=>route.GET({nextUrl:new URL('https://erp.test/?'+q)}),post=input=>route.POST({text:async()=>JSON.stringify(input)});
 f.controls.allow=false;assert.equal((await get()).status,403);f.controls.allow=true;f.controls.hr=false;assert.equal((await get()).status,403);f.controls.hr=true;
 assert.equal((await get('periodId=p&periodId=p')).status,400);guardEnabled=false;assert.equal((await get()).status,409);guardEnabled=true;assert.equal((await (await get()).json()).state,'BLOCKED');assert.equal((await get('periodId=p&mode=export')).status,409);
 const selected=await f.input();assert.equal((await f.post(selected)).status,200);const ready=await (await get()).json();assert.equal(ready.state,'READY');assert.equal(ready.count,2);assert.equal(ready.sourceLocked,false);
 f.controls.failOn='release';assert.equal((await post(ready.input)).status,500);assert.equal((await f.db.auditLog.findMany()).length,0);f.controls.failOn=null;
 f.controls.changed.add('b');assert.equal((await post(ready.input)).status,409);assert.equal((await f.db.auditLog.findMany()).length,0);f.controls.changed.clear();
 f.calls.length=0;const saved=await post(ready.input);assert.equal(saved.status,200,await saved.clone().text());const receipt=await saved.json();assert.equal(receipt.worktimeFinalized,true);assert.equal(receipt.sourceLocked,false);assert.equal(receipt.sequence,1);assert.deepEqual(f.calls.filter(c=>c[0].includes('FOR UPDATE')).map(c=>c[1]),['a','b','p']);assert.equal(f.state.period.status,'OPEN');assert.equal(f.state.period.revision,7);
 assert.equal((await (await post(ready.input)).json()).releaseId,receipt.releaseId);assert.equal((await f.db.auditLog.findMany()).length,1);
 const current=await (await get()).json();assert.equal(current.state,'CURRENT');const exported=await (await get('periodId=p&mode=export')).json();assert.equal(exported.unit,'milliseconds');assert.equal(exported.worktime.length,2);assert.equal(exported.worktime[0].employeeUserId,'a');assert.equal(exported.worktime[0].origin.compensated,0);assert.equal('evidence' in exported.worktime[0],false);assert.equal('calendar' in exported.worktime[0],false);
 f.controls.changed.add('b');assert.equal((await (await get()).json()).state,'STALE');assert.equal((await get('periodId=p&mode=export')).status,409);const newInput=await f.input();assert.equal((await f.post(newInput)).status,200);const next=await (await get()).json();assert.equal(next.state,'READY');assert.equal(next.input.previousReleaseId,receipt.releaseId);assert.equal((await post({...next.input,previousReleaseId:null})).status,409);const second=await (await post(next.input)).json();assert.equal(second.sequence,2);assert.notEqual(second.releaseId,receipt.releaseId);assert.equal((await f.db.auditLog.findMany()).length,2);
 const contract=f.load('modules/attendance/monthly-final-release-contract.ts');assert.equal(contract.parseFinalReleaseStatus(await (await get()).json(),'p',7).state,'CURRENT');assert.throws(()=>contract.parseFinalReleaseReceipt({...second,sourceLocked:true},'p',7));assert.throws(()=>contract.parseFinalReleaseBasis({schemaVersion:1,periodId:'p',revision:7,entries:[{employeeUserId:'a',snapshotId:'x',evidenceKey:'a'.repeat(64)},{employeeUserId:'a',snapshotId:'y',evidenceKey:'b'.repeat(64)}]}));
 f.state.audit.find(x=>x.id===second.releaseId).details.basis.entries[0].evidenceKey='f'.repeat(64);assert.equal((await get()).status,409);assert.equal((await get('periodId=p&mode=export')).status,409);
});
