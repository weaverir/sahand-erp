import test from "node:test";
import assert from "node:assert/strict";
import {buildWorktimeCalendar,parseWorktimeCalendar} from "../modules/attendance/worktime-calendar-view";
const dates=["2026-11-26","2026-11-27"];
const now=new Date("2026-11-27T10:00:00Z");
test("night shift actual civil entry and exit, no fabricated midnight or automatic checkout",()=>{
 const cal=buildWorktimeCalendar(dates,[[{type:"CHECK_IN",occurredAt:"2026-11-26T22:00:00+03:30"},{type:"CHECK_OUT",occurredAt:"2026-11-27T06:00:00+03:30"},{type:"AUTO_CHECK_OUT",occurredAt:"2026-11-27T09:00:00+03:30"}]],now);
 assert.deepEqual(cal.days,[{date:dates[0],entries:["2026-11-26T18:30:00.000Z"],exits:[]},{date:dates[1],entries:[],exits:["2026-11-27T02:30:00.000Z"]}]);assert.deepEqual(parseWorktimeCalendar(cal),cal);
});
test("multiple sessions, future times, break events and outside month excluded",()=>{
 const cal=buildWorktimeCalendar(dates,[[{type:"CHECK_IN",occurredAt:"2026-11-26T07:00:00+03:30"},{type:"BREAK_START",occurredAt:"2026-11-26T10:00:00+03:30"},{type:"CHECK_OUT",occurredAt:"2026-11-26T11:00:00+03:30"},{type:"CHECK_IN",occurredAt:"2026-11-26T12:00:00+03:30"},{type:"CHECK_IN",occurredAt:"2026-11-27T20:00:00+03:30"},{type:"CHECK_OUT",occurredAt:"2026-11-25T08:00:00+03:30"}]],now);assert.equal(cal.days[0].entries.length,2);assert.equal(cal.days[0].exits.length,1);assert.equal(cal.days[1].entries.length,0);
});
test("calendar rejects foreign civil dates, missing days, duplicate dates and invalid data",()=>{
 const cal=buildWorktimeCalendar(dates,[],now);for(const x of [{...cal,days:[cal.days[0],cal.days[0]]},{...cal,days:[cal.days[0],{...cal.days[1],date:"2026-11-28"}]},{...cal,days:[{...cal.days[0],entries:["2026-11-27T02:30:00.000Z"]},cal.days[1]]}])assert.throws(()=>parseWorktimeCalendar(x));assert.throws(()=>buildWorktimeCalendar(["2026-02-31"],[],now));
});
