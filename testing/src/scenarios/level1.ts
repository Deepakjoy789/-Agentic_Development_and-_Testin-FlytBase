import type { Browser } from 'playwright';
import {
  APP_URL,
  closeSessions,
  createIncidentInUi,
  openUserSession,
  type UserSession,
} from '../browser/session.js';
import { fetchIncidentDetailApi } from '../assertions/oracle.js';
import { buildEvidence, captureScreenshot } from '../evidence/collector.js';
import type { ScenarioResult } from '../evidence/types.js';

export async function runLevel1Scenarios(browser: Browser, runId: string): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];

  // L1-01: Visual, Responsive UI & Validation
  results.push(await testVisualResponsiveAndValidation(browser, runId));

  // L1-02: Complete End-to-End Incident Workflow & End Status Persistence
  results.push(await testFullIncidentLifecycle(browser, runId));

  // L1-03: Rapid Double-Click Join Duplicate Participation Guard
  results.push(await testDuplicateJoinProtection(browser, runId));

  return results;
}

async function testVisualResponsiveAndValidation(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L1-01';
  const sessions: UserSession[] = [];
  const repro = [
    `Open ${APP_URL} at desktop (1440x900) and mobile (390x844) viewports`,
    'Submit empty/short login name and verify validation error',
    'Sign in and verify lobby controls render with zero console/network 5xx errors',
  ];

  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.getByTestId('login-form').waitFor({ state: 'visible', timeout: 10000 });

    // Validate form blocks 1-char name
    await page.getByTestId('login-name-input').fill('A');
    await page.getByTestId('login-submit').click();
    await page.getByTestId('login-error').waitFor({ state: 'visible', timeout: 5000 });

    // Check mobile viewport horizontal overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    await context.close();

    const s = await openUserSession(browser, { displayName: 'QA-L1-Visual', role: 'commander' });
    sessions.push(s);
    await s.page.getByTestId('incident-create-form').waitFor({ state: 'visible', timeout: 5000 });

    const shot = await captureScreenshot(s.page, runId, id);
    const hasErrors = s.monitor.consoleErrors.length > 0 || s.monitor.networkErrors.length > 0;

    return {
      id,
      scenario: 'Visual, Responsive UI & Form Validation',
      level: 1,
      category: 'Visual & Responsive UI',
      status: overflow || hasErrors ? 'FAIL' : 'PASS',
      severity: hasErrors ? 'HIGH' : 'MEDIUM',
      durationMs: Date.now() - start,
      expected: 'Form validates short inputs, mobile viewport fits without horizontal overflow, and zero console/5xx errors occur.',
      actual: overflow
        ? 'Horizontal overflow detected at 390px mobile viewport.'
        : hasErrors
          ? `Detected ${s.monitor.consoleErrors.length} console errors and ${s.monitor.networkErrors.length} 5xx responses.`
          : 'Login validation, responsive layout, and lobby UI rendered cleanly with zero errors.',
      evidence: buildEvidence({ screenshot: shot, monitor: s.monitor, reproductionSteps: repro }),
    };
  } catch (err) {
    return {
      id,
      scenario: 'Visual, Responsive UI & Form Validation',
      level: 1,
      category: 'Visual & Responsive UI',
      status: 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Login and lobby UI render cleanly.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: null, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testFullIncidentLifecycle(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L1-02';
  const sessions: UserSession[] = [];
  const title = `Fire Sector ${Date.now().toString().slice(-4)}`;
  const repro = [
    'Sign in as Commander, create a live incident',
    'Verify drone list & telemetry panel load in workspace',
    'Send group message, place shared marker, then click End Incident',
    'Reload browser and inspect incident status in UI and API',
  ];

  try {
    const cmdr = await openUserSession(browser, { displayName: 'QA-Commander', role: 'commander' });
    sessions.push(cmdr);
    const incId = await createIncidentInUi(cmdr.page, title, 'Industrial fire drill');

    // Wait for drones to populate
    await cmdr.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 15000 });

    // Send chat message
    await cmdr.page.getByTestId('chat-input').fill('Initial perimeter established');
    await cmdr.page.getByTestId('chat-send-btn').click();
    await cmdr.page.getByTestId('chat-messages').getByText('Initial perimeter established').waitFor({ timeout: 8000 });

    // Place marker
    await cmdr.page.getByTestId('tab-markers').click();
    await cmdr.page.getByTestId('marker-title-input').fill('Staging Alpha');
    await cmdr.page.getByTestId('marker-submit-btn').click();
    await cmdr.page.getByTestId('marker-list').getByText('Staging Alpha').waitFor({ timeout: 8000 });

    // End incident and verify status BOTH immediately AND after reload + API check
    await cmdr.page.getByTestId('end-incident-btn').click();
    await cmdr.page.getByTestId('ended-readonly-banner').waitFor({ state: 'visible', timeout: 8000 });

    await cmdr.page.reload({ waitUntil: 'domcontentloaded' });
    await cmdr.page.getByTestId('workspace-incident-status').waitFor({ state: 'visible', timeout: 15000 });
    const uiStatusAfterReload = (await cmdr.page.getByTestId('workspace-incident-status').textContent())?.trim();
    const apiDetail = await fetchIncidentDetailApi(incId);
    const shot = await captureScreenshot(cmdr.page, runId, id);

    const passed = uiStatusAfterReload === 'ended' && apiDetail.incident.status === 'ended';

    return {
      id,
      scenario: 'End-to-End Incident Lifecycle & Closure Persistence',
      level: 1,
      category: 'End-to-end Workflow',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: "Ending an incident persists status='ended' in UI, across reload, and in GET /api/incidents/:id.",
      actual: passed
        ? `Incident ${incId} transitioned to 'ended' in UI and persisted across reload.`
        : `Status mismatch after End Incident: UI after reload='${uiStatusAfterReload}', API status='${apiDetail.incident.status}'.`,
      evidence: buildEvidence({
        screenshot: shot,
        monitor: cmdr.monitor,
        apiSnapshot: apiDetail.incident,
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'End-to-End Incident Lifecycle & Closure Persistence',
      level: 1,
      category: 'End-to-end Workflow',
      status: 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Complete create -> act -> end workflow succeeds and persists.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testDuplicateJoinProtection(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L1-03';
  const sessions: UserSession[] = [];
  const title = `DoubleClick Guard ${Date.now().toString().slice(-4)}`;
  const repro = [
    'User A creates an active incident',
    'User B rapidly double-clicks the Join Incident button',
    'Inspect participant list in UI and API for duplicate entries of User B',
  ];

  try {
    const userA = await openUserSession(browser, { displayName: 'QA-Creator', role: 'commander' });
    sessions.push(userA);
    const incId = await createIncidentInUi(userA.page, title);

    const userB = await openUserSession(browser, { displayName: 'QA-DoubleClick', role: 'responder' });
    sessions.push(userB);
    await userB.page.getByTestId('refresh-incidents-btn').click();
    const joinBtn = userB.page.getByTestId(`join-incident-${incId}`);
    await joinBtn.waitFor({ state: 'visible', timeout: 10000 });

    // Trigger rapid double-click via simultaneous DOM clicks (tests both disabled-state & race guard)
    await joinBtn.evaluate((el) => {
      (el as HTMLButtonElement).click();
      (el as HTMLButtonElement).click();
    });

    await userB.page.getByTestId('workspace-incident-title').waitFor({ state: 'visible', timeout: 15000 });
    await userB.page.getByTestId('tab-members').click();

    const apiDetail = await fetchIncidentDetailApi(incId);
    const activeEntriesForB = apiDetail.members.filter(
      (m) => m.displayName === 'QA-DoubleClick' && m.isActive,
    );
    const uiRowsForB = await userB.page.locator('[data-testid^="participant-row-"]').evaluateAll((els) =>
      els.filter((el) => el.textContent?.includes('QA-DoubleClick')).length,
    );

    const shot = await captureScreenshot(userB.page, runId, id);
    const passed = activeEntriesForB.length === 1 && uiRowsForB === 1;

    return {
      id,
      scenario: 'Duplicate Participation Guard on Rapid Double-Click Join',
      level: 1,
      category: 'Functional UI',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Rapid double-clicking Join adds QA-DoubleClick exactly once (1 API row, 1 UI roster entry).',
      actual: passed
        ? 'QA-DoubleClick joined exactly once without duplicate participant entries.'
        : `Duplicate participation detected! API active entries for QA-DoubleClick=${activeEntriesForB.length}, UI rows=${uiRowsForB}.`,
      evidence: buildEvidence({
        screenshot: shot,
        monitor: userB.monitor,
        apiSnapshot: apiDetail.members,
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    const shot = sessions[1] ? await captureScreenshot(sessions[1].page, runId, id) : null;
    return {
      id,
      scenario: 'Duplicate Participation Guard on Rapid Double-Click Join',
      level: 1,
      category: 'Functional UI',
      status: 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Rapid double-clicking Join adds participant once.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[1]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}
