import test from 'node:test';
import assert from 'node:assert/strict';
import { canReviewLeaveStep, canReviewCurrentLeave } from '../modules/attendance/leave-request-policy';

const base = {
  roleKeys: new Set<string>(),
  reviewerAssignments: [] as {id:string;organizationUnitId:string;roleKeys:string[]}[],
  employeeManagerAssignmentId: 'manager-1',
  employeeOrganizationUnitId: 'unit-1',
};

test('production manager from another unit cannot approve', () => {
  assert.equal(canReviewLeaveStep({...base,requiredRole:'PRODUCTION_MANAGER',roleKeys:new Set(['production_manager']),reviewerAssignments:[{id:'a',organizationUnitId:'unit-2',roleKeys:['production_manager']}]}),false);
});
test('production manager assigned to same unit can approve', () => {
  assert.equal(canReviewLeaveStep({...base,requiredRole:'PRODUCTION_MANAGER',reviewerAssignments:[{id:'a',organizationUnitId:'unit-1',roleKeys:['production_manager']}]}),true);
});
test('global production role alone cannot bypass unit scoping', () => {
  assert.equal(canReviewLeaveStep({...base,requiredRole:'PRODUCTION_MANAGER',roleKeys:new Set(['production_manager'])}),false);
});
test('only assigned direct supervisor can approve supervisor step', () => {
  assert.equal(canReviewLeaveStep({...base,requiredRole:'SECTION_SUPERVISOR',reviewerAssignments:[{id:'manager-2',organizationUnitId:'unit-1',roleKeys:[]}]}),false);
  assert.equal(canReviewLeaveStep({...base,requiredRole:'SECTION_SUPERVISOR',reviewerAssignments:[{id:'manager-1',organizationUnitId:'unit-1',roleKeys:[]}]}),true);
});
test('HR and CEO/deputy role gates remain distinct', () => {
  assert.equal(canReviewLeaveStep({...base,requiredRole:'HR_MANAGER',roleKeys:new Set(['hr_manager'])}),true);
  assert.equal(canReviewLeaveStep({...base,requiredRole:'CEO_OR_DEPUTY',roleKeys:new Set(['hr_manager'])}),false);
  assert.equal(canReviewLeaveStep({...base,requiredRole:'CEO_OR_DEPUTY',roleKeys:new Set(['ceo_deputy'])}),true);
});

const pendingLeave = {employeeUserId:"employee",status:"PENDING",employeeAssignment:{managerAssignmentId:"manager-1",organizationUnitId:"unit-1"},approvalSteps:[{stepOrder:1,decision:null,requiredRole:"SECTION_SUPERVISOR" as const},{stepOrder:2,decision:null,requiredRole:"PRODUCTION_MANAGER" as const}]};
const supervisor = {roleKeys:new Set<string>(),reviewerAssignments:[{id:"manager-1",organizationUnitId:"unit-1",roleKeys:[]}]};
const productionManager = {roleKeys:new Set<string>(),reviewerAssignments:[{id:"pm",organizationUnitId:"unit-1",roleKeys:["production_manager"]}]};
test("review queue hides next stage until supervisor approves",()=>{assert.equal(canReviewCurrentLeave("supervisor",supervisor,pendingLeave),true);assert.equal(canReviewCurrentLeave("pm",productionManager,pendingLeave),false);const next={...pendingLeave,status:"PARTIALLY_APPROVED",approvalSteps:[{...pendingLeave.approvalSteps[0],decision:"APPROVED"},pendingLeave.approvalSteps[1]]};assert.equal(canReviewCurrentLeave("pm",productionManager,next),true);assert.equal(canReviewCurrentLeave("supervisor",supervisor,next),false);});
test("review queue excludes own requests and final requests",()=>{assert.equal(canReviewCurrentLeave("employee",supervisor,pendingLeave),false);assert.equal(canReviewCurrentLeave("supervisor",supervisor,{...pendingLeave,status:"APPROVED"}),false);});
