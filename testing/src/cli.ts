import { executeSuite, type RunScope } from './orchestrator/runner.js';

const arg = (process.argv[2] ?? 'all') as RunScope;
const valid: RunScope[] = ['all', 'level1', 'level2', 'level3'];
if (!valid.includes(arg)) {
  console.error(`Invalid scope "${arg}". Use: all | level1 | level2 | level3`);
  process.exit(1);
}

console.log(`[IncidentGuard] Running ${arg} scenarios against running application...`);
const report = await executeSuite(arg);

console.log(`\n=== IncidentGuard Summary (${report.runId}) ===`);
console.log(`Health:   ${report.health}`);
console.log(
  `Scenarios: ${report.summary.passed}/${report.summary.total} PASSED, ${report.summary.failed} FAILED, ${report.summary.warnings} WARNINGS (${report.durationMs}ms)`,
);
for (const r of report.results) {
  console.log(`  [${r.status}] ${r.id} (L${r.level} ${r.category}): ${r.scenario} (${r.durationMs}ms)`);
  if (r.status !== 'PASS') {
    console.log(`      Expected: ${r.expected}`);
    console.log(`      Actual:   ${r.actual}`);
    if (r.evidence.screenshot) console.log(`      Evidence: ${r.evidence.screenshot}`);
  }
}

process.exit(report.health === 'HEALTHY' ? 0 : 1);
