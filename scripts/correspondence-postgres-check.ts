// Explicit, local-development-only operational check. Never run on production.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { prisma } from '@/libs/prisma';
import { createLetter, decideLetter, actOnParallelReferrals, reviseLetter, CorrespondenceError } from '@/modules/correspondence/service';
import { CorrespondencePolicyError } from '@/modules/correspondence/policy';
import { readWorkflowRun, WORKFLOW_STEP, WORKFLOW_USE } from '@/modules/correspondence/workflow-run-policy';
import { parseWorkflowDefinition } from '@/modules/correspondence/workflow-template-policy';

const prefix = `office_pg_${randomUUID().replaceAll('-', '')}`;
const unitId = `${prefix}_unit`;
const templateId = `${prefix}_template`;
const person = (role: string) => ({ userId: `${prefix}_u_${role}`, assignmentId: `${prefix}_a_${role}` });
const sender = person('sender'), coordinator = person('coordinator'), a = person('a'), b = person('b'), final = person('final');
const people = [final, coordinator, sender, a, b];
const userIds = people.map(p => p.userId);
const assignmentIds = people.map(p => p.assignmentId);
const revisionGrant = 'correspondence.referral.request_revision';
const grants = [WORKFLOW_USE, WORKFLOW_STEP, 'correspondence.referral.down', 'correspondence.return.direct', 'correspondence.close', revisionGrant];
let seeded = false;
let passed = 0;
class CheckConfigurationError extends Error {}

function guard() {
  if (process.argv.slice(2).join(' ') !== '--allow-dev-db' || process.env.NODE_ENV === 'production') {
    throw new CheckConfigurationError('Explicit --allow-dev-db required; production prohibited.');
  }
  let url: URL;
  try { url = new URL(process.env.DATABASE_URL ?? ''); }
  catch { throw new CheckConfigurationError('DATABASE_URL missing or invalid.'); }
  const schema = url.searchParams.get('schema') ?? 'public';
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/sahand_erp' || schema !== 'public' || url.searchParams.has('host')) {
    throw new CheckConfigurationError('Expected local PostgreSQL database sahand_erp, schema public. No writes performed.');
  }
}

async function verifyDatabase() {
  const [target] = await prisma.$queryRaw<{db: string; schema: string; local: boolean}[]>`SELECT current_database() AS db, current_schema() AS schema, (inet_server_addr() IS NULL OR inet_server_addr() = inet '127.0.0.1' OR inet_server_addr() = inet '::1') AS local`;
  assert.equal(target?.db, 'sahand_erp');
  assert.equal(target?.schema, 'public');
  assert.equal(target?.local, true, 'Database server is not local');
  const [migration] = await prisma.$queryRaw<{count: number}[]>`SELECT COUNT(DISTINCT migration_name)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL AND migration_name IN ('20261128190000_correspondence_workflow_execution', '20261128200000_correspondence_workflow_parallel', '20261128220000_correspondence_workflow_rounds', '20261128230000_correspondence_workflow_history_events', '20261129000000_correspondence_workflow_alerts', '20261129010000_correspondence_referral_response_constraint')`;
  assert.equal(migration?.count, 6, 'Required workflow migrations missing (including referral response CHECK fix)');
}

async function checkConnections() {
  // Keep both transactions alive until both actual PostgreSQL backends have responded.
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  let arrived = 0;
  const probe = () => prisma.$transaction(async tx => {
    const [row] = await tx.$queryRaw<{pid: number}[]>`SELECT pg_backend_pid() AS pid`;
    if (++arrived === 2) release();
    await barrier;
    return row.pid;
  }, { maxWait: 4000, timeout: 8000, isolationLevel: 'Serializable' });
  const timer = setTimeout(release, 4500);
  try {
    const results = await Promise.allSettled([probe(), probe()]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const pids = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : []);
    assert.equal(new Set(pids).size, 2, 'Two independent PostgreSQL connections required (check connection_limit).');
  } finally { clearTimeout(timer); release(); }
}

