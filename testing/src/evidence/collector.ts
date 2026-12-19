import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import type { EvidenceRecord, NetworkLogEntry } from './types.js';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCREENSHOT_DIR = resolve(rootDir, 'evidence', 'screenshots');
export const REPORTS_DIR = resolve(rootDir, 'reports');

mkdirSync(SCREENSHOT_DIR, { recursive: true });
mkdirSync(REPORTS_DIR, { recursive: true });

export interface PageMonitor {
  consoleErrors: string[];
  networkErrors: NetworkLogEntry[];
  clear: () => void;
}

export function attachMonitor(page: Page): PageMonitor {
  const consoleErrors: string[] = [];
  const networkErrors: NetworkLogEntry[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore benign Chromium WebGL / terrain fallback warnings if non-fatal, record real errors
      consoleErrors.push(`[${new Date().toISOString()}] ${text}`);
    }
  });

  page.on('pageerror', (err) => {
    consoleErrors.push(`[${new Date().toISOString()}] PAGEERROR: ${err.message}`);
  });

  page.on('response', (res) => {
    const status = res.status();
    if (status >= 500) {
      networkErrors.push({
        url: res.url(),
        method: res.request().method(),
        status,
        timestamp: new Date().toISOString(),
      });
    }
  });

  return {
    consoleErrors,
    networkErrors,
    clear: () => {
      consoleErrors.length = 0;
      networkErrors.length = 0;
    },
  };
}

export async function captureScreenshot(page: Page, runId: string, scenarioId: string, tag = 'main'): Promise<string | null> {
  try {
    const filename = `${runId}_${scenarioId}_${tag}.png`.replace(/[^a-zA-Z0-9_.-]/g, '_');
    const fullPath = resolve(SCREENSHOT_DIR, filename);
    await page.screenshot({ path: fullPath, fullPage: false, timeout: 8000 });
    return `/evidence/screenshots/${filename}`;
  } catch {
    return null;
  }
}

export function buildEvidence(params: {
  screenshot: string | null;
  secondaryScreenshot?: string | null;
  monitor?: PageMonitor;
  apiSnapshot?: unknown;
  telemetrySnapshot?: unknown;
  reproductionSteps: string[];
}): EvidenceRecord {
  return {
    screenshot: params.screenshot,
    secondaryScreenshot: params.secondaryScreenshot,
    timestamp: new Date().toISOString(),
    consoleErrors: params.monitor ? [...params.monitor.consoleErrors] : [],
    networkErrors: params.monitor ? [...params.monitor.networkErrors] : [],
    apiSnapshot: params.apiSnapshot,
    telemetrySnapshot: params.telemetrySnapshot,
    reproduction_steps: params.reproductionSteps,
  };
}

export function saveReport(report: unknown, runId: string): string {
  const path = resolve(REPORTS_DIR, `${runId}.json`);
  writeFileSync(path, JSON.stringify(report, null, 2));
  const latestPath = resolve(REPORTS_DIR, 'latest.json');
  writeFileSync(latestPath, JSON.stringify(report, null, 2));
  return path;
}
