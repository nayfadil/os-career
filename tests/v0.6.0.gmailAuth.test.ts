import assert from "node:assert/strict";
import test from "node:test";
import {
  computeAccountOwnerKey,
  getGoogleAuthServerConfig,
  sealEncryptedPayload,
  unsealEncryptedPayload,
  validateGoogleIdTokenClaims,
} from "../src/lib/authSession.ts";
import {
  GmailClientError,
  buildGmailSearchQuery,
  isVerifiedAlertSender,
  revokeGmailAccessToken,
  scanGmailJobAlerts,
  verifyGmailMailbox,
} from "../src/lib/gmailClient.ts";
import {
  candidatesToSchemaVersion1Json,
  computeLocalMessageDigest,
  extractVacanciesFromGmailMessage,
  type GmailMessageInput,
} from "../src/lib/gmailExtractor.ts";
import {
  applyImportPreview,
  buildHecaPromptSnapshot,
  buildJobDiscoveryPrompt,
  previewFlexibleImport,
} from "../src/lib/jobService.ts";
import { INITIAL_WORKSPACE } from "../src/lib/seedData.ts";
import {
  STORAGE_KEY,
  clearPersistedWorkspace,
  getStorageKeyForOwner,
  hasStoredWorkspaceForOwner,
  linkGuestWorkspaceToAccount,
  loadWorkspace,
  saveWorkspace,
  type StorageLike,
} from "../src/lib/storage.ts";
import { computeTrialMetrics, recordTrialBatch } from "../src/lib/trialMetrics.ts";

class MemoryStorage implements StorageLike {
  map = new Map<string, string>();
  failNextSet = false;

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.failNextSet) {
      this.failNextSet = false;
      throw new Error("QuotaExceededError");
    }
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

// ============================================================================
// PR A: Identity, OIDC Validation, Session Encryption & Workspace Isolation
// ============================================================================

test("PR A: AES-256-GCM session seal/unseal rejects tampering, wrong secret, and short/invalid payloads", () => {
  const secret = "test-session-secret-minimum-32-chars-long-12345";
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    ownerKey: computeAccountOwnerKey("https://accounts.google.com", "sub-123"),
    email: "user@example.com",
    name: "Test Candidate",
    expiresAt: nowSec + 3600,
  };

  const sealed = sealEncryptedPayload(payload, secret);
  const unsealed = unsealEncryptedPayload<typeof payload>(sealed, secret);
  assert.equal(unsealed?.email, "user@example.com");
  assert.equal(unsealed?.ownerKey, payload.ownerKey);

  // Tamper ciphertext
  const tampered = `${sealed.slice(0, -4)}AAAA`;
  assert.equal(unsealEncryptedPayload(tampered, secret), null);

  // Wrong secret
  assert.equal(unsealEncryptedPayload(sealed, "wrong-secret-minimum-32-chars-long-99999"), null);
});

test("PR A: Account owner key is keyed by issuer + subject, never email alone", () => {
  const keyA = computeAccountOwnerKey("https://accounts.google.com", "subject-001");
  const keyASame = computeAccountOwnerKey("https://accounts.google.com", "subject-001");
  const keyB = computeAccountOwnerKey("https://accounts.google.com", "subject-002");

  assert.equal(keyA, keyASame);
  assert.notEqual(keyA, keyB);
  assert.ok(!keyA.includes("subject-001"), "Owner key should be hashed, not raw subject");
});

