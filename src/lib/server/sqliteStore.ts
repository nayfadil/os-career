import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizeWorkspaceState } from "../storage.ts";
import type { WorkspaceState } from "../../types/career.ts";

export const DEFAULT_SQLITE_FILENAME = "data/os-career.sqlite";
export const GUEST_OWNER_KEY = "guest";

export function normalizeOwnerKey(ownerKey: string | null | undefined): string {
  const trimmed = (ownerKey ?? "").trim();
  return trimmed || GUEST_OWNER_KEY;
}

export function resolveSqliteDbPath(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd()
): string {
  const configured = (env.OS_CAREER_DB_PATH ?? "").trim();
  const target = configured || DEFAULT_SQLITE_FILENAME;
  return path.isAbsolute(target) ? target : path.resolve(cwd, target);
}

const dbPool = new Map<string, DatabaseSync>();

function getDatabase(dbPath: string): DatabaseSync {
  const existing = dbPool.get(dbPath);
  if (existing) return existing;

  const dir = path.dirname(dbPath);
  if (dbPath !== ":memory:" && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS workspaces (
      owner_key TEXT PRIMARY KEY,
      schema_version INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  dbPool.set(dbPath, db);
  return db;
}

export function closeSqliteDbForTests(dbPath?: string): void {
  if (dbPath) {
    const db = dbPool.get(dbPath);
    if (db) {
      db.close();
      dbPool.delete(dbPath);
    }
    return;
  }
  for (const [k, db] of dbPool.entries()) {
    db.close();
    dbPool.delete(k);
  }
}

export interface SqliteWorkspaceRecord {
  exists: boolean;
  ownerKey: string;
  state: WorkspaceState | null;
  updatedAt: string | null;
}

/**
 * Loads the persisted workspace for `ownerKey` from the local SQLite database.
 */
export function getSqliteWorkspace(
  ownerKey: string | null | undefined,
  dbPath: string = resolveSqliteDbPath()
): SqliteWorkspaceRecord {
  const key = normalizeOwnerKey(ownerKey);
  const db = getDatabase(dbPath);
  const stmt = db.prepare(
    "SELECT payload_json, updated_at FROM workspaces WHERE owner_key = ?"
  );
  const row = stmt.get(key) as
    | { payload_json?: string; updated_at?: string }
    | undefined;

  if (!row || typeof row.payload_json !== "string") {
    return {
      exists: false,
      ownerKey: key,
      state: null,
      updatedAt: null,
    };
  }

  const parsed = JSON.parse(row.payload_json) as Partial<WorkspaceState>;
  return {
    exists: true,
    ownerKey: key,
    state: normalizeWorkspaceState(parsed),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

/**
 * Atomically upserts the normalized workspace state for `ownerKey` into SQLite.
 */
export function saveSqliteWorkspace(
  ownerKey: string | null | undefined,
  rawState: Partial<WorkspaceState>,
  dbPath: string = resolveSqliteDbPath(),
  nowIso: string = new Date().toISOString(),
  expected?: string | null
): { ownerKey: string; state: WorkspaceState; updatedAt: string } {
  const key = normalizeOwnerKey(ownerKey);
  const normalized = normalizeWorkspaceState(rawState);
  const db = getDatabase(dbPath);
  if (expected !== undefined) {
    if (expected && nowIso <= expected) nowIso = new Date(Date.parse(expected) + 1).toISOString();
    const payload = JSON.stringify(normalized);
    const result = expected === null
      ? db.prepare("INSERT INTO workspaces (owner_key,schema_version,payload_json,updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(owner_key) DO NOTHING").run(key, payload, nowIso)
      : db.prepare("UPDATE workspaces SET payload_json=?, updated_at=? WHERE owner_key=? AND updated_at=?")
          .run(payload, nowIso, key, expected);
    if (!result.changes) throw new Error("Workspace conflict");
    return { ownerKey: key, state: normalized, updatedAt: nowIso };
  }
  const stmt = db.prepare(`
    INSERT INTO workspaces (owner_key, schema_version, payload_json, updated_at)
    VALUES (?, 1, ?, ?)
    ON CONFLICT(owner_key) DO UPDATE SET
      schema_version = excluded.schema_version,
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at
  `);
  stmt.run(key, JSON.stringify(normalized), nowIso);

  return {
    ownerKey: key,
    state: normalized,
    updatedAt: nowIso,
  };
}

/**
 * Deletes the persisted workspace row for `ownerKey` from SQLite.
 */
export function deleteSqliteWorkspace(
  ownerKey: string | null | undefined,
  dbPath: string = resolveSqliteDbPath()
): void {
  const key = normalizeOwnerKey(ownerKey);
  const db = getDatabase(dbPath);
  db.prepare("DELETE FROM workspaces WHERE owner_key = ?").run(key);
}
