import test from "node:test";
import assert from "node:assert/strict";
import { resolveRequiredShift, type PrimaryAssignment, type RecurringShift, type ShiftDay, type WeeklySchedule } from "../modules/attendance/required-shift-policy";
const date = (d: string) => new Date(`${d}T00:00:00Z`);
const local = (d: string, t: string) => new Date(`${d}T${t}:00+03:30`);
const primary: PrimaryAssignment = {id:"a",organizationUnitId:"u",isPrimary:true,assignmentType:"PRIMARY",status:"ACTIVE",startDate:date("2026-01-01"),endDate:null};
function day(dayOfWeek=0,startMinute=420,endMinute=900,dayType="NORMAL"): ShiftDay { return {dayOfWeek,startMinute,endMinute,dayType,isWorkingDay:true,requiredMinutes:(endMinute-startMinute+1440)%1440}; }
function shift(targetType:string,days:ShiftDay[],extra:Partial<RecurringShift>={}): RecurringShift {return {id:targetType,targetType,employeeAssignmentId:targetType==="EMPLOYEE"?"a":null,organizationUnitId:targetType==="UNIT"?"u":null,validFrom:date("2026-01-01"),validTo:null,isActive:true,shift:{isActive:true,days},...extra};}
type Input = Parameters<typeof resolveRequiredShift>[0];
function resolve(extra: Partial<Input> = {}) { return resolveRequiredShift({date:date("2026-11-28"),schedules:[],assignments:[primary],shifts:[],holidays:[],...extra}); }
const company=shift("COMPANY",[day()]);

