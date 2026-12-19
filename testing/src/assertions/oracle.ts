import { io, type Socket } from 'socket.io-client';
import { API_URL } from '../browser/session.js';

export interface SimDroneState {
  id: string;
  status: string;
  latitude: number;
  longitude: number;
  height: number;
  heading: number;
  battery: number;
}

export interface SimSnapshot {
  running: boolean;
  speed: number;
  tick: number;
  drones: Record<string, SimDroneState>;
}

export async function fetchSimState(): Promise<SimSnapshot> {
  const res = await fetch(`${API_URL}/api/control/state`);
  if (!res.ok) throw new Error(`Sim state failed: ${res.status}`);
  return (await res.json()) as SimSnapshot;
}

export async function fetchDevices(): Promise<Array<{ id: string; type: string; name: string; dockId?: string; droneId?: string }>> {
  const res = await fetch(`${API_URL}/api/devices`);
  if (!res.ok) throw new Error(`Devices failed: ${res.status}`);
  const data = (await res.json()) as { devices: Array<{ id: string; type: string; name: string; dockId?: string; droneId?: string }> };
  return data.devices;
}

export async function controlSim(action: 'start' | 'stop' | 'reset', speed?: number): Promise<void> {
  const res = await fetch(`${API_URL}/api/control/sim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, speed }),
  });
  if (!res.ok) throw new Error(`Sim control ${action} failed: ${res.status}`);
}

export async function commandDrone(deviceId: string, type: 'takeoff' | 'land'): Promise<void> {
  const res = await fetch(`${API_URL}/api/control/command`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId, type }),
  });
  if (!res.ok) throw new Error(`Drone command failed: ${res.status}`);
}

export async function injectFault(body: { kind: string; deviceId?: string; seconds?: number; value?: number }): Promise<void> {
  const res = await fetch(`${API_URL}/api/control/fault`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Fault inject ${body.kind} failed: ${res.status}`);
}

export async function clearAllFaults(): Promise<void> {
  await fetch(`${API_URL}/api/control/fault`, { method: 'DELETE' }).catch(() => undefined);
}

export async function fetchIncidentsApi(): Promise<Array<{ id: string; title: string; status: string }>> {
  const res = await fetch(`${API_URL}/api/incidents`);
  if (!res.ok) throw new Error(`Incidents API failed: ${res.status}`);
  const data = (await res.json()) as { incidents: Array<{ id: string; title: string; status: string }> };
  return data.incidents;
}

export async function fetchIncidentDetailApi(incidentId: string): Promise<{
  incident: { id: string; status: string; title: string };
  members: Array<{ participantId: string; displayName: string; isActive: boolean; role: string }>;
  markers: Array<{ id: string; title: string; authorId: string; authorName: string; latitude: number; longitude: number }>;
  messages: Array<{ id: string; senderName: string; recipientId: string | null; body: string }>;
  events: Array<{ seq: number; eventType: string; actorId: string; actorName: string; payload: Record<string, unknown> }>;
}> {
  const res = await fetch(`${API_URL}/api/incidents/${encodeURIComponent(incidentId)}`);
  if (!res.ok) throw new Error(`Incident detail API failed: ${res.status}`);
  return (await res.json()) as ReturnType<typeof fetchIncidentDetailApi> extends Promise<infer T> ? T : never;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function createSocketObserver(topicToWatch: string): Promise<{
  socket: Socket;
  waitForPayload: (timeoutMs?: number) => Promise<unknown>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const socket = io(API_URL, { auth: { 'org-id': 'flytbase' }, transports: ['websocket'] });
    const queue: unknown[] = [];
    let waiter: ((v: unknown) => void) | null = null;

    socket.on('connect', () => {
      socket.emit('Subscribe', { topic: topicToWatch });
      resolve({
        socket,
        waitForPayload: (timeoutMs = 5000) => {
          if (queue.length > 0) return Promise.resolve(queue.shift());
          return new Promise((res, rej) => {
            const t = setTimeout(() => {
              waiter = null;
              rej(new Error(`Timed out waiting for socket topic ${topicToWatch}`));
            }, timeoutMs);
            waiter = (val) => {
              clearTimeout(t);
              res(val);
            };
          });
        },
        close: () => socket.close(),
      });
    });

    socket.on(topicToWatch, (payload: unknown) => {
      if (waiter) {
        const w = waiter;
        waiter = null;
        w(payload);
      } else {
        queue.push(payload);
      }
    });

    socket.on('connect_error', (err) => reject(err));
  });
}
