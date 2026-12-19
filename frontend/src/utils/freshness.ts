import { DEFAULT_FRESHNESS_THRESHOLDS, type FreshnessState, type FreshnessThresholds } from '@cockpit/protocol';
import type { SocketStatus } from '../socket/socket-client';

export function computeFreshness(
  lastUpdatedAt: number | undefined,
  now: number,
  socketStatus: SocketStatus,
  connectedFlag: boolean | undefined,
  thresholds: FreshnessThresholds = DEFAULT_FRESHNESS_THRESHOLDS,
  forceFresh = false,
): { state: FreshnessState; ageMs: number | null } {
  if (forceFresh) {
    return { state: 'fresh', ageMs: lastUpdatedAt ? Math.max(0, now - lastUpdatedAt) : 0 };
  }
  if (socketStatus === 'disconnected' || socketStatus === 'reconnecting' || connectedFlag === false) {
    const age = lastUpdatedAt ? Math.max(0, now - lastUpdatedAt) : null;
    return { state: 'disconnected', ageMs: age };
  }
  if (!lastUpdatedAt) {
    return { state: 'disconnected', ageMs: null };
  }
  const ageMs = Math.max(0, now - lastUpdatedAt);
  if (ageMs <= thresholds.freshMs) return { state: 'fresh', ageMs };
  if (ageMs <= thresholds.delayedMs) return { state: 'delayed', ageMs };
  if (ageMs <= thresholds.staleMs) return { state: 'stale', ageMs };
  return { state: 'disconnected', ageMs };
}

const CORE_KNOWN_KEYS: Record<string, Set<string>> = {
  battery: new Set(['percent', 'voltage', 'temperature', 'remaining_flight_time']),
  global_position: new Set(['position', 'speed', 'home_position', 'timestamp']),
  attitude: new Set(['roll', 'pitch', 'yaw']),
  flight_status: new Set(['flight_status', 'mode', 'in_air', 'armed']),
  heartbeat: new Set(['connected', 'system_time', 'device_heartbeat_timestamp']),
  video: new Set(['enabled', 'url']),
  dock: new Set(['status', 'dock_location', 'weather']),
};

export interface ExtraTelemetryField {
  key: string;
  value: string;
}

function formatExtraValue(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'number') return Number.isInteger(val) ? String(val) : val.toFixed(2);
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

/**
 * Extracts any additional / non-hardcoded telemetry fields across all payloads
 * for a device so the UI copes gracefully with simulator schema extensions.
 */
export function extractExtraTelemetryFields(deviceData: Record<string, unknown> | undefined): ExtraTelemetryField[] {
  if (!deviceData) return [];
  const extras: ExtraTelemetryField[] = [];
  for (const [attr, payload] of Object.entries(deviceData)) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      if (!CORE_KNOWN_KEYS[attr] && payload !== undefined) {
        extras.push({ key: attr, value: formatExtraValue(payload) });
      }
      continue;
    }
    const known = CORE_KNOWN_KEYS[attr];
    for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
      if (known?.has(k)) continue;
      extras.push({ key: known ? `${attr}.${k}` : `${attr}.${k}`, value: formatExtraValue(v) });
    }
  }
  return extras;
}
