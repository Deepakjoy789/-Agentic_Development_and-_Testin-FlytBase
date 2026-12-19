import { create } from 'zustand';
import type {
  AlertPayload,
  AttitudePayload,
  BatteryPayload,
  DeviceInfo,
  DockPayload,
  FlightStatusPayload,
  GlobalPositionPayload,
  HeartbeatPayload,
  TelemetryAttribute,
  VideoPayload,
} from '@cockpit/protocol';

export interface DeviceData {
  heartbeat?: HeartbeatPayload & Record<string, unknown>;
  global_position?: GlobalPositionPayload & Record<string, unknown>;
  attitude?: AttitudePayload & Record<string, unknown>;
  battery?: BatteryPayload & Record<string, unknown>;
  flight_status?: FlightStatusPayload & Record<string, unknown>;
  video?: VideoPayload & Record<string, unknown>;
  dock?: DockPayload & Record<string, unknown>;
  [extraAttribute: string]: unknown;
}

export interface RigAlert extends AlertPayload {
  id: string;
  deviceId: string;
}

export type TrackPoint = [lon: number, lat: number, asl: number];

const MAX_ALERTS = 20;
const MAX_TRACK = 2000;

let alertSeq = 0;

export interface TelemetryState {
  devices: DeviceInfo[];
  selectedDeviceId: string | null;
  data: Record<string, DeviceData>;
  /** Local wall-clock receipt timestamp per deviceId -> attribute (and 'any' for latest telemetry). */
  lastReceivedAt: Record<string, Record<string, number>>;
  /** Source timestamp from global_position/heartbeat payload for out-of-order detection. */
  lastSourceTimestamp: Record<string, number>;
  track: Record<string, TrackPoint[]>;
  alerts: RigAlert[];
  /** Bumped by panTo(); the map flies to the device when it sees a new seq. */
  panRequest: { deviceId: string; seq: number } | null;
  setDevices: (devices: DeviceInfo[]) => void;
  select: (deviceId: string) => void;
  panTo: (deviceId: string) => void;
  applyPayload: (deviceId: string, attribute: TelemetryAttribute | string, payload: unknown) => void;
  pushAlert: (deviceId: string, alert: AlertPayload) => void;
  dismissAlert: (id: string) => void;
  reset: () => void;
}

export const useTelemetryStore = create<TelemetryState>((set, get) => ({
  devices: [],
  selectedDeviceId: null,
  panRequest: null,
  data: {},
  lastReceivedAt: {},
  lastSourceTimestamp: {},
  track: {},
  alerts: [],

  setDevices(devices) {
    const { selectedDeviceId: current, data, track, lastReceivedAt, lastSourceTimestamp } = get();
    const ids = new Set(devices.map((d) => d.id));
    const stillThere = current !== null && ids.has(current);
    const firstDrone = devices.find((d) => d.type === 'drone')?.id ?? devices[0]?.id ?? null;
    const prune = <T,>(rec: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(rec).filter(([id]) => ids.has(id)));
    set({
      devices,
      selectedDeviceId: stillThere ? current : firstDrone,
      data: prune(data),
      track: prune(track),
      lastReceivedAt: prune(lastReceivedAt),
      lastSourceTimestamp: prune(lastSourceTimestamp),
    });
  },

  select(deviceId) {
    set({ selectedDeviceId: deviceId });
  },

  panTo(deviceId) {
    set({ panRequest: { deviceId, seq: (get().panRequest?.seq ?? 0) + 1 } });
  },

  applyPayload(deviceId, attribute, payload) {
    if (attribute === 'alerts') {
      get().pushAlert(deviceId, payload as AlertPayload);
      return;
    }
    const now = Date.now();
    set((s) => {
      // Guard against out-of-order position packets if timestamp is older than last applied.
      let sourceTs = s.lastSourceTimestamp[deviceId] ?? 0;
      if (attribute === 'global_position' && payload && typeof payload === 'object') {
        const ts = (payload as GlobalPositionPayload).timestamp;
        if (typeof ts === 'number') {
          if (ts < sourceTs) {
            return s;
          }
          sourceTs = ts;
        }
      }

      const next: DeviceData = { ...(s.data[deviceId] ?? {}), [attribute]: payload };
      const prevTimes = s.lastReceivedAt[deviceId] ?? {};
      const nextTimes = { ...prevTimes, [attribute]: now, _latest: now };

      const patch: Partial<TelemetryState> = {
        data: { ...s.data, [deviceId]: next },
        lastReceivedAt: { ...s.lastReceivedAt, [deviceId]: nextTimes },
        lastSourceTimestamp: { ...s.lastSourceTimestamp, [deviceId]: sourceTs },
      };

      if (attribute === 'global_position' && payload && typeof payload === 'object') {
        const p = (payload as GlobalPositionPayload).position;
        if (p && typeof p.longitude === 'number' && typeof p.latitude === 'number') {
          const prev = s.track[deviceId] ?? [];
          const appended = [...prev, [p.longitude, p.latitude, p.elevation ?? 0] as TrackPoint];
          patch.track = { ...s.track, [deviceId]: appended.length > MAX_TRACK ? appended.slice(-MAX_TRACK) : appended };
        }
      }
      return patch;
    });
  },

  pushAlert(deviceId, alert) {
    set((s) => {
      const entry: RigAlert = { ...alert, deviceId, id: `a-${++alertSeq}` };
      const alerts = [...s.alerts, entry];
      return { alerts: alerts.length > MAX_ALERTS ? alerts.slice(-MAX_ALERTS) : alerts };
    });
  },

  dismissAlert(id) {
    set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) }));
  },

  reset() {
    set({
      devices: [],
      selectedDeviceId: null,
      data: {},
      lastReceivedAt: {},
      lastSourceTimestamp: {},
      track: {},
      alerts: [],
      panRequest: null,
    });
  },
}));
