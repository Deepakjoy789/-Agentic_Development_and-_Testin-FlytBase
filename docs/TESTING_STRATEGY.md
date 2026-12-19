# IncidentGuard Testing Strategy

## 1. Philosophy & Architecture

**IncidentGuard** verifies the running **Live Incident Response** application strictly from the user's perspective in real Chromium browser contexts (`testing/`), combining:
1. **Multi-Context Browser Automation (Playwright)** driving actual UI workflows (`http://localhost:4010`).
2. **Independent Ground-Truth Oracles** querying the simulator snapshot (`GET /api/control/state`), device registry (`GET /api/devices`), and incident APIs (`GET /api/incidents/:id`).
3. **Environment Fault Injection** via the starter kit's fault API (`POST /api/control/fault`) to validate freshness degradation, frozen video detection, and socket recovery.
4. **Black-Box Isolation**: `testing/` has zero imports from or HTTP calls to `/api/bugs`, `/api/internal/app-flags`, or `bug-injection/`.

---

## 2. Three-Level Coverage Matrix

| Level | Scenario ID | Category | Verification Method |
|---|---|---|---|
| **Level 1** | `L1-01` | Visual & Responsive UI | Checks login validation, 390px mobile horizontal overflow, console/5xx errors |
| **Level 1** | `L1-02` | End-to-End Workflow | Create incident → verify drones → chat → marker → End Incident → reload & API persistence |
| **Level 1** | `L1-03` | Functional UI / Concurrency | Rapid simultaneous double-click on Join verifies exactly 1 roster & API entry |
| **Level 2** | `L2-01` | API & Telemetry Consistency | Compares UI Drone ID, battery, and takeoff status against `/api/control/state` |
| **Level 2** | `L2-02` | Map & Geospatial Parity | Compares rendered Cesium entity coordinates (`data-drone-entities`) vs simulator via Haversine (`<= 15m`) |
| **Level 2** | `L2-03` | Video & Media Association | Verifies `drone-1` → `drone-2` switch updates header, `data-drone-id`, `/drone-2/whep` URL, and decoded frames |
| **Level 2** | `L2-04` | Freshness & Video Freeze | Injects `sim-offline` (verifies `fresh` → `stale`/`disconnected`) & `video-freeze` (verifies never labelled `live`) |
| **Level 3** | `L3-01` | Real-Time & Multi-User | Dual browser contexts: shared marker latency, group chat & 1:1 DM sync |
| **Level 3** | `L3-02` | State & Persistence | Browser refresh mid-incident + late-joiner hydration of prior markers & messages |
| **Level 3** | `L3-03` | Network & Recovery | Injects `socket-kick`, waits for reconnect, verifies zero duplicate messages in UI & DB |
| **Level 3** | `L3-04` | Audit & History | Checks closed incident timeline for `PARTICIPANT_LEFT`, `INCIDENT_ENDED`, and accurate actor attribution |
| **Level 3** | `L3-05` | Performance, A11y & RBAC | Measures load/sign-in latency, keyboard Tab focus, and Observer 403/disabled enforcement |

---

## 3. Evidence Collection & Reporting

Every scenario outputs a structured `ScenarioResult` (`PASS` | `FAIL` | `WARNING` | `INCONCLUSIVE`) with:
- Screenshot(s) saved to `testing/evidence/screenshots/`
- Timestamp, execution duration, and metrics (`markerSyncLatencyMs`, `drone1ErrorMeters`, etc.)
- Captured browser `console` errors and HTTP `5xx` network responses
- API & telemetry snapshots + deterministic reproduction steps
- Persisted JSON reports in `testing/reports/` and live inspection/export on the **IncidentGuard Dashboard** (`http://localhost:4020`).

---

## 4. Cost & Flakiness Controls

- **Zero LLM calls in verification**: All assertions (coordinates, frame counts, API parity, DOM uniqueness, latency) are deterministic.
- **Controlled Simulator State**: Each run resets faults (`DELETE /api/control/fault`) and simulator state (`POST /api/control/sim { action: "reset" }` + `start`).
- **Event-Driven Waits**: Uses `waitForFunction`, `waitForResponse`, and locator `.waitFor()` instead of arbitrary `sleep` loops.
- **Targeted Scopes**: Supports `level1`, `level2`, `level3`, or `all` execution for fast inner-loop feedback (~3–16s per level).

---

## 5. Checks Documented as Unit-Verified or Partial

- **Dynamic Schema Tolerance (`FR-3.3`)**: Verified deterministically in `frontend/src/utils/freshness.test.ts` (`extractExtraTelemetryFields`) and via optional/missing field degradation in `TelemetryPanel.tsx`.
- **Long-Running Endurance (>1 hr)**: Replaced in CI/local suite by continuous multi-scenario state transitions (`L2-01..L3-05`) and bounded buffer caps (`MAX_TRACK = 2000`, `MAX_ALERTS = 20`).
