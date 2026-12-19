#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const testingDir = resolve(repoRoot, 'testing');
const apiUrl = process.env.API_URL || 'http://localhost:4000';

const BUG_SCOPES = [
  { id: 'BUG-01', scope: 'level1' },
  { id: 'BUG-02', scope: 'level1' },
  { id: 'BUG-03', scope: 'level2' },
  { id: 'BUG-04', scope: 'level2' },
  { id: 'BUG-05', scope: 'level2' },
  { id: 'BUG-06', scope: 'level3' },
  { id: 'BUG-07', scope: 'level3' },
  { id: 'BUG-08', scope: 'level3' },
];

async function setBugs(action, id) {
  const url = action === 'clear' ? `${apiUrl}/api/bugs` : `${apiUrl}/api/bugs/${id}/${action}`;
  const method = action === 'clear' ? 'DELETE' : 'POST';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { method, headers: { connection: 'close' } });
      if (!res.ok) throw new Error(`Failed to ${action} ${id}: ${res.status}`);
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

function runTesting(scope) {
  try {
    execFileSync('npx.cmd', ['tsx', 'src/cli.ts', scope], { cwd: testingDir, stdio: 'pipe', shell: true });
    return 0;
  } catch (err) {
    return err.status ?? 1;
  }
}

async function main() {
  const results = [];
  await setBugs('clear');

  for (const item of BUG_SCOPES) {
    console.log(`\n[Matrix] Enabling ${item.id} and running IncidentGuard (${item.scope})...`);
    await setBugs('enable', item.id);
    const exitCode = runTesting(item.scope);
    const report = JSON.parse(readFileSync(resolve(testingDir, 'reports', 'latest.json'), 'utf8'));
    const failed = report.results.filter((r) => r.status === 'FAIL');
    await setBugs('clear');

    const entry = {
      bugId: item.id,
      scope: item.scope,
      health: report.health,
      exitCode,
      detectedScenarios: failed.map((f) => ({
        id: f.id,
        scenario: f.scenario,
        actual: f.actual,
        screenshot: f.evidence?.screenshot,
      })),
    };
    console.log(
      `[Matrix] ${item.id} -> health=${entry.health}, caught=${entry.detectedScenarios.map((d) => d.id).join(', ') || 'NONE'}`,
    );
    results.push(entry);
  }

  console.log('\n[Matrix] Disabling all bugs and running full clean suite (all)...');
  await setBugs('clear');
  const cleanCode = runTesting('all');
  const cleanReport = JSON.parse(readFileSync(resolve(testingDir, 'reports', 'latest.json'), 'utf8'));

  const output = {
    executedAt: new Date().toISOString(),
    bugResults: results,
    cleanRun: {
      runId: cleanReport.runId,
      health: cleanReport.health,
      exitCode: cleanCode,
      summary: cleanReport.summary,
    },
  };
  const outPath = resolve(testingDir, 'reports', 'bug-matrix.json');
  writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`\n[Matrix] Saved full bug detection matrix to ${outPath}`);
  console.log(`[Matrix] Clean run health: ${cleanReport.health} (${cleanReport.summary.passed}/${cleanReport.summary.total} passed)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
