import type { Browser } from 'playwright';
import {
  clearAllFaults,
  controlSim,
  fetchSimState,
  haversineMeters,
  injectFault,
} from '../assertions/oracle.js';
import { closeSessions, createIncidentInUi, openUserSession, type UserSession } from '../browser/session.js';
import { buildEvidence, captureScreenshot } from '../evidence/collector.js';
import type { ScenarioResult } from '../evidence/types.js';

export async function runLevel2Scenarios(browser: Browser, runId: string): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];
  results.push(await testTelemetryParityAndFlight(browser, runId));
  results.push(await testMapGeospatialAccuracy(browser, runId));
  results.push(await testVideoDroneAssociationAndSwitch(browser, runId));
  results.push(await testFreshnessAndVideoFreezeDetection(browser, runId));
  return results;
}

async function testTelemetryParityAndFlight(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L2-01';
  const sessions: UserSession[] = [];
  const repro = [
    'Ensure simulator is running and join a live incident',
    'Select drone-1 and compare UI Drone ID, battery, and coordinates against /api/control/state',
    'Issue takeoff command from UI and verify status transitions away from standby',
  ];

  try {
    await clearAllFaults();
    await controlSim('reset');
    await controlSim('start', 2);

    const s = await openUserSession(browser, { displayName: 'QA-Telemetry', role: 'commander' });
    sessions.push(s);
    await createIncidentInUi(s.page, `Telemetry Check ${Date.now().toString().slice(-4)}`);
    await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 15000 });
    await s.page.getByTestId('device-row-drone-1').click();

    await s.page.waitForFunction(
      () => document.querySelector('[data-testid="telemetry-battery"]')?.textContent !== '—',
      undefined,
      { timeout: 10000 },
    );

    const simBefore = await fetchSimState();
    const uiDroneId = (await s.page.getByTestId('telemetry-drone-id').textContent())?.trim();
    const uiBatteryText = (await s.page.getByTestId('telemetry-battery').textContent())?.trim() ?? '';
    const uiBatteryNum = Number.parseFloat(uiBatteryText);
    const simDrone1 = simBefore.drones['drone-1'];

    // Issue takeoff via UI button and observe in-air flight status update
    await s.page.getByTestId('drone-takeoff-btn').click();
    await s.page.waitForFunction(
      () => {
        const st = document.querySelector('[data-testid="status-flight"]')?.textContent?.trim();
        return st === 'taking_off' || st === 'in_flight';
      },
      undefined,
      { timeout: 10000 },
    );

    const uiStatus = (await s.page.getByTestId('status-flight').textContent())?.trim();
    const shot = await captureScreenshot(s.page, runId, id);
    await controlSim('reset');
    await controlSim('start', 1);

    const idMatches = uiDroneId === 'drone-1';
    const batteryMatches = Number.isFinite(uiBatteryNum) && Math.abs(uiBatteryNum - simDrone1.battery) <= 3;
    const passed = idMatches && batteryMatches && (uiStatus === 'taking_off' || uiStatus === 'in_flight');

    return {
      id,
      scenario: 'API & Live Telemetry Data Consistency',
      level: 2,
      category: 'API, Data & Telemetry',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'UI telemetry matches simulator snapshot (drone-1 ID, battery within 3%, and live takeoff status).',
      actual: passed
        ? `drone-1 telemetry matched simulator (battery=${uiBatteryText}, flight=${uiStatus}).`
        : `Mismatch: uiDroneId=${uiDroneId}, uiBattery=${uiBatteryText} vs sim=${simDrone1.battery}, status=${uiStatus}.`,
      evidence: buildEvidence({
        screenshot: shot,
        monitor: s.monitor,
        apiSnapshot: simDrone1,
        telemetrySnapshot: { uiDroneId, uiBatteryText, uiStatus },
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    await controlSim('reset').catch(() => undefined);
    await controlSim('start', 1).catch(() => undefined);
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'API & Live Telemetry Data Consistency',
      level: 2,
      category: 'API, Data & Telemetry',
      status: 'FAIL',
      severity: 'HIGH',
      durationMs: Date.now() - start,
      expected: 'UI telemetry matches live simulator state.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testMapGeospatialAccuracy(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L2-02';
  const sessions: UserSession[] = [];
  const repro = [
    'Open active incident workspace and wait for Cesium map entities to hydrate',
    'Fetch ground-truth drone-1 and drone-2 coordinates from /api/control/state',
    'Compare Cesium entity coordinates and UI telemetry coordinates against ground truth',
  ];

  try {
    await clearAllFaults();
    await controlSim('reset');
    await controlSim('start', 1);

    const s = await openUserSession(browser, { displayName: 'QA-Geospatial', role: 'commander' });
    sessions.push(s);
    await createIncidentInUi(s.page, `Geospatial Check ${Date.now().toString().slice(-4)}`);
    await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 15000 });

    await s.page.waitForFunction(
      () => {
        const raw = document.querySelector('[data-testid="map-canvas"]')?.getAttribute('data-drone-entities');
        if (!raw) return false;
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        return Boolean(parsed['drone-1'] && parsed['drone-2']);
      },
      undefined,
      { timeout: 15000 },
    );

    const simState = await fetchSimState();
    const mapEntitiesRaw = await s.page.getByTestId('map-canvas').getAttribute('data-drone-entities');
    const mapEntities = JSON.parse(mapEntitiesRaw || '{}') as Record<
      string,
      { lat: number; lon: number; height: number; freshness: string }
    >;

    const d1Sim = simState.drones['drone-1'];
    const d2Sim = simState.drones['drone-2'];
    const d1Map = mapEntities['drone-1'];
    const d2Map = mapEntities['drone-2'];

    const dist1 = d1Map && d1Sim ? haversineMeters(d1Map.lat, d1Map.lon, d1Sim.latitude, d1Sim.longitude) : Infinity;
    const dist2 = d2Map && d2Sim ? haversineMeters(d2Map.lat, d2Map.lon, d2Sim.latitude, d2Sim.longitude) : Infinity;

    const shot = await captureScreenshot(s.page, runId, id);
    const passed = dist1 <= 15 && dist2 <= 15;

    return {
      id,
      scenario: 'Map & Geospatial Coordinate Parity',
      level: 2,
      category: 'Map & Geospatial',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Rendered Cesium drone-1 and drone-2 positions match simulator coordinates within 15m.',
      actual: passed
        ? `drone-1 delta=${dist1.toFixed(2)}m, drone-2 delta=${dist2.toFixed(2)}m (within threshold).`
        : `Coordinate mismatch! drone-1 map=(${d1Map?.lat}, ${d1Map?.lon}) vs sim=(${d1Sim?.latitude.toFixed(6)}, ${d1Sim?.longitude.toFixed(6)}) [${dist1.toFixed(1)}m off]; drone-2 delta=${dist2.toFixed(1)}m.`,
      metrics: { drone1ErrorMeters: Number(dist1.toFixed(2)), drone2ErrorMeters: Number(dist2.toFixed(2)) },
      evidence: buildEvidence({
        screenshot: shot,
        monitor: s.monitor,
        apiSnapshot: { d1Sim, d2Sim },
        telemetrySnapshot: mapEntities,
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'Map & Geospatial Coordinate Parity',
      level: 2,
      category: 'Map & Geospatial',
      status: 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Map entities align with simulator coordinates.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testVideoDroneAssociationAndSwitch(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L2-03';
  const sessions: UserSession[] = [];
  const repro = [
    'Open incident workspace with Drone 1 selected and verify video reaches live state',
    'Switch video selector from drone-1 to drone-2',
    'Verify header label, data-drone-id, WHEP stream URL (/drone-2/whep), and decoded frame progression',
  ];

  try {
    await clearAllFaults();
    const s = await openUserSession(browser, { displayName: 'QA-Video', role: 'commander' });
    sessions.push(s);
    await createIncidentInUi(s.page, `Video Check ${Date.now().toString().slice(-4)}`);

    await s.page.getByTestId('video-drone-select').waitFor({ state: 'visible', timeout: 15000 });
    await s.page.getByTestId('video-drone-select').selectOption('drone-1');

    // Wait for Drone 1 video to play and decode frames
    await s.page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="video-player"]');
        const state = el?.getAttribute('data-state');
        const frames = Number(el?.getAttribute('data-frames-decoded') ?? 0);
        return state === 'live' && frames >= 2;
      },
      undefined,
      { timeout: 15000 },
    );

    const url1 = await s.page.getByTestId('video-player').getAttribute('data-stream-url');

    // Switch to Drone 2
    await s.page.getByTestId('video-drone-select').selectOption('drone-2');
    await s.page.waitForFunction(
      () => document.querySelector('[data-testid="video-header-label"]')?.textContent?.includes('Drone 2'),
      undefined,
      { timeout: 5000 },
    );

    // Wait for Drone 2 stream to settle & decode frames
    await s.page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="video-player"]');
        const state = el?.getAttribute('data-state');
        const frames = Number(el?.getAttribute('data-frames-decoded') ?? 0);
        return state === 'live' && frames >= 2;
      },
      undefined,
      { timeout: 15000 },
    );

    const headerLabel = (await s.page.getByTestId('video-header-label').textContent())?.trim() ?? '';
    const droneIdAttr = await s.page.getByTestId('video-player').getAttribute('data-drone-id');
    const url2 = await s.page.getByTestId('video-player').getAttribute('data-stream-url');
    const frames2 = Number((await s.page.getByTestId('video-player').getAttribute('data-frames-decoded')) ?? 0);

    const shot = await captureScreenshot(s.page, runId, id);
    const streamChanged = Boolean(url2 && url2 !== url1 && url2.includes('/drone-2/whep'));
    const passed = headerLabel.includes('Drone 2') && droneIdAttr === 'drone-2' && streamChanged && frames2 >= 2;

    return {
      id,
      scenario: 'Video Stream Association & Drone Switching',
      level: 2,
      category: 'Video & Media',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Switching to Drone 2 updates header, switches active WHEP stream to /drone-2/whep, and decodes frames.',
      actual: passed
        ? `Switched from ${url1} to ${url2} with ${frames2} decoded frames.`
        : `Stream association mismatch! Header="${headerLabel}", data-drone-id="${droneIdAttr}", url1="${url1}", url2="${url2}".`,
      evidence: buildEvidence({
        screenshot: shot,
        monitor: s.monitor,
        telemetrySnapshot: { headerLabel, droneIdAttr, url1, url2, frames2 },
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'Video Stream Association & Drone Switching',
      level: 2,
      category: 'Video & Media',
      status: 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Switching drones changes active WHEP video stream.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await closeSessions(sessions);
  }
}

async function testFreshnessAndVideoFreezeDetection(browser: Browser, runId: string): Promise<ScenarioResult> {
  const start = Date.now();
  const id = 'L2-04';
  const sessions: UserSession[] = [];
  const repro = [
    'Open incident workspace and confirm drone-1 telemetry is Fresh and video is Live',
    'Inject sim-offline fault for 10s; wait 9s and verify telemetry freshness becomes Stale/Disconnected (never Fresh)',
    'Clear sim-offline and inject video-freeze on drone-1 for 6s; verify video state never shows Live while frozen',
  ];

  try {
    await clearAllFaults();
    const s = await openUserSession(browser, { displayName: 'QA-Freshness', role: 'commander' });
    sessions.push(s);
    await createIncidentInUi(s.page, `Freshness Check ${Date.now().toString().slice(-4)}`);

    await s.page.getByTestId('device-row-drone-1').waitFor({ state: 'visible', timeout: 15000 });
    await s.page.waitForFunction(
      () =>
        document.querySelector('[data-testid="telemetry-freshness"]')?.textContent?.trim() === 'fresh' &&
        document.querySelector('[data-testid="video-state"]')?.textContent?.trim() === 'live',
      undefined,
      { timeout: 15000 },
    );

    // 1. Test stale telemetry detection under sim-offline
    await injectFault({ kind: 'sim-offline', seconds: 12 });
    let telemetryNotFresh = false;
    try {
      await s.page.waitForFunction(
        () => {
          const val = document.querySelector('[data-testid="telemetry-freshness"]')?.textContent?.trim();
          return val === 'stale' || val === 'disconnected';
        },
        undefined,
        { timeout: 11500 },
      );
      telemetryNotFresh = true;
    } catch {
      telemetryNotFresh = false;
    }
    const telemetryBadgeDuringFault = (await s.page.getByTestId('telemetry-freshness').textContent())?.trim();
    const shotTelemetry = await captureScreenshot(s.page, runId, id, 'stale_telemetry');

    await clearAllFaults();
    await s.page.waitForFunction(
      () => document.querySelector('[data-testid="telemetry-freshness"]')?.textContent?.trim() === 'fresh',
      undefined,
      { timeout: 12000 },
    );

    // 2. Test frozen video detection under video-freeze
    await s.page.waitForFunction(
      () => document.querySelector('[data-testid="video-state"]')?.textContent?.trim() === 'live',
      undefined,
      { timeout: 15000 },
    );

    await injectFault({ kind: 'video-freeze', deviceId: 'drone-1', seconds: 12 });
    let videoFrozenDetected = false;
    try {
      await s.page.waitForFunction(
        () => {
          const st = document.querySelector('[data-testid="video-state"]')?.textContent?.trim();
          return st === 'frozen' || st === 'reconnecting' || st === 'disconnected';
        },
        undefined,
        { timeout: 9500 },
      );
      videoFrozenDetected = true;
    } catch {
      videoFrozenDetected = false;
    }
    const videoBadgeDuringFreeze = (await s.page.getByTestId('video-state').textContent())?.trim();
    const shotVideo = await captureScreenshot(s.page, runId, id, 'frozen_video');

    await clearAllFaults();
    const passed = telemetryNotFresh && videoFrozenDetected;

    return {
      id,
      scenario: 'Telemetry Freshness & Video Freeze Detection',
      level: 2,
      category: 'Telemetry & Video Freshness',
      status: passed ? 'PASS' : 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Stale telemetry transitions from fresh -> stale/disconnected; frozen video is never labelled live.',
      actual: passed
        ? `Stale telemetry detected (${telemetryBadgeDuringFault}) and frozen video detected (${videoBadgeDuringFreeze}).`
        : `Detection failure: telemetryBadgeDuringFault=${telemetryBadgeDuringFault} (ok=${telemetryNotFresh}), videoBadgeDuringFreeze=${videoBadgeDuringFreeze} (ok=${videoFrozenDetected}).`,
      evidence: buildEvidence({
        screenshot: shotTelemetry,
        secondaryScreenshot: shotVideo,
        monitor: s.monitor,
        telemetrySnapshot: { telemetryBadgeDuringFault, videoBadgeDuringFreeze },
        reproductionSteps: repro,
      }),
    };
  } catch (err) {
    await clearAllFaults();
    const shot = sessions[0] ? await captureScreenshot(sessions[0].page, runId, id) : null;
    return {
      id,
      scenario: 'Telemetry Freshness & Video Freeze Detection',
      level: 2,
      category: 'Telemetry & Video Freshness',
      status: 'FAIL',
      severity: 'CRITICAL',
      durationMs: Date.now() - start,
      expected: 'Freshness indicators detect stale telemetry and frozen video.',
      actual: (err as Error).message,
      evidence: buildEvidence({ screenshot: shot, monitor: sessions[0]?.monitor, reproductionSteps: repro }),
    };
  } finally {
    await clearAllFaults();
    await closeSessions(sessions);
  }
}
