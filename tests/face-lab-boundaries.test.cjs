const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p, 'utf8');
test('diagnostics route is explicitly enabled, authenticated and bounded, without attendance writes', () => {
  const s=read('app/api/attendance/local/diagnostics/route.ts');
  assert.match(s,/LOCAL_FACE_DIAGNOSTICS !== "true"/);
  assert.match(s,/assertSameOriginRequest\(request\)/);
  assert.match(s,/authorizeGlobalRequest\(request, "hr.personnel.update"\)/);
  assert.match(s,/size > MAX_BODY/);
  assert.match(s,/no-store, private/);
  assert.doesNotMatch(s,/prisma|attendanceChallenge|\/v1\/verify/);
});
test('diagnostics is separate from real capture and does not request GPS or create challenges', () => {
  const s=read('components/attendance/local-mobile-attendance.tsx');
  const lab=s.split('async function testFaceLab()')[1].split('async function testHardware(')[0];
  assert.match(lab,/\/api\/attendance\/local\/diagnostics/);
  assert.match(lab,/releaseCamera\(\)/);
  assert.doesNotMatch(lab,/getFreshPosition|\/challenges|\/verify/);
  assert.match(s,/!validGpsAccuracy\(p\.accuracyMeters\)/);
});
test('both mobile routes stop particle component rather than just hide canvas', () => {
  const s=read('components/effects/ParticleBackground.tsx');
  assert.match(s,/pathname === "\/attendance\/mobile" \|\| pathname === "\/attendance\/local-mobile"\) return null/);
  assert.match(s,/cancelAnimationFrame\(frame\)/);
});