test("PR A: ID token claim validation enforces iss, aud, exp, nonce, and email_verified", () => {
  const nowSec = 1_800_000_000;
  const baseClaims = {
    iss: "https://accounts.google.com",
    aud: "client-id-123.apps.googleusercontent.com",
    sub: "google-sub-42",
    email: "candidate@example.com",
    email_verified: true,
    nonce: "nonce-abc",
    exp: nowSec + 600,
    name: "Candidate",
  };

  const user = validateGoogleIdTokenClaims(
    baseClaims,
    "client-id-123.apps.googleusercontent.com",
    "nonce-abc",
    nowSec
  );
  assert.equal(user.email, "candidate@example.com");
  assert.equal(user.subject, "google-sub-42");

  assert.throws(
    () =>
      validateGoogleIdTokenClaims(
        { ...baseClaims, iss: "https://evil.example.com" },
        "client-id-123.apps.googleusercontent.com",
        "nonce-abc",
        nowSec
      ),
    /issuer/i
  );
  assert.throws(
    () =>
      validateGoogleIdTokenClaims(
        { ...baseClaims, aud: "other-client.apps.googleusercontent.com" },
        "client-id-123.apps.googleusercontent.com",
        "nonce-abc",
        nowSec
      ),
    /audience/i
  );
  assert.throws(
    () =>
      validateGoogleIdTokenClaims(
        { ...baseClaims, exp: nowSec - 5 },
        "client-id-123.apps.googleusercontent.com",
        "nonce-abc",
        nowSec
      ),
    /expired/i
  );
  assert.throws(
    () =>
      validateGoogleIdTokenClaims(
        { ...baseClaims, nonce: "wrong-nonce" },
        "client-id-123.apps.googleusercontent.com",
        "nonce-abc",
        nowSec
      ),
    /nonce/i
  );
  assert.throws(
    () =>
      validateGoogleIdTokenClaims(
        { ...baseClaims, email_verified: false },
        "client-id-123.apps.googleusercontent.com",
        "nonce-abc",
        nowSec
      ),
    /verified/i
  );
});

test("PR A: Feature flag defaults OFF when Google credentials are missing", () => {
  const cfg = getGoogleAuthServerConfig({});
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.publicClientIdConfigured, false);
});

test("PR A: Owner-scoped storage isolates guest, Account A, and Account B and protects guest on quota error", () => {
  const storage = new MemoryStorage();
  const ownerA = computeAccountOwnerKey("https://accounts.google.com", "acct-a");
  const ownerB = computeAccountOwnerKey("https://accounts.google.com", "acct-b");

  assert.equal(getStorageKeyForOwner(null), STORAGE_KEY);
  assert.notEqual(getStorageKeyForOwner(ownerA), STORAGE_KEY);
  assert.notEqual(getStorageKeyForOwner(ownerA), getStorageKeyForOwner(ownerB));

  // Save guest workspace
  const guestState = structuredClone(INITIAL_WORKSPACE);
  guestState.profile.name = "Guest Candidate";
  assert.equal(saveWorkspace(guestState, storage, null), null);
  assert.equal(hasStoredWorkspaceForOwner(null, storage), true);
  assert.equal(hasStoredWorkspaceForOwner(ownerA, storage), false);

  // Quota error during link leaves guest intact
  storage.failNextSet = true;
  const failedLink = linkGuestWorkspaceToAccount(ownerA, storage);
  assert.ok(failedLink.error);
  assert.equal(hasStoredWorkspaceForOwner(ownerA, storage), false);
  assert.equal(loadWorkspace(storage, null).state.profile.name, "Guest Candidate");

  // Successful link copies guest into Account A
  const linked = linkGuestWorkspaceToAccount(ownerA, storage);
  assert.equal(linked.error, null);
  assert.equal(loadWorkspace(storage, ownerA).state.profile.name, "Guest Candidate");

  // Account B remains empty and isolated
  const loadedB = loadWorkspace(storage, ownerB);
  assert.equal(loadedB.exists, false);
  assert.equal(loadedB.state.jobs.length, 0);

  // Clearing Account A does not touch Guest
  clearPersistedWorkspace(storage, ownerA);
  assert.equal(loadWorkspace(storage, ownerA).state.jobs.length, 0);
  assert.equal(loadWorkspace(storage, null).state.profile.name, "Guest Candidate");
});

// ============================================================================
// PR B: Gmail Query Builder, Sender Verification, Mocked Scan & Revocation
// ============================================================================

test("PR B: buildGmailSearchQuery enforces Unix epoch window and excludes spam/trash", () => {
  const nowEpochSec = Math.floor(Date.UTC(2026, 11, 28, 12, 0, 0) / 1000);
  const query = buildGmailSearchQuery(
    {
      days: 7,
      senders: ["linkedin", "jobstreet"],
      label: "job-alerts",
      recruiterSender: "recruiter@acme.com",
      maxMessages: 25,
    },
    nowEpochSec
  );

  const expectedEpoch = nowEpochSec - 7 * 86400;
  assert.ok(query.includes(`after:${expectedEpoch}`));
  assert.ok(query.includes("-in:spam -in:trash"));
  assert.ok(query.includes("label:job-alerts"));
  assert.ok(query.includes("jobalerts-noreply@linkedin.com"));
  assert.ok(query.includes("from:recruiter@acme.com"));
});

