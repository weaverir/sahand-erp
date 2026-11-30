import assert from "node:assert/strict";
import test from "node:test";
import { classifyScheduledPremiumPresence, scheduledPremiumDayKind } from "../modules/attendance/scheduled-premium-policy";
import type { AllocationDayKind } from "../modules/attendance/work-allocation-policy";
const min=60000;
const at=(date:string,time:string)=>`${date}T${time}+03:30`;
const i=(d:string,a:string,e:string,b:string)=>({startAt:at(d,a),endAt:at(e,b)});
const th="2026-11-26", fr="2026-11-27", sa="2026-11-28";
const duty=i(th,"22:00:00",fr,"06:00:00");
const base={paidPresence:[duty],netWork:[duty],required:[duty],periodStartsAt:new Date(at(th,"00:00:00")),periodEndsAt:new Date(at(sa,"00:00:00")),classify:(date:string)=>scheduledPremiumDayKind(date,{isHoliday:false,explicitRest:false,scheduleKnown:true})};
test("Thursday origin stays in duty on Friday; Friday night is independent",()=>{
 const rows=classifyScheduledPremiumPresence(base);
 assert.deepEqual(rows.map(r=>[r.civilDate,r.dayKind,r.paidPresence/min,r.inDutyPresence/min,r.outsideDutyPresence/min,r.nightNetWork/min]),[[th,"REGULAR",120,120,0,120],[fr,"FRIDAY",360,360,0,360]]);
});
test("official holiday supersedes Friday; paid break not net night; extra is raw outside duty",()=>{
 const rows=classifyScheduledPremiumPresence({...base,paidPresence:[i(th,"21:30:00",fr,"07:00:00")],netWork:[i(th,"21:30:00",fr,"02:00:00"),i(fr,"02:30:00",fr,"07:00:00")],classify:d=>scheduledPremiumDayKind(d,{isHoliday:d===fr,explicitRest:true,scheduleKnown:true})});
 assert.deepEqual(rows.map(r=>[r.dayKind,r.paidPresence/min,r.inDutyPresence/min,r.outsideDutyPresence/min,r.netWork/min,r.nightNetWork/min,r.nightOutsideDutyNetWork/min]),[["REST_DAY",150,120,30,150,120,0],["OFFICIAL_HOLIDAY",420,360,60,390,330,0]]);
});
test("period clipping preserves exact seconds across midnight and no double counting",()=>{
 const p=i(th,"23:59:30",fr,"06:00:30");
 const input={...base,paidPresence:[p,p],netWork:[p,p]};
 const a=classifyScheduledPremiumPresence({...input,periodEndsAt:new Date(at(fr,"00:00:00"))});
 const b=classifyScheduledPremiumPresence({...input,periodStartsAt:new Date(at(fr,"00:00:00"))});
 assert.equal(a[0].paidPresence,30000);assert.equal(b[0].paidPresence,360*min+30000);assert.equal(b[0].outsideDutyPresence,30000);assert.equal(b[0].nightNetWork,360*min);
});
test("missing ordinary schedule or invalid/substituted intervals fail closed",()=>{
 assert.throws(()=>scheduledPremiumDayKind(th,{isHoliday:false,explicitRest:false,scheduleKnown:false}));
 assert.throws(()=>classifyScheduledPremiumPresence({...base,netWork:[i(th,"21:00:00",fr,"06:00:00")]}));
 assert.throws(()=>classifyScheduledPremiumPresence({...base,required:[duty,duty]}));
 assert.throws(()=>classifyScheduledPremiumPresence({...base,paidPresence:[{startAt:"2026-11-26T22:00:00",endAt:duty.endAt}]}));
 assert.throws(()=>classifyScheduledPremiumPresence({...base,classify:()=>"WRONG" as AllocationDayKind}));
 assert.throws(()=>classifyScheduledPremiumPresence({...base,periodStartsAt:new Date("2022-01-01")}));
});
test("outside duty night and gaps remain separate across split shift",()=>{
 const r=classifyScheduledPremiumPresence({...base,required:[i(th,"21:00:00",th,"23:00:00"),i(fr,"01:00:00",fr,"05:00:00")],paidPresence:[i(th,"20:30:00",th,"23:30:00"),i(fr,"00:30:00",fr,"05:30:00")],netWork:[i(th,"20:30:00",th,"23:30:00"),i(fr,"00:30:00",fr,"05:30:00")]});
 assert.deepEqual(r.map(x=>[x.paidPresence/min,x.inDutyPresence/min,x.outsideDutyPresence/min,x.nightInDutyNetWork/min,x.nightOutsideDutyNetWork/min]),[[180,120,60,60,30],[300,240,60,240,60]]);
});
