const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../components/attendance/local-mobile-attendance.tsx'), 'utf8');
const diagnostic = source.slice(source.indexOf('async function testHardware'), source.indexOf('async function capture'));
test('camera preview attaches and plays the stream before a bounded display and releases in finally', () => {
  const steps = ['await openCamera()', 'video.current.srcObject = stream.current', 'await video.current.play()', 'setTimeout(resolve, 5000)', 'finally', 'releaseCamera()'];
  const indices = steps.map(step => diagnostic.indexOf(step));
  assert.ok(indices.every((i,j) => i >= 0 && (!j || i > indices[j-1])));
  assert.match(source, /function releaseCamera\(\)[\s\S]*?getTracks\(\)\.forEach\(t => t.stop\(\)\)/);
});
test('diagnostics distinguish GPS error codes and surface camera error name without server calls', () => {
  for (const code of [1,2,3]) assert.ok(diagnostic.includes(`code === ${code}`));
  assert.ok(diagnostic.includes('Camera (${name})'));
  assert.doesNotMatch(diagnostic, /\b(?:post|fetch)\(/);
});