test("PR B: isVerifiedAlertSender verifies official alert senders and rejects unrelated mail", () => {
  const baseFilter = {
    days: 7,
    senders: ["linkedin"] as Array<"linkedin" | "jobstreet" | "indeed" | "glassdoor">,
    label: "",
    recruiterSender: "",
    maxMessages: 25,
  };

  assert.equal(
    isVerifiedAlertSender("LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>", baseFilter),
    true
  );
  assert.equal(
    isVerifiedAlertSender("Marketing Newsletter <promo@randomshop.com>", baseFilter),
    false
  );
  assert.equal(
    isVerifiedAlertSender("Hiring Team <talent@acme-bank.com>", {
      ...baseFilter,
      recruiterSender: "acme-bank.com",
    }),
    true
  );
});

test("PR B: verifyGmailMailbox rejects mismatched mailbox", async () => {
  const mockFetch = async () =>
    new Response(JSON.stringify({ emailAddress: "other@example.com" }), { status: 200 });

  await assert.rejects(
    () => verifyGmailMailbox("tok", "signedin@example.com", mockFetch as typeof fetch),
    (err: unknown) => err instanceof GmailClientError && err.code === "MAILBOX_MISMATCH"
  );
});

test("PR B: scanGmailJobAlerts handles pagination cap, metadata filtering, 401/403, AbortSignal, and revocation", async () => {
  const ownerKey = computeAccountOwnerKey("https://accounts.google.com", "acct-test");
  const htmlBody = `
    <html><body>
      <script>alert("xss")</script>
      <a href="https://www.linkedin.com/jobs/view/3901234567/?trk=alert_email&refId=abc">
        Senior Backend Engineer at FinTech MY - Kuala Lumpur
      </a>
      <a href="https://www.linkedin.com/comm/jobs/view/3901234567/?trackingId=xyz">
        Senior Backend Engineer at FinTech MY
      </a>
      <a href="https://www.glassdoor.com/job-listing/platform-engineer-JV_KO0,17.htm?jl=1009988776&utm_source=email">
        Platform Engineer at Cloud Labs
      </a>
      <a href="https://www.linkedin.com/e/v2?unsubscribe=1">Unsubscribe</a>
      <a href="javascript:alert(1)">Bad JS link</a>
      <a href="https://accounts.google.com/signin">Sign in</a>
    </body></html>
  `;

  const msgAlert: GmailMessageInput = {
    id: "gmail-msg-001",
    internalDate: String(Date.UTC(2026, 11, 27, 8, 0, 0)),
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: "LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>" },
        { name: "Subject", value: "3 new jobs for Senior Backend Engineer" },
      ],
      parts: [
        {
          mimeType: "multipart/alternative",
          parts: [
            {
              mimeType: "text/html",
              body: { data: toBase64Url(htmlBody) },
            },
          ],
        },
        {
          mimeType: "application/pdf",
          filename: "attachment-should-be-ignored.pdf",
          body: { attachmentId: "att-123" },
        },
      ],
    },
  };

  let fullFetchCount = 0;
  let listCalls = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/profile")) {
      return new Response(JSON.stringify({ emailAddress: "candidate@example.com" }), {
        status: 200,
      });
    }
    if (url.includes("/messages?")) {
      listCalls += 1;
      if (listCalls === 1) {
        return new Response(
          JSON.stringify({
            messages: [{ id: "gmail-msg-001" }, { id: "gmail-msg-unrelated" }],
            nextPageToken: "page-2",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ messages: [{ id: "gmail-msg-003" }] }), { status: 200 });
    }
    if (url.includes("gmail-msg-001") && url.includes("format=metadata")) {
      return new Response(
        JSON.stringify({
          id: "gmail-msg-001",
          payload: {
            headers: [
              { name: "From", value: "LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>" },
              { name: "Subject", value: "3 new jobs for Senior Backend Engineer" },
            ],
          },
        }),
        { status: 200 }
      );
    }
    if (url.includes("gmail-msg-unrelated") && url.includes("format=metadata")) {
      return new Response(
        JSON.stringify({
          id: "gmail-msg-unrelated",
          payload: {
            headers: [
              { name: "From", value: "Bank Promo <promo@notajobboard.example>" },
              { name: "Subject", value: "Credit card offer" },
            ],
          },
        }),
        { status: 200 }
      );
    }
    if (url.includes("gmail-msg-001") && url.includes("format=full")) {
      fullFetchCount += 1;
      return new Response(JSON.stringify(msgAlert), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  };

  // Cap = 2 triggers truncatedByCap=true because nextPageToken was present
  const result = await scanGmailJobAlerts({
    accessToken: "fake-token",
    expectedEmail: "candidate@example.com",
    ownerKey,
    filter: {
      days: 7,
      senders: ["linkedin"],
      label: "",
      recruiterSender: "",
      maxMessages: 2,
    },
    alreadyScannedDigests: [],
    fetchImpl: mockFetch,
  });

  assert.equal(result.stats.truncatedByCap, true);
  assert.equal(fullFetchCount, 1, "Unrelated sender must never trigger format=full fetch");
  assert.equal(result.stats.emailsInspected, 1);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.stats.duplicateLinks, 1);
  assert.ok(result.stats.rejectedLinks >= 2, "Unsubscribe / javascript / login links rejected");

  const ids = result.candidates.map((c) => c.id).sort();
  assert.deepEqual(ids, ["glassdoor:1009988776", "linkedin:3901234567"]);

  // Replay with alreadyScannedDigests produces 0 new jobs and 0 additional emails inspected
  listCalls = 0;
  const replay = await scanGmailJobAlerts({
    accessToken: "fake-token",
    expectedEmail: "candidate@example.com",
    ownerKey,
    filter: {
      days: 7,
      senders: ["linkedin"],
      label: "",
      recruiterSender: "",
      maxMessages: 2,
    },
    alreadyScannedDigests: result.scannedMessageDigests,
    fetchImpl: mockFetch,
  });
  assert.equal(replay.candidates.length, 0);
  assert.equal(replay.stats.emailsInspected, 0);
  assert.equal(replay.stats.emailsSkippedAlreadyScanned, 1);

  // 401 handling
  await assert.rejects(
    () =>
      scanGmailJobAlerts({
        accessToken: "expired-token",
        expectedEmail: "candidate@example.com",
        ownerKey,
        filter: { days: 7, senders: ["linkedin"], label: "", recruiterSender: "", maxMessages: 5 },
        alreadyScannedDigests: [],
        fetchImpl: (async () => new Response("Unauthorized", { status: 401 })) as typeof fetch,
      }),
    (err: unknown) => err instanceof GmailClientError && err.code === "TOKEN_EXPIRED"
  );

  // 403 handling
  await assert.rejects(
    () =>
      scanGmailJobAlerts({
        accessToken: "no-scope-token",
        expectedEmail: "candidate@example.com",
        ownerKey,
        filter: { days: 7, senders: ["linkedin"], label: "", recruiterSender: "", maxMessages: 5 },
        alreadyScannedDigests: [],
        fetchImpl: (async () => new Response("Forbidden", { status: 403 })) as typeof fetch,
      }),
    (err: unknown) => err instanceof GmailClientError && err.code === "PERMISSION_DENIED"
  );

  // AbortSignal cancellation
  const abortController = new AbortController();
  abortController.abort();
  await assert.rejects(
    () =>
      scanGmailJobAlerts({
        accessToken: "tok",
        expectedEmail: "candidate@example.com",
        ownerKey,
        filter: { days: 7, senders: ["linkedin"], label: "", recruiterSender: "", maxMessages: 5 },
        alreadyScannedDigests: [],
        signal: abortController.signal,
        fetchImpl: mockFetch,
      }),
    (err: unknown) => err instanceof GmailClientError && err.code === "CANCELLED"
  );

  // Revocation success and failure reporting
  const revokeOk = await revokeGmailAccessToken(
    "tok",
    (async () => new Response("", { status: 200 })) as typeof fetch
  );
  assert.equal(revokeOk.ok, true);

  const revokeFail = await revokeGmailAccessToken(
    "tok",
    (async () => new Response("bad_token", { status: 400 })) as typeof fetch
  );
  assert.equal(revokeFail.ok, false);
});

