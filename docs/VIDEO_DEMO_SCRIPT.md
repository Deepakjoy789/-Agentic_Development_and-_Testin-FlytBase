# Five-Minute Demonstration Video Script (`VIDEO_DEMO_SCRIPT.md`)

**Target Runtime**: 4:45 (strictly under 5:00)  
**Voiceover**: Live engineer narration (own voice)

---

### [0:00 – 0:45] Introduction & Architecture Overview
- **On Screen**: Show `docs/ARCHITECTURE.md` Mermaid diagram and `docker compose ps` terminal.
- **Narration**:
  - Introduce **Live Incident Response** and **IncidentGuard**.
  - Explain how we preserved the starter kit's deterministic simulator (`:4100`), MediaMTX WebRTC pipeline (`:8889`), and Socket.IO hub (`:4000`), and extended them with `sql.js` SQLite persistence, session RBAC, incident rooms with monotonic `seq` catch-up, and an isolated `bug-injection/` framework.

### [0:45 – 1:30] Agentic Development Workflow
- **On Screen**: Briefly scroll through `docs/REQUIREMENT_TRACEABILITY.md` and `docs/AGENT_WORK_LOG.md`.
- **Narration**:
  - Explain how the build was structured across 6 specialized agent roles (Product Architect, Frontend, Backend, QA Automation, Reliability, Integration/Review) starting with Phase 0 gap analysis (identifying the unlinked external PRD and documenting explicit engineering decisions for auth, freshness thresholds, and RBAC) before writing code.

### [1:30 – 2:45] Live Product Demonstration (Multi-User Operations)
- **On Screen**: Two side-by-side browser windows at `http://localhost:4010` (Commander Alice on left, Responder Bob on right) + `http://localhost:4000/dashboard` in a tab.
- **Narration & Actions**:
  1. Alice signs in as **Commander** and creates *"Industrial Fire - Sector 4"*.
  2. Bob signs in as **Responder** and joins the same incident; show both participant pins on the Cesium map and the Team roster.
  3. Trigger **Take off** on `Drone 1` from the telemetry panel; show live coordinates, altitude, battery, `fresh` indicator, and switch FPV video from `Drone 1` to `Drone 2`.
  4. Alice places a shared **Fire** marker on the map and sends a group message + 1:1 DM to Bob; show instant synchronization in Bob's window and the unified **History** timeline.

### [2:45 – 3:35] IncidentGuard Testing System & Healthy Baseline
- **On Screen**: Switch to **IncidentGuard Dashboard** (`http://localhost:4020`).
- **Narration & Actions**:
  - Explain the 3-level Playwright verification architecture: UI/Workflow (L1), Map/Video/Telemetry Oracles against `/api/control/state` & WebRTC `framesDecoded` (L2), and Multi-user/Recovery/RBAC/Audit (L3).
  - Show the clean `HEALTHY` run (`12/12 PASSED`) and emphasize that IncidentGuard has zero access to bug flags.

### [3:35 – 4:35] Live Bug Injection, Detection & Recovery to Healthy
- **On Screen**: Terminal + IncidentGuard Dashboard (`:4020`).
- **Narration & Actions**:
  1. Run `node bug-injection/toggle.mjs enable BUG-03` (swapped drone coordinates) and `node bug-injection/toggle.mjs enable BUG-05` (video label switches without switching stream).
  2. Click **Run Level 2** in IncidentGuard (`:4020`).
  3. Show status turn **`UNHEALTHY`**: `L2-02` flags `drone-1` is 150.0m off simulator truth, and `L2-03` flags `Header="FPV · Drone 2"` while `url2=".../drone-1/whep"`. Open the **Inspect** drawer to show captured screenshots, API snapshots, and reproduction steps.
  4. Run `node bug-injection/toggle.mjs clear` and re-run **Run All Tests** (or Level 2) to show the app returning to **`HEALTHY`**.

### [4:35 – 4:50] Closing
- **Narration**: Summarize key engineering takeaways: testing the frontend by meaning (coordinates, frame progression, multi-user convergence, and audit attribution) rather than brittle selectors, and keeping QA economical and deterministic.
