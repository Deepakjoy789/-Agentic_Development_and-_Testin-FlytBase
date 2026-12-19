# Starter Kit Analysis (`flytbase-ahc-swe-qa-hackathon`)

## 1. Repository & Service Overview

The starter kit is an npm workspaces monorepo (`protocol`, `backend`, `simulator`, `frontend`) plus a `video` service, orchestrated by Docker Compose (`docker-compose.yml` + `docker-compose.override.yml`).

| Component | Port | Stack | Responsibility |
|---|---|---|---|
| `protocol/` | — | TypeScript (`@cockpit/protocol`) | Shared types, topic builders (`{orgId}/{deviceId}/telemetry/{attr}`), command/fault/snapshot contracts |
| `backend/` | `4000` | Express 4, Socket.IO 4.8, `tsx` | Socket.IO fan-out hub (`/` for clients, `/sim` for simulator), last-value `RetainedStore`, REST control API (`/api/*`), static control panel (`/dashboard`) |
| `simulator/` | `4100` (internal) | Node 20, Socket.IO client | Deterministic (`rng.ts`) drone & dock state machines (`World`, `Drone`, `Dock`), publishes telemetry at 1–2 Hz |
| `video/` | `8889` (WHEP), `8554` (RTSP), `8189` (WebRTC), `9997` (API) | MediaMTX v1.21 + ffmpeg | Dynamically managed RTSP→WebRTC (WHEP) looping streams from 4 bundled MP4 clips (`sample-1.mp4` .. `sample-4.mp4`) |
| `frontend/` | `4010` (dev Vite / prod nginx) | React 18, Vite 5, Cesium 1.122, Zustand 5 | Single-page Cockpit UI: `DeviceList`, `TelemetryPanel`, `CesiumMap`, `VideoTile`, `SocketBadge`, `AlertToasts` |

---

## 2. Existing APIs & Socket Protocol

### 2.1 Backend HTTP API (`/api/*`)
- `GET /api/health` → `{ status, simulator: 'connected'|'disconnected', video: 'up'|'down', uptime }`
- `GET /api/devices` → `{ devices: DeviceInfo[], orgId }`
- `GET /api/control/state` → `SimSnapshot` (`running`, `speed`, `tick`, `drones`)
- `POST /api/control/sim` → `{ action: 'start'|'stop'|'reset', speed? }`
- `POST /api/control/command` → `{ deviceId, type: 'takeoff'|'land' }`
- `POST /api/control/drones` → `{ name?, latitude?, longitude? }` (creates a dock+drone pair)
- `DELETE /api/control/drones/:id` → removes drone + dock and stops video
- `POST /api/control/video` → `{ action: 'start'|'stop', deviceId? }`
- `GET /api/control/fault` → `{ faults: ActiveFault[] }`
- `POST /api/control/fault` → `{ kind, deviceId?, seconds?, value? }`
- `DELETE /api/control/fault` and `DELETE /api/control/fault/:kind?deviceId=`

### 2.2 Socket.IO Protocol (`@cockpit/protocol`)
- Client namespace `/`: connects with `auth: { 'org-id': 'flytbase' }`.
- Subscriptions: `Subscribe { topic }` / `Unsubscribe { topic }` (ref-counted in `frontend/src/socket/socket-client.ts`).
- `RetainedStore`: caches the latest payload for every topic **except** `*/alerts` (to avoid replaying stale toast alerts on reconnect).
- Simulator namespace `/sim`: authenticated via `SIM_SHARED_SECRET`, emits `publish { topic, payload }`.
- Commands: clients can emit `command` on `/` or call `POST /api/control/command`.

### 2.3 Existing Fault Injection (`backend/src/control/faults.ts`)
- Socket faults: `socket-kick`, `socket-refuse`, `socket-delay`, `socket-drop`, `sim-offline`
- Video faults: `video-freeze`, `video-stutter` (3 fps), `video-degrade` (320x180 @ 80k), `video-flicker`

---

## 3. Reusable Components & Patterns

1. **Deterministic Drone & Dock Simulator (`simulator/src/`)**: Seeded PRNG (`SIM_SEED=42`), deterministic physics (`takeoff`, `in_flight`, `landing`, battery drain, auto-land at 5%, wind simulation), and `/control/state` ground-truth snapshot API—ideal as an oracle for geospatial and telemetry verification tests.
2. **Socket.IO Fan-Out & Retained Store (`backend/src/socket/`)**: Clean topic-based pub/sub (`Subscribe`/`Unsubscribe`), manual reconnect handling for server kicks/refusals (`SocketClient` in `frontend/src/socket/socket-client.ts`), and ref-counted subscriptions.
3. **MediaMTX + WHEP Video Pipeline (`video/`, `backend/src/control/video.ts`, `frontend/src/components/whep.ts`)**: Working WebRTC playback with stall detection (`STALL_MS = 4000`) and auto-reconnect.
4. **Cesium 3D/2D Map (`frontend/src/components/CesiumMap.tsx`)**: Pre-configured Cesium viewer with Google/OSM imagery, optional terrain, 3D drone models (`drone-model.glb`), dock SVGs, flight tracks, and `data-testid` hooks (`frontend/src/testids.ts`).
5. **Dark Operational Theme (`frontend/src/styles.css`)**: Well-structured CSS custom properties matching FlytBase Cockpit tokens.

---

## 4. Limitations & Gaps Relative to "Live Incident Response"

