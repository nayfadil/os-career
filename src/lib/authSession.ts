import crypto from "node:crypto";
import type { AuthUser } from "../types/career.ts";

export const SESSION_COOKIE_NAME = "os_career_session";
export const OIDC_TX_COOKIE_NAME = "os_career_oidc_tx";
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"] as const;
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
export const OIDC_TX_TTL_SECONDS = 60 * 10; // 10 minutes

export interface GoogleAuthServerConfig {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  sessionSecret: string;
  baseUrl: string;
  callbackUrl: string;
  publicClientIdConfigured: boolean;
}

export interface SealedSessionData {
  user: AuthUser;
  issuedAt: number;
  expiresAt: number;
}

export interface OidcTransactionData {
  state: string;
  nonce: string;
  codeVerifier: string;
  expiresAt: number;
}

export function getGoogleAuthServerConfig(
  env: Record<string, string | undefined> = process.env
): GoogleAuthServerConfig {
  const flagEnabled = env.NEXT_PUBLIC_ENABLE_GOOGLE_AUTH === "true";
  const clientId = (env.GOOGLE_CLIENT_ID ?? "").trim();
  const clientSecret = (env.GOOGLE_CLIENT_SECRET ?? "").trim();
  const sessionSecret = (env.AUTH_SESSION_SECRET ?? "").trim();
  const publicClientId = (env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim();
  const baseUrl = (env.APP_BASE_URL ?? "http://localhost:3000").trim().replace(/\/+$/, "");
  const callbackUrl = `${baseUrl}/api/auth/google/callback`;

  const hasValidSecrets =
    Boolean(clientId) &&
    Boolean(clientSecret) &&
    sessionSecret.length >= 32 &&
    !clientId.startsWith("your-") &&
    !clientSecret.startsWith("your-") &&
    !sessionSecret.startsWith("replace-with");

  return {
    enabled: flagEnabled && hasValidSecrets,
    clientId,
    clientSecret,
    sessionSecret,
    baseUrl,
    callbackUrl,
    publicClientIdConfigured:
      flagEnabled && Boolean(publicClientId) && !publicClientId.startsWith("your-"),
  };
}

/**
 * Derives a deterministic, opaque account owner key from OIDC issuer + subject.
 * Never keys accounts by mutable email address alone.
 */
export function computeAccountOwnerKey(issuer: string, subject: string): string {
  const normalizedIssuer = issuer.trim().replace(/\/+$/, "");
  const normalizedSubject = subject.trim();
  if (!normalizedIssuer || !normalizedSubject) {
    throw new Error("Both OIDC issuer and subject are required to derive an owner key.");
  }
  return crypto
    .createHash("sha256")
    .update(`${normalizedIssuer}::${normalizedSubject}`)
    .digest("hex")
    .slice(0, 32);
}

function deriveAesKey(secret: string): Buffer {
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SESSION_SECRET must be at least 32 characters.");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

export function sealEncryptedPayload<T extends object>(payload: T, secret: string): string {
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function unsealEncryptedPayload<T>(token: string, secret: string): T | null {
  if (!token || !secret || secret.length < 32) return null;
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = deriveAesKey(secret);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export interface GoogleIdClaimsInput {
  iss?: unknown;
  sub?: unknown;
  aud?: unknown;
  exp?: unknown;
  nonce?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
}

/**
 * Strictly validates Google OIDC ID token claims: issuer, audience, expiry,
 * nonce, subject, and verified email.
 */
export function validateGoogleIdTokenClaims(
  claims: GoogleIdClaimsInput,
  expectedAudience: string,
  expectedNonce: string,
  nowEpochSec = Math.floor(Date.now() / 1000)
): AuthUser {
  const iss = typeof claims.iss === "string" ? claims.iss.trim() : "";
  if (!GOOGLE_ISSUERS.includes(iss as (typeof GOOGLE_ISSUERS)[number])) {
    throw new Error("Invalid OIDC issuer.");
  }

  const audMatch = Array.isArray(claims.aud)
    ? claims.aud.includes(expectedAudience)
    : claims.aud === expectedAudience;
  if (!audMatch) {
    throw new Error("OIDC audience mismatch.");
  }

  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= nowEpochSec) {
    throw new Error("OIDC ID token is expired.");
  }

  if (typeof claims.nonce !== "string" || !expectedNonce || claims.nonce !== expectedNonce) {
    throw new Error("OIDC nonce mismatch.");
  }

  const sub = typeof claims.sub === "string" ? claims.sub.trim() : "";
  if (!sub) {
    throw new Error("OIDC token missing subject identifier.");
  }

  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!email || claims.email_verified !== true) {
    throw new Error("Google account email must be present and verified.");
  }

  const canonicalIssuer = "https://accounts.google.com";
  const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : email;

  return {
    ownerKey: computeAccountOwnerKey(canonicalIssuer, sub),
    issuer: canonicalIssuer,
    subject: sub,
    email,
    name,
  };
}
