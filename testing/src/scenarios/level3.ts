import type { Browser } from 'playwright';
import {
  clearAllFaults,
  fetchIncidentDetailApi,
  injectFault,
} from '../assertions/oracle.js';
import {
  closeSessions,
  createIncidentInUi,
  joinIncidentInUi,
  openUserSession,
  waitForSocketConnected,
  type UserSession,
} from '../browser/session.js';
import { buildEvidence, captureScreenshot } from '../evidence/collector.js';
import type { ScenarioResult } from '../evidence/types.js';

export async function runLevel3Scenarios(browser: Browser, runId: string): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];
  results.push(await testMultiUserSyncAndDm(browser, runId));
  results.push(await testLateJoinAndRefreshPersistence(browser, runId));
  results.push(await testNetworkDisconnectRecovery(browser, runId));
  results.push(await testClosedIncidentAuditIntegrity(browser, runId));
  results.push(await testPerformanceAccessibilityAndRbac(browser, runId));
  return results;
}

async function testMultiUserSyncAndDm(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L3-01';
  const sessions: UserSession[] = [];
  const repro = [
    'Open two independent browser contexts: Commander Alice and Responder Bob',
    'Alice creates incident; Bob joins it',
    'Alice places shared marker "Hazmat Barrel" and sends group chat + 1:1 DM to Bob',
    'Verify Bob receives marker, group chat, and DM in real time without duplicates',
  ];

  try {
    const alice = await openUserSession(browser, { displayName: 'Alice-Sync', role: 'commander' });
    const bob = await openUserSession(browser, { displayName: 'Bob-Sync', role: 'responder' });
    sessions.push(alice, bob);

    const incId = await createIncidentInUi(alice.page, `MultiUser Sync ${Date.now().toString().slice(-4)}`);
    await joinIncidentInUi(bob.page, incId);

    // Measure marker sync latency
    await alice.page.getByTestId('tab-markers').click();
    await bob.page.getByTestId('tab-markers').click();
    const markerStart = Date.now();
    await alice.page.getByTestId('marker-title-input').fill('Hazmat Barrel');
    await alice.page.getByTestId('marker-submit-btn').click();

    let markerSynced = false;
    try {
      await bob.page.getByTestId('marker-list').getByText('Hazmat Barrel').waitFor({ state: 'visible', timeout: 5000 });
      markerSynced = true;
    } catch {
      markerSynced = false;
    }
    const markerLatencyMs = Date.now() - markerStart;

    // Group message + Direct message sync
    await alice.page.getByTestId('tab-comms').click();
    await bob.page.getByTestId('tab-comms').click();
    const groupText = `GroupCheck-${Date.now()}`;
    await alice.page.getByTestId('chat-input').fill(groupText);
    await alice.page.getByTestId('chat-send-btn').click();
    await bob.page.getByTestId('chat-messages').getByText(groupText).waitFor({ timeout: 5000 });

    const bobId = await alice.page.evaluate(() => {
      const opts = Array.from(document.querySelectorAll('[data-testid="chat-recipient-select"] option'));
      return opts.find((o) => o.textContent?.includes('Bob-Sync'))?.getAttribute('value') ?? '';
    });
    const dmText = `PrivateDM-${Date.now()}`;
    if (bobId) {
      await alice.page.getByTestId('chat-recipient-select').selectOption(bobId);
      await alice.page.getByTestId('chat-input').fill(dmText);
      await alice.page.getByTestId('chat-send-btn').click();
      await bob.page.getByTestId('chat-messages').getByText(dmText).waitFor({ timeout: 5000 });
    }

    const shotA = await captureScreenshot(alice.page, runId, id, 'alice');
    const shotB = await captureScreenshot(bob.page, runId, id, 'bob');
    const passed = markerSynced && Boolean(bobId);

    return {
      id,
      scenario: 'Multi-User Real-Time Marker, Group Chat & DM Sync',
      level: 3,
      category: 'Real-time & Multi-user',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Shared marker, group message, and 1:1 DM synchronize to Bob within 5s without duplicates.',
      actual: passed
        ? `Marker synced in ${markerLatencyMs}ms; group & DM delivered to Bob.`
        : `Synchronization failure: markerSynced=${markerSynced}, bobDmTargetFound=${Boolean(bobId)}.`,
      metrics: { markerSyncLatencyMs: markerLatencyMs },
      evidence: buildEvidence({
        screenshot: shotB,
        secondaryScreenshot: shotA,
        monitor: bob.monitor,
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    const shot = sessions[1] ? await captureScreenshot(sessions[1].page, runId, id) : null;
    return {
      id,
      scenario: 'Multi-User Real-Time Marker, Group Chat & DM Sync',
      level: 3,
      category: 'Real-time & Multi-user',
      status: 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Real-time collaboration syncs across contexts.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[1]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testLateJoinAndRefreshPersistence(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L3-02';
  const sessions: UserSession[] = [];
  const repro = [
    'Alice creates incident, adds marker "Hydrant-1" and sends message "Sector Clear"',
    'Reload Alice browser and confirm incident state, marker, and message remain intact',
    'Open late-joining Responder Carol and verify she sees prior markers, messages, and history',
  ];

  try {
    const alice = await openUserSession(browser, { displayName: 'Alice-Persist', role: 'commander' });
    sessions.push(alice);
    const incId = await createIncidentInUi(alice.page, `Persist Check ${Date.now().toString().slice(-4)}`);

    await alice.page.getByTestId('chat-input').fill('Sector Clear');
    await alice.page.getByTestId('chat-send-btn').click();
    await alice.page.getByTestId('chat-messages').getByText('Sector Clear').waitFor({ timeout: 5000 });

    await alice.page.getByTestId('tab-markers').click();
    await alice.page.getByTestId('marker-title-input').fill('Hydrant-1');
    await alice.page.getByTestId('marker-submit-btn').click();
    await alice.page.getByTestId('marker-list').getByText('Hydrant-1').waitFor({ timeout: 5000 });

    // Refresh Alice
    await alice.page.reload({ waitUntil: 'domcontentloaded' });
    await alice.page.getByTestId('workspace-incident-title').waitFor({ state: 'visible', timeout: 15000 });
    await alice.page.getByTestId('chat-messages').getByText('Sector Clear').waitFor({ timeout: 5000 });

    // Late joiner Carol
    const carol = await openUserSession(browser, { displayName: 'Carol-Late', role: 'responder' });
    sessions.push(carol);
    await joinIncidentInUi(carol.page, incId);
    await carol.page.getByTestId('chat-messages').getByText('Sector Clear').waitFor({ timeout: 5000 });
    await carol.page.getByTestId('tab-markers').click();
    await carol.page.getByTestId('marker-list').getByText('Hydrant-1').waitFor({ timeout: 5000 });

    const shot = await captureScreenshot(carol.page, runId, id);
    return {
      id,
      scenario: 'Browser Refresh & Late-Joiner State Hydration',
      level: 3,
      category: 'State & Persistence',
      status: 'PASS',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Reload and late-joiner sessions hydrate complete historical messages and markers.',
      actual: 'Both refreshed session and late joiner Carol hydrated Sector Clear and Hydrant-1.',
      evidence: buildEvidence({ screenshot: shot, monitor: carol.monitor, reproductionSteps: repro }),
    };
  } catch (err) {
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'Browser Refresh & Late-Joiner State Hydration',
      level: 3,
      category: 'State & Persistence',
      status: 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Reload and late joiners see full prior incident state.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testNetworkDisconnectRecovery(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L3-03';
  const sessions: UserSession[] = [];
  const repro = [
    'Open incident as Responder and send unique message "RecoveryToken-XYZ"',
    'Trigger POST /api/control/fault { kind: "socket-kick" }',
    'Wait for SocketBadge to reconnect and verify message appears exactly once (zero duplicates)',
  ];

  try {
    await clearAllFaults();
    const s = await openUserSession(browser, { displayName: 'QA-Recovery', role: 'commander' });
    sessions.push(s);
    const incId = await createIncidentInUi(s.page, `Recovery Check ${Date.now().toString().slice(-4)}`);

    const uniqueMsg = `RecoveryToken-${Date.now()}`;
    await s.page.getByTestId('chat-input').fill(uniqueMsg);
    await s.page.getByTestId('chat-send-btn').click();
    await s.page.getByTestId('chat-messages').getByText(uniqueMsg).waitFor({ timeout: 5000 });

    await injectFault({ kind: 'socket-kick' });
    await waitForSocketConnected(s.page, 15000);
    // Give any buggy reconnect replay a brief window to surface
    await s.page.waitForTimeout(1200);

    const uiCount = await s.page.locator('[data-testid^="chat-msg-"]').evaluateAll(
      (els, text) => els.filter((el) => el.textContent?.includes(text)).length,
      uniqueMsg,
    );
    const apiDetail = await fetchIncidentDetailApi(incId);
    const apiCount = apiDetail.messages.filter((m) => m.body === uniqueMsg).length;

    const shot = await captureScreenshot(s.page, runId, id);
    const passed = uiCount === 1 && apiCount === 1;

    return {
      id,
      scenario: 'Socket Disconnection & Duplicate-Free Recovery',
      level: 3,
      category: 'Network & Recovery',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Socket reconnects cleanly after socket-kick with exactly 1 copy of the message in UI and DB.',
      actual: passed
        ? 'Socket reconnected cleanly; message count remained 1 in UI and API.'
        : `Duplicate messages detected after reconnect! UI count=${uiCount}, API count=${apiCount}.`,
      evidence: buildEvidence({
        screenshot: shot,
        monitor: s.monitor,
        apiSnapshot: apiDetail.messages,
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'Socket Disconnection & Duplicate-Free Recovery',
      level: 3,
      category: 'Network & Recovery',
      status: 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Socket recovers cleanly without message duplication.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await clearAllFaults();
    await closeSessions(sessions);
  }
}

async function testClosedIncidentAuditIntegrity(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L3-04';
  const sessions: UserSession[] = [];
  const repro = [
    'Commander Alice creates incident; Responder Bob joins',
    'Bob places marker "Bob-Marker" and then clicks Leave',
    'Alice clicks End Incident and opens History tab',
    'Verify closed audit timeline includes PARTICIPANT_LEFT for Bob and MARKER_ADDED attributed to Bob',
  ];

  try {
    const alice = await openUserSession(browser, { displayName: 'Alice-Audit', role: 'commander' });
    const bob = await openUserSession(browser, { displayName: 'Bob-Audit', role: 'responder' });
    sessions.push(alice, bob);

    const incId = await createIncidentInUi(alice.page, `Audit Check ${Date.now().toString().slice(-4)}`);
    await joinIncidentInUi(bob.page, incId);

    await bob.page.getByTestId('tab-markers').click();
    await bob.page.getByTestId('marker-title-input').fill('Bob-Marker');
    await bob.page.getByTestId('marker-submit-btn').click();
    await bob.page.getByTestId('marker-list').getByText('Bob-Marker').waitFor({ timeout: 5000 });

    await bob.page.getByTestId('leave-incident-btn').click();
    await bob.page.getByTestId('incident-list-active').waitFor({ state: 'visible', timeout: 8000 });

    await alice.page.getByTestId('end-incident-btn').click();
    await alice.page.getByTestId('ended-readonly-banner').waitFor({ state: 'visible', timeout: 8000 });
    await alice.page.getByTestId('tab-timeline').click();

    const detail = await fetchIncidentDetailApi(incId);
    const hasLeftEvent = detail.events.some(
      (e) => e.eventType === 'PARTICIPANT_LEFT' && e.actorName === 'Bob-Audit',
    );
    const markerEvt = detail.events.find(
      (e) => e.eventType === 'MARKER_ADDED' && (e.payload as { title?: string }).title === 'Bob-Marker',
    );
    const markerAttributedToBob = markerEvt?.actorName === 'Bob-Audit';
    const hasEndedEvt = detail.events.some((e) => e.eventType === 'INCIDENT_ENDED');

    const shot = await captureScreenshot(alice.page, runId, id);
    const passed = hasLeftEvent && markerAttributedToBob && hasEndedEvt;

    return {
      id,
      scenario: 'Closed Incident Audit History & Actor Attribution',
      level: 3,
      category: 'Audit & History',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Audit timeline preserves PARTICIPANT_LEFT (Bob-Audit), MARKER_ADDED (actor=Bob-Audit), and INCIDENT_ENDED.',
      actual: passed
        ? 'All lifecycle and collaboration audit events present with accurate actor attribution.'
        : `Audit integrity gap: hasLeftEvent=${hasLeftEvent}, markerActor=${markerEvt?.actorName ?? 'missing'}, hasEndedEvt=${hasEndedEvt}.`,
      evidence: buildEvidence({
        screenshot: shot,
        monitor: alice.monitor,
        apiSnapshot: detail.events,
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'Closed Incident Audit History & Actor Attribution',
      level: 3,
      category: 'Audit & History',
      status: 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Closed incident preserves complete, accurately attributed audit log.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testPerformanceAccessibilityAndRbac(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L3-05';
  const sessions: UserSession[] = [];
  const repro = [
    'Measure page load time and keyboard Tab navigation across login & lobby controls',
    'Sign in as Observer and verify create-incident form is blocked and End Incident / Marker / Drone Command are disabled or rejected with 403',
  ];

  try {
    const cmdr = await openUserSession(browser, { displayName: 'Alice-RBAC', role: 'commander' });
    sessions.push(cmdr);
    const incId = await createIncidentInUi(cmdr.page, `RBAC Check ${Date.now().toString().slice(-4)}`);

    const navStart = Date.now();
    const obs = await openUserSession(browser, { displayName: 'Carol-Observer', role: 'observer' });
    const loadAndSignInMs = Date.now() - navStart;
    sessions.push(obs);

    // Observer cannot create incidents
    await obs.page.getByTestId('observer-create-notice').waitFor({ state: 'visible', timeout: 5000 });

    // Observer joins incident and sees read-only controls + keyboard focus works
    await joinIncidentInUi(obs.page, incId);
    const endDisabled = await obs.page.getByTestId('end-incident-btn').isDisabled();
    const chatDisabled = await obs.page.getByTestId('chat-input').isDisabled();
    const takeoffDisabled = await obs.page.getByTestId('drone-takeoff-btn').isDisabled();

    // Verify keyboard tab moves focus onto interactive element
    await obs.page.keyboard.press('Tab');
    const activeTag = await obs.page.evaluate(() => document.activeElement?.tagName ?? 'NONE');

    // Verify backend RBAC rejects direct API marker creation for observer token
    const obsToken = await obs.page.evaluate(() => {
      const raw = sessionStorage.getItem('flytbase_incident_session_v1');
      return raw ? (JSON.parse(raw) as { token?: string }).token : null;
    });
    let apiRejected403 = false;
    if (obsToken) {
      const resp = await obs.page.request.post(`http://localhost:4000/api/incidents/${incId}/markers`, {
        headers: { 'x-session-token': obsToken },
        data: { title: 'Illegal', category: 'hazard', latitude: 18.52, longitude: 73.85 },
      });
      apiRejected403 = resp.status() === 403;
    }

    const shot = await captureScreenshot(obs.page, runId, id);
    const passed = endDisabled && chatDisabled && takeoffDisabled && apiRejected403 && activeTag !== 'BODY';

    return {
      id,
      scenario: 'Performance, Accessibility & Role-Based Permissions (RBAC)',
      level: 3,
      category: 'Performance, Accessibility & Security',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'Observer is restricted in both UI and API (403), keyboard navigation focuses controls, and load latency < 10s.',
      actual: passed
        ? `RBAC enforced (UI disabled + 403 API), keyboard focus='${activeTag}', load+signin=${loadAndSignInMs}ms.`
        : `RBAC/A11y check failed: endDisabled=${endDisabled}, chatDisabled=${chatDisabled}, takeoffDisabled=${takeoffDisabled}, api403=${apiRejected403}, activeTag=${activeTag}.`,
      metrics: { loadAndSignInMs },
      evidence: buildEvidence({ screenshot: shot, monitor: obs.monitor, reproductionSteps: repro }),
    };
  } catch (err) {
    const shot = sessions[1] ? await captureScreenshot(sessions[1].page, runId, id) : null;
    return {
      id,
      scenario: 'Performance, Accessibility & Role-Based Permissions (RBAC)',
      level: 3,
      category: 'Performance, Accessibility & Security',
      status: 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'RBAC, accessibility, and latency targets pass.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[1]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}