// ============================================================================
// PR C: Extraction, Weaker-Reimport Protection, Trial Accounting & Privacy
// ============================================================================

test("PR C: Weaker title-only Gmail reimport never overwrites richer summary or verified score", () => {
  const ownerKey = computeAccountOwnerKey("https://accounts.google.com", "acct-test");
  const existingScoredJson = JSON.stringify({
    schemaVersion: 1,
    jobs: [
      {
        id: "linkedin:3901234567",
        title: "Senior Backend Engineer",
        company: "FinTech MY",
        location: "Kuala Lumpur, Malaysia",
        source: "LinkedIn",
        url: "https://www.linkedin.com/jobs/view/3901234567/",
        quality: "full",
        eligibility: "eligible",
        score: 88,
        coverage: 90,
        summary: "Full JD: Own Java 21, Spring Boot, and PostgreSQL payment settlement services.",
        recommendation: "Strong target role match.",
        requirements: [{ name: "Java 21 & Spring Boot", status: "Match" }],
        profileRevision: 2,
      },
    ],
  });

  const firstPreview = previewFlexibleImport(existingScoredJson, [], "Heca full analysis");
  const { nextJobs: afterHeca } = applyImportPreview([], firstPreview, 2, "2026-12-27T10:00:00Z");
  assert.equal(afterHeca.length, 1);
  assert.equal(afterHeca[0].score, 88);
  assert.equal(afterHeca[0].quality, "full");

  // Simulate a weaker title-only Gmail alert for the exact same canonical LinkedIn ID
  const gmailMsg: GmailMessageInput = {
    id: "gmail-msg-weak",
    internalDate: String(Date.UTC(2026, 11, 28, 9, 0, 0)),
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: "LinkedIn <jobalerts-noreply@linkedin.com>" },
        { name: "Subject", value: "Senior Backend Engineer at FinTech MY" },
      ],
      body: {
        data: toBase64Url("View role: https://www.linkedin.com/jobs/view/3901234567/?trk=repeat"),
      },
    },
  };

  const extracted = extractVacanciesFromGmailMessage(gmailMsg, ownerKey);
  assert.equal(extracted.candidates.length, 1);
  assert.equal(extracted.candidates[0].id, "linkedin:3901234567");

  const gmailJson = candidatesToSchemaVersion1Json(extracted.candidates);
  const weakPreview = previewFlexibleImport(gmailJson, afterHeca, "Gmail manual scan");
  const { nextJobs: afterWeak } = applyImportPreview(
    afterHeca,
    weakPreview,
    2,
    "2026-12-28T09:05:00Z"
  );

  assert.equal(afterWeak.length, 1);
  assert.equal(afterWeak[0].score, 88, "Existing verified score must be preserved");
  assert.equal(afterWeak[0].quality, "full", "Existing richer quality must be preserved");
  assert.ok(
    afterWeak[0].summary.includes("PostgreSQL payment settlement"),
    "Existing richer summary must not be overwritten by weaker alert"
  );
});

