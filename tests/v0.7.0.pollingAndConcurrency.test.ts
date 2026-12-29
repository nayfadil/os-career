import assert from "node:assert/strict";
import test from "node:test";
import {
  POLL_INTERVAL_MS,
  computePollBackoffMs,
  evaluateForegroundPollEligibility,
  releaseSingleTabLease,
  tryAcquireSingleTabLease,
} from "../src/lib/pollingGuard.ts";

test("A14: single-tab lease blocks concurrent second tab for the same owner and releases cleanly", () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  const now = 1_700_000_000_000;
  assert.equal(tryAcquireSingleTabLease("owner-A", "tab-1", mockStorage, now), true);
  // Second tab for same owner is blocked while lease is active
  assert.equal(tryAcquireSingleTabLease("owner-A", "tab-2", mockStorage, now + 5000), false);
  // Different owner is unaffected
  assert.equal(tryAcquireSingleTabLease("owner-B", "tab-2", mockStorage, now + 5000), true);
  // Wrong tab cannot release tab-1's lease
  releaseSingleTabLease("owner-A", "tab-2", mockStorage);
  assert.equal(tryAcquireSingleTabLease("owner-A", "tab-2", mockStorage, now + 6000), false);
  // Tab-1 releases lease, allowing tab-2 to acquire
  releaseSingleTabLease("owner-A", "tab-1", mockStorage);
  assert.equal(tryAcquireSingleTabLease("owner-A", "tab-2", mockStorage, now + 7000), true);
});

test("A16: polling pauses when hidden/offline/in-flight, disables cleanly on token expiry with no popup loop, and backs off on failures", () => {
  const base = {
    pollingEnabled: true,
    isVisible: true,
    isOnline: true,
    isSignedIn: true,
    hasGmailToken: true,
    inFlight: false,
    tokenExpired: false,
  };

  assert.equal(evaluateForegroundPollEligibility(base).allowed, true);
  assert.equal(evaluateForegroundPollEligibility({ ...base, pollingEnabled: false }).allowed, false);
  assert.equal(evaluateForegroundPollEligibility({ ...base, isVisible: false }).allowed, false);
  assert.equal(evaluateForegroundPollEligibility({ ...base, isOnline: false }).allowed, false);
  assert.equal(evaluateForegroundPollEligibility({ ...base, inFlight: true }).allowed, false);

  const expired = evaluateForegroundPollEligibility({ ...base, tokenExpired: true });
  assert.equal(expired.allowed, false);
  assert.equal(expired.shouldDisablePolling, true);

  assert.equal(computePollBackoffMs(0), POLL_INTERVAL_MS);
  assert.equal(computePollBackoffMs(1), POLL_INTERVAL_MS * 2);
  assert.equal(computePollBackoffMs(2), POLL_INTERVAL_MS * 4);
  assert.equal(computePollBackoffMs(5), POLL_INTERVAL_MS * 4);
});
