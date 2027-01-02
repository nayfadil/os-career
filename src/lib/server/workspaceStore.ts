import type { WorkspaceState } from "../../types/career.ts";
import {
  deleteSupabaseWorkspace,
  getSupabaseServerConfig,
  getSupabaseWorkspace,
  saveSupabaseWorkspace,
} from "./supabaseStore.ts";

export type StorageBackend = "supabase" | "sqlite";

export interface StorageBackendResolution {
  backend: StorageBackend | null;
  error: string | null;
}

/**
 * Selects the active server storage backend:
 * 1. If STORAGE_BACKEND=supabase -> requires SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 * 2. If SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set -> uses Supabase (works on Vercel & local)
 * 3. On Vercel without Supabase -> returns explicit configuration error (never writes to ephemeral disk)
 * 4. Local Node without Supabase -> falls back to local SQLite (data/os-career.sqlite)
 */
export function resolveStorageBackend(
  env: Record<string, string | undefined> = process.env
): StorageBackendResolution {
  const forced = (env.STORAGE_BACKEND ?? "").trim().toLowerCase();
  const supaCfg = getSupabaseServerConfig(env);
  const isVercel = env.VERCEL === "1" || Boolean(env.VERCEL_ENV);

  if (supaCfg.configError) {
    return { backend: null, error: supaCfg.configError };
  }

  if (forced === "supabase") {
    if (!supaCfg.configured) {
      return {
        backend: null,
        error:
          "STORAGE_BACKEND is set to supabase, but SUPABASE_URL or SUPABASE_SECRET_KEY is missing.",
      };
    }
    return { backend: "supabase", error: null };
  }

  if (forced === "sqlite") {
    if (isVercel) {
      return {
        backend: null,
        error:
          "SQLite cannot persist on Vercel serverless functions. Configure SUPABASE_URL and SUPABASE_SECRET_KEY.",
      };
    }
    return { backend: "sqlite", error: null };
  }

  if (supaCfg.configured) {
    return { backend: "supabase", error: null };
  }

  if (isVercel) {
    return {
      backend: null,
      error:
        "Vercel deployment requires Supabase persistence. Set SUPABASE_URL and SUPABASE_SECRET_KEY (sb_secret_...) in Vercel Environment Variables and run the SQL migrations in supabase/migrations/.",
    };
  }

  return { backend: "sqlite", error: null };
}

export interface StoredWorkspaceOptions {
  env?: Record<string, string | undefined>;
  dbPath?: string;
  fetchImpl?: typeof fetch;
  nowIso?: string;
  expected?: string | null;
}

export async function getStoredWorkspace(
  ownerKey: string | null | undefined,
  opts: StoredWorkspaceOptions = {}
): Promise<{
  backend: StorageBackend;
  exists: boolean;
  ownerKey: string;
  state: WorkspaceState | null;
  updatedAt: string | null;
}> {
  const env = opts.env ?? process.env;
  const resolved = resolveStorageBackend(env);
  if (!resolved.backend) {
    throw new Error(resolved.error || "No persistent storage backend configured.");
  }

  if (resolved.backend === "supabase") {
    const cfg = getSupabaseServerConfig(env);
    const rec = await getSupabaseWorkspace(ownerKey, cfg, opts.fetchImpl);
    return { backend: "supabase", ...rec };
  }

  const sqlite = await import("./sqliteStore.ts");
  const dbPath = opts.dbPath ?? sqlite.resolveSqliteDbPath(env);
  const rec = sqlite.getSqliteWorkspace(ownerKey, dbPath);
  return { backend: "sqlite", ...rec };
}

export async function saveStoredWorkspace(
  ownerKey: string | null | undefined,
  rawState: Partial<WorkspaceState>,
  opts: StoredWorkspaceOptions = {}
): Promise<{
  backend: StorageBackend;
  ownerKey: string;
  state: WorkspaceState;
  updatedAt: string;
}> {
  const env = opts.env ?? process.env;
  const resolved = resolveStorageBackend(env);
  if (!resolved.backend) {
    throw new Error(resolved.error || "No persistent storage backend configured.");
  }

  if (resolved.backend === "supabase") {
    const cfg = getSupabaseServerConfig(env);
    const saved = await saveSupabaseWorkspace(ownerKey, rawState, cfg, opts.fetchImpl, opts.nowIso, opts.expected);
    return { backend: "supabase", ...saved };
  }

  const sqlite = await import("./sqliteStore.ts");
  const dbPath = opts.dbPath ?? sqlite.resolveSqliteDbPath(env);
  const saved = sqlite.saveSqliteWorkspace(ownerKey, rawState, dbPath, opts.nowIso, opts.expected);
  return { backend: "sqlite", ...saved };
}

export async function deleteStoredWorkspace(
  ownerKey: string | null | undefined,
  opts: StoredWorkspaceOptions = {}
): Promise<{ backend: StorageBackend }> {
  const env = opts.env ?? process.env;
  const resolved = resolveStorageBackend(env);
  if (!resolved.backend) {
    throw new Error(resolved.error || "No persistent storage backend configured.");
  }

  if (resolved.backend === "supabase") {
    const cfg = getSupabaseServerConfig(env);
    await deleteSupabaseWorkspace(ownerKey, cfg, opts.fetchImpl);
    return { backend: "supabase" };
  }

  const sqlite = await import("./sqliteStore.ts");
  const dbPath = opts.dbPath ?? sqlite.resolveSqliteDbPath(env);
  sqlite.deleteSqliteWorkspace(ownerKey, dbPath);
  return { backend: "sqlite" };
}