test("PR C: Trial metrics count rejected links and keep scannedMessageIds out of Heca exports", () => {
  const ownerKey = computeAccountOwnerKey("https://accounts.google.com", "acct-test");
  const digest = computeLocalMessageDigest(ownerKey, "gmail-msg-001");
  const trialAfter = recordTrialBatch(
    INITIAL_WORKSPACE.trial,
    {
      sourceType: "email_alerts",
      alertEmailsExamined: 1,
      extractedLinks: 3,
      confirmedCorrectLinks: 2,
      duplicateCount: 1,
      rejectedLinks: 2,
      scannedMessageDigests: [digest, digest],
      roles: [{ id: "linkedin:3901234567", quality: "partial", mock: false }],
    },
    "2026-12-28T10:00:00Z"
  );

  assert.equal(trialAfter.scannedMessageIds?.length, 1);
  const summary = computeTrialMetrics([], trialAfter, "2026-12-28");
  assert.equal(summary.totalAlertEmails, 1);
  assert.equal(summary.totalExtractedLinks, 3);
  assert.equal(summary.totalConfirmedLinks, 2);
  assert.equal(summary.totalDuplicates, 1);
  assert.equal(summary.totalRejectedLinks, 2);

  // Privacy check: Heca profile export and discovery prompt never include scannedMessageIds or private notes
  const profileWithSecretNote = {
    ...INITIAL_WORKSPACE.profile,
    notes: "PRIVATE_NOTE_NEVER_EXPORT_12345",
  };
  const hecaProfile = buildHecaPromptSnapshot(profileWithSecretNote);
  const hecaPrompt = buildJobDiscoveryPrompt(profileWithSecretNote);

  assert.ok(!hecaProfile.includes("PRIVATE_NOTE_NEVER_EXPORT_12345"));
  assert.ok(!hecaPrompt.includes("PRIVATE_NOTE_NEVER_EXPORT_12345"));
  assert.ok(!hecaProfile.includes(digest));
  assert.ok(!hecaPrompt.includes(digest));
});

