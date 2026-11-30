import test from "node:test";
import assert from "node:assert/strict";
import {reconcileSpecialDecisions,parseSelectedIntervals,type SpecialDecision} from "../modules/attendance/special-overtime-decision-policy";
import type {SpecialOvertimeEvidence,SpecialOvertimeRow} from "../modules/attendance/special-overtime-evidence";
import {parseSpecialBasis,parseSpecialOptions} from "../modules/attendance/special-overtime-view";
const i={startAt:"2026-11-27T00:00:00.000Z",endAt:"2026-11-27T01:00:00.000Z"};
const scope={periodId:"p",employeeUserId:"u",recordId:"r",workDate:"2026-11-26",civilDate:"2026-11-27"};
const e:SpecialOvertimeEvidence={schemaVersion:1,scope:{...scope,employeeAssignmentId:"a"},civilDate:scope.civilDate,dayKind:"FRIDAY",evidenceKey:"a".repeat(64),eligiblePaidIntervals:[i],eligibleNetIntervals:[i],eligibleNightNetIntervals:[i],candidateMilliseconds:3600000,maxWholeMinutes:60};
const rows:SpecialOvertimeRow[]=[{recordId:"r",workDate:scope.workDate,status:"EVIDENCE_READY",evidence:[e]}];
const decision:SpecialDecision={id:"d",...scope,workDate:new Date(scope.workDate),civilDate:new Date(scope.civilDate),reviewerUserId:"hr",periodRevision:2,evidenceKey:e.evidenceKey,dayKind:e.dayKind,selectedIntervals:[i],candidateMilliseconds:3600000,selectedMilliseconds:3600000,selectedNetMilliseconds:3600000,selectedNightNetMilliseconds:3600000,reason:"confirmed exact interval",decidedAt:new Date("2026-11-30")};
test("special decisions retain exact night evidence and do not infer approval from pending or rejected",()=>{
 const get=(ds:SpecialDecision[])=>reconcileSpecialDecisions("p","u",rows,ds)[0];assert.equal(get([]).state,"UNDECIDED");assert.equal(get([decision]).state,"RECORDED");assert.equal(get([{...decision,selectedIntervals:[],selectedMilliseconds:0,selectedNetMilliseconds:0,selectedNightNetMilliseconds:0}]).state,"RECORDED");assert.equal(get([{...decision,selectedNightNetMilliseconds:1}]).state,"STALE");
});
test("new decision supersedes stale history only by latest revision, missing evidence remains stale",()=>{
 const older={...decision,id:"old",periodRevision:1,evidenceKey:"b".repeat(64)};assert.equal(reconcileSpecialDecisions("p","u",rows,[decision,older])[0].decision?.id,"d");assert.equal(reconcileSpecialDecisions("p","u",[],[decision])[0].state,"STALE");assert.throws(()=>reconcileSpecialDecisions("p","u",rows,[decision,decision]));assert.throws(()=>reconcileSpecialDecisions("p","u",rows,[{...decision,employeeUserId:"foreign"}]));
});
test("selection and client response reject malformed or mismatched scopes",()=>{
 assert.throws(()=>parseSelectedIntervals([{...i,startAt:"2026-11-27T00:00:00"}]));assert.throws(()=>parseSelectedIntervals([{...i,actor:"hr"}]));const r=reconcileSpecialDecisions("p","u",rows,[])[0];const b={previewOnly:true,scope,revision:3,periodStatus:"OPEN",canDecide:true,row:r};assert.ok(parseSpecialBasis(b,scope).canDecide);assert.throws(()=>parseSpecialBasis(b,{...scope,employeeUserId:"x"}));assert.throws(()=>parseSpecialBasis({...b,periodStatus:"CLOSED"},scope));assert.equal(parseSpecialOptions({schemaVersion:1,previewOnly:true,rows:[r]},"p","u").length,1);assert.throws(()=>parseSpecialOptions({schemaVersion:1,previewOnly:true,rows:[r,r]},"p","u"));
});

test("zero special capacity can retire history but never create a new root or approve time",()=>{
 const z={...e,evidenceKey:"c".repeat(64),candidateMilliseconds:0,maxWholeMinutes:0,eligiblePaidIntervals:[],eligibleNetIntervals:[],eligibleNightNetIntervals:[]};const evidenceRows:SpecialOvertimeRow[]=[{...rows[0],evidence:[z]}];
 assert.throws(()=>reconcileSpecialDecisions("p","u",evidenceRows,[]));const stale=reconcileSpecialDecisions("p","u",evidenceRows,[decision])[0];assert.equal(stale.state,"STALE");
 const b=parseSpecialBasis({previewOnly:true,scope,revision:3,periodStatus:"OPEN",canDecide:true,row:JSON.parse(JSON.stringify(stale))},scope);assert.equal(b.canDecide,true);if(b.canDecide){assert.deepEqual(b.intervals,[]);assert.equal(b.previousDecisionId,"d");}
 const next={...decision,id:"new",periodRevision:3,evidenceKey:z.evidenceKey,candidateMilliseconds:0,selectedIntervals:[],selectedMilliseconds:0,selectedNetMilliseconds:0,selectedNightNetMilliseconds:0};
 assert.throws(()=>reconcileSpecialDecisions("p","u",evidenceRows,[next]));assert.equal(reconcileSpecialDecisions("p","u",evidenceRows,[decision,next])[0].state,"RECORDED");
});