async function seed() {
  const passwordHash = await hash(randomBytes(32).toString('hex'), 10);
  const definition = parseWorkflowDefinition({ schemaVersion: 1, priority: 'NORMAL', returnMode: 'DIRECT', stages: [
    { title: 'PG check: initial review', action: 'REVIEW', dueHours: 24, recipients: [{ kind: 'SENDER_MANAGER' }] },
    { title: 'PG check: parallel approval', action: 'APPROVAL', dueHours: 24, recipients: [{ kind: 'FIXED', assignmentId: a.assignmentId }, { kind: 'FIXED', assignmentId: b.assignmentId }] },
    { title: 'PG check: final approval', action: 'APPROVAL', dueHours: 24, recipients: [{ kind: 'FIXED', assignmentId: final.assignmentId }] },
  ] });
  await prisma.$transaction(async tx => {
    const permissions = await tx.permission.findMany({ where: { key: { in: grants }, module: { isActive: true } }, select: { id: true, key: true } });
    const byKey = new Map(permissions.map(p => [p.key, p.id]));
    for (const key of grants) assert.ok(byKey.has(key), `Missing registered permission: ${key}`);
    await tx.organizationUnit.create({ data: { id: unitId, code: unitId, name: `TEST ONLY ${prefix}` } });
    for (const p of people) {
      await tx.user.create({ data: { id: p.userId, username: p.userId, fullName: `TEST ONLY ${p.userId}`, passwordHash, isActive: true, accessLevel: 'ERP', isSystem: false } });
      const managerAssignmentId = p === final ? null : p === coordinator ? final.assignmentId : coordinator.assignmentId;
      await tx.employeeAssignment.create({ data: { id: p.assignmentId, userId: p.userId, organizationUnitId: unitId, managerAssignmentId, startDate: new Date(Date.now() - 86400000), responsibilityTitle: 'TEST ONLY', status: 'ACTIVE', isPrimary: true } });
      const keys = p === sender ? [WORKFLOW_USE] : p === coordinator ? [WORKFLOW_STEP, 'correspondence.referral.down'] : p === final ? [WORKFLOW_STEP, 'correspondence.return.direct', 'correspondence.close', revisionGrant] : [WORKFLOW_STEP];
      await tx.employeeAssignmentPermission.createMany({ data: keys.map(key => ({ assignmentId: p.assignmentId, permissionId: byKey.get(key)!, scope: 'ALL', isAllowed: true })) });
    }
    // Published template is a test fixture; execution below uses the actual business services.
    await tx.correspondenceWorkflowTemplate.create({ data: { id: templateId, name: `TEST ONLY ${prefix}`, definition, publishedVersion: 1, createdByUserId: sender.userId, updatedByUserId: sender.userId, versions: { create: { version: 1, name: `TEST ONLY ${prefix}`, definition, publishedByUserId: sender.userId } } } });
  }, { isolationLevel: 'Serializable', timeout: 15000 });
  seeded = true;
}

