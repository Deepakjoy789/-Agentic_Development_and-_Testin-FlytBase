import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ParticipantProfile, ParticipantRole, PresenceStatus, SessionCreateRequest } from '@cockpit/protocol';
import type { AppDatabase } from '../persistence/db.js';

// Default coordinates near starter-kit simulator home (18.5204, 73.8567 — Pune)
const DEFAULT_LAT = 18.5204;
const DEFAULT_LON = 73.8567;

const VALID_ROLES: ParticipantRole[] = ['commander', 'responder', 'observer'];
const VALID_PRESENCE: PresenceStatus[] = ['online', 'away', 'offline'];

interface ParticipantRow {
  id: string;
  display_name: string;
  role: ParticipantRole;
  token: string;
  latitude: number;
  longitude: number;
  presence: PresenceStatus;
  last_seen_at: number;
  created_at: number;
}

export interface AuthedRequest extends Request {
  participant?: ParticipantProfile;
}

function toProfile(row: ParticipantRow): ParticipantProfile {
  return {
    id: row.id,
    displayName: row.display_name,
    role: row.role,
    latitude: row.latitude,
    longitude: row.longitude,
    presence: row.presence,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
}

export class SessionService {
  constructor(private readonly db: AppDatabase) {}

  createSession(req: SessionCreateRequest): { token: string; participant: ParticipantProfile } {
    const displayName = (req.displayName ?? '').trim();
    if (displayName.length < 2 || displayName.length > 60) {
      throw new Error('Display name must be between 2 and 60 characters');
    }
    const role: ParticipantRole = req.role && VALID_ROLES.includes(req.role) ? req.role : 'responder';
    const offset = ((Math.random() - 0.5) * 0.002);
    const latitude = typeof req.latitude === 'number' && Number.isFinite(req.latitude) ? req.latitude : DEFAULT_LAT + offset;
    const longitude = typeof req.longitude === 'number' && Number.isFinite(req.longitude) ? req.longitude : DEFAULT_LON + offset;
    const now = Date.now();
    const id = `usr-${randomUUID().slice(0, 8)}`;
    const token = `tok-${randomUUID()}`;

    this.db.run(
      `INSERT INTO participants (id, display_name, role, token, latitude, longitude, presence, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'online', ?, ?)`,
      [id, displayName, role, token, latitude, longitude, now, now],
    );

    const row = this.db.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', [id])!;
    return { token, participant: toProfile(row) };
  }

  getByToken(token: string | undefined): ParticipantProfile | null {
    if (!token) return null;
    const row = this.db.get<ParticipantRow>('SELECT * FROM participants WHERE token = ?', [token]);
    return row ? toProfile(row) : null;
  }

  getById(id: string): ParticipantProfile | null {
    const row = this.db.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', [id]);
    return row ? toProfile(row) : null;
  }

  updatePresence(
    participantId: string,
    patch: { latitude?: number; longitude?: number; presence?: PresenceStatus },
  ): ParticipantProfile | null {
    const current = this.db.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', [participantId]);
    if (!current) return null;
    const now = Date.now();
    const lat = typeof patch.latitude === 'number' && Number.isFinite(patch.latitude) ? patch.latitude : current.latitude;
    const lon = typeof patch.longitude === 'number' && Number.isFinite(patch.longitude) ? patch.longitude : current.longitude;
    const presence = patch.presence && VALID_PRESENCE.includes(patch.presence) ? patch.presence : current.presence;

    this.db.run(
      `UPDATE participants SET latitude = ?, longitude = ?, presence = ?, last_seen_at = ? WHERE id = ?`,
      [lat, lon, presence, now, participantId],
    );
    this.db.run(
      `UPDATE incident_members SET latitude = ?, longitude = ?, presence = ? WHERE participant_id = ? AND is_active = 1`,
      [lat, lon, presence, participantId],
    );
    const updated = this.db.get<ParticipantRow>('SELECT * FROM participants WHERE id = ?', [participantId])!;
    return toProfile(updated);
  }
}

export function extractToken(req: Request): string | undefined {
  const headerToken = req.header('x-session-token');
  if (headerToken) return headerToken.trim();
  const auth = req.header('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return undefined;
}

export function requireAuth(sessions: SessionService) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const participant = sessions.getByToken(extractToken(req));
    if (!participant) {
      return res.status(401).json({ error: 'Valid session token required' });
    }
    req.participant = participant;
    next();
  };
}
