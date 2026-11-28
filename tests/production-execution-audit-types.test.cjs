const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(__dirname, '../modules/production/execution-service.ts');

test('downtime decision audit logs the validated typed decision, not unknown request data', () => {
  const source = fs.readFileSync(file, 'utf8');
  const start = source.indexOf('export async function decideMachineDowntime(');
  const end = source.indexOf('export async function offerStationHandoff(', start);
  assert.ok(start >= 0 && end > start);
  const section = source.slice(start, end);
  assert.match(section, /obj\.decision !== "CONFIRMED" && obj\.decision !== "REJECTED"/);
  assert.match(section, /const decision = obj\.decision as "CONFIRMED" \| "REJECTED"/);
  assert.match(section, /data:\s*\{\s*status:\s*decision/);
  assert.match(section, /details:\s*\{\s*decision\s*\}/);
  assert.match(section, /return\s*\{\s*id,\s*status:\s*decision\s*\}/);
  assert.doesNotMatch(section, /details:\s*\{\s*decision:\s*obj\.decision\s*\}/);
});
