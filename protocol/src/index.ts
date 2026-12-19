export const ORG_ID = 'flytbase';

export type FlightStatus = 'standby' | 'taking_off' | 'in_flight' | 'landing';

export type DroneAttribute =
  | 'heartbeat'
  | 'global_position'
  | 'attitude'
  | 'battery'
  | 'flight_status'
  | 'alerts'
  | 'video';

export type DockAttribute = 'heartbeat' | 'dock';

export type TelemetryAttribute = DroneAttribute | DockAttribute;

export const DRONE_ATTRIBUTES: DroneAttribute[] = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
];

export const DOCK_ATTRIBUTES: DockAttribute[] = ['heartbeat', 'dock'];

export function topic(orgId: string, deviceId: string, attribute: TelemetryAttribute): string {
  return `${orgId}/${deviceId}/telemetry/${attribute}`;
}

export interface ParsedTopic {
  orgId: string;
  deviceId: string;
  attribute: TelemetryAttribute;
}

export function parseTopic(t: string): ParsedTopic | null {
  const parts = t.split('/');
  if (parts.length !== 4 || parts[2] !== 'telemetry') return null;
  return { orgId: parts[0], deviceId: parts[1], attribute: parts[3] as TelemetryAttribute };
}

export interface HeartbeatPayload {
  connected: boolean;
  system_time: number;
  device_heartbeat_timestamp: number;
}

export interface GlobalPositionPayload {
  position: {
    latitude: number;
    longitude: number;
    height: number;
    elevation: number;
    gps_satellites: number;
  };
  speed: { horizontal: number; vertical: number };
  home_position: { latitude: number; longitude: number; distance: number };
  timestamp: number;
}

export interface AttitudePayload {
  roll: number;
  pitch: number;
  yaw: number;
}

export interface BatteryPayload {
  percent: number;
  voltage: number;
  temperature: number;
  remaining_flight_time: number;
}

export interface FlightStatusPayload {
  flight_status: FlightStatus;
  mode: 'auto' | 'manual';
  in_air: boolean;
  armed: boolean;
}

export interface AlertPayload {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  timestamp: number;
}

export interface VideoPayload {
  enabled: boolean;
  url: string | null;
}

export type DockStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DockPayload {
  status: DockStatus;
  dock_location: { latitude: number; longitude: number; altitude: number };
  weather: {
    temperature: number;
    humidity: number;
    rainfall: number;
    wind: { speed: number; direction: number };
  };
}

export type CommandType = 'takeoff' | 'land';

export interface Command {
  deviceId: string;
  type: CommandType;
}

export interface CommandAck {
  ok: boolean;
  error?: string;
}

export interface SimControl {
  action: 'start' | 'stop' | 'reset';
  speed?: number;
}

export interface VideoControl {
  action: 'start' | 'stop';
  deviceId?: string;
}

export interface DeviceInfo {
  id: string;
  type: 'drone' | 'dock';
  name: string;
  dockId?: string;
  droneId?: string;
}

export interface DroneSnapshot {
  id: string;
  status: FlightStatus;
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
  drones: Record<string, DroneSnapshot>;
}

export const DEVICES_TOPIC = 'devices';

export interface AddDroneRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

export interface PublishMessage {
  topic: string;
  payload: unknown;
}

export const CLIENT_EVENTS = {
  SUBSCRIBE: 'Subscribe',
  UNSUBSCRIBE: 'Unsubscribe',
  COMMAND: 'command',
} as const;

export const SIM_EVENTS = {
  PUBLISH: 'publish',
} as const;

export type FaultKind =
  | 'socket-kick'
  | 'socket-refuse'
  | 'socket-delay'
  | 'socket-drop'
  | 'sim-offline'
  | 'video-freeze'
  | 'video-stutter'
  | 'video-degrade'
  | 'video-flicker';

export const FAULT_KINDS: FaultKind[] = [
  'socket-kick',
  'socket-refuse',
  'socket-delay',
  'socket-drop',
  'sim-offline',
  'video-freeze',
  'video-stutter',
  'video-degrade',
  'video-flicker',
];

export interface FaultRequest {
  kind: FaultKind;
  /** Video faults only: one drone, or every drone when omitted. */
  deviceId?: string;
  /** How long the fault stays active. Omitted = until cleared (kick is instantaneous). */
  seconds?: number;
  /** socket-delay: milliseconds; socket-drop: percent 0..100; video-flicker: restart period in seconds. */
  value?: number;
}

