# System Architecture — Live Incident Response & IncidentGuard

## 1. High-Level System Architecture

The system extends the FlytBase Cockpit starter kit without breaking any existing `/api/control/*`, `/sim`, or MediaMTX WHEP interfaces.

```mermaid
flowchart TB
    subgraph Users["Browser Clients (Responders & Commanders)"]
        UI["Frontend App (:4010)\nReact 18 + Zustand + Cesium"]
    end

    subgraph QA["IncidentGuard Testing System (:4020)"]
        Orch["Test Orchestrator\n(Playwright + Socket Observer)"]
        QADash["IncidentGuard Dashboard\n(Live Runs, History, Evidence, Export)"]
    end

    subgraph Core["Backend Server (:4000)"]
        API["Express REST API\n/api/incidents, /api/auth, /api/control"]
        Hub["Socket.IO Hub\n(/ clientrooms + /sim)"]
        DB[("SQLite (sql.js WAL/File)\nIncidents, Participants,\nMessages, Markers, Audit")]
        Faults["Starter-Kit Faults\n(socket/video/sim)"]
        Bugs["Bug Injection Config\n(Isolated Feature Flags)"]
    end

    subgraph SimMedia["Starter-Kit Simulation & Media"]
        Sim["Drone Simulator (:4100)\n4+ Drones & Docks"]
        Video["MediaMTX (:8889/:9997)\nWebRTC / WHEP Streams"]
    end

    UI <-->|"HTTP + Socket.IO"| API
    UI <-->|"Socket.IO (telemetry + incident rooms)"| Hub
    UI -->|"WebRTC WHEP"| Video
    API <--> DB
    Hub <--> DB
    API <--> Sim
    API <--> Video
    Sim -->|"Socket.IO /sim"| Hub
    Faults -.-> Hub
    Faults -.-> Video
    Bugs -.->|"Modifies app behaviour only\n(Hidden from QA)"| API
    Bugs -.->|"Modifies UI/WS behaviour only\n(Hidden from QA)"| UI
    Orch -->|"Drives real browsers"| UI
    Orch -->|"Ground-truth oracle\n/api/control/state"| API
    Orch -->|"Injects env faults\n/api/control/fault"| Faults
    Orch --> QADash
```

---

## 2. Database Design & Persistence Decision

### Technology Choice: SQLite via `sql.js` (File-persisted)
- **Why SQLite**: Zero external database containers (preserves single-command `docker compose watch` startup), full relational integrity (unique constraints to prevent duplicate incident membership, foreign keys, ordered timelines), and ACID-safe persistence across restarts.
- **Why `sql.js` (WASM) over `better-sqlite3`**: The repo runs on both `node:20-alpine` (Docker) and Windows `Node v26.13` (local dev). Native C++ addons (`better-sqlite3`) fail without matching prebuilds/compilers across Node versions, whereas `sql.js` runs identically in pure WebAssembly on every OS and flushes atomically (`writeFileSync` via temp-file rename) to `backend/data/incident-response.sqlite`.

### Schema (`backend/src/persistence/schema.sql`)
1. `participants`: `(id TEXT PK, display_name TEXT, role TEXT CHECK(role IN ('commander','responder','observer')), token TEXT UNIQUE, latitude REAL, longitude REAL, status TEXT, last_seen_at INTEGER, created_at INTEGER)`
2. `incidents`: `(id TEXT PK, title TEXT, description TEXT, status TEXT CHECK(status IN ('active','ended')), created_by TEXT, created_at INTEGER, ended_at INTEGER, ended_by TEXT)`
3. `incident_members`: `(incident_id TEXT, participant_id TEXT, joined_at INTEGER, left_at INTEGER, is_active INTEGER, PRIMARY KEY (incident_id, participant_id))` — enforces duplicate-join prevention at the DB layer.
4. `markers`: `(id TEXT PK, incident_id TEXT, author_id TEXT, author_name TEXT, title TEXT, category TEXT, description TEXT, latitude REAL, longitude REAL, altitude REAL, created_at INTEGER, deleted_at INTEGER)`
5. `messages`: `(id TEXT PK, incident_id TEXT, sender_id TEXT, sender_name TEXT, recipient_id TEXT NULL, client_msg_id TEXT, body TEXT, created_at INTEGER)` — `recipient_id IS NULL` for group chat, populated for 1:1 DM; `UNIQUE(incident_id, sender_id, client_msg_id)` prevents reconnect duplicates.
6. `incident_events`: `(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, incident_id TEXT, event_type TEXT, actor_id TEXT, actor_name TEXT, payload_json TEXT, created_at INTEGER)` — monotonic `seq` enables exact catch-up on reconnect (`afterSeq`) and immutable post-end audit review.

