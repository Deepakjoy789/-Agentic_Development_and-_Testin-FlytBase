# Live Incident Response & IncidentGuard — Design Document

## 1. Agent Orchestration & Development Workflow
We structured delivery as a staged, 6-role agentic engineering workflow (logged in `docs/AGENT_WORK_LOG.md`), gating implementation behind Phase 0 inspection and architecture sign-off:
- **Agent 1 (Product Architect)**: Audited the starter kit (`README.md`, `AGENTS.md`, `docs/reference.md`, Socket.IO/MediaMTX/Cesium internals), flagged the missing external PRD link, produced the Requirement Traceability Matrix, and designed the SQLite + Socket.IO + IncidentGuard architecture.
- **Agent 2 (Frontend Engineer)**: Built Session Login, Incident Lobby, 3-column operational workspace, schema-tolerant Telemetry Panel, frame-verified WHEP video, Cesium participant/marker overlays, and Comms/Timeline rail.
- **Agent 3 (Backend Engineer)**: Implemented `sql.js` persistence, session auth/RBAC, incident lifecycle, group/DM chat deduplication, reconnect event catch-up, and simulator alert ingestion.
- **Agent 4 (QA Automation Engineer)**: Built **IncidentGuard** (`:4020`) using Playwright multi-context Chromium, ground-truth API/simulator/WebRTC oracles, and structured evidence reports.
- **Agent 5 (Reliability Engineer)**: Built the isolated `bug-injection/` framework (8 toggleable bugs) and validated fault/network recovery (`socket-kick`, `sim-offline`, `video-freeze`).
- **Agent 6 (Integration & Review Engineer)**: Verified Docker Compose builds, fixed real defects surfaced by IncidentGuard (390px mobile overflow, WHEP startup frame gate), and confirmed all 39 unit tests + 12 E2E scenarios pass.

## 2. Product Architecture & Key Simplifications
The product extends the starter kit without breaking `/api/control/*`, `/sim`, or MediaMTX WHEP:
- **Backend (`:4000`)**: Express + Socket.IO + **SQLite via `sql.js`** (atomic file flush to `backend/data/incident-response.sqlite`). Chosen over native `better-sqlite3` to run identically in Docker (`node:20-alpine`) and Windows (`Node 26`) with zero C++ toolchain or extra DB containers.
- **Real-Time & Catch-Up**: Extends Socket.IO with incident rooms (`incident/{id}/{state|members|markers|chat|events}` and `incident/{id}/dm/{participantId}`). Monotonic event `seq` numbers allow reconnecting clients to fetch missed events via `GET /api/incidents/:id/events?afterSeq=`.
- **Freshness & Schema Tolerance**: Configurable thresholds (`Fresh <= 3s`, `Delayed <= 8s`, `Stale <= 15s`, `Disconnected > 15s` or socket offline; video `Frozen` when decoded frames stall `> 3s` via `requestVideoFrameCallback` + `currentTime` + WebRTC `getStats()`). `TelemetryPanel` extracts unmapped payload keys dynamically so extra simulator fields render automatically.
- **Simplifications**: (1) Lightweight session sign-in (`displayName` + `role` + coordinates in `sessionStorage`) instead of external OAuth/SSO; (2) Static mock/editable participant coordinates instead of mobile GPS hardware; (3) Shared fleet visibility across active incidents; (4) External PRD gaps documented explicitly in `docs/STARTER_KIT_ANALYSIS.md`.

## 3. IncidentGuard Testing Architecture & Expected Behaviour
**IncidentGuard** (`testing/`, dashboard at `:4020`) tests the live Docker app strictly as a black box—never importing or querying `/api/bugs` or `/api/internal/app-flags`:
- **How Expected Behaviour Is Defined**: Ground-truth assertions derive directly from requirements and live oracles: simulator `/api/control/state` (geospatial/telemetry parity via Haversine distance `<= 15m`), MediaMTX WHEP stream bindings (`data-stream-url` + `framesDecoded` progression), incident API/audit persistence, and multi-context DOM sync.
- **Coverage Across 3 Levels (12 E2E Scenarios)**:
  - **Level 1**: Visual/responsive layout (390px mobile + desktop), form validation, full incident lifecycle & closure persistence (`L1-02`), rapid double-click Join duplicate guard (`L1-03`).
  - **Level 2**: Telemetry parity (`L2-01`), Cesium coordinate parity (`L2-02`), drone video switch & stream URL/frame verification (`L2-03`), stale telemetry & frozen video detection under `sim-offline` / `video-freeze` (`L2-04`).
  - **Level 3**: Dual-context marker/group/DM sync (`L3-01`), refresh & late-joiner hydration (`L3-02`), `socket-kick` duplicate-free recovery (`L3-03`), closed-incident audit integrity (`L3-04`), latency, keyboard accessibility & Observer RBAC 403 enforcement (`L3-05`).

## 4. Injected Bugs & Observed Detection Results
Eight realistic bugs (`bug-injection/toggle.mjs`) can be toggled independently at runtime:

| Bug ID | Level | Injected Faulty Behaviour | Caught By | Observed Failure Evidence |
|---|---|---|---|---|
| `BUG-01` | L1 | Join button stays enabled; duplicate member rows on double-click | `L1-03` | `API active entries=2, UI rows=2` + screenshot |
| `BUG-02` | L1 | End Incident shows success toast while DB stays `active` | `L1-02` | `UI after reload='active', API status='active'` |
| `BUG-03` | L2 | Map & telemetry swap `drone-1` and `drone-2` coordinates | `L2-02` | `drone-1 [150.0m off]; drone-2 delta=150.0m` |
| `BUG-04` | L2 | Telemetry UI keeps displaying `fresh` during `sim-offline` | `L2-04` | `telemetryBadgeDuringFault=fresh (ok=false)` |
| `BUG-05` | L2 | Drone switch changes FPV header label but keeps `drone-1` stream | `L2-03` | `Header="FPV · Drone 2", url2=".../drone-1/whep"` |
| `BUG-06` | L3 | Marker saves for author without socket broadcast to others | `L3-01` | `markerSynced=false` in Bob's context + screenshot |
| `BUG-07` | L3 | Socket reconnect disables dedup & replays last message | `L3-02, L3-03` | `Duplicate messages! UI count=2, API count=2` |
| `BUG-08` | L3 | History drops `PARTICIPANT_LEFT` & misattributes markers | `L3-04` | `hasLeftEvent=false, markerActor=Alice-Audit` |

With all bugs disabled, IncidentGuard reports **`HEALTHY` (12/12 PASSED, 0 FAILED, 40.3s)**.

## 5. Cost, Flakiness Management, Tools & Next Steps
- **Cost & Flakiness**: 100% deterministic checks (zero LLM calls during test execution), deterministic simulator resets (`SIM_SEED=42`), event-driven Playwright waits (`waitForFunction`, `waitForResponse`), isolated `BrowserContext`s with `sessionStorage`, and targeted per-level scopes (`level1`/`level2`/`level3`).
- **Tools & Models**: TypeScript, React 18, CesiumJS, Express, Socket.IO, `sql.js`, MediaMTX + ffmpeg, Playwright (Chromium), Vitest, Docker Compose; engineered with Antigravity (Gemini Hydrogen High).
- **With Two Additional Weeks**: Add visual-semantic frame OCR/diffing on WebRTC canvas to detect corrupted/loop-frozen frames at the pixel level, load-test 20+ concurrent responders, add TURN/ICE relay support and OIDC auth, and integrate Playwright trace ZIP capture into IncidentGuard.
