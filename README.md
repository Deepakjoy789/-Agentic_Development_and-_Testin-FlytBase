# FlytBase Live Incident Response & IncidentGuard

A shared real-time emergency drone operations workspace built on the FlytBase Cockpit starter kit, paired with **IncidentGuard** — an automated, real-browser end-to-end QA and verification system.

---

## Services & Ports

| Service | URL | Purpose |
|---|---|---|
| **Live Incident Response UI** | http://localhost:4010 | Responder sign-in, incident lobby, Cesium 3D/2D map, telemetry, WebRTC FPV, group/DM chat & audit timeline |
| **Backend API & Control Panel** | http://localhost:4000/dashboard | REST API, Socket.IO hub, SQLite persistence (`sql.js`), simulator control & fault injection |
| **IncidentGuard QA Dashboard** | http://localhost:4020 | Live E2E test execution (`Level 1–3`), health summary, screenshots, logs & JSON report export |
| **MediaMTX WebRTC (WHEP)** | http://localhost:8889 | Live H.264 drone video streams |

---

## Quick Start

### 1. Start the Application (Docker)
Ensure **Docker Desktop** is running, then from the repository root:

```bash
docker compose watch
```
*(Or `docker compose up --build -d` to run in the background.)*

Verify health:
```bash
curl http://localhost:4000/api/health
# Expected: {"status":"ok","simulator":"connected","video":"up","persistence":"sqlite",...}
```

### 2. Install Local Dependencies & Playwright (for IncidentGuard & Tests)

```bash
npm install
cd testing && npm install && npx playwright install chromium
```

### 3. Run IncidentGuard QA Dashboard & E2E Tests

Start the **IncidentGuard Dashboard** (`http://localhost:4020`):
```bash
cd testing
npm run dashboard
```

Or run the E2E suite from the CLI:
```bash
cd testing
npm run test:all     # Run all 12 scenarios (Level 1, Level 2, Level 3)
npm run test:l1      # Level 1 only (UI, responsive, workflows)
npm run test:l2      # Level 2 only (API, map geospatial, video, freshness)
npm run test:l3      # Level 3 only (multi-user, recovery, persistence, audit, RBAC)
```

### 4. Run Unit Tests & Typecheck

```bash
npm run typecheck
npm test
cd testing && npm run typecheck
```

---

## Bug Injection Framework (`bug-injection/`)

Toggle realistic bugs independently (strictly isolated from `testing/`):

```bash
node bug-injection/toggle.mjs status            # List all 8 bugs and active state
node bug-injection/toggle.mjs enable BUG-03     # Enable swapped drone map coordinates
node bug-injection/toggle.mjs disable BUG-03    # Disable a specific bug
node bug-injection/toggle.mjs clear             # Restore clean healthy state
node bug-injection/verify-matrix.mjs            # Automated verification of all 8 bugs + clean run
```

---

## Documentation & Deliverables

- [Starter Kit Analysis](docs/STARTER_KIT_ANALYSIS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Requirement Traceability Matrix](docs/REQUIREMENT_TRACEABILITY.md)
- [Testing Strategy](docs/TESTING_STRATEGY.md)
- [Design Document (Markdown)](docs/DESIGN_DOCUMENT.md) & [Design Document (PDF, 2 pages)](docs/DESIGN_DOCUMENT.pdf)
- [5-Minute Demo Script](docs/VIDEO_DEMO_SCRIPT.md)
- [Agent Work Log](docs/AGENT_WORK_LOG.md)