export interface ActiveFault {
  kind: FaultKind;
  deviceId?: string;
  /** Epoch ms when it clears itself, or null when it stays until cleared. */
  until: number | null;
  value?: number;
}

// ---------------------------------------------------------------------------
// Live Incident Response domain contracts
// ---------------------------------------------------------------------------

export type FreshnessState = 'fresh' | 'delayed' | 'stale' | 'disconnected';

export type VideoFreshnessState = 'live' | 'connecting' | 'reconnecting' | 'frozen' | 'disconnected' | 'off';

export interface FreshnessThresholds {
  freshMs: number;
  delayedMs: number;
  staleMs: number;
  videoFreezeMs: number;
}

export const DEFAULT_FRESHNESS_THRESHOLDS: FreshnessThresholds = {
  freshMs: 3000,
  delayedMs: 8000,
  staleMs: 15000,
  videoFreezeMs: 2500,
};

export type ParticipantRole = 'commander' | 'responder' | 'observer';

export type PresenceStatus = 'online' | 'away' | 'offline';

export interface ParticipantProfile {
  id: string;
  displayName: string;
  role: ParticipantRole;
  latitude: number;
  longitude: number;
  presence: PresenceStatus;
  lastSeenAt: number;
  createdAt: number;
}

export interface SessionCreateRequest {
  displayName: string;
  role?: ParticipantRole;
  latitude?: number;
  longitude?: number;
}

export interface SessionResponse {
  token: string;
  participant: ParticipantProfile;
}

export type IncidentStatus = 'active' | 'ended';

export interface IncidentSummary {
  id: string;
  title: string;
  description: string;
  status: IncidentStatus;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  endedAt: number | null;
  endedBy: string | null;
  endedByName: string | null;
  activeMemberCount: number;
  totalMemberCount: number;
  isMember?: boolean;
}

export interface CreateIncidentRequest {
  title: string;
  description?: string;
}

export interface IncidentMember {
  incidentId: string;
  participantId: string;
  displayName: string;
  role: ParticipantRole;
  latitude: number;
  longitude: number;
  presence: PresenceStatus;
  joinedAt: number;
  leftAt: number | null;
  isActive: boolean;
}

export type MarkerCategory = 'hazard' | 'fire' | 'medical' | 'staging' | 'evacuation' | 'waypoint' | 'note';

export interface IncidentMarker {
  id: string;
  incidentId: string;
  authorId: string;
  authorName: string;
  title: string;
  category: MarkerCategory;
  description: string;
  latitude: number;
  longitude: number;
  altitude: number;
  createdAt: number;
}

export interface CreateMarkerRequest {
  title: string;
  category: MarkerCategory;
  description?: string;
  latitude: number;
  longitude: number;
  altitude?: number;
}

export interface IncidentMessage {
  id: string;
  incidentId: string;
  senderId: string;
  senderName: string;
  recipientId: string | null;
  recipientName: string | null;
  clientMsgId: string;
  body: string;
  createdAt: number;
}

export interface SendMessageRequest {
  body: string;
  recipientId?: string | null;
  clientMsgId?: string;
}

export type IncidentEventType =
  | 'INCIDENT_CREATED'
  | 'PARTICIPANT_JOINED'
  | 'PARTICIPANT_LEFT'
  | 'INCIDENT_ENDED'
  | 'MARKER_ADDED'
  | 'MARKER_REMOVED'
  | 'MESSAGE_SENT'
  | 'DIRECT_MESSAGE_SENT'
  | 'DRONE_COMMAND'
  | 'DRONE_ALERT';

export interface IncidentEvent {
  seq: number;
  id: string;
  incidentId: string;
  eventType: IncidentEventType;
  actorId: string;
  actorName: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

export interface IncidentDetail {
  incident: IncidentSummary;
  members: IncidentMember[];
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  events: IncidentEvent[];
  lastSeq: number;
}

export type IncidentChannel = 'state' | 'members' | 'markers' | 'chat' | 'events';

export function incidentTopic(incidentId: string, channel: IncidentChannel): string {
  return `incident/${incidentId}/${channel}`;
}

export function incidentDmTopic(incidentId: string, participantId: string): string {
  return `incident/${incidentId}/dm/${participantId}`;
}
