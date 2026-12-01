const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
test('manifest is standalone and includes valid PNG dimensions and attendance shortcut', () => {
  const m = JSON.parse(read('app/manifest.json'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  assert.equal(m.scope, '/');
  assert.equal(m.shortcuts[0].url, '/attendance/mobile');
  for (const icon of m.icons) {
    const b = fs.readFileSync(path.join(__dirname, '..', 'public', icon.src));
    assert.equal(b.subarray(1, 4).toString(), 'PNG');
    assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, icon.sizes);
  }
});
test('worker has lifecycle only; no fetch interception, storage or background replay', async () => {
  const handlers = new Map();
  let skipped = 0, claimed = 0;
  vm.runInNewContext(read('public/sahand-sw.js'), { self: {
    addEventListener: (key, fn) => handlers.set(key, fn),
    skipWaiting: async () => { skipped++; }, clients: { claim: async () => { claimed++; } },
  }});
  assert.deepEqual([...handlers.keys()], ['install', 'activate']);
  for (const event of handlers.keys()) {
    let task; handlers.get(event)({ waitUntil: p => {task = p;} }); await task;
  }
  assert.equal(skipped, 1); assert.equal(claimed, 1);
});
test('hardware diagnostics do not call server or start continuous tracking', () => {
  const s = read('components/attendance/local-mobile-attendance.tsx');
  const diagnostic = s.slice(s.indexOf('async function testHardware'), s.indexOf('async function capture'));
  assert.ok(diagnostic.includes('getFreshPosition()'));
  assert.ok(diagnostic.includes('openCamera()'));
  assert.ok(diagnostic.includes('releaseCamera()'));
  assert.doesNotMatch(diagnostic, /\b(?:post|fetch)\(/);
  assert.doesNotMatch(s, /watchPosition\(/);
  assert.match(s, /maximumAge: 0/);
  assert.match(s, /audio: false/);
});
test('attendance remains online with existing server challenge, frame and verification sequence', () => {
  const s = read('components/attendance/local-mobile-attendance.tsx');
  const capture = s.slice(s.indexOf('async function capture'), s.indexOf('return <main'));
  const indices = ['await openCamera()', 'await getFreshPosition()', '/api/attendance/challenges', '/api/attendance/local/session', '/api/attendance/local/frame', 'const fresh = await getFreshPosition()', '/verify`'].map(t => capture.indexOf(t));
  assert.ok(indices.every((i,j) => i >= 0 && (!j || i > indices[j-1])));
  assert.match(capture, /liveSessionToken: s.sessionToken/);
  assert.match(capture, /finally[\s\S]*releaseCamera\(\)/);
});
