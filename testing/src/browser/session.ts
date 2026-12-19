import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { attachMonitor, type PageMonitor } from '../evidence/collector.js';

export const APP_URL = process.env.APP_URL || 'http://localhost:4010';
export const API_URL = process.env.API_URL || 'http://localhost:4000';

export interface UserSession {
  context: BrowserContext;
  page: Page;
  monitor: PageMonitor;
  displayName: string;
  role: 'commander' | 'responder' | 'observer';
}

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
}

export async function openUserSession(
  browser: Browser,
  opts: {
    displayName: string;
    role: 'commander' | 'responder' | 'observer';
    viewport?: { width: number; height: number };
  },
): Promise<UserSession> {
  const context = await browser.newContext({
    viewport: opts.viewport ?? { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const monitor = attachMonitor(page);
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.getByTestId('login-form').waitFor({ state: 'visible', timeout: 15000 });
  await page.getByTestId('login-name-input').fill(opts.displayName);
  await page.getByTestId('login-role-select').selectOption(opts.role);
  await page.getByTestId('login-submit').click();
  await page.getByTestId('incident-list-active').waitFor({ state: 'visible', timeout: 15000 });
  await waitForSocketConnected(page);
  return { context, page, monitor, displayName: opts.displayName, role: opts.role };
}

export async function waitForSocketConnected(page: Page, timeout = 15000): Promise<void> {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="socket-status"]');
      return el?.textContent?.toLowerCase().includes('connected') && !el.textContent.toLowerCase().includes('disconnected');
    },
    undefined,
    { timeout },
  );
}

export async function createIncidentInUi(page: Page, title: string, description = ''): Promise<string> {
  await page.getByTestId('incident-title-input').fill(title);
  if (description) {
    await page.getByTestId('incident-desc-input').fill(description);
  }
  const createRespPromise = page.waitForResponse(
    (r) => r.url().endsWith('/api/incidents') && r.request().method() === 'POST',
    { timeout: 15000 },
  );
  await page.getByTestId('incident-create-btn').click();
  const resp = await createRespPromise;
  const json = (await resp.json()) as { incident: { id: string } };
  await page.getByTestId('workspace-incident-title').waitFor({ state: 'visible', timeout: 15000 });
  return json.incident.id;
}

export async function joinIncidentInUi(page: Page, incidentId: string): Promise<void> {
  await page.getByTestId('refresh-incidents-btn').click();
  const btn = page.getByTestId(`join-incident-${incidentId}`);
  await btn.waitFor({ state: 'visible', timeout: 15000 });
  await btn.click();
  await page.getByTestId('workspace-incident-title').waitFor({ state: 'visible', timeout: 15000 });
}

export async function closeSessions(sessions: UserSession[]): Promise<void> {
  for (const s of sessions) {
    await s.context.close().catch(() => undefined);
  }
}
