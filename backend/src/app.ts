import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { DEFAULT_FRESHNESS_THRESHOLDS, type AlertPayload, type Command, type CommandAck } from '@cockpit/protocol';
import { SessionService } from './auth/session.js';
import { BugRegistry } from './bugs/registry.js';
import { controlRouter } from './control/router.js';
import { FaultController } from './control/faults.js';
import { SimClient } from './control/sim-client.js';
import { VideoController } from './control/video.js';
import { authRouter, bugRouter, incidentRouter } from './incidents/router.js';
import { IncidentService } from './incidents/service.js';
import type { AppDatabase } from './persistence/db.js';
import { RetainedStore } from './socket/retained.js';
import { attachSocket } from './socket/server.js';

export interface AppOptions {
  simSharedSecret: string;
  simUrl: string;
  corsOrigin: string[];
  orgId: string;
  videoApiUrl: string;
  videoRtspInternal: string;
  videoWhepPublicUrl: string;
  videoSampleFiles: string[];
  db?: AppDatabase;
  bugs?: BugRegistry;
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(opts: AppOptions) {
  const app = express();
  const httpServer = createServer(app);
  const retained = new RetainedStore();
  const sim = new SimClient(opts.simUrl);
  const bugs = opts.bugs ?? new BugRegistry();
  const startedAt = Date.now();
  let simConnected = false;
  let faults: FaultController | undefined;
  let incidents: IncidentService | undefined;

  const hub = attachSocket(httpServer, {
    simSharedSecret: opts.simSharedSecret,
    corsOrigin: opts.corsOrigin,
    retained,
    onCommand: async (cmd: Command): Promise<CommandAck> => {
      try {
        const ack = await sim.command(cmd);
        if (ack.ok && incidents) incidents.recordDroneCommand(cmd.deviceId, cmd.type);
        return ack;
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    onSimStatus: (connected) => {
      simConnected = connected;
    },
    onDroneAlert: (deviceId: string, alert: AlertPayload) => {
      incidents?.recordDroneAlert(deviceId, alert);
    },
    faults: () => faults,
    bugs: () => bugs,
  });

  const sessions = opts.db ? new SessionService(opts.db) : undefined;
  incidents = opts.db ? new IncidentService(opts.db, hub.publish, bugs) : undefined;

  const video = new VideoController({
    apiUrl: opts.videoApiUrl,
    rtspInternal: opts.videoRtspInternal,
    whepPublicUrl: opts.videoWhepPublicUrl,
    sampleFiles: opts.videoSampleFiles,
    orgId: opts.orgId,
    publish: hub.publish,
  });

  faults = new FaultController({
    kickClients: hub.kickClients,
    kickSimulator: hub.kickSimulator,
    video,
    droneIds: async () => (await sim.devices()).filter((d) => d.type === 'drone').map((d) => d.id),
  });

  app.use(cors({ origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin }));
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method !== 'GET') console.log(`[backend] ${req.method} ${req.path} from ${req.ip} ua=${(req.get('user-agent') ?? '').slice(0, 40)} ref=${req.get('referer') ?? '-'}`);
    next();
  });

  app.get('/api/health', async (_req, res) => {
    res.json({
      status: 'ok',
      simulator: simConnected ? 'connected' : 'disconnected',
      video: (await video.isUp()) ? 'up' : 'down',
      uptime: Math.round((Date.now() - startedAt) / 1000),
      persistence: opts.db ? 'sqlite' : 'none',
    });
  });

  app.get('/api/config/freshness', (_req, res) => {
    res.json(DEFAULT_FRESHNESS_THRESHOLDS);
  });

  app.get('/api/devices', async (_req, res) => {
    try {
      const devices = await sim.devices();
      res.json({ devices, orgId: opts.orgId });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  app.use('/api/control', controlRouter(sim, video, faults, sessions, incidents));

  if (sessions && incidents) {
    app.use('/api/auth', authRouter(sessions, incidents));
    app.use('/api/incidents', incidentRouter(sessions, incidents));
  }

  const getAppFlags = () => ({
    duplicateJoin: bugs.isActive('BUG-01'),
    staleAsFresh: bugs.isActive('BUG-04'),
    staleVideoSwitch: bugs.isActive('BUG-05'),
    reconnectDupMsg: bugs.isActive('BUG-07'),
  });

  // Bug control & internal runtime flags (strictly isolated from IncidentGuard test runner)
  app.use(
    '/api/bugs',
    bugRouter(bugs, () => {
      hub.io.of('/').emit('internal:app-flags', getAppFlags());
    }),
  );
  app.get('/api/internal/app-flags', (_req, res) => {
    res.json(getAppFlags());
  });

  app.get('/dashboard', (_req, res) => res.sendFile(join(publicDir, 'dashboard.html')));
  app.use('/dashboard', express.static(publicDir));
  app.get('/', (_req, res) => res.redirect('/dashboard'));

  return { app, httpServer, io: hub.io, publish: hub.publish, sim, video, retained, faults, bugs, sessions, incidents };
}
