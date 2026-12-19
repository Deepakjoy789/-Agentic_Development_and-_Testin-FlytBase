import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AppDatabase } from '../src/persistence/db.js';
import { BugRegistry } from '../src/bugs/registry.js';

let db: AppDatabase;
let bugs: BugRegistry;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await AppDatabase.open(':memory:');
  bugs = new BugRegistry('nonexistent.json');
  app = createApp({
    simSharedSecret: 'sim-secret',
    simUrl: 'http://127.0.0.1:1',
    corsOrigin: ['*'],
    orgId: 'flytbase',
    videoApiUrl: 'http://127.0.0.1:1',
    videoRtspInternal: 'rtsp://localhost:8554',
    videoWhepPublicUrl: 'http://localhost:8889',
    videoSampleFiles: ['/samples/sample-1.mp4'],
    db,
    bugs,
  });
});

afterAll(() => {
  bugs.clearAll();
  app.io.close();
  app.httpServer.close();
  db.close();
});

describe('incidents, collaboration, RBAC and persistence', () => {
  it('supports session creation, incident lifecycle, deduplicated join/chat, markers, and RBAC', async () => {
    const cmdRes = await request(app.app).post('/api/auth/session').send({ displayName: 'Cmdr Alice', role: 'commander' });
    expect(cmdRes.status).toBe(201);
    const cmdToken = cmdRes.body.token as string;

    const respRes = await request(app.app).post('/api/auth/session').send({ displayName: 'Resp Bob', role: 'responder' });
    expect(respRes.status).toBe(201);
    const respToken = respRes.body.token as string;

    const obsRes = await request(app.app).post('/api/auth/session').send({ displayName: 'Obs Carol', role: 'observer' });
    expect(obsRes.status).toBe(201);
    const obsToken = obsRes.body.token as string;

    // Observer cannot create incident
    const obsCreate = await request(app.app)
      .post('/api/incidents')
      .set('x-session-token', obsToken)
      .send({ title: 'Unauthorized Incident' });
    expect(obsCreate.status).toBe(403);

    // Commander creates incident
    const createRes = await request(app.app)
      .post('/api/incidents')
      .set('x-session-token', cmdToken)
      .send({ title: 'Refinery Sector 4 Fire', description: 'Smoke near storage tank' });
    expect(createRes.status).toBe(201);
    const incId = createRes.body.incident.id as string;

    // Bob joins twice rapidly -> still 2 active members, no duplicate
    const j1 = await request(app.app).post(`/api/incidents/${incId}/join`).set('x-session-token', respToken);
    const j2 = await request(app.app).post(`/api/incidents/${incId}/join`).set('x-session-token', respToken);
    expect(j1.status).toBe(200);
    expect(j2.status).toBe(200);
    expect(j2.body.members.filter((m: { isActive: boolean }) => m.isActive).length).toBe(2);

    // Observer joins, can view, cannot post marker or message
    await request(app.app).post(`/api/incidents/${incId}/join`).set('x-session-token', obsToken).expect(200);
    await request(app.app)
      .post(`/api/incidents/${incId}/markers`)
      .set('x-session-token', obsToken)
      .send({ title: 'Test', category: 'hazard', latitude: 18.52, longitude: 73.85 })
      .expect(403);

    // Bob posts marker & deduplicated chat message
    const mrk = await request(app.app)
      .post(`/api/incidents/${incId}/markers`)
      .set('x-session-token', respToken)
      .send({ title: 'Fire Hotspot', category: 'fire', latitude: 18.521, longitude: 73.857 });
    expect(mrk.status).toBe(201);

    const m1 = await request(app.app)
      .post(`/api/incidents/${incId}/messages`)
      .set('x-session-token', respToken)
      .send({ body: 'Thermal spike detected', clientMsgId: 'c-1' });
    const m2 = await request(app.app)
      .post(`/api/incidents/${incId}/messages`)
      .set('x-session-token', respToken)
      .send({ body: 'Thermal spike detected', clientMsgId: 'c-1' });
    expect(m1.status).toBe(201);
    expect(m2.body.message.id).toBe(m1.body.message.id);

    // Responder cannot end incident; Commander can
    await request(app.app).post(`/api/incidents/${incId}/end`).set('x-session-token', respToken).expect(403);
    const endRes = await request(app.app).post(`/api/incidents/${incId}/end`).set('x-session-token', cmdToken);
    expect(endRes.status).toBe(200);
    expect(endRes.body.incident.status).toBe('ended');

    // Ended incident preserves full audit record
    const detail = await request(app.app).get(`/api/incidents/${incId}`).set('x-session-token', cmdToken);
    expect(detail.status).toBe(200);
    expect(detail.body.events.some((e: { eventType: string }) => e.eventType === 'INCIDENT_ENDED')).toBe(true);
    expect(detail.body.markers.length).toBe(1);
    expect(detail.body.messages.length).toBe(1);
  });
});
