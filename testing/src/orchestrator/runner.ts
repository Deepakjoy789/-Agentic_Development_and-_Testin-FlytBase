import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clearAllFaults, controlSim } from '../assertions/oracle.js';
import { launchBrowser } from '../browser/session.js';
import { REPORTS_DIR, saveReport } from '../evidence/collector.js';
import type { ScenarioResult, TestRunReport } from '../evidence/types.js';
import { runLevel1Scenarios } from '../scenarios/level1.js';
import { runLevel2Scenarios } from '../scenarios/level2.js';
import { runLevel3Scenarios } from '../scenarios/level3.js';

export type RunScope = 'all' | 'level1' | 'level2' | 'level3';

export async function executeSuite(scope: RunScope = 'all'): Promise<TestRunReport> {
  const runId = `run-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const startedAt = new Date().toISOString();
  const startMs = Date.now();

  await clearAllFaults();
  await controlSim('reset').catch(() => undefined);
  await controlSim('start', 1).catch(() => undefined);

  const browser = await launchBrowser();
  const results: ScenarioResult[] = [];

  try {
    if (scope === 'all' || scope === 'level1') {
      results.push(...(await runLevel1Scenarios(browser, runId)));
    }
    if (scope === 'all' || scope === 'level2') {
      results.push(...(await runLevel2Scenarios(browser, runId)));
    }
    if (scope === 'all' || scope === 'level3') {
      results.push(...(await runLevel3Scenarios(browser, runId)));
    }
  } finally {
    await browser.close().catch(() => undefined);
    await clearAllFaults();
    await controlSim('reset').catch(() => undefined);
    await controlSim('start', 1).catch(() => undefined);
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const warnings = results.filter((r) => r.status === 'WARNING').length;
  const inconclusive = results.filter((r) => r.status === 'INCONCLUSIVE').length;
  const criticalFailures = results.filter((r) => r.status === 'FAIL' && r.severity === 'CRITICAL').length;

  const report: TestRunReport = {
    runId,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startMs,
    scope,
    health: failed === 0 && inconclusive === 0 ? 'HEALTHY' : 'UNHEALTHY',
    summary: {
      total: results.length,
      passed,
      failed,
      warnings,
      inconclusive,
      criticalFailures,
    },
    results,
  };

  saveReport(report, runId);
  return report;
}

export function listReports(): TestRunReport[] {
  try {
    const files = readdirSync(REPORTS_DIR)
      .filter((f) => f.endsWith('.json') && f !== 'latest.json')
      .sort()
      .reverse()
      .slice(0, 25);
    return files.map((f) => JSON.parse(readFileSync(resolve(REPORTS_DIR, f), 'utf8')) as TestRunReport);
  } catch {
    return [];
  }
}

export function getReport(runId: string): TestRunReport | null {
  try {
    const file = runId === 'latest' ? 'latest.json' : `${runId}.json`;
    return JSON.parse(readFileSync(resolve(REPORTS_DIR, file), 'utf8')) as TestRunReport;
  } catch {
    return null;
  }
}
