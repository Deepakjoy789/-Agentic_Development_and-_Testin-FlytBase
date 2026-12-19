import type {
  Command,
  CommandAck,
  CreateIncidentRequest,
  CreateMarkerRequest,
  IncidentDetail,
  IncidentEvent,
  IncidentMarker,
  IncidentMessage,
  IncidentSummary,
  ParticipantProfile,
  PresenceStatus,
  SendMessageRequest,
  SessionCreateRequest,
  SessionResponse,
} from '@cockpit/protocol';
import { config } from '../config';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit & { token?: string | null }): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('content-type') && init?.body) {
    headers.set('content-type', 'application/json');
  }
  if (init?.token) {
    headers.set('x-session-token', init.token);
  }
  const res = await fetch(`${config.apiUrl}${path}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, (body as { error?: string }).error || `API ${path} responded ${res.status}`);
  }
  return body as T;
}

export const api = {
  createSession: (req: SessionCreateRequest) =>
    apiFetch<SessionResponse>('/api/auth/session', { method: 'POST', body: JSON.stringify(req) }),

  getMe: (token: string) => apiFetch<{ participant: ParticipantProfile }>('/api/auth/me', { token }),

  updatePresence: (token: string, patch: { latitude?: number; longitude?: number; presence?: PresenceStatus }) =>
    apiFetch<{ participant: ParticipantProfile }>('/api/auth/presence', {
      method: 'POST',
      token,
      body: JSON.stringify(patch),
    }),

  listIncidents: (token?: string | null) =>
    apiFetch<{ incidents: IncidentSummary[] }>('/api/incidents', { token }),

  createIncident: (token: string, req: CreateIncidentRequest) =>
    apiFetch<IncidentDetail>('/api/incidents', { method: 'POST', token, body: JSON.stringify(req) }),

  getIncident: (id: string, token?: string | null) =>
    apiFetch<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}`, { token }),

  getEventsAfter: (id: string, afterSeq: number, token?: string | null) =>
    apiFetch<{ events: IncidentEvent[] }>(`/api/incidents/${encodeURIComponent(id)}/events?afterSeq=${afterSeq}`, {
      token,
    }),

  joinIncident: (id: string, token: string) =>
    apiFetch<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/join`, { method: 'POST', token }),

  leaveIncident: (id: string, token: string) =>
    apiFetch<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}/leave`, { method: 'POST', token }),

  endIncident: (id: string, token: string) =>
    apiFetch<{ ok: boolean; incident: IncidentSummary }>(`/api/incidents/${encodeURIComponent(id)}/end`, {
      method: 'POST',
      token,
    }),

  addMarker: (id: string, token: string, req: CreateMarkerRequest) =>
    apiFetch<{ marker: IncidentMarker }>(`/api/incidents/${encodeURIComponent(id)}/markers`, {
      method: 'POST',
      token,
      body: JSON.stringify(req),
    }),

  removeMarker: (id: string, markerId: string, token: string) =>
    apiFetch<{ ok: boolean }>(
      `/api/incidents/${encodeURIComponent(id)}/markers/${encodeURIComponent(markerId)}`,
      { method: 'DELETE', token },
    ),

  sendMessage: (id: string, token: string, req: SendMessageRequest) =>
    apiFetch<{ message: IncidentMessage }>(`/api/incidents/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      token,
      body: JSON.stringify(req),
    }),

  sendDroneCommand: (token: string, cmd: Command) =>
    apiFetch<CommandAck>('/api/control/command', { method: 'POST', token, body: JSON.stringify(cmd) }),

  getAppFlags: () =>
    apiFetch<{
      duplicateJoin: boolean;
      staleAsFresh: boolean;
      staleVideoSwitch: boolean;
      reconnectDupMsg: boolean;
    }>('/api/internal/app-flags'),
};