const letter = (id: string) => prisma.correspondenceLetter.findUniqueOrThrow({ where: { id }, include: { actions: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }, referrals: { orderBy: { id: 'asc' } } } });
const create = (name: string) => createLetter(sender.userId, { assignmentId: sender.assignmentId, subject: `${prefix} ${name}`, body: 'TEST ONLY - not a real business letter', priority: 'NORMAL', returnMode: 'DIRECT', workflow: { templateId, version: 1 } });
const advance = (id: string, version: number) => decideLetter(coordinator.userId, id, { assignmentId: coordinator.assignmentId, decision: 'APPROVE_AND_FORWARD', note: 'test initial review', expectedVersion: version });
const respond = (id: string, version: number, actor: typeof a, referralId: string, reject = false) => actOnParallelReferrals(actor.userId, id, { kind: reject ? 'WORKFLOW_REJECT' : 'WORKFLOW_APPROVE', expectedVersion: version, referralId, note: reject ? 'test rejection' : 'test approval' });
function expectedConflict(error: unknown) {
  return error instanceof CorrespondenceError && [403, 409].includes(error.statusCode) || error instanceof CorrespondencePolicyError && ['STALE_VERSION', 'OPEN_REFERRALS'].includes(error.code);
}
async function race(first: Promise<unknown>, second: Promise<unknown>) {
  const results = await Promise.allSettled([first, second]);
  // Do not swallow a database/constraint failure as a normal race loser.
  for (const result of results) {
    if (result.status === 'rejected' && !expectedConflict(result.reason)) throw result.reason;
  }
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, 'Exactly one concurrent command must commit');
  const loser = results.find(r => r.status === 'rejected');
  assert.ok(loser && loser.status === 'rejected' && expectedConflict(loser.reason), 'Loser must be an expected conflict/authorization error');
}
function pass(name: string) { passed++; console.info(`[PASS ${passed}] ${name}`); }
async function group(name: string) {
  const created = await create(name);
  await advance(created.id, created.version);
  const row = await letter(created.id);
  assert.equal(row.workflowStep, 1);
  assert.equal(row.referrals.length, 2);
  assert.ok(row.referrals.every(r => r.status === 'PENDING'));
  return row;
}
async function scenarios() {
  const created = await create('duplicate');
  await race(advance(created.id, created.version), advance(created.id, created.version));
  let row = await letter(created.id);
  assert.equal(row.version, created.version + 1);
  assert.equal(row.workflowStep, 1);
  assert.equal(row.referrals.length, 2);
  assert.equal(row.actions.filter(h => h.action === 'PARALLEL_REFERRED').length, 2);
  pass('Concurrent duplicate singleton: one advance, two branches, no duplicate history');

  const branchA = row.referrals.find(r => r.targetUserId === a.userId)!;
  const branchB = row.referrals.find(r => r.targetUserId === b.userId)!;
  await race(respond(row.id, row.version, a, branchA.id), respond(row.id, row.version, b, branchB.id));
  row = await letter(row.id);
  assert.equal(row.workflowStep, 1);
  assert.equal(row.referrals.filter(r => r.status === 'REPLIED').length, 1);
  const pending = row.referrals.find(r => r.status === 'PENDING')!;
  await respond(row.id, row.version, pending.targetUserId === a.userId ? a : b, pending.id);
  row = await letter(row.id);
  assert.equal(row.workflowStep, 2);
  assert.equal(row.currentReviewerAssignmentId, final.assignmentId);
  assert.equal(row.referrals.filter(r => r.status === 'REPLIED').length, 2);
  assert.equal(row.actions.filter(h => h.action === 'REFERRAL_REPLIED').length, 2);
  assert.deepEqual(row.routeStack, [sender.assignmentId, coordinator.assignmentId, final.assignmentId]);
  pass('Concurrent parallel replies: stale loser retries; exactly two replies and one next stage');

  const oldBranches = row.referrals;
  await reviseLetter(final.userId, row.id, { kind: 'REQUEST', assignmentId: final.assignmentId, expectedVersion: row.version, note: 'test revision' });
  row = await letter(row.id);
  assert.equal(row.revisionPending, true);
  await reviseLetter(sender.userId, row.id, { kind: 'RESUBMIT', assignmentId: sender.assignmentId, expectedVersion: row.version, subject: `${prefix} duplicate revised`, body: 'TEST ONLY revised' });
  row = await letter(row.id);
  assert.equal(row.workflowStep, 0);
  assert.equal(readWorkflowRun(row.workflowPlan).workflowRound, 1);
  assert.deepEqual(row.referrals, oldBranches);
  assert.ok(row.actions.some(h => h.action === 'REVISION_REQUESTED' && h.revisionSnapshot != null));
  await advance(row.id, row.version);
  row = await letter(row.id);
  const current = row.referrals.filter(r => r.workflowRound === 1);
  assert.equal(current.length, 2);
  assert.ok(current.every(r => r.status === 'PENDING' && !oldBranches.some(old => old.id === r.id)));
  await assert.rejects(respond(row.id, row.version, a, branchA.id), expectedConflict);
  assert.deepEqual(await letter(row.id), row);
  pass('Revision creates isolated round; old branches cannot authorize new text');

  // Revoke only our fixture's final-stage grant. The final reply must roll back completely.
  const grant = await prisma.employeeAssignmentPermission.findFirstOrThrow({ where: { assignmentId: final.assignmentId, permission: { key: WORKFLOW_STEP } } });
  const newA = current.find(r => r.targetUserId === a.userId)!;
  const newB = current.find(r => r.targetUserId === b.userId)!;
  await respond(row.id, row.version, a, newA.id);
  row = await letter(row.id);
  await prisma.employeeAssignmentPermission.update({ where: { id: grant.id }, data: { isActive: false } });
  try {
    await assert.rejects(respond(row.id, row.version, b, newB.id), expectedConflict);
    assert.deepEqual(await letter(row.id), row, 'Blocked transition must leave letter, branches and history unchanged');
  } finally {
    await prisma.employeeAssignmentPermission.update({ where: { id: grant.id }, data: { isActive: true } });
  }
  await respond(row.id, row.version, b, newB.id);
  row = await letter(row.id);
  assert.equal(row.currentReviewerAssignmentId, final.assignmentId);
  pass('Revoked next grant rolls back final response and history; restoration permits retry');
  await decideLetter(final.userId, row.id, { assignmentId: final.assignmentId, decision: 'APPROVE_AND_FORWARD', note: 'test final approval', expectedVersion: row.version });
  row = await letter(row.id);
  assert.equal(row.workflowStep, 3);
  await decideLetter(final.userId, row.id, { assignmentId: final.assignmentId, decision: 'RETURN_RESPONSE', note: 'test final response', expectedVersion: row.version });
  row = await letter(row.id);
  assert.ok(row.responseDeliveredAt);
  assert.equal(row.status, 'PENDING');
  await decideLetter(final.userId, row.id, { assignmentId: final.assignmentId, decision: 'CLOSE_AFTER_RESPONSE', expectedVersion: row.version });
  row = await letter(row.id);
  assert.equal(row.status, 'CLOSED');
  pass('Completed workflow returns response and closes separately');

  const rejectedGroup = await group('reject-race');
  const ra = rejectedGroup.referrals.find(r => r.targetUserId === a.userId)!;
  const rb = rejectedGroup.referrals.find(r => r.targetUserId === b.userId)!;
  await race(respond(rejectedGroup.id, rejectedGroup.version, a, ra.id, true), respond(rejectedGroup.id, rejectedGroup.version, b, rb.id));
  row = await letter(rejectedGroup.id);
  assert.equal(row.version, rejectedGroup.version + 1, 'Race must advance the version exactly once');
  if (row.status === 'PENDING') await respond(row.id, row.version, a, ra.id, true);
  row = await letter(row.id);
  assert.equal(row.status, 'REJECTED');
  assert.equal(row.workflowStep, 1);
  assert.equal(row.currentReviewerAssignmentId, null);
  assert.equal(row.referrals.filter(r => r.status === 'REJECTED').length, 1);
  assert.equal(row.referrals.filter(r => r.status === 'PENDING').length, 0);
  assert.equal(row.actions.filter(h => h.action === 'WORKFLOW_GROUP_REJECTED').length, 1);
  assert.equal(row.actions.filter(h => h.action === 'REFERRAL_CANCELLED').length, row.referrals.filter(r => r.status === 'CANCELLED').length);
  pass('Concurrent approval/rejection: coherent terminal state and exact cancellation evidence');

  const cancelGroup = await group('cancel');
  const ca = cancelGroup.referrals.find(r => r.targetUserId === a.userId)!;
  const cb = cancelGroup.referrals.find(r => r.targetUserId === b.userId)!;
  // Verify PostgreSQL itself still rejects invalid response shapes. Every probe
  // rolls back even if the constraint is unexpectedly missing.
  for (const state of ['REJECTED', 'CANCELLED'] as const) {
    const beforeProbe = await letter(cancelGroup.id);
    const acceptedInvalid = new Error(`Invalid ${state} response shape accepted`);
    await assert.rejects(prisma.$transaction(async tx => {
      if (state === 'REJECTED') {
        await tx.$executeRaw`UPDATE "CorrespondenceReferral" SET "status" = 'REJECTED', "response" = NULL, "repliedAt" = NULL WHERE "id" = ${ca.id} AND "letterId" = ${cancelGroup.id}`;
      } else {
        await tx.$executeRaw`UPDATE "CorrespondenceReferral" SET "status" = 'CANCELLED', "response" = 'invalid response', "repliedAt" = CURRENT_TIMESTAMP WHERE "id" = ${ca.id} AND "letterId" = ${cancelGroup.id}`;
      }
      throw acceptedInvalid;
    }), (error: unknown) => {
      if (error === acceptedInvalid) throw acceptedInvalid;
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'P2010' || !('meta' in error)) throw error;
      const meta = error.meta;
      if (!meta || typeof meta !== 'object' || !('code' in meta) || String(meta.code) !== '23514') throw error;
      return true;
    });
    assert.deepEqual(await letter(cancelGroup.id), beforeProbe);
  }
  await respond(cancelGroup.id, cancelGroup.version, a, ca.id, true);
  row = await letter(cancelGroup.id);
  const cancelled = row.referrals.find(r => r.id === cb.id);
  const rejected = row.referrals.find(r => r.id === ca.id);
  assert.ok(cancelled && rejected, 'Both addressed branches must exist');
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(cancelled.response, null);
  assert.equal(cancelled.repliedAt, null);
  assert.equal(rejected.status, 'REJECTED');
  assert.equal(rejected.response, 'test rejection');
  assert.ok(rejected.repliedAt);
  assert.equal(row.actions.filter(h => h.action === 'REFERRAL_CANCELLED' && h.toAssignmentId === b.assignmentId).length, 1);
  pass('Explicit rejection cancels pending sibling and records addressed event');

  const revisionRace = await group('revision-race');
  const qa = revisionRace.referrals.find(r => r.targetUserId === a.userId)!;
  const qb = revisionRace.referrals.find(r => r.targetUserId === b.userId)!;
  await respond(revisionRace.id, revisionRace.version, a, qa.id);
  row = await letter(revisionRace.id);
  await respond(row.id, row.version, b, qb.id);
  row = await letter(row.id);
  const before = row;
  await race(
    reviseLetter(final.userId, row.id, { kind: 'REQUEST', assignmentId: final.assignmentId, expectedVersion: row.version, note: 'test competing revision' }),
    decideLetter(final.userId, row.id, { assignmentId: final.assignmentId, decision: 'APPROVE_AND_FORWARD', expectedVersion: row.version, note: 'test competing approval' }),
  );
  row = await letter(row.id);
  assert.equal(row.version, before.version + 1);
  assert.equal(row.actions.length, before.actions.length + 1);
  assert.deepEqual(row.referrals, before.referrals);
  if (row.revisionPending) {
    assert.equal(row.workflowStep, 2);
    assert.equal(row.workflowDueAt, null);
    assert.equal(row.actions.filter(h => h.action === 'REVISION_REQUESTED').length, 1);
  } else {
    assert.equal(row.workflowStep, 3);
    assert.equal(row.actions.filter(h => h.action === 'REVISION_REQUESTED').length, 0);
  }
  pass('Concurrent revision request and final approval: exactly one committed outcome');
}

