import { randomUUID } from 'node:crypto';
import {
  incidentDmTopic,
  incidentTopic,
  type CreateIncidentRequest,
  type CreateMarkerRequest,
  type IncidentDetail,
  type IncidentEvent,
  type IncidentEventType,
  type IncidentMarker,
  type IncidentMember,
  type IncidentMessage,
  type IncidentSummary,
  type MarkerCategory,
  type ParticipantProfile,
  type ParticipantRole,
  type PresenceStatus,
  type PublishMessage,
  type SendMessageRequest,
} from '@cockpit/protocol';
import type { BugRegistry } from '../bugs/registry.js';
import type { AppDatabase } from '../persistence/db.js';

const VALID_CATEGORIES: MarkerCategory[] = [
  'hazard',
  'fire',
  'medical',
  'staging',
  'evacuation',
  'waypoint',
  'note',
];

interface IncidentRow {
  id: string;
  title: string;
  description: string;
  status: 'active' | 'ended';
  created_by: string;
  created_by_name: string;
  created_at: number;
  ended_at: number | null;
  ended_by: string | null;
  ended_by_name: string | null;
}

interface MemberRow {
  row_id: string;
  incident_id: string;
  participant_id: string;
  display_name: string;
  role: ParticipantRole;
  latitude: number;
  longitude: number;
  presence: PresenceStatus;
  joined_at: number;
  left_at: number | null;
  is_active: number;
}

interface MarkerRow {
  id: string;
  incident_id: string;
  author_id: string;
  author_name: string;
  title: string;
  category: MarkerCategory;
  description: string;
  latitude: number;
  longitude: number;
  altitude: number;
  created_at: number;
  deleted_at: number | null;
}

interface MessageRow {
  id: string;
  incident_id: string;
  sender_id: string;
  sender_name: string;
  recipient_id: string | null;
  recipient_name: string | null;
  client_msg_id: string;
  body: string;
  created_at: number;
}

