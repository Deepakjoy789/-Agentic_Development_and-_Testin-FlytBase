import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';

let sqlPromise: Promise<SqlJsStatic> | null = null;

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs();
  }
  return sqlPromise;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('commander', 'responder', 'observer')),
  token TEXT NOT NULL UNIQUE,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  presence TEXT NOT NULL DEFAULT 'online' CHECK (presence IN ('online', 'away', 'offline')),
  last_seen_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  created_by TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  ended_at INTEGER,
  ended_by TEXT,
  ended_by_name TEXT
);

CREATE TABLE IF NOT EXISTS incident_members (
  row_id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  presence TEXT NOT NULL DEFAULT 'online',
  joined_at INTEGER NOT NULL,
  left_at INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_incident_members_inc ON incident_members(incident_id, participant_id);

CREATE TABLE IF NOT EXISTS markers (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  altitude REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_markers_inc ON markers(incident_id, created_at);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  recipient_id TEXT,
  recipient_name TEXT,
  client_msg_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_inc ON messages(incident_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_dedup ON messages(incident_id, sender_id, client_msg_id);

CREATE TABLE IF NOT EXISTS incident_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  incident_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_inc_seq ON incident_events(incident_id, seq);
`;

export type SqlParam = string | number | null | Uint8Array;

export class AppDatabase {
  private readonly dbPath: string | null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly db: Database, dbPath: string | null) {
    this.dbPath = dbPath;
    this.db.run(SCHEMA_SQL);
    this.flush();
  }

  static async open(dbPath?: string): Promise<AppDatabase> {
    const SQL = await getSqlJs();
    const resolved = dbPath && dbPath !== ':memory:' ? resolve(dbPath) : null;
    if (resolved && existsSync(resolved)) {
      const fileBuf = readFileSync(resolved);
      return new AppDatabase(new SQL.Database(fileBuf), resolved);
    }
    return new AppDatabase(new SQL.Database(), resolved);
  }

  run(sql: string, params: SqlParam[] = []): void {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      stmt.step();
    } finally {
      stmt.free();
    }
    this.scheduleFlush();
  }

  get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      if (!stmt.step()) return undefined;
      return stmt.getAsObject() as T;
    } finally {
      stmt.free();
    }
  }

  all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    const rows: T[] = [];
    try {
      stmt.bind(params);
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  flush(): void {
    if (!this.dbPath) return;
    mkdirSync(dirname(this.dbPath), { recursive: true });
    const data = this.db.export();
    const tmp = `${this.dbPath}.tmp`;
    writeFileSync(tmp, Buffer.from(data));
    renameSync(tmp, this.dbPath);
  }

  private scheduleFlush(): void {
    if (!this.dbPath) return;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flush();
    }, 50);
  }

  close(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.flush();
    this.db.close();
  }
}
