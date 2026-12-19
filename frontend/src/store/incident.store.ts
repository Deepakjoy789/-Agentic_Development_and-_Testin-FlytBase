import { create } from 'zustand';
import type {
  IncidentDetail,
  IncidentEvent,
  IncidentMarker,
  IncidentMember,
  IncidentMessage,
  IncidentSummary,
  MarkerCategory,
  ParticipantProfile,
  ParticipantRole,
  PresenceStatus,
} from '@cockpit/protocol';
import { api } from '../api/client';

const STORAGE_KEY = 'flytbase_incident_session_v1';

export interface AppFlags {
  duplicateJoin: boolean;
  staleAsFresh: boolean;
  staleVideoSwitch: boolean;
  reconnectDupMsg: boolean;
}

const DEFAULT_FLAGS: AppFlags = {
  duplicateJoin: false,
  staleAsFresh: false,
  staleVideoSwitch: false,
  reconnectDupMsg: false,
};

interface SavedSession {
  token: string;
  participant: ParticipantProfile;
  activeIncidentId?: string | null;
}

function loadSavedSession(): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedSession;
  } catch {
    return null;
  }
}

function saveSession(data: SavedSession | null): void {
  try {
    if (!data) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

export interface IncidentStoreState {
  token: string | null;
  participant: ParticipantProfile | null;
  incidents: IncidentSummary[];
  activeIncident: IncidentSummary | null;
  members: IncidentMember[];
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  events: IncidentEvent[];
  lastSeq: number;
  selectedMarkerId: string | null;
  placeMarkerMode: boolean;
  pendingMarkerCoords: { latitude: number; longitude: number } | null;
  lastSentMessage: { incidentId: string; body: string; recipientId: string | null } | null;
  banner: { kind: 'info' | 'error' | 'success'; text: string } | null;
  appFlags: AppFlags;

  restoreSession: () => Promise<void>;
  signIn: (displayName: string, role: ParticipantRole, latitude?: number, longitude?: number) => Promise<void>;
  signOut: () => void;
  fetchIncidents: () => Promise<void>;
  createIncident: (title: string, description: string) => Promise<IncidentDetail>;
  joinIncident: (id: string) => Promise<IncidentDetail>;
  openIncident: (id: string) => Promise<IncidentDetail>;
  leaveIncident: (id: string) => Promise<void>;
  endIncident: (id: string) => Promise<void>;
  closeWorkspace: () => void;
  addMarker: (req: {
    title: string;
    category: MarkerCategory;
    description?: string;
    latitude: number;
    longitude: number;
  }) => Promise<IncidentMarker>;
  removeMarker: (markerId: string) => Promise<void>;
  sendMessage: (body: string, recipientId?: string | null) => Promise<IncidentMessage>;
  updatePresence: (patch: { latitude?: number; longitude?: number; presence?: PresenceStatus }) => Promise<void>;
  catchUpAfterReconnect: () => Promise<void>;
  setPlaceMarkerMode: (on: boolean) => void;
  setPendingMarkerCoords: (coords: { latitude: number; longitude: number } | null) => void;
  selectMarker: (markerId: string | null) => void;
  setBanner: (banner: { kind: 'info' | 'error' | 'success'; text: string } | null) => void;
  setAppFlags: (flags: AppFlags) => void;
  refreshAppFlags: () => Promise<void>;

  // Real-time socket mutators
  applyIncidentState: (summary: IncidentSummary) => void;
  applyMembers: (members: IncidentMember[]) => void;
  applyMarkerEvent: (evt: { action: 'added' | 'removed'; marker?: IncidentMarker; markerId?: string }) => void;
  applyMessage: (msg: IncidentMessage) => void;
  applyEvent: (evt: IncidentEvent) => void;
}

const initial = loadSavedSession();

export const useIncidentStore = create<IncidentStoreState>((set, get) => ({
  token: initial?.token ?? null,
  participant: initial?.participant ?? null,
  incidents: [],
  activeIncident: null,
  members: [],
  markers: [],
  messages: [],
  events: [],
  lastSeq: 0,
  selectedMarkerId: null,
  placeMarkerMode: false,
  pendingMarkerCoords: null,
  lastSentMessage: null,
  banner: null,
  appFlags: DEFAULT_FLAGS,

  async restoreSession() {
    const saved = loadSavedSession();
    void get().refreshAppFlags();
    if (!saved?.token) {
      await get().fetchIncidents();
      return;
    }
    try {
      const { participant } = await api.getMe(saved.token);
      set({ token: saved.token, participant });
      await get().fetchIncidents();
      if (saved.activeIncidentId) {
        await get().openIncident(saved.activeIncidentId);
      }
    } catch {
      saveSession(null);
      set({ token: null, participant: null, activeIncident: null });
      await get().fetchIncidents();
    }
  },

  async signIn(displayName, role, latitude, longitude) {
    const res = await api.createSession({ displayName, role, latitude, longitude });
    saveSession({ token: res.token, participant: res.participant, activeIncidentId: null });
    set({ token: res.token, participant: res.participant, banner: null });
    await get().fetchIncidents();
  },

  signOut() {
    saveSession(null);
    set({
      token: null,
      participant: null,
      activeIncident: null,
      members: [],
      markers: [],
      messages: [],
      events: [],
      lastSeq: 0,
      banner: null,
    });
  },

  async fetchIncidents() {
    const { token } = get();
    const { incidents } = await api.listIncidents(token);
    set({ incidents });
  },

  async createIncident(title, description) {
    const { token } = get();
    if (!token) throw new Error('Sign in required');
    const detail = await api.createIncident(token, { title, description });
    const participant = get().participant!;
    saveSession({ token, participant, activeIncidentId: detail.incident.id });
    set({
      activeIncident: detail.incident,
      members: detail.members,
      markers: detail.markers,
      messages: detail.messages,
      events: detail.events,
      lastSeq: detail.lastSeq,
      banner: { kind: 'success', text: `Incident "${detail.incident.title}" created` },
    });
    await get().fetchIncidents();
    return detail;
  },

  async joinIncident(id) {
    const { token, participant } = get();
    if (!token || !participant) throw new Error('Sign in required');
    const detail = await api.joinIncident(id, token);
    saveSession({ token, participant, activeIncidentId: detail.incident.id });
    set({
      activeIncident: detail.incident,
      members: detail.members,
      markers: detail.markers,
      messages: detail.messages,
      events: detail.events,
      lastSeq: detail.lastSeq,
      banner: { kind: 'success', text: `Joined "${detail.incident.title}"` },
    });
    await get().fetchIncidents();
    return detail;
  },

  async openIncident(id) {
    const { token, participant } = get();
    const detail = await api.getIncident(id, token);
    if (token && participant) {
      saveSession({ token, participant, activeIncidentId: detail.incident.id });
    }
    set({
      activeIncident: detail.incident,
      members: detail.members,
      markers: detail.markers,
      messages: detail.messages,
      events: detail.events,
      lastSeq: detail.lastSeq,
    });
    return detail;
  },

  async leaveIncident(id) {
    const { token, participant } = get();
    if (!token || !participant) throw new Error('Sign in required');
    await api.leaveIncident(id, token);
    saveSession({ token, participant, activeIncidentId: null });
    set({
      activeIncident: null,
      members: [],
      markers: [],
      messages: [],
      events: [],
      lastSeq: 0,
      placeMarkerMode: false,
      banner: { kind: 'info', text: 'Left incident' },
    });
    await get().fetchIncidents();
  },

  async endIncident(id) {
    const { token } = get();
    if (!token) throw new Error('Sign in required');
    const res = await api.endIncident(id, token);
    // Refresh from detail endpoint so UI accurately reflects server state
    const detail = await api.getIncident(id, token);
    set({
      activeIncident: res.incident,
      members: detail.members,
      markers: detail.markers,
      messages: detail.messages,
      events: detail.events,
      lastSeq: detail.lastSeq,
      placeMarkerMode: false,
      banner: { kind: 'info', text: 'Incident ended — read-only audit record preserved' },
    });
    await get().fetchIncidents();
  },

  closeWorkspace() {
    const { token, participant } = get();
    if (token && participant) {
      saveSession({ token, participant, activeIncidentId: null });
    }
    set({
      activeIncident: null,
      members: [],
      markers: [],
      messages: [],
      events: [],
      lastSeq: 0,
      placeMarkerMode: false,
    });
  },

  async addMarker(req) {
    const { token, activeIncident } = get();
    if (!token || !activeIncident) throw new Error('Active incident required');
    const { marker } = await api.addMarker(activeIncident.id, token, req);
    set((s) => {
      if (s.markers.some((m) => m.id === marker.id)) return { placeMarkerMode: false, pendingMarkerCoords: null };
      return {
        markers: [...s.markers, marker],
        placeMarkerMode: false,
        pendingMarkerCoords: null,
        banner: { kind: 'success', text: `Marker "${marker.title}" added` },
      };
    });
    return marker;
  },

  async removeMarker(markerId) {
    const { token, activeIncident } = get();
    if (!token || !activeIncident) throw new Error('Active incident required');
    await api.removeMarker(activeIncident.id, markerId, token);
    set((s) => ({
      markers: s.markers.filter((m) => m.id !== markerId),
      selectedMarkerId: s.selectedMarkerId === markerId ? null : s.selectedMarkerId,
    }));
  },

  async sendMessage(body, recipientId = null) {
    const { token, activeIncident } = get();
    if (!token || !activeIncident) throw new Error('Active incident required');
    const clientMsgId = `cm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { message } = await api.sendMessage(activeIncident.id, token, { body, recipientId, clientMsgId });
    set((s) => {
      const exists = s.messages.some((m) => m.id === message.id);
      return {
        messages: exists ? s.messages : [...s.messages, message],
        lastSentMessage: { incidentId: activeIncident.id, body, recipientId: recipientId ?? null },
      };
    });
    return message;
  },

  async updatePresence(patch) {
    const { token, participant } = get();
    if (!token || !participant) return;
    const res = await api.updatePresence(token, patch);
    saveSession({ token, participant: res.participant, activeIncidentId: get().activeIncident?.id ?? null });
    set({ participant: res.participant });
  },

  async catchUpAfterReconnect() {
    const { activeIncident, token, lastSeq, appFlags, lastSentMessage } = get();
    void get().refreshAppFlags();
    if (!activeIncident) {
      await get().fetchIncidents().catch(() => undefined);
      return;
    }
    try {
      const [detail, delta] = await Promise.all([
        api.getIncident(activeIncident.id, token),
        api.getEventsAfter(activeIncident.id, lastSeq, token),
      ]);
      set((s) => {
        const seenEvt = new Set(s.events.map((e) => e.id));
        const mergedEvents = [...s.events];
        for (const e of [...detail.events, ...delta.events]) {
          if (!seenEvt.has(e.id)) {
            seenEvt.add(e.id);
            mergedEvents.push(e);
          }
        }
        mergedEvents.sort((a, b) => a.seq - b.seq);
        const maxSeq = mergedEvents.length > 0 ? mergedEvents[mergedEvents.length - 1].seq : s.lastSeq;
        return {
          activeIncident: detail.incident,
          members: detail.members,
          markers: detail.markers,
          messages: detail.messages,
          events: mergedEvents,
          lastSeq: maxSeq,
        };
      });

      // Faulty behaviour (BUG-07): replay last sent message on socket reconnect without dedup.
      if (appFlags.reconnectDupMsg && lastSentMessage && lastSentMessage.incidentId === activeIncident.id && token) {
        await api
          .sendMessage(activeIncident.id, token, {
            body: lastSentMessage.body,
            recipientId: lastSentMessage.recipientId,
            clientMsgId: `replay-${Date.now()}`,
          })
          .catch(() => undefined);
      }
    } catch {
      // ignore transient reconnect catchup failure
    }
  },

  setPlaceMarkerMode: (on) => set({ placeMarkerMode: on }),
  setPendingMarkerCoords: (coords) => set({ pendingMarkerCoords: coords }),
  selectMarker: (markerId) => set({ selectedMarkerId: markerId }),
  setBanner: (banner) => set({ banner }),
  setAppFlags: (appFlags) => set({ appFlags }),

  async refreshAppFlags() {
    try {
      const flags = await api.getAppFlags();
      set({ appFlags: flags });
    } catch {
      // ignore
    }
  },

  applyIncidentState(summary) {
    set((s) => ({
      activeIncident: s.activeIncident?.id === summary.id ? summary : s.activeIncident,
      incidents: s.incidents.map((i) => (i.id === summary.id ? { ...i, ...summary } : i)),
    }));
  },

  applyMembers(members) {
    set({ members });
  },

  applyMarkerEvent(evt) {
    set((s) => {
      if (evt.action === 'added' && evt.marker) {
        if (s.markers.some((m) => m.id === evt.marker!.id)) return s;
        return { markers: [...s.markers, evt.marker] };
      }
      if (evt.action === 'removed' && evt.markerId) {
        return { markers: s.markers.filter((m) => m.id !== evt.markerId) };
      }
      return s;
    });
  },

  applyMessage(msg) {
    set((s) => {
      if (!s.appFlags.reconnectDupMsg && s.messages.some((m) => m.id === msg.id)) {
        return s;
      }
      return { messages: [...s.messages, msg] };
    });
  },

  applyEvent(evt) {
    set((s) => {
      if (s.events.some((e) => e.id === evt.id)) return s;
      const events = [...s.events, evt].sort((a, b) => a.seq - b.seq);
      return { events, lastSeq: Math.max(s.lastSeq, evt.seq) };
    });
  },
}));