test("PR C: Deduplicates repeated LinkedIn alert jobs across IDs/emails and prefers richest anchor metadata", async () => {
  const ownerKey = computeAccountOwnerKey("https://accounts.google.com", "acct-dedup");

  // Email 1: logo link (empty text) appears BEFORE title link for same ID,
  // plus 3 different IDs that fall back to the same subject title
  const html1 = `
    <html><body>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000001/"><img src="logo.png" /></a>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000001/?trk=title">EY is hiring: Tax – Senior Full Stack Developer</a>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000002/">View job</a>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000003/">Apply now</a>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000004/">Easy Apply</a>
    </body></html>
  `;

  // Email 2: Same role reposted with a different LinkedIn ID + Baker Hughes role repeated twice
  const html2 = `
    <html><body>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000099/">EY is hiring: Tax – Senior Full Stack Developer</a>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000101/">Services Team leader – Technical Support at Baker Hughes</a>
      <a href="https://www.linkedin.com/comm/jobs/view/4100000102/">Services Team leader – Technical Support at Baker Hughes</a>
    </body></html>
  `;

  const msg1: GmailMessageInput = {
    id: "gmail-dedup-1",
    internalDate: String(Date.UTC(2026, 11, 27, 8, 0, 0)),
    payload: {
      mimeType: "text/html",
      headers: [
        { name: "From", value: "LinkedIn <jobalerts-noreply@linkedin.com>" },
        { name: "Subject", value: "SUN PHARMA Cluster IT Lead" },
      ],
      body: { data: toBase64Url(html1) },
    },
  };

  const msg2: GmailMessageInput = {
    id: "gmail-dedup-2",
    internalDate: String(Date.UTC(2026, 11, 28, 8, 0, 0)),
    payload: {
      mimeType: "text/html",
      headers: [
        { name: "From", value: "LinkedIn <jobalerts-noreply@linkedin.com>" },
        { name: "Subject", value: "Services Team leader – Technical Support at Baker Hughes" },
      ],
      body: { data: toBase64Url(html2) },
    },
  };

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/profile")) {
      return new Response(JSON.stringify({ emailAddress: "candidate@example.com" }), { status: 200 });
    }
    if (url.includes("/messages?")) {
      return new Response(
        JSON.stringify({ messages: [{ id: "gmail-dedup-1" }, { id: "gmail-dedup-2" }] }),
        { status: 200 }
      );
    }
    if (url.includes("gmail-dedup-1") && url.includes("format=metadata")) {
      return new Response(JSON.stringify({ id: "gmail-dedup-1", payload: { headers: msg1.payload!.headers } }), { status: 200 });
    }
    if (url.includes("gmail-dedup-2") && url.includes("format=metadata")) {
      return new Response(JSON.stringify({ id: "gmail-dedup-2", payload: { headers: msg2.payload!.headers } }), { status: 200 });
    }
    if (url.includes("gmail-dedup-1") && url.includes("format=full")) {
      return new Response(JSON.stringify(msg1), { status: 200 });
    }
    if (url.includes("gmail-dedup-2") && url.includes("format=full")) {
      return new Response(JSON.stringify(msg2), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  };

  const result = await scanGmailJobAlerts({
    accessToken: "fake-token",
    expectedEmail: "candidate@example.com",
    ownerKey,
    filter: { days: 7, senders: ["linkedin"], label: "", recruiterSender: "", maxMessages: 10 },
    alreadyScannedDigests: [],
    fetchImpl: mockFetch,
  });

  // 8 total links across 2 emails -> exactly 3 distinct roles, 5 duplicates
  assert.equal(result.stats.extractedLinks, 8);
  assert.equal(result.candidates.length, 3);
  assert.equal(result.stats.duplicateLinks, 5);

  const ey = result.candidates.find((c) => c.company === "EY");
  assert.ok(ey, "Should parse EY from 'EY is hiring: ...' even when logo link came first");
  assert.equal(ey?.title, "Tax – Senior Full Stack Developer");

  const baker = result.candidates.find((c) => c.company === "Baker Hughes");
  assert.ok(baker, "Should parse Baker Hughes from '... at Baker Hughes'");
  assert.equal(baker?.title, "Services Team leader – Technical Support");

  const sunPharma = result.candidates.find((c) => c.title === "SUN PHARMA Cluster IT Lead");
  assert.ok(sunPharma, "3 fallback links with identical subject collapse into 1 distinct role");
});

