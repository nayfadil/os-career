import { getStaticAuthConfig, STATIC_SESSION_COOKIE_NAME, verifyStaticSessionToken } from "../staticAuth.ts";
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
      return part.slice(idx + 1).trim();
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

// A Google cookie (even expired) must never fall back to Admin.
export async function resolveIdentity(request: Request, env: Record<string, string | undefined>,
  nowSec = Math.floor(Date.now() / 1000)) {
  const cookies = request.headers.get("cookie");
  const admin = getStaticAuthConfig(env);
  if (admin.enabled && (admin.usingDefaultSalt || !await verifyStaticSessionToken(
    parseCookieHeader(cookies, STATIC_SESSION_COOKIE_NAME), admin, new Date(nowSec * 1000)
  ))) return null;

  const google = parseCookieHeader(cookies, SESSION_COOKIE_NAME);
  const allowed = env.WORKSPACE_GOOGLE_OWNER_KEY?.trim();
  const canonical = env.WORKSPACE_CANONICAL;
  if (canonical && (!allowed?.match(/^[a-f0-9]{32}$/) || !["google", "guest"].includes(canonical))) return null;
  const ownerKey = canonical === "google" ? allowed! : GUEST_OWNER_KEY;
  if (!google) return admin.enabled ? { ownerKey, identity: "admin" } : null;

  const cfg = getGoogleAuthServerConfig(env);
  if (!cfg.enabled) return null;
  const session = unsealEncryptedPayload<SealedSessionData>(google, cfg.sessionSecret);
  if (!session?.user?.ownerKey || !(session.expiresAt > nowSec) || session.user.ownerKey !== allowed) return null;
  return { ownerKey: canonical ? ownerKey : allowed, identity: allowed, email: session.user.email };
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

  const access = await resolveIdentity(request, env, deps.nowSec);
  if (!access) return jsonNoStore({ ok: false, error: "Workspace access denied." }, 401);
  const { ownerKey, identity } = access;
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
      identity,
      shared: Boolean(env.WORKSPACE_CANONICAL),
      updatedAt: record.updatedAt,
      workspace: record.state,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "Workspace conflict") {
      return jsonNoStore({ ok: false, error: err.message }, 409);
    }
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

  const access = await resolveIdentity(request, env, deps.nowSec);
  if (!access) return jsonNoStore({ ok: false, error: "Workspace access denied." }, 401);
  const { ownerKey, identity } = access;
  if (request.method !== "GET" && request.headers.get("X-Workspace") !== identity + "/" + ownerKey) {
    return jsonNoStore({ ok: false, error: "Workspace changed." }, 409);
  }
  const expected = request.headers.get("If-Match");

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
    if (!expected) return jsonNoStore({ ok: false, error: "Missing version." }, 428);
    const saved = await saveStoredWorkspace(ownerKey, ws, {
      expected: expected === "new" ? null : expected,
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
    if (err instanceof Error && err.message === "Workspace conflict") {
      return jsonNoStore({ ok: false, error: err.message }, 409);
    }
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

  const access = await resolveIdentity(request, env, deps.nowSec);
  if (!access) return jsonNoStore({ ok: false, error: "Workspace access denied." }, 401);
  const { ownerKey, identity } = access;
  if (request.method !== "GET" && request.headers.get("X-Workspace") !== identity + "/" + ownerKey) {
    return jsonNoStore({ ok: false, error: "Workspace changed." }, 409);
  }
  const expected = request.headers.get("If-Match");

  try {
    const empty = createEmptyWorkspace();
    if (!expected) return jsonNoStore({ ok: false, error: "Missing version." }, 428);
    const saved = await saveStoredWorkspace(ownerKey, empty, {
      expected: expected === "new" ? null : expected,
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
    if (err instanceof Error && err.message === "Workspace conflict") {
      return jsonNoStore({ ok: false, error: err.message }, 409);
    }
    return jsonNoStore(
      {
        ok: false,
        error: `Failed to clear workspace (${err instanceof Error ? err.message : "unknown error"}).`,
      },
      500
    );
  }
}
