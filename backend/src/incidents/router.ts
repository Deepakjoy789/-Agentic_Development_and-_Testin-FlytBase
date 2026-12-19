import { Router } from 'express';
import type {
  CreateIncidentRequest,
  CreateMarkerRequest,
  PresenceStatus,
  SendMessageRequest,
  SessionCreateRequest,
} from '@cockpit/protocol';
import { requireAuth, type AuthedRequest, type SessionService } from '../auth/session.js';
import type { BugId, BugRegistry } from '../bugs/registry.js';
import { HttpError, type IncidentService } from './service.js';

function handleError(res: import('express').Response, err: unknown) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  return res.status(400).json({ error: (err as Error).message });
}

export function authRouter(sessions: SessionService, incidents: IncidentService): Router {
  const r = Router();

  r.post('/session', (req, res) => {
    try {
      const result = sessions.createSession((req.body ?? {}) as SessionCreateRequest);
      res.status(201).json(result);
    } catch (e) {
      handleError(res, e);
    }
  });

  r.get('/me', requireAuth(sessions), (req: AuthedRequest, res) => {
    res.json({ participant: req.participant });
  });

  r.post('/presence', requireAuth(sessions), (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { latitude?: number; longitude?: number; presence?: PresenceStatus };
    const updated = sessions.updatePresence(req.participant!.id, body);
    if (!updated) return res.status(404).json({ error: 'Participant not found' });
    incidents.broadcastMemberPresence(updated.id);
    res.json({ participant: updated });
  });

  return r;
}

export function incidentRouter(sessions: SessionService, incidents: IncidentService): Router {
  const r = Router();
  const auth = requireAuth(sessions);

  r.get('/', (req, res) => {
    const viewerToken = req.header('x-session-token');
    const viewer = viewerToken ? sessions.getByToken(viewerToken) : null;
    res.json({ incidents: incidents.listIncidents(viewer?.id) });
  });

  r.post('/', auth, (req: AuthedRequest, res) => {
    try {
      const detail = incidents.createIncident((req.body ?? {}) as CreateIncidentRequest, req.participant!);
      res.status(201).json(detail);
    } catch (e) {
      handleError(res, e);
    }
  });

  r.get('/:id', (req, res) => {
    try {
      const viewerToken = req.header('x-session-token');
      const viewer = viewerToken ? sessions.getByToken(viewerToken) : null;
      const detail = incidents.getIncidentDetail(req.params.id, viewer?.id);
      res.json(detail);
    } catch (e) {
      handleError(res, e);
    }
  });

  r.get('/:id/events', (req, res) => {
    try {
      const afterSeq = Number(req.query.afterSeq ?? 0) || 0;
      res.json({ events: incidents.getEventsAfter(req.params.id, afterSeq) });
    } catch (e) {
      handleError(res, e);
    }
  });

  r.post('/:id/join', auth, (req: AuthedRequest, res) => {
    try {
      const detail = incidents.joinIncident(req.params.id, req.participant!);
      res.json(detail);
    } catch (e) {
      handleError(res, e);
    }
  });

  r.post('/:id/leave', auth, (req: AuthedRequest, res) => {
    try {
      const detail = incidents.leaveIncident(req.params.id, req.participant!);
      res.json(detail);
    } catch (e) {
      handleError(res, e);
    }
  });

  r.post('/:id/end', auth, (req: AuthedRequest, res) => {
    try {
      const summary = incidents.endIncident(req.params.id, req.participant!);
      res.json({ ok: true, incident: summary });
    } catch (e) {
      handleError(res, e);
    }
  });

  r.post('/:id/markers', auth, (req: AuthedRequest, res) => {
    try {
      const marker = incidents.addMarker(req.params.id, (req.body ?? {}) as CreateMarkerRequest, req.participant!);
      res.status(201).json({ marker });
    } catch (e) {
      handleError(res, e);
    }
  });

  r.delete('/:id/markers/:markerId', auth, (req: AuthedRequest, res) => {
    try {
      incidents.removeMarker(req.params.id, req.params.markerId, req.participant!);
      res.json({ ok: true });
    } catch (e) {
      handleError(res, e);
    }
  });

  r.post('/:id/messages', auth, (req: AuthedRequest, res) => {
    try {
      const message = incidents.sendMessage(req.params.id, (req.body ?? {}) as SendMessageRequest, req.participant!);
      res.status(201).json({ message });
    } catch (e) {
      handleError(res, e);
    }
  });

  return r;
}

export function bugRouter(bugs: BugRegistry, onChange?: () => void): Router {
  const r = Router();

  r.get('/', (_req, res) => {
    res.json({ active: bugs.listActive(), bugs: bugs.status() });
  });

  r.post('/:id/enable', (req, res) => {
    const id = req.params.id;
    if (!bugs.isValid(id)) return res.status(404).json({ error: `Unknown bug id: ${id}` });
    bugs.enable(id as BugId);
    onChange?.();
    res.json({ active: bugs.listActive(), bugs: bugs.status() });
  });

  r.post('/:id/disable', (req, res) => {
    const id = req.params.id;
    if (!bugs.isValid(id)) return res.status(404).json({ error: `Unknown bug id: ${id}` });
    bugs.disable(id as BugId);
    onChange?.();
    res.json({ active: bugs.listActive(), bugs: bugs.status() });
  });

  r.delete('/', (_req, res) => {
    bugs.clearAll();
    onChange?.();
    res.json({ active: bugs.listActive(), bugs: bugs.status() });
  });

  return r;
}
