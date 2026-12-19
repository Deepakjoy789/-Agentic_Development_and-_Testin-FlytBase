import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type BugId =
  | 'BUG-01'
  | 'BUG-02'
  | 'BUG-03'
  | 'BUG-04'
  | 'BUG-05'
  | 'BUG-06'
  | 'BUG-07'
  | 'BUG-08';

export interface BugDefinition {
  id: BugId;
  level: 1 | 2 | 3;
  category: string;
  title: string;
  description: string;
  expectedBehaviour: string;
  faultyBehaviour: string;
}

export const BUG_CATALOG: BugDefinition[] = [
  {
    id: 'BUG-01',
    level: 1,
    category: 'Functional UI / Concurrency',
    title: 'Duplicate participation on rapid Join',
    description: 'Join button remains enabled while joining and backend skips duplicate membership check.',
    expectedBehaviour: 'Clicking Join disables the button until joined; rapid double-click joins exactly once.',
    faultyBehaviour: 'Rapid double-click creates duplicate participant records in the incident roster.',
  },
  {
    id: 'BUG-02',
    level: 1,
    category: 'Functional UI / State',
    title: 'Incorrect incident status after ending',
    description: 'Ending an incident returns success toast in UI while leaving status active in persistence.',
    expectedBehaviour: 'Ended incident immediately transitions to ended status and persists across reload.',
    faultyBehaviour: 'Action confirms success, but incident remains active when refreshed or queried.',
  },
  {
    id: 'BUG-03',
    level: 2,
    category: 'Map & Geospatial',
    title: 'Drone marker displays another drone coordinates',
    description: 'Telemetry fan-out swaps global_position coordinates between drone-1 and drone-2.',
    expectedBehaviour: 'Each drone map entity reflects its own simulator coordinates.',
    faultyBehaviour: 'drone-1 marker and telemetry coordinates show drone-2 location (and vice versa).',
  },
  {
    id: 'BUG-04',
    level: 2,
    category: 'Telemetry Freshness',
    title: 'Stale telemetry displayed as Fresh',
    description: 'UI suppresses telemetry age calculation and always presents status as Fresh.',
    expectedBehaviour: 'Dropped or delayed telemetry transitions through Delayed -> Stale -> Disconnected.',
    faultyBehaviour: 'Frozen or dropped telemetry remains badged as Fresh.',
  },
  {
    id: 'BUG-05',
    level: 2,
    category: 'Video & Media',
    title: 'Drone switch updates video label but not stream',
    description: 'Selecting a different drone updates FPV header name while keeping previous drone WHEP stream.',
    expectedBehaviour: 'Switching drones connects to the selected drone WHEP URL and renders its video feed.',
    faultyBehaviour: 'Header shows newly selected drone name while video element stays bound to previous drone stream.',
  },
  {
    id: 'BUG-06',
    level: 3,
    category: 'Real-time & Multi-user',
    title: 'Shared map marker not synchronized to other participants',
    description: 'Marker creation persists for author but suppresses real-time socket broadcast to other participants.',
    expectedBehaviour: 'Placed marker appears in real time for all active incident participants.',
    faultyBehaviour: 'Marker appears for creator only and does not synchronize to other open sessions.',
  },
  {
    id: 'BUG-07',
    level: 3,
    category: 'Network & Recovery',
    title: 'Socket reconnection causes duplicate messages',
    description: 'Disables clientMsgId deduplication and replays recent chat message on reconnect.',
    expectedBehaviour: 'Reconnecting after a socket interruption recovers cleanly without duplicating messages.',
    faultyBehaviour: 'Reconnect produces duplicate chat messages in the conversation and timeline.',
  },
  {
    id: 'BUG-08',
    level: 3,
    category: 'Audit & History',
    title: 'Incident history drops leave event or misattributes actor',
    description: 'Audit log omits PARTICIPANT_LEFT events and attributes MARKER_ADDED to incident creator.',
    expectedBehaviour: 'All lifecycle and collaboration events are recorded in order with accurate actor attribution.',
    faultyBehaviour: 'Leave events are missing from closed audit history and marker attribution is wrong.',
  },
];

export class BugRegistry {
  private active = new Set<BugId>();

  constructor(configFilePath?: string) {
    const path = configFilePath ?? resolve(process.cwd(), '..', 'bug-injection', 'configuration', 'active-bugs.json');
    if (existsSync(path)) {
      try {
        const parsed = JSON.parse(readFileSync(path, 'utf8')) as { activeBugs?: string[] };
        for (const id of parsed.activeBugs ?? []) {
          if (this.isValid(id)) this.active.add(id);
        }
      } catch {
        // Ignore malformed config at startup; defaults to clean state.
      }
    }
    const envList = (process.env.ACTIVE_BUGS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const id of envList) {
      if (this.isValid(id)) this.active.add(id);
    }
  }

  isValid(id: string): id is BugId {
    return BUG_CATALOG.some((b) => b.id === id);
  }

  isActive(id: BugId): boolean {
    return this.active.has(id);
  }

  enable(id: BugId): void {
    this.active.add(id);
  }

  disable(id: BugId): void {
    this.active.delete(id);
  }

  clearAll(): void {
    this.active.clear();
  }

  listActive(): BugId[] {
    return [...this.active];
  }

  status() {
    return BUG_CATALOG.map((b) => ({ ...b, active: this.active.has(b.id) }));
  }
}
