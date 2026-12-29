import type { StorageLike } from "./storage.ts";

export const POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
export const POLL_LEASE_TTL_MS = 2 * 60 * 1000; // 2 minutes per active scan lease
const POLL_LEASE_KEY_PREFIX = "os-career-poll-lease::";

export interface PollEligibilityInput {
  pollingEnabled: boolean;
  isVisible: boolean;
  isOnline: boolean;
  isSignedIn: boolean;
  hasGmailToken: boolean;
  inFlight: boolean;
  tokenExpired: boolean;
}

export interface PollEligibilityResult {
  allowed: boolean;
  reason: string;
  shouldDisablePolling?: boolean;
}

/**
 * Evaluates whether foreground polling may run right now (A16).
 * Never runs when hidden, offline, signed out, missing/expired token, or overlapping.
 * On token expiry, disables polling cleanly without triggering any login popup loop.
 */
export function evaluateForegroundPollEligibility(
  input: PollEligibilityInput
): PollEligibilityResult {
  if (!input.pollingEnabled) {
    return { allowed: false, reason: "Foreground polling is disabled." };
  }
  if (input.tokenExpired || !input.hasGmailToken) {
    return {
      allowed: false,
      reason: "Gmail token expired or disconnected. Reconnect manually when ready.",
      shouldDisablePolling: true,
    };
  }
  if (!input.isSignedIn) {
    return {
      allowed: false,
      reason: "Sign in with Google first.",
      shouldDisablePolling: true,
    };
  }
  if (!input.isVisible) {
    return { allowed: false, reason: "Tab is hidden; polling paused until visible." };
  }
  if (!input.isOnline) {
    return { allowed: false, reason: "Browser is offline; polling paused until online." };
  }
  if (input.inFlight) {
    return { allowed: false, reason: "A scan is already running." };
  }
  return { allowed: true, reason: "Eligible for foreground poll." };
}

export function computePollBackoffMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return POLL_INTERVAL_MS;
  const multiplier = Math.min(4, Math.pow(2, consecutiveFailures));
  return POLL_INTERVAL_MS * multiplier;
}

/**
 * Single-tab lease stored in localStorage so two open tabs for the same owner
 * never run overlapping application update scans (A14).
 */
export function tryAcquireSingleTabLease(
  ownerKey: string,
  tabId: string,
  storage: StorageLike | null,
  nowMs = Date.now(),
  ttlMs = POLL_LEASE_TTL_MS
): boolean {
  if (!storage) return true;
  const key = `${POLL_LEASE_KEY_PREFIX}${ownerKey || "guest"}`;
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabId?: string; expiresAt?: number };
      if (parsed.tabId && parsed.tabId !== tabId && typeof parsed.expiresAt === "number" && parsed.expiresAt > nowMs) {
        return false;
      }
    }
    storage.setItem(key, JSON.stringify({ tabId, expiresAt: nowMs + ttlMs }));
    return true;
  } catch {
    return true;
  }
}

export function releaseSingleTabLease(
  ownerKey: string,
  tabId: string,
  storage: StorageLike | null
): void {
  if (!storage) return;
  const key = `${POLL_LEASE_KEY_PREFIX}${ownerKey || "guest"}`;
  try {
    const raw = storage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { tabId?: string };
    if (parsed.tabId === tabId) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage cleanup error
  }
}