interface EventRow {
  seq: number;
  id: string;
  incident_id: string;
  event_type: IncidentEventType;
  actor_id: string;
  actor_name: string;
  payload_json: string;
  created_at: number;
}

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export class IncidentService {
  constructor(
    private readonly db: AppDatabase,
    private readonly publish: (msg: PublishMessage) => void,
    private readonly bugs: BugRegistry,
  ) {}

  private toSummary(row: IncidentRow, viewerId?: string): IncidentSummary {
    const counts = this.db.get<{ active_cnt: number; total_cnt: number }>(
      `SELECT
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_cnt,
        COUNT(*) AS total_cnt
       FROM incident_members WHERE incident_id = ?`,
      [row.id],
    );
    const membership = viewerId
      ? this.db.get<{ is_active: number }>(
          `SELECT is_active FROM incident_members WHERE incident_id = ? AND participant_id = ? AND is_active = 1`,
          [row.id, viewerId],
        )
      : undefined;

    return {
      id: row.id,
      title: row.title,
      description: row.description,
      status: row.status,
      createdBy: row.created_by,
      createdByName: row.created_by_name,
      createdAt: row.created_at,
      endedAt: row.ended_at,
      endedBy: row.ended_by,
      endedByName: row.ended_by_name,
      activeMemberCount: Number(counts?.active_cnt ?? 0),
      totalMemberCount: Number(counts?.total_cnt ?? 0),
      isMember: Boolean(membership),
    };
  }

  private toMember(row: MemberRow): IncidentMember {
    return {
      incidentId: row.incident_id,
      participantId: row.participant_id,
      displayName: row.display_name,
      role: row.role,
      latitude: row.latitude,
      longitude: row.longitude,
      presence: row.presence,
      joinedAt: row.joined_at,
      leftAt: row.left_at,
      isActive: row.is_active === 1,
    };
  }

  private toMarker(row: MarkerRow): IncidentMarker {
    return {
      id: row.id,
      incidentId: row.incident_id,
      authorId: row.author_id,
      authorName: row.author_name,
      title: row.title,
      category: row.category,
      description: row.description,
      latitude: row.latitude,
      longitude: row.longitude,
      altitude: row.altitude,
      createdAt: row.created_at,
    };
  }

  private toMessage(row: MessageRow): IncidentMessage {
    return {
      id: row.id,
      incidentId: row.incident_id,
      senderId: row.sender_id,
      senderName: row.sender_name,
      recipientId: row.recipient_id,
      recipientName: row.recipient_name,
      clientMsgId: row.client_msg_id,
      body: row.body,
      createdAt: row.created_at,
    };
  }

  private toEvent(row: EventRow): IncidentEvent {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(row.payload_json) as Record<string, unknown>;
    } catch {
      payload = {};
    }
    return {
      seq: Number(row.seq),
      id: row.id,
      incidentId: row.incident_id,
      eventType: row.event_type,
      actorId: row.actor_id,
      actorName: row.actor_name,
      payload,
      createdAt: row.created_at,
    };
  }

  private appendEvent(
    incidentId: string,
    eventType: IncidentEventType,
    actorId: string,
    actorName: string,
    payload: Record<string, unknown>,
    broadcast = true,
  ): IncidentEvent {
    const id = `evt-${randomUUID().slice(0, 12)}`;
    const now = Date.now();
    this.db.run(
      `INSERT INTO incident_events (id, incident_id, event_type, actor_id, actor_name, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, incidentId, eventType, actorId, actorName, JSON.stringify(payload), now],
    );
    const row = this.db.get<EventRow>('SELECT * FROM incident_events WHERE id = ?', [id])!;
    const evt = this.toEvent(row);
    if (broadcast) {
      this.publish({ topic: incidentTopic(incidentId, 'events'), payload: evt });
    }
    return evt;
  }

  listIncidents(viewerId?: string): IncidentSummary[] {
    const rows = this.db.all<IncidentRow>('SELECT * FROM incidents ORDER BY created_at DESC');
    return rows.map((r) => this.toSummary(r, viewerId));
  }

  listActiveIncidentIds(): string[] {
    return this.db.all<{ id: string }>("SELECT id FROM incidents WHERE status = 'active'").map((r) => r.id);
  }

  getIncidentDetail(incidentId: string, viewerId?: string): IncidentDetail {
    const row = this.db.get<IncidentRow>('SELECT * FROM incidents WHERE id = ?', [incidentId]);
    if (!row) throw new HttpError(404, 'Incident not found');

    const members = this.db
      .all<MemberRow>('SELECT * FROM incident_members WHERE incident_id = ? ORDER BY joined_at ASC', [incidentId])
      .map((m) => this.toMember(m));

    const markers = this.db
      .all<MarkerRow>(
        'SELECT * FROM markers WHERE incident_id = ? AND deleted_at IS NULL ORDER BY created_at ASC',
        [incidentId],
      )
      .map((m) => this.toMarker(m));

    const messages = this.db
      .all<MessageRow>(
        `SELECT * FROM messages
         WHERE incident_id = ?
           AND (recipient_id IS NULL OR sender_id = ? OR recipient_id = ?)
         ORDER BY created_at ASC`,
        [incidentId, viewerId ?? '', viewerId ?? ''],
      )
      .map((m) => this.toMessage(m));

    const events = this.db
      .all<EventRow>('SELECT * FROM incident_events WHERE incident_id = ? ORDER BY seq ASC', [incidentId])
      .map((e) => this.toEvent(e));

    const lastSeq = events.length > 0 ? events[events.length - 1].seq : 0;

    return {
      incident: this.toSummary(row, viewerId),
      members,
      markers,
      messages,
      events,
      lastSeq,
    };
  }

  getEventsAfter(incidentId: string, afterSeq: number): IncidentEvent[] {
    const row = this.db.get<IncidentRow>('SELECT id FROM incidents WHERE id = ?', [incidentId]);
    if (!row) throw new HttpError(404, 'Incident not found');
    return this.db
      .all<EventRow>('SELECT * FROM incident_events WHERE incident_id = ? AND seq > ? ORDER BY seq ASC', [
        incidentId,
        afterSeq,
      ])
      .map((e) => this.toEvent(e));
  }

  createIncident(req: CreateIncidentRequest, actor: ParticipantProfile): IncidentDetail {
    if (actor.role === 'observer') {
      throw new HttpError(403, 'Observers cannot create incidents');
    }
    const title = (req.title ?? '').trim();
    const description = (req.description ?? '').trim();
    if (title.length < 3 || title.length > 100) {
      throw new HttpError(400, 'Incident title must be between 3 and 100 characters');
    }
    const id = `inc-${randomUUID().slice(0, 8)}`;
    const now = Date.now();
    this.db.run(
      `INSERT INTO incidents (id, title, description, status, created_by, created_by_name, created_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?)`,
      [id, title, description, actor.id, actor.displayName, now],
    );

    const rowId = `mem-${randomUUID().slice(0, 10)}`;
    this.db.run(
      `INSERT INTO incident_members (row_id, incident_id, participant_id, display_name, role, latitude, longitude, presence, joined_at, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [rowId, id, actor.id, actor.displayName, actor.role, actor.latitude, actor.longitude, actor.presence, now],
    );

    this.appendEvent(id, 'INCIDENT_CREATED', actor.id, actor.displayName, { title, description });
    this.appendEvent(id, 'PARTICIPANT_JOINED', actor.id, actor.displayName, { role: actor.role });

    return this.getIncidentDetail(id, actor.id);
  }

  joinIncident(incidentId: string, actor: ParticipantProfile): IncidentDetail {
    const inc = this.db.get<IncidentRow>('SELECT * FROM incidents WHERE id = ?', [incidentId]);
    if (!inc) throw new HttpError(404, 'Incident not found');
    if (inc.status === 'ended') {
      throw new HttpError(409, 'Cannot join an ended incident');
    }

    const now = Date.now();
    const existing = this.db.get<MemberRow>(
      'SELECT * FROM incident_members WHERE incident_id = ? AND participant_id = ? ORDER BY joined_at DESC LIMIT 1',
      [incidentId, actor.id],
    );

    if (this.bugs.isActive('BUG-01')) {
      // Faulty behaviour: insert a duplicate active member row without checking existing membership.
      const rowId = `mem-${randomUUID().slice(0, 10)}`;
      this.db.run(
        `INSERT INTO incident_members (row_id, incident_id, participant_id, display_name, role, latitude, longitude, presence, joined_at, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [rowId, incidentId, actor.id, actor.displayName, actor.role, actor.latitude, actor.longitude, actor.presence, now],
      );
      this.appendEvent(incidentId, 'PARTICIPANT_JOINED', actor.id, actor.displayName, { role: actor.role });
    } else if (existing && existing.is_active === 1) {
      // Idempotent no-op when already an active member.
      return this.getIncidentDetail(incidentId, actor.id);
    } else if (existing) {
      this.db.run(
        `UPDATE incident_members
         SET is_active = 1, joined_at = ?, left_at = NULL, display_name = ?, role = ?, latitude = ?, longitude = ?, presence = ?
         WHERE row_id = ?`,
        [now, actor.displayName, actor.role, actor.latitude, actor.longitude, actor.presence, existing.row_id],
      );
      this.appendEvent(incidentId, 'PARTICIPANT_JOINED', actor.id, actor.displayName, { role: actor.role, rejoined: true });
    } else {
      const rowId = `mem-${randomUUID().slice(0, 10)}`;
      this.db.run(
        `INSERT INTO incident_members (row_id, incident_id, participant_id, display_name, role, latitude, longitude, presence, joined_at, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [rowId, incidentId, actor.id, actor.displayName, actor.role, actor.latitude, actor.longitude, actor.presence, now],
      );
      this.appendEvent(incidentId, 'PARTICIPANT_JOINED', actor.id, actor.displayName, { role: actor.role });
    }

    const members = this.listMembers(incidentId);
    this.publish({ topic: incidentTopic(incidentId, 'members'), payload: members });
    this.publish({ topic: incidentTopic(incidentId, 'state'), payload: this.toSummary(inc) });
    return this.getIncidentDetail(incidentId, actor.id);
  }

  leaveIncident(incidentId: string, actor: ParticipantProfile): IncidentDetail {
    const inc = this.db.get<IncidentRow>('SELECT * FROM incidents WHERE id = ?', [incidentId]);
    if (!inc) throw new HttpError(404, 'Incident not found');
    const existing = this.db.get<MemberRow>(
      'SELECT * FROM incident_members WHERE incident_id = ? AND participant_id = ? AND is_active = 1',
      [incidentId, actor.id],
    );
    if (!existing) {
      throw new HttpError(403, 'You are not an active participant in this incident');
    }

    const now = Date.now();
    this.db.run(
      `UPDATE incident_members SET is_active = 0, left_at = ? WHERE incident_id = ? AND participant_id = ?`,
      [now, incidentId, actor.id],
    );

    if (!this.bugs.isActive('BUG-08')) {
      this.appendEvent(incidentId, 'PARTICIPANT_LEFT', actor.id, actor.displayName, { role: actor.role });
    }

    const members = this.listMembers(incidentId);
    this.publish({ topic: incidentTopic(incidentId, 'members'), payload: members });
    this.publish({ topic: incidentTopic(incidentId, 'state'), payload: this.toSummary(inc) });
    return this.getIncidentDetail(incidentId, actor.id);
  }

  endIncident(incidentId: string, actor: ParticipantProfile): IncidentSummary {
    const inc = this.db.get<IncidentRow>('SELECT * FROM incidents WHERE id = ?', [incidentId]);
    if (!inc) throw new HttpError(404, 'Incident not found');

    if (actor.role !== 'commander' && inc.created_by !== actor.id) {
      throw new HttpError(403, 'Only a commander or the incident creator can end an incident');
    }
    if (inc.status === 'ended') {
      return this.toSummary(inc, actor.id);
    }

    const now = Date.now();
    if (this.bugs.isActive('BUG-02')) {
      // Faulty behaviour: pretend success in HTTP response while leaving DB status as 'active'.
      return {
        ...this.toSummary(inc, actor.id),
        status: 'ended',
        endedAt: now,
        endedBy: actor.id,
        endedByName: actor.displayName,
      };
    }

    this.db.run(
      `UPDATE incidents SET status = 'ended', ended_at = ?, ended_by = ?, ended_by_name = ? WHERE id = ?`,
      [now, actor.id, actor.displayName, incidentId],
    );
    this.appendEvent(incidentId, 'INCIDENT_ENDED', actor.id, actor.displayName, {});
    const updated = this.db.get<IncidentRow>('SELECT * FROM incidents WHERE id = ?', [incidentId])!;
    const summary = this.toSummary(updated, actor.id);
    this.publish({ topic: incidentTopic(incidentId, 'state'), payload: summary });
    return summary;
  }

  addMarker(incidentId: string, req: CreateMarkerRequest, actor: ParticipantProfile): IncidentMarker {
    const inc = this.ensureActiveMember(incidentId, actor, true);
    const title = (req.title ?? '').trim();
    if (!title || title.length > 80) throw new HttpError(400, 'Marker title is required (1-80 chars)');
    if (typeof req.latitude !== 'number' || typeof req.longitude !== 'number') {
      throw new HttpError(400, 'Valid latitude and longitude are required');
    }
    const category: MarkerCategory = VALID_CATEGORIES.includes(req.category) ? req.category : 'note';
    const description = (req.description ?? '').trim();
    const altitude = typeof req.altitude === 'number' && Number.isFinite(req.altitude) ? req.altitude : 0;
    const id = `mrk-${randomUUID().slice(0, 10)}`;
    const now = Date.now();

    this.db.run(
      `INSERT INTO markers (id, incident_id, author_id, author_name, title, category, description, latitude, longitude, altitude, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, incidentId, actor.id, actor.displayName, title, category, description, req.latitude, req.longitude, altitude, now],
    );
    const marker = this.toMarker(this.db.get<MarkerRow>('SELECT * FROM markers WHERE id = ?', [id])!);

    const auditActorId = this.bugs.isActive('BUG-08') ? inc.created_by : actor.id;
    const auditActorName = this.bugs.isActive('BUG-08') ? inc.created_by_name : actor.displayName;
    const broadcast = !this.bugs.isActive('BUG-06');

    this.appendEvent(
      incidentId,
      'MARKER_ADDED',
      auditActorId,
      auditActorName,
      { markerId: marker.id, title: marker.title, category: marker.category, latitude: marker.latitude, longitude: marker.longitude },
      broadcast,
    );

    if (broadcast) {
      this.publish({ topic: incidentTopic(incidentId, 'markers'), payload: { action: 'added', marker } });
    }
    return marker;
  }

  removeMarker(incidentId: string, markerId: string, actor: ParticipantProfile): void {
    this.ensureActiveMember(incidentId, actor, true);
    const marker = this.db.get<MarkerRow>(
      'SELECT * FROM markers WHERE id = ? AND incident_id = ? AND deleted_at IS NULL',
      [markerId, incidentId],
    );
    if (!marker) throw new HttpError(404, 'Marker not found');
    if (marker.author_id !== actor.id && actor.role !== 'commander') {
      throw new HttpError(403, 'Only marker author or commander can remove marker');
    }

    const now = Date.now();
    this.db.run('UPDATE markers SET deleted_at = ? WHERE id = ?', [now, markerId]);
    this.appendEvent(incidentId, 'MARKER_REMOVED', actor.id, actor.displayName, { markerId, title: marker.title });
    this.publish({ topic: incidentTopic(incidentId, 'markers'), payload: { action: 'removed', markerId } });
  }

  sendMessage(incidentId: string, req: SendMessageRequest, actor: ParticipantProfile): IncidentMessage {
    this.ensureActiveMember(incidentId, actor, true);
    const body = (req.body ?? '').trim();
    if (!body || body.length > 1000) throw new HttpError(400, 'Message body must be 1-1000 characters');

    const clientMsgId = (req.clientMsgId ?? '').trim() || `msg-${randomUUID().slice(0, 10)}`;

    if (!this.bugs.isActive('BUG-07')) {
      const existing = this.db.get<MessageRow>(
        'SELECT * FROM messages WHERE incident_id = ? AND sender_id = ? AND client_msg_id = ?',
        [incidentId, actor.id, clientMsgId],
      );
      if (existing) {
        return this.toMessage(existing);
      }
    }

    let recipientId: string | null = null;
    let recipientName: string | null = null;
    if (req.recipientId) {
      const recipient = this.db.get<MemberRow>(
        'SELECT * FROM incident_members WHERE incident_id = ? AND participant_id = ? LIMIT 1',
        [incidentId, req.recipientId],
      );
      if (!recipient) throw new HttpError(404, 'Direct message recipient not in incident');
      recipientId = recipient.participant_id;
      recipientName = recipient.display_name;
    }

    const id = `msg-${randomUUID().slice(0, 10)}`;
    const now = Date.now();
    this.db.run(
      `INSERT INTO messages (id, incident_id, sender_id, sender_name, recipient_id, recipient_name, client_msg_id, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, incidentId, actor.id, actor.displayName, recipientId, recipientName, clientMsgId, body, now],
    );
    const msg = this.toMessage(this.db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', [id])!);

    this.appendEvent(
      incidentId,
      recipientId ? 'DIRECT_MESSAGE_SENT' : 'MESSAGE_SENT',
      actor.id,
      actor.displayName,
      { messageId: msg.id, recipientId, recipientName, preview: body.slice(0, 80) },
    );

    if (recipientId) {
      this.publish({ topic: incidentDmTopic(incidentId, recipientId), payload: msg });
      if (recipientId !== actor.id) {
        this.publish({ topic: incidentDmTopic(incidentId, actor.id), payload: msg });
      }
    } else {
      this.publish({ topic: incidentTopic(incidentId, 'chat'), payload: msg });
    }
    return msg;
  }

  recordDroneCommand(deviceId: string, commandType: string, actor?: ParticipantProfile): void {
    const activeIds = this.listActiveIncidentIds();
    for (const id of activeIds) {
      this.appendEvent(
        id,
        'DRONE_COMMAND',
        actor?.id ?? 'system',
        actor?.displayName ?? 'Control Panel',
        { deviceId, commandType },
      );
    }
  }

  recordDroneAlert(deviceId: string, alert: { level: string; code: string; message: string }): void {
    const activeIds = this.listActiveIncidentIds();
    for (const id of activeIds) {
      this.appendEvent(id, 'DRONE_ALERT', deviceId, deviceId, alert);
    }
  }

  broadcastMemberPresence(participantId: string): void {
    const incidentIds = this.db
      .all<{ incident_id: string }>(
        'SELECT DISTINCT incident_id FROM incident_members WHERE participant_id = ? AND is_active = 1',
        [participantId],
      )
      .map((r) => r.incident_id);
    for (const incidentId of incidentIds) {
      this.publish({ topic: incidentTopic(incidentId, 'members'), payload: this.listMembers(incidentId) });
    }
  }

  private listMembers(incidentId: string): IncidentMember[] {
    return this.db
      .all<MemberRow>('SELECT * FROM incident_members WHERE incident_id = ? ORDER BY joined_at ASC', [incidentId])
      .map((m) => this.toMember(m));
  }

  private ensureActiveMember(incidentId: string, actor: ParticipantProfile, disallowObserver: boolean): IncidentRow {
    const inc = this.db.get<IncidentRow>('SELECT * FROM incidents WHERE id = ?', [incidentId]);
    if (!inc) throw new HttpError(404, 'Incident not found');
    if (inc.status === 'ended') throw new HttpError(409, 'Incident has ended; record is read-only');
    if (disallowObserver && actor.role === 'observer') {
      throw new HttpError(403, 'Observers have read-only access');
    }
    const member = this.db.get<MemberRow>(
      'SELECT * FROM incident_members WHERE incident_id = ? AND participant_id = ? AND is_active = 1',
      [incidentId, actor.id],
    );
    if (!member) {
      throw new HttpError(403, 'Join the incident before performing this action');
    }
    return inc;
  }
}
