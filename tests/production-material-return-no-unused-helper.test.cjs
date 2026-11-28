const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const service = readFileSync(join(__dirname, '..', 'modules', 'production', 'material-return-service.ts'), 'utf8');

test('return view type is derived directly from Prisma select without unused runtime helper', () => {
  assert.match(service, /type ReturnView = Prisma\.ProductionMaterialReturnGetPayload<\{ select: typeof returnSelect \}>;/);
  assert.match(service, /function viewReturn\(row: ReturnView\)/);
  assert.doesNotMatch(service, /function readReturn\(/);
  assert.match(service, /function fail\(message: string, statusCode = 409\): never/);
});
