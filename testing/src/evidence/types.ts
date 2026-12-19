export type TestStatus = 'PASS' | 'FAIL' | 'WARNING' | 'INCONCLUSIVE';
export type TestSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type TestLevel = 1 | 2 | 3;

export interface NetworkLogEntry {
  url: string;
  method: string;
  status: number;
  timestamp: string;
}

export interface EvidenceRecord {
  screenshot: string | null;
  secondaryScreenshot?: string | null;
  timestamp: string;
  consoleErrors: string[];
  networkErrors: NetworkLogEntry[];
  apiSnapshot?: unknown;
  telemetrySnapshot?: unknown;
  reproduction_steps: string[];
}

export interface ScenarioResult {
  id: string;
  scenario: string;
  level: TestLevel;
  category: string;
  status: TestStatus;
  severity: TestSeverity;
  durationMs: number;
  expected: string;
  actual: string;
  metrics?: Record<string, number | string>;
  evidence: EvidenceRecord;
}

export interface TestRunReport {
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  scope: string;
  health: 'HEALTHY' | 'UNHEALTHY';
  summary: {
    total: number;
    passed: number;
    failed: number;
    warnings: number;
    inconclusive: number;
    criticalFailures: number;
  };
  results: ScenarioResult[];
}
