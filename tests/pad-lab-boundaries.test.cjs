const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p, 'utf8');
test('PAD diagnostics is local, scoped, bounded and binds subject to auth', () => {
  const s=read('app/api/attendance/local/pad-diagnostics/route.ts');
  for (const piece of ['LOCAL_FACE_DIAGNOSTICS !== "true"','assertSameOriginRequest(request)','authorizeGlobalRequest(request, "hr.personnel.update")','subjectId: user.id','size > MAX_BODY','no-store, private']) assert.ok(s.includes(piece));
  assert.doesNotMatch(s,/prisma|\/v1\/verify/);
});
test('PAD controls are removed from the employee workspace and operational capture', () => {
  const s=read('components/attendance/local-mobile-attendance.tsx');
  assert.doesNotMatch(s,/testPadLab|pad-diagnostics|enrolled-diagnostics/);
});
test('production liveness remains deliberately fail closed', () => {
  const s=read('services/face-local/main.py');
  assert.match(s,/def liveness_check[\s\S]*?return False/);
  assert.match(s,/if not liveness_check\(images\):[\s\S]*?"verified": False/);
});

test('PAD preprocessing matches converted Open Model Zoo ONNX BGR contract and expands face context', () => {
  const s=read('services/face-local/pad_lab.py');
  const pre=s.split('def preprocess(crop):')[1].split('def pad_face_crop')[0];
  assert.match(pre,/cv2\.resize\(crop, \(128, 128\)/);
  assert.match(pre,/raw_bgr\.transpose\(2, 0, 1\)/);
  assert.doesNotMatch(pre,/COLOR_BGR2RGB|151\.2405|119\.5950|63\.0105/);
  assert.match(s,/def pad_face_crop[\s\S]*width \* 0\.10[\s\S]*height \* 0\.40/);
  assert.match(s,/padSpoofScore/);
});
