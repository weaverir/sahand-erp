import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateAttendance, type AttendancePunch } from "../modules/attendance/attendance-calculator";
import { allocationDayKind, allocationPresence, allocateWork } from "../modules/attendance/work-allocation-policy";
import { effectiveGeofenceRadius, freshGps, geofenceAllows, validGpsCoordinates } from "../modules/attendance/mobile-geofence-policy";
const p = (type: AttendancePunch["type"], time: string): AttendancePunch => ({ type, occurredAt: time });
test("paid rest covers 480 minutes without changing production net work", () => {
  const r = calculateAttendance({requiredMinutes:480,punches:[p("CHECK_IN","2026-11-28T07:00:00+03:30"),p("BREAK_START","2026-11-28T10:00:00+03:30"),p("BREAK_END","2026-11-28T11:00:00+03:30"),p("CHECK_OUT","2026-11-28T15:00:00+03:30")]});
  assert.equal(r.presenceMinutes,480); assert.equal(r.workedMinutes,420); assert.equal(r.breakMinutes,60); assert.equal(r.deficitMinutes,0); assert.equal(r.overtimeMinutes,0);
});
test("no shift stores presence without automatically approving overtime", () => {
  const r = calculateAttendance({requiredMinutes:0,punches:[p("CHECK_IN","2026-11-28T07:00:00+03:30"),p("CHECK_OUT","2026-11-28T15:00:00+03:30")]});
  assert.equal(r.pendingMinutes,480); assert.equal(r.overtimeMinutes,0); assert.equal(r.requiresAllocation,true); assert.equal(r.isComplete,true);
});
test("Tehran midnight divides actual presence, including paid breaks and excluding gaps", () => {
  const punches=[p("CHECK_IN","2026-11-26T20:00:10+03:30"),p("BREAK_START","2026-11-26T23:00:00+03:30"),p("BREAK_END","2026-11-27T01:00:00+03:30"),p("CHECK_OUT","2026-11-27T04:00:10+03:30"),p("CHECK_IN","2026-11-27T05:00:00+03:30"),p("CHECK_OUT","2026-11-27T06:00:00+03:30")];
  assert.deepEqual(allocationPresence(punches),[{date:"2026-11-26",availableMinutes:239},{date:"2026-11-27",availableMinutes:300}]);
});
test("calendar determines official holiday, Friday, explicit rest and normal independently of allocation", () => {
  assert.equal(allocationDayKind("2026-11-27",true,false),"OFFICIAL_HOLIDAY");
  assert.equal(allocationDayKind("2026-11-27",false,false),"FRIDAY");
  assert.equal(allocationDayKind("2026-11-28",false,true),"REST_DAY");
  assert.equal(allocationDayKind("2026-11-28",false,false),"REGULAR");
  assert.throws(()=>allocationDayKind("2026-02-30",false,false));
});
test("holiday approval is disjoint, partial remainder explicit; client cannot set day type", () => {
  const days=[{date:"2026-11-28",dayKind:"OFFICIAL_HOLIDAY" as const,availableMinutes:540}];
  assert.deepEqual(allocateWork(days,[{date:days[0].date,regularMinutes:420,overtimeMinutes:60}]),[{...days[0],regularMinutes:420,overtimeMinutes:60,rejectedMinutes:60}]);
  assert.throws(()=>allocateWork(days,[{date:days[0].date,regularMinutes:480,overtimeMinutes:61}]));
  assert.throws(()=>allocateWork(days,[{date:days[0].date,regularMinutes:480,overtimeMinutes:60,dayKind:"REGULAR"}]));
  for (const x of [-1,0.5,Infinity,NaN,"60"]) assert.throws(()=>allocateWork(days,[{date:days[0].date,regularMinutes:x,overtimeMinutes:0}]));
  assert.throws(()=>allocateWork(days,[{date:"2026-11-29",regularMinutes:0,overtimeMinutes:0}]));
  assert.equal(allocateWork(days,[{date:days[0].date,regularMinutes:0,overtimeMinutes:0}])[0].rejectedMinutes,540);
});
test("incomplete, duplicated and automatic checkout cannot authorize an allocation", () => {
  const start=p("CHECK_IN","2026-11-28T07:00:00+03:30"), end=p("CHECK_OUT","2026-11-28T15:00:00+03:30");
  assert.throws(()=>allocationPresence([start])); assert.throws(()=>allocationPresence([start,start,end])); assert.throws(()=>allocationPresence([start,{...end,type:"AUTO_CHECK_OUT"}]));
});
test("independent 50 m limits, tighter location settings preserved", () => {
  assert.equal(effectiveGeofenceRadius(50),50); assert.equal(effectiveGeofenceRadius(100),50); assert.equal(effectiveGeofenceRadius(12),12);
  assert.equal(geofenceAllows(15,20,50),true); assert.equal(geofenceAllows(50,50,50),true);
  assert.equal(geofenceAllows(50.001,1,50),false); assert.equal(geofenceAllows(0,50.001,50),false);
  assert.equal(geofenceAllows(10,35,12),true); assert.equal(geofenceAllows(12.001,1,12),false);
  for (const x of [0,-1,NaN,Infinity]) assert.equal(geofenceAllows(0,x,50),false);
  assert.equal(geofenceAllows(NaN,5,50),false); assert.equal(geofenceAllows(-1,5,50),false); assert.throws(()=>effectiveGeofenceRadius(0));
});
test("freshness and coordinate checks reject stale, far future and impossible coordinates", () => {
  const now=1700000000000;
  assert.equal(freshGps(now-10000,now),true); assert.equal(freshGps(now-10001,now),false); assert.equal(freshGps(now+5001,now),false);
  assert.equal(freshGps(String(now),now),false); assert.equal(validGpsCoordinates(35,51),true); assert.equal(validGpsCoordinates(91,51),false); assert.equal(validGpsCoordinates(35,181),false);
});
