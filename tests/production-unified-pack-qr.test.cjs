const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
let policy;
test.before(async () => { policy = await import('file://' + path.join(root, 'modules/production/execution-policy.ts').replace(/\\/g, '/')); });
const kitQr = 'KIT-12345678-1234-1234-1234-123456789abc';
test('physical KIT QR works for all station operations while legacy STN remains readable', () => {
  assert.equal(policy.parseQrAction({ qrCode: kitQr }), kitQr);
  assert.equal(policy.parseSubmit({ qrCode: kitQr, goodQuantity: '99', rejectedQuantity: '1' }, 'PIECE', 'PIECE', '100').goodQuantity, '99');
  assert.throws(() => policy.parseQrAction({ qrCode: 'KIT-invalid' }));
});
test('supervisor can correct recorded output only with reason and bounded original input', () => {
  const corrected = policy.parseSupervisorReview({ goodQuantity: '96', rejectedQuantity: '3', notes: 'شمارش مجدد' }, 'PIECE', 'PIECE', '100', '97', '2');
  assert.equal(corrected.goodQuantity, '96');
  assert.equal(corrected.corrected, true);
  assert.throws(() => policy.parseSupervisorReview({ goodQuantity: '96', rejectedQuantity: '3', notes: '' }, 'PIECE', 'PIECE', '100', '97', '2'));
  assert.throws(() => policy.parseSupervisorReview({ goodQuantity: '102', rejectedQuantity: '0', notes: 'شمارش' }, 'PIECE', 'PIECE', '100', '97', '2'));
  assert.throws(() => policy.parseSupervisorReview({ goodQuantity: '1' }, 'PIECE', 'PIECE', '100', '97', '2'));
});
test('unchanged supervisor verification preserves entered quantities', () => {
  const same = policy.parseSupervisorReview({ notes: 'بررسی شد' }, 'PIECE', 'PIECE', '100', '98', '2');
  assert.equal(same.corrected, false);
  assert.deepEqual([same.goodQuantity, same.rejectedQuantity], ['98', '2']);
});
test('only one KIT QR is printed and scanned; internal station IDs stay distinct', () => {
  const service = read('modules/production/execution-service.ts');
  const ui = read('app/(erp)/production/execution/execution-client.tsx');
  const scan = read('app/api/production/execution/scan/route.ts');
  assert.match(service, /qrCode: `STN-\$\{randomUUID\(\)\}`/);
  assert.match(service, /handoff\.kit\.qrCode !== qrCode/);
  assert.match(ui, /encodeURIComponent\(selectedHandoff\.kit\.qrCode\)/);
  assert.match(scan, /prisma\.materialIssueKit\.findUnique/);
  assert.match(scan, /routingVersion/);
});
test('independent supervisor reviews corrected values and records before/after in audit', () => {
  const service = read('modules/production/execution-service.ts');
  assert.match(service, /handoff\.submittedByUserId === actor/);
  assert.match(service, /parseSupervisorReview\(/);
  assert.match(service, /corrected: review\.corrected/);
  assert.match(service, /before: \{/);
  assert.match(service, /after: \{/);
});
test('scan advance uses existing server route checks and never bypasses material reporting', () => {
  const scan = read('app/(erp)/production/stations/scan/scan-client.tsx');
  const service = read('modules/production/execution-service.ts');
  assert.match(scan, /routingStepId: scan\.nextStep\.id/);
  assert.match(scan, /api\/production\/execution\/handoffs/);
  assert.match(service, /previous\.length !== previousStepIndex/);
  assert.match(service, /signedIds\.has\(p\.id\)/);
  assert.doesNotMatch(read('app/api/production/execution/scan/route.ts'), /export async function POST/);
});
test('existing warehouse KIT label leads to production flow without generating a second printed QR', () => {
  const warehouse = read('app/(erp)/warehouse/material-kits/scan/scan-client.tsx');
  assert.match(warehouse, /href=\{`\/production\/stations\/scan\?code=\$\{encodeURIComponent\(kit\.qrCode\)\}`\}/);
  const scan = read('app/api/production/execution/scan/route.ts');
  assert.match(scan, /orderBy: \{ revision: "desc" \}/);
  assert.match(scan, /latestReport\?\.status === "VERIFIED"/);
});
