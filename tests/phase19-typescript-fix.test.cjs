const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('quality navigation uses an imported ShieldCheck icon', () => {
  const code = read('components/layout/erp-shell.tsx');
  assert.match(code, /import\s*\{[^}]*\bShieldCheck\b[^}]*\}\s*from\s*["']lucide-react["']/s);
  assert.match(code, /href:\s*["']\/production\/quality["'],\s*icon:\s*ShieldCheck/);
});

test('quality decisions retain a narrow validated enum type', async () => {
  const code = read('modules/production/scrap-analytics-policy.ts');
  assert.match(code, /if \(obj\.decision !== "CONFIRMED" && obj\.decision !== "REJECTED"\) throw/);
  assert.match(code, /decision: obj\.decision as "CONFIRMED" \| "REJECTED"/);
  const file = path.resolve(root, 'modules/production/scrap-analytics-policy.ts');
  const api = await import('file://' + file.replace(/\\/g, '/'));
  assert.equal(api.parseScrapReview({ decision: 'CONFIRMED', note: 'بازبینی مستقل' }).decision, 'CONFIRMED');
  assert.equal(api.parseScrapReview({ decision: 'REJECTED', note: 'مدرک ناکافی' }).decision, 'REJECTED');
  assert.throws(() => api.parseScrapReview({decision:'APPROVED', note:'نامعتبر'}), /تصمیم/);
});
