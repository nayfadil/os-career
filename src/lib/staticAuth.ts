export const STATIC_SESSION_COOKIE_NAME = "os_career_static_session";
export const DEFAULT_STATIC_AUTH_USERNAME = "admin";
export const DEFAULT_STATIC_AUTH_TZ = "Asia/Kuala_Lumpur";
const FALLBACK_DEV_SALT = "os-career-local-default-salt-change-me";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours, also bound to the current date+1 day

export interface StaticAuthConfig {
  enabled: boolean;
  username: string;
  salt: string;
  timeZone: string;
  usingDefaultSalt: boolean;
}

export interface DailyPasswordInfo {
  todayDate: string;
  targetDatePlusOne: string;
  timeZone: string;
  username: string;
  password: string;
}

export interface StaticSessionPayload {
  u: string;
  d: string;
  exp: number;
}

export function getStaticAuthConfig(
  env: Record<string, string | undefined> = process.env
): StaticAuthConfig {
  const enabled = env.STATIC_AUTH_ENABLED !== "false";
  const username = (env.STATIC_AUTH_USERNAME ?? "").trim() || DEFAULT_STATIC_AUTH_USERNAME;
  const rawSalt = (env.STATIC_AUTH_SALT ?? "").trim();
  const usingDefaultSalt =
    !rawSalt || rawSalt === "change-this-to-your-private-static-auth-salt";
  const salt = usingDefaultSalt ? FALLBACK_DEV_SALT : rawSalt;
  const timeZone = (env.STATIC_AUTH_TZ ?? "").trim() || DEFAULT_STATIC_AUTH_TZ;

  return {
    enabled,
    username,
    salt,
    timeZone,
    usingDefaultSalt,
  };
}

/**
 * Formats a Date into YYYY-MM-DD in the configured IANA timezone.
 */
export function formatDateInTimeZone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: DEFAULT_STATIC_AUTH_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  }
}

/**
 * Adds `days` calendar days to a YYYY-MM-DD string using UTC calendar math
 * so month/year boundaries (e.g. 2026-12-31 + 1 -> 2027-01-01) never drift.
 */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid ISO date format: ${isoDate}. Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = String(utc.getUTCFullYear()).padStart(4, "0");
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function bytesToHexUpper(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array | null {
  try {
    const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(message));
  return new Uint8Array(sig);
}

/**
 * Constant-time string comparison to avoid timing side-channels.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bytesA = enc.encode(a);
  const bytesB = enc.encode(b);
  const len = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Generates the dynamic daily password derived from (today + 1 day) combined
 * with the server salt: `OSC-<YYYYMMDD_PLUS_1>-<6_CHAR_HMAC>`.
 */
export async function generateDailyPassword(
  config: StaticAuthConfig,
  now: Date = new Date(),
  overrideTodayIso?: string
): Promise<DailyPasswordInfo> {
  const todayDate = overrideTodayIso ?? formatDateInTimeZone(now, config.timeZone);
  const targetDatePlusOne = addDaysToIsoDate(todayDate, 1);
  const compactDate = targetDatePlusOne.replace(/-/g, "");
  const mac = await hmacSha256(config.salt, `os-career-daily:${targetDatePlusOne}`);
  const token = bytesToHexUpper(mac).slice(0, 6);
  return {
    todayDate,
    targetDatePlusOne,
    timeZone: config.timeZone,
    username: config.username,
    password: `OSC-${compactDate}-${token}`,
  };
}

export async function verifyStaticLoginCredentials(
  usernameInput: string,
  passwordInput: string,
  config: StaticAuthConfig,
  now: Date = new Date()
): Promise<{ valid: boolean; targetDatePlusOne: string }> {
  const daily = await generateDailyPassword(config, now);
  const userMatch = constantTimeEqual(
    usernameInput.trim().toLowerCase(),
    config.username.trim().toLowerCase()
  );
  const passMatch = constantTimeEqual(passwordInput.trim(), daily.password);
  return {
    valid: userMatch && passMatch,
    targetDatePlusOne: daily.targetDatePlusOne,
  };
}

export async function createStaticSessionToken(
  username: string,
  targetDatePlusOne: string,
  config: StaticAuthConfig,
  nowEpochSec = Math.floor(Date.now() / 1000)
): Promise<string> {
  const payload: StaticSessionPayload = {
    u: username,
    d: targetDatePlusOne,
    exp: nowEpochSec + SESSION_TTL_SECONDS,
  };
  const payloadB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSha256(config.salt, `os-career-session:${payloadB64}`);
  return `${payloadB64}.${bytesToBase64Url(sig)}`;
}

/**
 * Verifies the signed static session cookie and ensures it matches today's date+1
 * window (automatically expiring when the day rolls over).
 */
export async function verifyStaticSessionToken(
  token: string,
  config: StaticAuthConfig,
  now: Date = new Date()
): Promise<StaticSessionPayload | null> {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = await hmacSha256(config.salt, `os-career-session:${payloadB64}`);
  const expectedSigB64 = bytesToBase64Url(expectedSig);
  if (!constantTimeEqual(sigB64, expectedSigB64)) return null;

  const rawBytes = base64UrlToBytes(payloadB64);
  if (!rawBytes) return null;

  let parsed: StaticSessionPayload;
  try {
    parsed = JSON.parse(new TextDecoder().decode(rawBytes)) as StaticSessionPayload;
  } catch {
    return null;
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  if (
    typeof parsed.u !== "string" ||
    typeof parsed.d !== "string" ||
    typeof parsed.exp !== "number" ||
    parsed.exp <= nowSec
  ) {
    return null;
  }

  // Bind session to today's date+1 so sessions roll over automatically every day
  const todayIso = formatDateInTimeZone(now, config.timeZone);
  const expectedTargetDate = addDaysToIsoDate(todayIso, 1);
  if (parsed.d !== expectedTargetDate) {
    return null;
  }

  return parsed;
}