---

## 3. Backend Architecture (`backend/src/`)

Modular separation within the existing Express + Socket.IO server:
- `persistence/db.ts`: SQLite initialization, migrations, atomic file persistence, typed repository methods.
- `auth/session.ts`: Lightweight session creation (`POST /api/auth/session`), token resolution middleware (`x-session-token` / `auth.token`), and RBAC guards (`commander`, `responder`, `observer`).
- `incidents/router.ts` & `incidents/service.ts`:
  - `GET /api/incidents` (list active & ended incidents with participant counts)
  - `POST /api/incidents` (create incident + auto-join creator + emit `INCIDENT_CREATED` audit event)
  - `GET /api/incidents/:id` (full hydrated state: metadata, members, markers, messages, events, `lastSeq`)
  - `POST /api/incidents/:id/join` (idempotent/atomic join check, updates membership, emits `PARTICIPANT_JOINED`)
  - `POST /api/incidents/:id/leave` (marks inactive, emits `PARTICIPANT_LEFT`)
  - `POST /api/incidents/:id/end` (commander/creator only, marks `ended`, preserves read-only record, emits `INCIDENT_ENDED`)
  - `GET /api/incidents/:id/events?afterSeq=N` (delta catch-up after socket reconnect)
- `collaboration/router.ts`:
  - `POST /api/incidents/:id/markers` / `DELETE /api/incidents/:id/markers/:markerId`
  - `POST /api/incidents/:id/messages` (supports group + DM via `recipientId` and `clientMsgId` deduplication)
  - `POST /api/incidents/:id/presence` (update participant location/presence)
- `socket/server.ts`: Extends the existing Socket.IO hub with incident room topics (`incident:{id}:events`, `incident:{id}:chat`, `incident:{id}:markers`, `incident:{id}:presence`) while keeping `flytbase/{deviceId}/telemetry/*` intact. Also records significant drone alerts (`TAKEOFF`, `LANDED`, `LOW_BATTERY`, `CRITICAL_BATTERY`) into active incidents' `incident_events` timeline.

---

## 4. Real-Time & Freshness Architecture

- **Configurable Freshness Thresholds** (`protocol/src/index.ts` & `frontend/src/config.ts`):
  - Telemetry (`global_position`, `heartbeat`, `battery`):
    - `Fresh`: age `<= 3000 ms` and socket connected
    - `Delayed`: `3000 ms < age <= 8000 ms`
    - `Stale`: `8000 ms < age <= 15000 ms`
    - `Disconnected`: `age > 15000 ms` or heartbeat `connected === false` or socket disconnected
  - Video (`VideoTile` + `whep.ts`):
    - Uses `requestVideoFrameCallback` (with fallback to `video.currentTime` + WebRTC `RTCPeerConnection.getStats()` `framesDecoded` delta) sampled every 500 ms.
    - States: `Live` (frames actively decoding within 2000 ms), `Connecting` / `Reconnecting`, `Frozen` (no decoded frame progress for > 2500 ms), `Disconnected` / `Off`.
    - **Invariant**: A frozen stream is **never** labelled `Live`.
- **Schema-Tolerant Telemetry**:
  - Store tracks `lastUpdatedAt` per attribute and preserves the raw payload object alongside known typed fields.
  - `TelemetryPanel` renders primary operational metrics + dynamically iterates over any additional unmapped scalar/nested keys (excluding internal timestamps) so new simulator fields (e.g. `link_quality`, `thermal_temp`) appear automatically and missing fields degrade cleanly to `—`.
- **Reconnect Catch-Up**:
  - Frontend tracks `lastEventSeq` per incident. On Socket.IO `connect` after a drop, it fetches `/api/incidents/:id/events?afterSeq=...` and merges by unique event `id` / `clientMsgId`, guaranteeing zero lost or duplicated events.

---

## 5. Frontend Architecture (`frontend/src/`)