async function cleanup() {
  if (!seeded) return;
  // Only exact UUID-scoped fixture data. No broad deletes, reset, seed or schema change.
  await prisma.$transaction(async tx => {
    const owned = await tx.correspondenceLetter.findMany({ where: { senderUserId: sender.userId, senderAssignmentId: sender.assignmentId, subject: { startsWith: `${prefix} ` } }, select: { id: true } });
    const ids = owned.map(r => r.id);
    const history = await tx.correspondenceHistory.findMany({ where: { letterId: { in: ids } }, select: { id: true } });
    await tx.notificationOutbox.deleteMany({ where: { source: 'LETTER', sourceId: { in: history.map(h => h.id) } } });
    await tx.correspondenceHistory.deleteMany({ where: { letterId: { in: ids } } });
    await tx.correspondenceReferral.deleteMany({ where: { letterId: { in: ids } } });
    await tx.correspondenceLetter.deleteMany({ where: { id: { in: ids }, senderUserId: sender.userId } });
    await tx.correspondenceWorkflowVersion.deleteMany({ where: { templateId } });
    await tx.correspondenceWorkflowTemplate.delete({ where: { id: templateId } });
    await tx.employeeAssignmentPermission.deleteMany({ where: { assignmentId: { in: assignmentIds } } });
    // Children before managers, because the self-relation is restrictive.
    for (const p of [sender, a, b, coordinator, final]) await tx.employeeAssignment.delete({ where: { id: p.assignmentId } });
    await tx.user.deleteMany({ where: { id: { in: userIds } } });
    await tx.organizationUnit.delete({ where: { id: unitId } });
  }, { isolationLevel: 'Serializable', timeout: 15000 });
  assert.equal(await prisma.user.count({ where: { id: { in: userIds } } }), 0);
  assert.equal(await prisma.correspondenceLetter.count({ where: { senderUserId: sender.userId } }), 0);
  assert.equal(await prisma.correspondenceWorkflowTemplate.count({ where: { id: templateId } }), 0);
  console.info('[CLEANUP] Test fixtures removed');
}

async function main() {
  guard();
  await verifyDatabase();
  await checkConnections();
  pass('Local development database and two distinct PostgreSQL backends verified');
  console.info(`[FIXTURE] ${prefix}`);
  try { await seed(); await scenarios(); }
  finally { await cleanup(); }
  assert.equal(passed, 9);
  console.info('[RESULT] 9/9 live PostgreSQL checks passed');
}

void main().catch(error => {
  // Do not print connection strings, credentials or arbitrary query contents.
  console.error(`[FAILED] ${passed}/9 checks passed; fixture ${prefix}; ${error instanceof Error ? error.name : 'Unknown error'}`);
  if (error instanceof CheckConfigurationError || error instanceof assert.AssertionError || error instanceof CorrespondenceError || error instanceof CorrespondencePolicyError) console.error(error.message);
  else if (error && typeof error === 'object' && 'code' in error) console.error(`Error code: ${String(error.code)}`);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