| Area | Current Starter-Kit State | Required Gap to Fill |
|---|---|---|
| **Persistence & Database** | Zero persistence; everything in-memory (`RetainedStore`, `World`). Restart loses all state. | Need persistent storage (SQLite) for incidents, participants, messages, markers, and immutable audit timeline. |
| **Incidents & Lifecycle** | None. App opens directly to a single global device list. | Need incident creation, listing (active/ended), joining, leaving, ending, and late-joiner state hydration + post-end review. |
| **Participants & Auth** | No users, no auth, no participant presence or locations. | Need participant identity/session handling, role-based access (e.g. Commander vs Responder/Observer), duplicate-join prevention, live presence & GPS/mocked locations on the map. |
| **Telemetry Freshness & Schema** | `TelemetryPanel` displays hardcoded 9 rows with no timestamps, no freshness states (`Fresh`/`Delayed`/`Stale`/`Disconnected`), and ignores unknown/extra attributes. | Need configurable freshness engine per drone/stream, last-updated timestamps, and dynamic schema-tolerant telemetry rendering for extra/optional/missing fields. |
| **Video Verification & Freshness** | `VideoTile` shows `live` immediately on `ontrack` without verifying active frame progression; `whep.ts` only polls `currentTime` every 1s with a 4s timeout and labels stalled streams as `reconnecting` only after 4s, without distinguishing frozen vs live frame metadata or verifying stream-to-drone binding. | Need frame-level freshness verification (e.g. `requestVideoFrameCallback` / decoded frame progress), clear `Frozen`/`Disconnected`/`Live` badges, and unambiguous drone-ID/stream binding. |
| **Map Collaboration** | Only renders docks, drones, and tracks. | Need participant markers with presence status, shared map markers/annotations (click-to-place), author attribution, and real-time sync across sessions. Also need stale-coordinate visual indicators on drone markers. |
| **Communication** | None (`AlertToasts` only shows drone system alerts). | Need real-time group chat, direct messages (1:1), and unified incident activity timeline with deduplication and event ordering. |
| **Testing & Bug Injection** | Only unit tests (`vitest`) and low-level socket/video faults. No E2E Playwright harness, no test dashboard, no application-level bug flags. | Need **IncidentGuard** E2E testing system (Playwright + API/socket/map/video oracles + evidence collector + test dashboard) and >=8 toggleable product-level bugs. |

---

## 5. Missing External Document Clarification ("Live Incident Response: Product Requirements")

The assignment PDF references an external link titled **"Live Incident Response: Product Requirements"** (§6, §7.1–7.5, §8, §8.1, FR-3.1, FR-3.3, §9). That linked external document is **not present** in the repository or local workspace files.

### Documented Requirements (Explicitly Available)
From the assignment PDF and prompt:
- **§7.1**: Incident lifecycle (starting, joining, leaving, ending), preventing duplicate participation, handling concurrent joins.
- **§7.2**: Shared live picture for everyone in an incident (participants, drones, incident metadata).
- **§7.3 / FR-3.3**: Everything a participant needs about a drone in one place with freshness indicators (`Fresh`, `Delayed`, `Stale`, `Disconnected`); telemetry UI must not depend on a fixed schema (tolerate additional and missing optional fields).
- **§7.4**: Contributing and communicating (shared map markers/annotations with attribution, group chat, direct messages).
- **§7.5**: History, late joining, and post-end incident review (join/leave, drone events, messages, annotations, start/end).
- **§8 / §8.1**: Freshness states, network disconnection/recovery, access/permissions, and audit record integrity.
- **§9 / FR-3.1**: Common simulator interface (starter-kit socket telemetry & HTTP control API).

### Missing / Underspecified Details & Reasonable Engineering Decisions
Because the external PRD is unavailable, the following details are not formally specified and are resolved via documented engineering decisions (see `docs/ARCHITECTURE.md`):
1. **Authentication mechanism**: Prompt allows name-only / session-based simplification instead of full OAuth/SSO; we will implement lightweight session login with display name, role (`commander` | `responder` | `observer`), and optional initial location, backed by a signed/stored session token for access control checks.
2. **Freshness threshold values**: Exact second thresholds for `Fresh`, `Delayed`, `Stale`, `Disconnected` are not specified; we will define configurable environment/config defaults (e.g., `Fresh <= 3s`, `Delayed 3s–8s`, `Stale 8s–15s`, `Disconnected > 15s` or socket offline) and document them clearly.
3. **Role permissions**: Exact permission matrix is unspecified; we will enforce clear RBAC rules (e.g., only incident creator/commander can **End Incident**; `observer` cannot place markers or send drone commands if restricted, while `responder` & `commander` can collaborate fully; non-participants cannot post to an incident they haven't joined).
4. **Incident-to-drone scoping**: Whether incidents share the simulator fleet or partition drones; we will allow an incident to link all active fleet drones (default) or a selected subset, reflecting live simulator state across participants.

---

## 6. Local Environment Findings (Observed at Phase 0)
- **Workspace location**: `C:\Users\CSE\.gemini\antigravity\scratch\flytbase-ahc-swe-qa-hackathon`
- **Tooling available**: Node `v26.13.1`, npm `11.20.0` (`npm.cmd`), Python `3.12.10`, Docker CLI `29.10.1`.
- **Docker daemon status**: Currently **not running** (`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`). Docker Desktop will need to be running to execute `docker compose watch` and the `video` (MediaMTX) container.
- **Dependencies**: Root `node_modules` is not yet installed (`Test-Path node_modules` = `False`).
