const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const service = fs.readFileSync(
  path.join(__dirname, '..', 'modules', 'production', 'material-return-service.ts'),
  'utf8',
);

test('return-service failure helper is a TypeScript control-flow narrowing function', () => {
  assert.match(service, /function\s+fail\(message:\s*string,\s*statusCode\s*=\s*409\):\s*never\s*\{/);
  assert.doesNotMatch(service, /const\s+fail\s*=/);
  assert.match(service, /throw new ProductionMaterialReturnError\(message,\s*statusCode\)/);
});

test('missing kit, destination, return, and received kit are blocked before dereference', () => {
  assert.match(service, /if\(!kit\)fail\("کیت پیدا نشد\."\s*,\s*404\)/);
  assert.match(service, /if\(!location\)fail\("محل انبار مقصد فعال نیست\."\)/);
  assert.match(service, /if\(!row\|\|row\.status!=="REQUESTED"\)fail\(/);
  assert.match(service, /if\(!kit\|\|kit\.status!=="ACCEPTED"\)fail\(/);
});

test('return receipt stock posting remains transaction-only and quarantined', () => {
  assert.match(service, /return transaction\(async tx=>\{/);
  assert.match(service, /if\(input\.decision==="RECEIVED"\)\{/);
  assert.match(service, /status:"QUARANTINE"/);
  assert.match(service, /movementType:"RETURN"/);
  assert.match(service, /if\(updated\.count!==1\)fail\(/);
});
