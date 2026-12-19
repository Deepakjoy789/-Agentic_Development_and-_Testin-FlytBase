import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { SCREENSHOT_DIR } from '../evidence/collector.js';
import { executeSuite, getReport, listReports, type RunScope } from '../orchestrator/runner.js';

const PORT = Number(process.env.QA_PORT ?? 4020);
const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, 'public');

const app = express();
app.use(cors());
app.use(express.json());

let runningScope: RunScope | null = null;
let lastRunError: string | null = null;

app.get('/api/status', (_req, res) => {
  res.json({
    running: runningScope !== null,
    runningScope,
    lastRunError,
    latest: getReport('latest'),
    history: listReports().map((r) => ({
      runId: r.runId,
      startedAt: r.startedAt,
      durationMs: r.durationMs,
      scope: r.scope,
      health: r.health,
      summary: r.summary,
    })),
  });
});

app.get('/api/reports/:runId', (req, res) => {
  const report = getReport(req.params.runId);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  res.json(report);
});

app.get('/api/reports/:runId/export', (req, res) => {
  const report = getReport(req.params.runId);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  res.setHeader('content-disposition', `attachment; filename="${report.runId}.json"`);
  res.json(report);
});

app.post('/api/run', (req, res) => {
  if (runningScope !== null) {
    return res.status(409).json({ error: `Suite "${runningScope}" is already running` });
  }
  const scope = (req.body?.scope ?? 'all') as RunScope;
  if (!['all', 'level1', 'level2', 'level3'].includes(scope)) {
    return res.status(400).json({ error: 'scope must be all, level1, level2, or level3' });
  }
  runningScope = scope;
  lastRunError = null;

  void executeSuite(scope)
    .catch((err) => {
      lastRunError = (err as Error).message;
    })
    .finally(() => {
      runningScope = null;
    });

  res.status(202).json({ started: true, scope });
});

app.use('/evidence/screenshots', express.static(SCREENSHOT_DIR));
app.use('/', express.static(publicDir));

app.listen(PORT, () => {
  console.log(`[IncidentGuard] QA Dashboard running at http://localhost:${PORT}`);
});