test("real company, unit, employee precedence independent of ordering, unrelated targets excluded",()=>{
  const unit=shift("UNIT",[day(0,480,900)]), employee=shift("EMPLOYEE",[day(0,540,900)]);
  const foreign=shift("EMPLOYEE",[day()],{id:"foreign",employeeAssignmentId:"foreign"});
  assert.equal(resolve({shifts:[foreign,company]}).requiredMinutes,480);
  assert.equal(resolve({shifts:[company,unit,foreign]}).requiredMinutes,420);
  const result=resolve({shifts:[company,employee,unit,foreign]});assert.equal(result.requiredMinutes,360);assert.equal(result.source,"EMPLOYEE");
  assert.deepEqual(resolve({shifts:[unit,foreign,employee,company]}),result);
});
test("effective validity endpoints inclusive, inactive assignment and inactive shift never selected",()=>{
  const unit=shift("UNIT",[day(0,480,900)],{validFrom:date("2026-11-28"),validTo:date("2026-11-28")});
  assert.equal(resolve({shifts:[company,unit]}).source,"UNIT");
  assert.equal(resolve({shifts:[company,{...unit,validFrom:date("2026-11-29")}]}).source,"COMPANY");
  assert.equal(resolve({shifts:[company,{...unit,validTo:date("2026-11-27")}]}).source,"COMPANY");
  assert.equal(resolve({shifts:[company,{...unit,isActive:false}]}).source,"COMPANY");
  assert.equal(resolve({shifts:[company,{...unit,shift:{...unit.shift,isActive:false}}]}).source,"COMPANY");
});
test("explicit days off and missing shift remain distinct; no fall through",()=>{
  assert.equal(resolve().source,"NONE");assert.equal(resolve().requiredMinutes,0);
  const rest=shift("EMPLOYEE",[{...day(),isWorkingDay:false,requiredMinutes:0,startMinute:null,endMinute:null}]);
  const a=resolve({shifts:[company,rest]});assert.equal(a.source,"EMPLOYEE");assert.equal(a.requiredMinutes,0);
  const b=resolve({shifts:[company,shift("EMPLOYEE",[])]});assert.equal(b.source,"EMPLOYEE");assert.equal(b.requiredMinutes,0);
});
test("approved week overrides recurring shift including explicit rest, duplicate published versions fail closed",()=>{
  const weekly: WeeklySchedule={id:"week",version:1,weekStartDate:date("2026-11-28"),segments:[]};
  assert.equal(resolve({schedules:[weekly],shifts:[company]}).source,"WEEKLY");
  assert.equal(resolve({schedules:[weekly],shifts:[company]}).requiredMinutes,0);
  const active={...weekly,segments:[{workDate:date("2026-11-28"),startsAt:local("2026-11-28","08:00"),endsAt:local("2026-11-28","14:00"),requiredMinutes:360}]};
  assert.equal(resolve({schedules:[active],shifts:[company]}).requiredMinutes,360);
  assert.equal(resolve({schedules:[active,{...active,id:"new",version:2}]}).source,"INVALID");
});
test("calendar holiday, Friday and nonworking override suppress recurring obligations even with legacy holiday templates",()=>{
  const sh=shift("COMPANY",[day(),day(0,540,720,"HOLIDAY"),day(6,420,900),day(6,540,780,"HOLIDAY")]);
  assert.equal(resolve({shifts:[sh],holidays:[{isHoliday:true,isWorkingDayOverride:null}]}).requiredMinutes,0);
  assert.equal(resolve({shifts:[sh],holidays:[{isHoliday:true,isWorkingDayOverride:true}]}).requiredMinutes,0);
  assert.equal(resolve({date:date("2026-12-04"),shifts:[sh]}).requiredMinutes,0);
  assert.equal(resolve({shifts:[sh],holidays:[{isHoliday:false,isWorkingDayOverride:false}]}).requiredMinutes,0);
  assert.equal(resolve({shifts:[sh],holidays:[{isHoliday:true,isWorkingDayOverride:null},{isHoliday:false,isWorkingDayOverride:null}]}).source,"INVALID");
});
test("split shifts preserve gaps, overnight end is the following Tehran date",()=>{
  const r=resolve({shifts:[shift("COMPANY",[day(0,1200,240),day(0,420,540)])]});
  assert.equal(r.requiredMinutes,600);assert.deepEqual(r.intervals,[{startAt:local("2026-11-28","07:00").toISOString(),endAt:local("2026-11-28","09:00").toISOString()},{startAt:local("2026-11-28","20:00").toISOString(),endAt:local("2026-11-29","04:00").toISOString()}]);
});
test("ambiguous rank, overlap, wrong duration and invalid clocks never yield required minutes",()=>{
  for(const shifts of [[company,{...company,id:"other"}],[shift("COMPANY",[day(0,420,900),day(0,800,960)])],[shift("COMPANY",[{...day(),requiredMinutes:420}])],[shift("COMPANY",[day(0,420,420)])],[shift("COMPANY",[{...day(),startMinute:null}])]]) {
    const r=resolve({shifts});assert.equal(r.source,"INVALID");assert.equal(r.requiredMinutes,0);assert.ok(r.issue);
  }
  assert.equal(resolve({shifts:[company,{...company,id:"other"},shift("EMPLOYEE",[day()])]}).source,"EMPLOYEE");
});
test("historical assignment dates are respected; demoted, suspended and ambiguous history needs review",()=>{
  const old={...primary,status:"ENDED",endDate:local("2026-11-29","00:00")};
  const next={...primary,id:"new",organizationUnitId:"new",startDate:local("2026-11-29","00:00")};
  assert.equal(resolve({assignments:[old,next],shifts:[company]}).source,"COMPANY");
  assert.equal(resolve({assignments:[{...old,isPrimary:false},next],shifts:[company]}).source,"INVALID");
  assert.equal(resolve({assignments:[{...primary,status:"SUSPENDED"}],shifts:[company]}).source,"INVALID");
  assert.equal(resolve({assignments:[primary,{...primary,id:"other"}],shifts:[company]}).source,"INVALID");
  assert.equal(resolve({assignments:[{...primary,startDate:local("2026-11-28","10:00")}],shifts:[company]}).source,"INVALID");
});
