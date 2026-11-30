/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS CLI for Node on Windows. */
// One regression command; never installs dependencies, runs migrations or writes business data.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const stages = [
  ['TypeScript', ['node_modules/typescript/bin/tsc','--noEmit']],
  ['ESLint', ['node_modules/eslint/bin/eslint.js','.','--quiet']],
  ['Worktime policy tests', ['--import','tsx','--test',
    "tests/special-overtime-decision.test.ts",
    "tests/worktime-calendar-view.test.ts",
    "tests/monthly-work-unified-preview.test.ts",
    "tests/monthly-boundary-reconciliation.test.ts",
    "tests/correction-period-impact.test.ts",
    "tests/monthly-reconciliation-review.test.ts",
    "tests/attendance-correction-policy.test.ts",
    "tests/special-overtime-evidence.test.ts",
    "tests/unscheduled-premium-policy.test.ts",
    "tests/scheduled-premium-reconciliation.test.ts",
    "tests/scheduled-premium-policy.test.ts",
    "tests/night-work-policy.test.ts",
    "tests/holiday-attendance-split.test.ts",
    "tests/holiday-work-policy.test.ts",
    "tests/holiday-overtime-policy.test.ts",
    "tests/scheduled-overtime-policy.test.ts",
    "tests/attendance-review-policy.test.ts",
    "tests/deficit-compensation.test.ts",
    "tests/shared-daily-coverage.test.ts",
    "tests/daily-deficit-policy.test.ts",
    "tests/monthly-work-policy.test.ts",
    "tests/monthly-work-aggregation.test.ts",
    "tests/monthly-work-adversarial.test.ts",
    "tests/monthly-randomized-oracle.test.ts",
    "tests/monthly-single-employee-volume.test.ts",
    "tests/monthly-classified-allocation.test.ts",
    "tests/attendance-calculator.test.ts",
  ]],
  ['Worktime regression tests', ['--experimental-strip-types','--test',
    "tests/special-overtime-service.test.cjs",
    "tests/worktime-db-guard-audit.test.cjs",
    "tests/correction-period-submit.test.cjs",
    "tests/correction-period-review.test.cjs",
    "tests/scheduled-overtime-panel.test.cjs",
    "tests/scheduled-overtime-service.test.cjs",
    "tests/monthly-deficit-preview-ui.test.cjs",
    "tests/daily-shift-resolver.test.cjs",
    "tests/leave-real-schedule.test.cjs",
    "tests/leave-workspace-ui.test.cjs",
    "tests/leave-early-return-service.test.cjs",
    "tests/monthly-classified-db.test.cjs",
    "tests/exceptional-shift-api.test.cjs",
    "tests/erp-workspace-ui.test.cjs",
  ]],
];
function runStages(run = spawnSync, dbCandidate = false) {
  let failed = false;
  for (const [label,args] of dbCandidate ? [...stages,["PostgreSQL candidate (temporary fixtures)",["scripts/test-worktime-db-candidate.cjs"]],["Special overtime PostgreSQL candidate (temporary fixtures)",["scripts/test-worktime-special-db.cjs"]],["Review history PostgreSQL candidate (temporary fixtures)",["scripts/test-worktime-review-db.cjs"]]] : stages) {
    process.stdout.write(`\n--- ${label} ---\n`);
    const result = run(process.execPath,args,{cwd:root,stdio:'inherit'});
    if (result.error || result.status !== 0) {
      failed = true;
      process.stderr.write(`${label}: FAILED\n`);
    } else process.stdout.write(`${label}: PASS\n`);
  }
  return failed ? 1 : 0;
}
if (require.main === module) process.exitCode = runStages(spawnSync,process.argv.includes("--db-candidate"));
module.exports = {runStages,stages};
