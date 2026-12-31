import {
  SESSION_COOKIE_NAME,
  getGoogleAuthServerConfig,
  unsealEncryptedPayload,
} from "../authSession.ts";
import type { SealedSessionData } from "../authSession.ts";
import { createEmptyWorkspace } from "../seedData.ts";
import type { WorkspaceState } from "../../types/career.ts";
import {
  getStoredWorkspace,
  resolveStorageBackend,
  saveStoredWorkspace,
} from "./workspaceStore.ts";

const MAX_WORKSPACE_BYTES = 5 * 1024 * 1024; // 5 MB safety cap
const GUEST_OWNER_KEY = "guest";

function parseCookieHeader(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return "";
}

function jsonNoStore(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export interface WorkspaceRouteDeps {
  env?: Record<string, string | undefined>;
  dbPath?: string;
  fetchImpl?: typeof fetch;
  nowSec?: number;
}

/**
 * Resolves the authoritative workspace ownerKey strictly from the server-side
 * encrypted Google OIDC session cookie, falling back to "guest" when signed out.
 */
export function resolveRequestOwnerKey(
  request: Request,
  env: Record<string, string | undefined> = process.env,
  nowSec: number = Math.floor(Date.now() / 1000)
): string {
  const authCfg = getGoogleAuthServerConfig(env);
  if (!authCfg.enabled) return GUEST_OWNER_KEY;

  const rawCookie = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (!rawCookie) return GUEST_OWNER_KEY;

  const session = unsealEncryptedPayload<SealedSessionData>(rawCookie, authCfg.sessionSecret);
  if (!session || !session.user?.ownerKey || session.expiresAt <= nowSec) {
    return GUEST_OWNER_KEY;
  }
  return session.user.ownerKey;
}

export async function handleWorkspaceGet(
  request: Request,
  deps: WorkspaceRouteDeps = {}
): Promise<Response> {
  const env = deps.env ?? process.env;
  const backendCheck = resolveStorageBackend(env);
  if (!backendCheck.backend) {
    return jsonNoStore({ ok: false, error: backendCheck.error }, 503);
  }

  const ownerKey = resolveRequestOwnerKey(request, env, deps.nowSec);

  try {
    const record = await getStoredWorkspace(ownerKey, {
      env,
      dbPath: deps.dbPath,
      fetchImpl: deps.fetchImpl,
    });
    return jsonNoStore({
      ok: true,
      backend: record.backend,
      exists: record.exists,
      ownerKey: record.ownerKey,
      updatedAt: record.updatedAt,
      workspace: record.state,
    });
  } catch (err) {
    return jsonNoStore(
      {
        ok: false,
        error: `Failed to read workspace (${err instanceof Error ? err.message : "unknown error"}).`,
      },
      500
    );
  }
}

export async function handleWorkspacePut(
  request: Request,
  deps: WorkspaceRouteDeps = {}
): Promise<Response> {
  const env = deps.env ?? process.env;
  const backendCheck = resolveStorageBackend(env);
  if (!backendCheck.backend) {
    return jsonNoStore({ ok: false, error: backendCheck.error }, 503);
  }

  const ownerKey = resolveRequestOwnerKey(request, env, deps.nowSec);

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return jsonNoStore({ ok: false, error: "Could not read request body." }, 400);
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_WORKSPACE_BYTES) {
    return jsonNoStore({ ok: false, error: "Workspace payload exceeds 5 MB limit." }, 413);
  }

  let body: { workspace?: unknown };
  try {
    body = JSON.parse(rawText) as { workspace?: unknown };
  } catch {
    return jsonNoStore({ ok: false, error: "Request body must be valid JSON." }, 400);
  }

  const ws = body?.workspace as Partial<WorkspaceState> | undefined;
  if (!ws || typeof ws !== "object" || !ws.profile || !Array.isArray(ws.jobs)) {
    return jsonNoStore(
      { ok: false, error: "Valid workspace object with profile and jobs array is required." },
      400
    );
  }

  try {
    const saved = await saveStoredWorkspace(ownerKey, ws, {
      env,
      dbPath: deps.dbPath,
      fetchImpl: deps.fetchImpl,
    });
    return jsonNoStore({
      ok: true,
      backend: saved.backend,
      ownerKey: saved.ownerKey,
      updatedAt: saved.updatedAt,
    });
  } catch (err) {
    return jsonNoStore(
      {
        ok: false,
        error: `Failed to save workspace (${err instanceof Error ? err.message : "unknown error"}).`,
      },
      500
    );
  }
}

export async function handleWorkspaceDelete(
  request: Request,
  deps: WorkspaceRouteDeps = {}
): Promise<Response> {
  const env = deps.env ?? process.env;
  const backendCheck = resolveStorageBackend(env);
  if (!backendCheck.backend) {
    return jsonNoStore({ ok: false, error: backendCheck.error }, 503);
  }

  const ownerKey = resolveRequestOwnerKey(request, env, deps.nowSec);

  try {
    const empty = createEmptyWorkspace();
    const saved = await saveStoredWorkspace(ownerKey, empty, {
      env,
      dbPath: deps.dbPath,
      fetchImpl: deps.fetchImpl,
    });
    return jsonNoStore({
      ok: true,
      backend: saved.backend,
      ownerKey: saved.ownerKey,
      updatedAt: saved.updatedAt,
      workspace: saved.state,
    });
  } catch (err) {
    return jsonNoStore(
      {
        ok: false,
        error: `Failed to clear workspace (${err instanceof Error ? err.message : "unknown error"}).`,
      },
      500
    );
  }
}