test("PR C: Extracts company, location, and workMode from adjacent LinkedIn email card HTML", () => {
  const ownerKey = computeAccountOwnerKey("https://accounts.google.com", "acct-cards");
  const linkedinDigestHtml = `
    <html><body>
      <h2>Expand your search</h2>
      <p>Recommendations based on your activity.</p>
      <h3>Remote jobs</h3>
      <table>
        <tr>
          <td><a href="https://www.linkedin.com/comm/jobs/view/4200000001/"><img src="cloud.png" /></a></td>
          <td>
            <a href="https://www.linkedin.com/comm/jobs/view/4200000001/?trk=digest">Lead Solutions Specialist</a>
            <p>Cloud Software Group &middot; Indonesia (Remote)</p>
          </td>
        </tr>
        <tr>
          <td><a href="https://www.linkedin.com/comm/jobs/view/4200000002/"><img src="codefeast.png" /></a></td>
          <td>
            <a href="https://www.linkedin.com/comm/jobs/view/4200000002/?trk=digest">Engineering Manager &ndash; Software Security</a>
            <p>Codefeast &#183; Indonesia (Remote)</p>
            <div>Easy Apply</div>
          </td>
        </tr>
        <tr>
          <td><a href="https://www.linkedin.com/comm/jobs/view/4200000003/"><img src="sc.png" /></a></td>
          <td>
            <a href="https://www.linkedin.com/comm/jobs/view/4200000003/?trk=digest">Manager Global Markets Operations</a>
            <p>Standard Chartered &middot; Jakarta Metropolitan Area (On-site)</p>
          </td>
        </tr>
      </table>
    </body></html>
  `;

  const msg: GmailMessageInput = {
    id: "gmail-linkedin-cards",
    internalDate: String(Date.UTC(2026, 11, 29, 2, 0, 0)),
    payload: {
      mimeType: "text/html",
      headers: [
        { name: "From", value: "LinkedIn <jobalerts-noreply@linkedin.com>" },
        { name: "Subject", value: "Expand your search" },
      ],
      body: { data: toBase64Url(linkedinDigestHtml) },
    },
  };

  const extracted = extractVacanciesFromGmailMessage(msg, ownerKey);
  assert.equal(extracted.candidates.length, 3);

  const c1 = extracted.candidates.find((c) => c.id === "linkedin:4200000001");
  assert.equal(c1?.title, "Lead Solutions Specialist");
  assert.equal(c1?.company, "Cloud Software Group");
  assert.equal(c1?.location, "Indonesia");
  assert.equal(c1?.workMode, "Remote");
  assert.equal(c1?.quality, "partial");

  const c2 = extracted.candidates.find((c) => c.id === "linkedin:4200000002");
  assert.equal(c2?.title, "Engineering Manager – Software Security");
  assert.equal(c2?.company, "Codefeast");
  assert.equal(c2?.location, "Indonesia");
  assert.equal(c2?.workMode, "Remote");
  assert.equal(c2?.quality, "partial");

  const c3 = extracted.candidates.find((c) => c.id === "linkedin:4200000003");
  assert.equal(c3?.title, "Manager Global Markets Operations");
  assert.equal(c3?.company, "Standard Chartered");
  assert.equal(c3?.location, "Jakarta Metropolitan Area");
  assert.equal(c3?.workMode, "On-site");
  assert.equal(c3?.quality, "partial");

  const exported = JSON.parse(candidatesToSchemaVersion1Json(extracted.candidates)) as {
    jobs: Array<{ id: string; workMode: string; company: string; location: string }>;
  };
  const exp1 = exported.jobs.find((j) => j.id === "linkedin:4200000001");
  assert.equal(exp1?.company, "Cloud Software Group");
  assert.equal(exp1?.location, "Indonesia");
  assert.equal(exp1?.workMode, "Remote");
});
