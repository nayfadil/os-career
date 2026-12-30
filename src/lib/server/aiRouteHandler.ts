import { detectResidualSensitiveContent } from "../aiSanitizer.ts";
import {
  SESSION_COOKIE_NAME,
  getGoogleAuthServerConfig,
  unsealEncryptedPayload,
} from "../authSession.ts";
import type { SealedSessionData } from "../authSession.ts";
import { classifyApplicationExcerpt, getAiServerConfig } from "./aiClient.ts";

const MAX_REQUEST_BYTES = 4096;
const FORBIDDEN_CALLER_FIELDS = new Set([
  "baseUrl",
  "model",
  "systemPrompt",
  "headers",
  "accessToken",
  "apiKey",
  "url",
]);

function parseCookieHeader(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return "";
}

function jsonNoStore(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export interface AiRouteHandlerDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowSec?: number;
}

/**
 * Handles POST /api/ai/application-event with full server-side security gates:
 * 1. Authenticated HttpOnly session validation (rejects guest & expired sessions)
 * 2. Same-origin + CSRF custom header validation
 * 3. Pilot owner authorization check
 * 4. Feature flags & explicit user consent gate
 * 5. Bounded input size, forbidden override rejection, and residual PII/token blocking
 * 6. Server-only router invocation with no-store response
 */
export async function handleAiApplicationEventRequest(
  request: Request,
  deps: AiRouteHandlerDeps = {}
): Promise<Response> {
  const env = deps.env ?? process.env;
  const authCfg = getGoogleAuthServerConfig(env);
  const aiCfg = getAiServerConfig(env);
  const nowSec = deps.nowSec ?? Math.floor(Date.now() / 1000);

  // 1. Same-origin & CSRF header check before session/upstream work
  const expectedOrigin = new URL(authCfg.baseUrl).origin;
  const originHeader = request.headers.get("origin");
  if (!originHeader || originHeader !== expectedOrigin) {
    return jsonNoStore(
      { ok: false, errorCode: "INVALID_ORIGIN", message: "Request origin is not permitted." },
      403
    );
  }
  if (request.headers.get("x-os-career-request") !== "1") {
    return jsonNoStore(
      { ok: false, errorCode: "CSRF_REQUIRED", message: "Missing required CSRF protection header." },
      403
    );
  }

  // 2. Authenticated server session validation
  if (!authCfg.enabled) {
    return jsonNoStore(
      {
        ok: false,
        errorCode: "AUTH_REQUIRED",
        message: "Authenticated Google session is required before calling AI analysis.",
      },
      401
    );
  }

  const rawCookie = parseCookieHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  const session = rawCookie
    ? unsealEncryptedPayload<SealedSessionData>(rawCookie, authCfg.sessionSecret)
    : null;

  if (!session || !session.user?.ownerKey || session.expiresAt <= nowSec) {
    return jsonNoStore(
      {
        ok: false,
        errorCode: "SESSION_EXPIRED",
        message: "Sign in with Google or refresh your expired session before using AI analysis.",
      },
      401
    );
  }

  // 3. Authorized pilot owner check (if configured, restrict strictly to that owner)
  if (
    aiCfg.pilotOwnerEmail &&
    session.user.email.trim().toLowerCase() !== aiCfg.pilotOwnerEmail
  ) {
    return jsonNoStore(
      {
        ok: false,
        errorCode: "UNAUTHORIZED_OWNER",
        message: "This Google account is not authorized for the AI pilot endpoint.",
      },
      403
    );
  }

  // 4. Feature flags check
  if (!aiCfg.aiEnabled || !aiCfg.emailAnalysisEnabled) {
    return jsonNoStore(
      {
        ok: false,
        errorCode: "FEATURE_DISABLED",
        message: "Optional AI email analysis is disabled on this server.",
      },
      503
    );
  }

  // 5. Bounded body read and strict input validation
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return jsonNoStore(
      { ok: false, errorCode: "INVALID_REQUEST", message: "Could not read request body." },
      400
    );
  }
  if (Buffer.byteLength(rawText, "utf8") > MAX_REQUEST_BYTES) {
    return jsonNoStore(
      { ok: false, errorCode: "PAYLOAD_TOO_LARGE", message: "Request body exceeds 4 KB limit." },
      413
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Body must be a JSON object.");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonNoStore(
      { ok: false, errorCode: "INVALID_JSON", message: "Request body must be valid JSON." },
      400
    );
  }

  for (const key of Object.keys(body)) {
    if (FORBIDDEN_CALLER_FIELDS.has(key)) {
      return jsonNoStore(
        {
          ok: false,
          errorCode: "FORBIDDEN_PARAMETER",
          message: `Caller-supplied field '${key}' is not allowed.`,
        },
        400
      );
    }
  }

  if (body.consentConfirmed !== true) {
    return jsonNoStore(
      {
        ok: false,
        errorCode: "CONSENT_REQUIRED",
        message: "Explicit owner consent is required before sending an excerpt to AI.",
      },
      400
    );
  }

  const messageDigest =
    typeof body.messageDigest === "string" ? body.messageDigest.trim() : "";
  if (!messageDigest || messageDigest.length > 80) {
    return jsonNoStore(
      { ok: false, errorCode: "INVALID_DIGEST", message: "Valid messageDigest is required." },
      400
    );
  }

  const language =
    body.language === "en" || body.language === "id" ? body.language : "unknown";
  const excerpt = typeof body.excerpt === "string" ? body.excerpt.trim() : "";

  const residualIssues = detectResidualSensitiveContent(excerpt);
  if (residualIssues.length > 0) {
    return jsonNoStore(
      {
        ok: false,
        errorCode: "SENSITIVE_CONTENT_BLOCKED",
        message: `Blocked outbound excerpt: ${residualIssues.join(" ")}`,
        issues: residualIssues,
      },
      400
    );
  }

  // 6. Execute server-only router call
  const result = await classifyApplicationExcerpt({
    ownerKey: session.user.ownerKey,
    messageDigest,
    language,
    excerpt,
    env,
    fetchImpl: deps.fetchImpl,
  });

  if (!result.ok || !result.data) {
    const status =
      result.errorCode === "DAILY_CAP_EXCEEDED" || result.errorCode === "RATE_LIMITED"
        ? 429
        : result.errorCode === "AUTH_CONFIG_ERROR" || result.errorCode === "MISSING_CONFIG"
        ? 503
        : result.errorCode === "TIMEOUT" || result.errorCode === "UPSTREAM_UNAVAILABLE"
        ? 502
        : 422;
    return jsonNoStore(
      {
        ok: false,
        errorCode: result.errorCode,
        message: result.message,
        durationMs: result.durationMs,
      },
      status
    );
  }

  return jsonNoStore(
    {
      ok: true,
      suggestion: result.data,
      cachedReplay: Boolean(result.cachedReplay),
      durationMs: result.durationMs,
    },
    200
  );
}