- **Views & Navigation**:
  1. **Session Sign-In Bar / Modal**: Name, role (`commander` | `responder` | `observer`), and mock/GPS starting coordinates.
  2. **Incident Lobby (`IncidentLobby.tsx`)**: Create incident form, active incidents list, historical ended incidents list (read-only review mode), Join button with strict in-flight lock.
  3. **Live Incident Workspace (`IncidentWorkspace.tsx`)**:
     - **Top Bar**: Incident title/status badge, active participant count, connection status (`SocketBadge`), Leave / End Incident controls, Latency/Freshness summary.
     - **Left Rail**: Drone & Dock `DeviceList` (with freshness pill), Schema-tolerant `TelemetryPanel` (showing Drone ID, coords, flight status, battery, alt, speed, heading, last update, freshness, dynamic extra fields), Participant Roster with presence & DM selector.
     - **Center**: Interactive `CesiumMap` (drones with stale indicators, docks, tracks, participant pins, click-to-place shared markers with category & annotation popups, 2D/3D toggle) + `VideoTile` overlay with drone selector, stream-to-drone verification badge, and frame-level freshness indicator.
     - **Right Rail**: Tabbed **Comms** (Group chat + 1:1 Direct Messages) & **Timeline** (real-time + persisted `incident_events` audit log).

---

## 6. Bug Injection Architecture (`bug-injection/`)

- **Strict Isolation**: Active bug flags live in `bug-injection/configuration/active-bugs.json` (and in-memory runtime toggles on backend `/api/internal/bugs` — **never** read by `testing/`). `testing/` has zero imports from `bug-injection/` and treats the app strictly as a black box.
- **8+ Independently Toggleable Bugs** (controlled via CLI script `bug-injection/toggle.mjs` or control panel):
  1. `BUG-01-DUPLICATE-JOIN`: Disables in-flight button lock & bypasses idempotency check on rapid double-click Join.
  2. `BUG-02-WRONG-END-STATUS`: Ending an incident returns HTTP 200 / shows success toast while leaving status `active` in UI/DB.
  3. `BUG-03-SWAP-DRONE-COORDS`: Map renders `drone-1` at `drone-2`'s coordinates (and vice versa) while labels stay unchanged.
  4. `BUG-04-STALE-AS-FRESH`: Telemetry panel freezes timestamp check / forces `Fresh` badge even when telemetry age > 10s.
  5. `BUG-05-STALE-VIDEO-SWITCH`: Switching selected drone updates the video header label (`FPV · Drone 2`) without reconnecting the WHEP stream away from `Drone 1`.
  6. `BUG-06-UNSYNCED-MARKER`: Marker placed by Participant A saves locally in A's UI without broadcasting to other incident participants.
  7. `BUG-07-RECONNECT-DUP-MSG`: Socket reconnect replays/re-submits chat messages without `clientMsgId` deduplication, creating duplicate messages/events.
  8. `BUG-08-CORRUPT-AUDIT-HISTORY`: Incident history drops `PARTICIPANT_LEFT` events or attributes marker/end events to the wrong participant ID.

---

## 7. IncidentGuard Testing Architecture (`testing/`)

- **Runner & Stack**: Playwright (multi-context Chromium) + Node/TypeScript orchestrator + independent Socket.IO observer + Simulator/Fault HTTP oracle (`/api/control/state`, `/api/control/fault`).
- **Separate Dashboard**: Express/React or lightweight web dashboard served on `http://localhost:4020` (`testing/dashboard/`) showing live & historical runs, pass/fail/warning/inconclusive counts, failure details, screenshots, console/network logs, and JSON/HTML report export.
- **Three Testing Levels**:
  - **Level 1**: UI layout, responsive viewport (desktop + mobile), form validation, incident CRUD lifecycle, duplicate-join protection, E2E journey.
  - **Level 2**: UI-vs-API parity, Cesium entity screen/world projection vs `/api/control/state` coordinates, video frame progression + drone-stream mapping (`video.url` + perceptual frame/pixel fingerprint across drones), telemetry freshness transitions under `socket-delay`/`socket-drop` and dynamic extra-field tolerance.
  - **Level 3**: Dual/triple browser contexts (concurrent joins, marker broadcast latency, group + DM delivery, zero duplicates), reload & late-joiner state hydration, closed-incident audit integrity, network recovery (`socket-kick`, `socket-refuse`, `video-freeze`), performance latency budgets, keyboard/ARIA accessibility, and RBAC permission checks (e.g. observer cannot end incident).
- **Flakiness & Cost Discipline**:
  - Deterministic simulator seed (`SIM_SEED=42`) & explicit `/api/control/sim` resets between suite runs.
  - Event-driven Playwright assertions (`expect(...).toPass()`, `waitForResponse`, socket event promises) — zero arbitrary `waitForTimeout` polling loops.
  - 100% deterministic verification for coordinates, API parity, pixel/frame deltas, and timing; no expensive LLM calls on deterministic checks.
