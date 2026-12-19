# Requirement Traceability Matrix (RTM)

> **Note on Source Authority**: Requirements marked **[PDF/Prompt]** come directly from the assignment PDF and prompt. Details marked **[Decision]** represent reasonable engineering specifications made where the external *"Live Incident Response: Product Requirements"* document was unavailable.

## Part 1: Live Incident Response Product

| Req ID | Source | Requirement Summary | Planned Implementation Module | Verification Scenario (IncidentGuard) |
|---|---|---|---|---|
| **REQ-INC-01** | [PDF §7.1] | Create incident with name & description; view active & past incidents | `backend/src/incidents/`, `frontend/src/components/IncidentLobby.tsx` | L1: Create incident form validation & persistence |
| **REQ-INC-02** | [PDF §7.1] | Join, leave, and end incident; show status & participants | `backend/src/incidents/router.ts`, `frontend/src/pages/IncidentPage.tsx` | L1: Full workflow Create → Join → Act → Leave → End |
| **REQ-INC-03** | [PDF §7.1] | Prevent duplicate participation (double-click Join, concurrent joins) | Backend unique `(incident_id, participant_id)` constraint + frontend in-flight button lock | L1/L3: Rapid double-click Join & concurrent multi-user join |
| **REQ-INC-04** | [PDF §7.1] | Confirm actions only after server operation succeeds | Optimistic UI prohibited for state-mutating actions; await HTTP 2xx/ack | L1: Simulated failure / end-incident status verification |
| **REQ-MAP-01** | [PDF §7.2] | Display live drones, identifiers, flight status, and flight tracks from simulator | `frontend/src/components/CesiumMap.tsx` + `telemetry.store.ts` | L2: Compare UI coordinates & labels against `/api/control/state` |
| **REQ-MAP-02** | [PDF §7.2] | Display participant presence & locations on the map | `backend/src/participants/`, `CesiumMap.tsx` participant entities | L3: Multi-user participant location sync on map |
| **REQ-MAP-03** | [PDF §7.4] | Shared map markers & annotations with author attribution | `backend/src/collaboration/`, `CesiumMap.tsx` marker placement + `AnnotationPanel.tsx` | L3: User A places marker → User B sees exact marker & author |
| **REQ-MAP-04** | [PDF §8.1] | Show stale coordinate status; prevent old coordinates appearing current | Per-drone freshness state tracked in store & rendered on map marker/label | L2: Inject `socket-drop` / `sim-offline` → verify stale marker badge |
| **REQ-TEL-01** | [PDF §7.3] | Dedicated drone telemetry panel (ID, coords, status, battery, alt, speed, heading, last update, connection) | `frontend/src/components/TelemetryPanel.tsx` | L2: Compare rendered telemetry fields against live API/socket data |
| **REQ-TEL-02** | [PDF FR-3.3] | Schema-tolerant telemetry (handle extra dynamic fields & missing optional fields) | Dynamic extra-fields renderer + safe nullish formatting in `TelemetryPanel.tsx` | L2: Inject custom/missing telemetry fields → verify graceful rendering |
| **REQ-TEL-03** | [PDF §8.1] | Freshness states (`Fresh`, `Delayed`, `Stale`, `Disconnected`) with configurable thresholds **[Decision]** | `frontend/src/utils/freshness.ts` + backend heartbeat/timestamp tracking | L2: Delay/drop telemetry → verify Fresh → Delayed → Stale → Disconnected |
| **REQ-VID-01** | [PDF §7.3] | Live video per drone, switch drones, display correct drone identifier & connection state | `frontend/src/components/VideoTile.tsx`, `whep.ts` | L2: Switch Drone 1..4 → verify stream URL, decoded frames, and label match |
| **REQ-VID-02** | [PDF §8.1] | Detect frozen video & disconnected streams; never label frozen stream as live | Frame-advance monitor (`requestVideoFrameCallback` + `getStats()` / `currentTime` delta) | L2/L3: Inject `video-freeze` → verify UI transitions away from `Live` |
| **REQ-COM-01** | [PDF §7.4] | Group chat and 1:1 Direct Messages synchronized across sessions without duplicates | `backend/src/communications/`, `frontend/src/components/CommsPanel.tsx` | L3: User A sends group & DM → User B receives once, ordered, attributed |
| **REQ-HIS-01** | [PDF §7.5, §8] | Persistent audit timeline (join/leave, drone events, messages, markers, start/end) | SQLite persistence (`backend/src/persistence/db.ts`) | L3: Refresh browser, late-joiner hydration, post-end incident review |
| **REQ-NET-01** | [PDF §8] | Network disconnection & recovery handling without lost/duplicated state | Socket reconnect + missed-event catch-up via sequence/cursor (`GET /api/incidents/:id/events?after=`) | L3: Inject `socket-kick` / `socket-refuse` → verify recovery & zero duplicates |
| **REQ-SEC-01** | [PDF §8] | Access & role-based permissions (`commander`, `responder`, `observer`) **[Decision]** | Backend middleware validating session token, membership, and role | L3: Observer/non-member tries to end incident or post → verify 403 rejection |

---

## Part 2: IncidentGuard Testing System & Bug Injection

| Req ID | Source | Requirement Summary | Planned Implementation Module |
|---|---|---|---|
| **REQ-QA-01** | [PDF Part 2] | Real browser E2E testing using Playwright (not unit/API-only) | `testing/browser/`, `testing/scenarios/` |
| **REQ-QA-02** | [PDF Part 2] | Level 1 coverage: Visual, Responsive, Functional UI, E2E workflows | `testing/scenarios/level1/` |
| **REQ-QA-03** | [PDF Part 2] | Level 2 coverage: API/Data consistency, Map/Geospatial, Video freshness & mapping, Telemetry freshness & schema | `testing/scenarios/level2/` |
| **REQ-QA-04** | [PDF Part 2] | Level 3 coverage: Multi-user sync, State/Persistence, Network recovery, Performance, Accessibility, Security/Audit | `testing/scenarios/level3/` |
| **REQ-QA-05** | [PDF Part 2] | Evidence-based reporting (`PASS`/`FAIL`/`WARNING`/`INCONCLUSIVE`, screenshots, logs, network, telemetry, repro steps) | `testing/evidence/`, `testing/reports/` |
| **REQ-QA-06** | [PDF Part 2] | Dedicated Testing Dashboard (**IncidentGuard**) showing real live execution results, category runner, history, export | `testing/dashboard/` (served on dedicated port/route, e.g., `:4020` or `/qa`) |
| **REQ-QA-07** | [PDF Part 2] | Cost & flakiness control: deterministic fixtures, explicit waits, no arbitrary sleeps, isolated contexts, LLM-free deterministic checks | `testing/orchestrator/` |
| **REQ-BUG-01..08** | [PDF Part 2] | >=8 independently toggleable realistic bugs spanning L1–L3; test runner has **zero** access to active bug flags | `bug-injection/` (separate config/API isolated from `testing/`) |
