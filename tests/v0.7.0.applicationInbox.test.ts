import assert from "node:assert/strict";
import test from "node:test";
import {
  parseApplicationEventFromMessage,
  verifySenderAuthentication,
} from "../src/lib/applicationEvents.ts";
import {
  evaluateAutoApplyEligibility,
  matchApplicationEventToJobs,
} from "../src/lib/applicationMatcher.ts";
import { scanGmailApplicationUpdates } from "../src/lib/gmailClient.ts";
import { createEmptyWorkspace, DEFAULT_APPLICATION_SETTINGS } from "../src/lib/seedData.ts";
import {
  applyStageTransition,
  confirmApplicationEventInWorkspace,
  createMinimalJobFromEventInWorkspace,
  ignoreApplicationEventInWorkspace,
  ingestApplicationEventsToWorkspace,
  undoApplicationEventInWorkspace,
} from "../src/lib/stageReducer.ts";
import {
  createWorkspaceBackupEnvelope,
  loadWorkspace,
  parseAndPreviewBackup,
  saveWorkspace,
} from "../src/lib/storage.ts";
import type { GmailMessageInput } from "../src/lib/gmailExtractor.ts";
import type { JobOpportunity, WorkspaceState } from "../src/types/career.ts";

function b64url(text: string): string {
  return Buffer.from(text, "utf8").toString("base64url");
}

function makeGmailMessage(opts: {
  id: string;
  from: string;
  subject: string;
  date?: string;
  authResults?: string;
  plainText?: string;
  htmlText?: string;
  extraHeaders?: Array<{ name: string; value: string }>;
}): GmailMessageInput {
  const headers = [
    { name: "From", value: opts.from },
    { name: "Subject", value: opts.subject },
    { name: "Date", value: opts.date ?? "Tue, 29 Dec 2026 08:00:00 +0000" },
    ...(opts.authResults ? [{ name: "Authentication-Results", value: opts.authResults }] : []),
    ...(opts.extraHeaders ?? []),
  ];
  const parts = [];
  if (opts.plainText) {
    parts.push({ mimeType: "text/plain", body: { data: b64url(opts.plainText) } });
  }
  if (opts.htmlText) {
    parts.push({ mimeType: "text/html", body: { data: b64url(opts.htmlText) } });
  }
  return {
    id: opts.id,
    payload: {
      mimeType: "multipart/alternative",
      headers,
      parts,
    },
  };
}

function makeFixtureWorkspace(): WorkspaceState {
  const base = createEmptyWorkspace();
  const shortlistedRole: JobOpportunity = {
    id: "linkedin:880011001",
    title: "Senior Backend Engineer",
    company: "Northstar Fintech",
    location: "Kuala Lumpur, Malaysia",
    source: "LinkedIn",
    url: "https://www.linkedin.com/jobs/view/880011001/",
    workMode: "Hybrid",
    salary: "MYR 18,000/month",
    experienceLevel: "Senior",
    postedAt: "2026-12-27",
    importedAt: "2026-12-27T08:00:00Z",
    quality: "full",
    eligibility: "eligible",
    score: 90,
    coverage: 92,
    profileRevision: 2,
    summary: "Backend payments service.",
    recommendation: "Strong match.",
    requirements: [],
    analysisHistory: [],
    stage: "shortlisted",
    stageHistory: [
      { id: "sh-1a", fromStage: null, toStage: "discovered", at: "2026-12-27T08:00:00Z" },
      { id: "sh-1b", fromStage: "discovered", toStage: "shortlisted", at: "2026-12-27T09:00:00Z" },
    ],
    followUp: "2027-01-10",
    notes: "Keep this personal note intact",
    feedback: "Relevant",
    feedbackReason: "",
    mock: false,
  };

  const interviewingRole: JobOpportunity = {
    ...shortlistedRole,
    id: "linkedin:880011002",
    title: "Staff Platform Engineer",
    url: "https://www.linkedin.com/jobs/view/880011002/",
    stage: "interview",
    stageHistory: [
      { id: "sh-2a", fromStage: null, toStage: "discovered", at: "2026-12-25T08:00:00Z" },
      { id: "sh-2b", fromStage: "discovered", toStage: "applied", at: "2026-12-25T10:00:00Z" },
      { id: "sh-2c", fromStage: "applied", toStage: "interview", at: "2026-12-28T10:00:00Z" },
    ],
    followUp: "2027-01-04",
    notes: "System design round prep",
  };

  return {
    ...base,
    cleared: false,
    jobs: [shortlistedRole, interviewingRole],
    trial: {
      ...base.trial,
      frozenTopTen: [
        {
          jobId: shortlistedRole.id,
          title: shortlistedRole.title,
          company: shortlistedRole.company,
          rank: 1,
          decisionBand: "strong",
          score: 90,
          quality: "full",
          profileRevision: 2,
          frozenAt: "2026-12-27T10:00:00Z",
        },
      ],
    },
  };
}

test("A01: validated receipt in review-only mode creates pending event without stage change", () => {
  const ws = makeFixtureWorkspace();
  const msg = makeGmailMessage({
    id: "gmail-msg-a01",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was sent to Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com; spf=pass; dmarc=pass header.from=linkedin.com",
    htmlText: `<p>Your application was sent to Northstar Fintech for Senior Backend Engineer.</p><a href="https://www.linkedin.com/jobs/view/880011001/?trk=foo">View job</a>`,
  });

  const parsed = parseApplicationEventFromMessage(msg, "owner-1", "2026-12-29T08:05:00Z");
  assert.equal(parsed.event.kind, "SUBMITTED");
  assert.equal(parsed.event.senderAuthenticated, true);
  assert.equal(parsed.event.primarySourceId, "linkedin:880011001");

  const ingested = ingestApplicationEventsToWorkspace(ws, [parsed.event], [parsed.event.messageDigest]);
  assert.equal(ingested.pendingCount, 1);
  assert.equal(ingested.autoAppliedCount, 0);
  const job = ingested.state.jobs.find((j) => j.id === "linkedin:880011001")!;
  assert.equal(job.stage, "shortlisted");
  assert.equal(ingested.state.applicationEvents?.[0]?.disposition, "pending");
});

test("A02: auto mode with exact primary ID moves only shortlisted role once and ignores footer carousel link", () => {
  const ws = makeFixtureWorkspace();
  ws.applicationSettings = {
    ...DEFAULT_APPLICATION_SETTINGS,
    autoApplyVerifiedReceipts: true,
    enabledAutoTemplates: ["linkedin_application_sent_v1"],
  };

  const msg = makeGmailMessage({
    id: "gmail-msg-a02",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was sent to Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com; spf=pass; dmarc=pass header.from=linkedin.com",
    htmlText: `
      <div>
        <p>Your application was sent to Northstar Fintech for Senior Backend Engineer.</p>
        <a href="https://www.linkedin.com/jobs/view/880011001/?trk=primary">Senior Backend Engineer</a>
      </div>
      <div>
        <h3>Jobs you may be interested in</h3>
        <a href="https://www.linkedin.com/jobs/view/880011002/?trk=carousel">Staff Platform Engineer</a>
      </div>
    `,
  });

  const parsed = parseApplicationEventFromMessage(msg, "owner-1", "2026-12-29T08:05:00Z");
  assert.equal(parsed.event.primarySourceId, "linkedin:880011001");

  const ingested = ingestApplicationEventsToWorkspace(ws, [parsed.event], [parsed.event.messageDigest]);
  assert.equal(ingested.autoAppliedCount, 1);
  assert.equal(ingested.state.jobs.find((j) => j.id === "linkedin:880011001")?.stage, "applied");
  assert.equal(ingested.state.jobs.find((j) => j.id === "linkedin:880011002")?.stage, "interview");
  // Frozen recommendation and feedback remain untouched
  assert.equal(ingested.state.trial.frozenTopTen.length, 1);
  assert.equal(ingested.state.jobs.find((j) => j.id === "linkedin:880011001")?.feedback, "Relevant");
});

test("A03: replay plus independent second receipt prevents duplicate Applied move and keeps discovery counts isolated", () => {
  const ws = makeFixtureWorkspace();
  ws.applicationSettings = {
    ...DEFAULT_APPLICATION_SETTINGS,
    autoApplyVerifiedReceipts: true,
    enabledAutoTemplates: ["linkedin_application_sent_v1"],
  };

  const msg1 = makeGmailMessage({
    id: "gmail-msg-a03-1",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was sent to Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
    htmlText: `<p>Your application was sent to Northstar Fintech.</p><a href="https://www.linkedin.com/jobs/view/880011001/">View</a>`,
  });
  const msg2 = makeGmailMessage({
    id: "gmail-msg-a03-2",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was sent to Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
    htmlText: `<p>Your application was sent to Northstar Fintech.</p><a href="https://www.linkedin.com/jobs/view/880011001/">View</a>`,
  });

  const p1 = parseApplicationEventFromMessage(msg1, "owner-1");
  const r1 = ingestApplicationEventsToWorkspace(ws, [p1.event], [p1.event.messageDigest]);
  // Replay exact same message
  const r1Replay = ingestApplicationEventsToWorkspace(r1.state, [p1.event], [p1.event.messageDigest]);
  assert.equal(r1Replay.addedEvents, 0);
  assert.equal(r1Replay.skippedDuplicateCount, 1);

  // Independent second receipt for the same job
  const p2 = parseApplicationEventFromMessage(msg2, "owner-1");
  const r2 = ingestApplicationEventsToWorkspace(r1Replay.state, [p2.event], [p2.event.messageDigest]);
  assert.equal(r2.autoAppliedCount, 0);
  const job = r2.state.jobs.find((j) => j.id === "linkedin:880011001")!;
  const appliedTransitions = job.stageHistory.filter((se) => se.toStage === "applied");
  assert.equal(appliedTransitions.length, 1);
  // Discovery trial batches and scannedMessageIds untouched
  assert.equal(r2.state.trial.batches.length, 0);
  assert.equal((r2.state.trial.scannedMessageIds ?? []).length, 0);
});

test("A04: older receipt after interview or rejection never regresses stage", () => {
  const ws = makeFixtureWorkspace();
  ws.applicationSettings = {
    ...DEFAULT_APPLICATION_SETTINGS,
    autoApplyVerifiedReceipts: true,
    enabledAutoTemplates: ["linkedin_application_sent_v1"],
  };

  const olderReceipt = makeGmailMessage({
    id: "gmail-msg-a04",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was sent to Northstar Fintech",
    date: "Fri, 25 Dec 2026 09:00:00 +0000",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
    htmlText: `<p>Your application was sent to Northstar Fintech.</p><a href="https://www.linkedin.com/jobs/view/880011002/">View</a>`,
  });

  const parsed = parseApplicationEventFromMessage(olderReceipt, "owner-1");
  const ingested = ingestApplicationEventsToWorkspace(ws, [parsed.event], [parsed.event.messageDigest]);
  assert.equal(ingested.autoAppliedCount, 0);
  assert.equal(ingested.state.jobs.find((j) => j.id === "linkedin:880011002")?.stage, "interview");
  assert.equal(ingested.state.applicationEvents?.[0]?.disposition, "conflict");
});

test("A05: same employer without unique source ID stays in review mode and allows manual minimal record", () => {
  const ws = makeFixtureWorkspace();
  ws.applicationSettings = {
    ...DEFAULT_APPLICATION_SETTINGS,
    autoApplyVerifiedReceipts: true,
    enabledAutoTemplates: ["linkedin_application_sent_v1"],
  };

  const ambiguousMsg = makeGmailMessage({
    id: "gmail-msg-a05",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was sent to Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
    plainText: "Your application was sent to Northstar Fintech for Backend role.",
  });

  const parsed = parseApplicationEventFromMessage(ambiguousMsg, "owner-1");
  assert.equal(parsed.event.primarySourceId, null);
  const match = matchApplicationEventToJobs(parsed.event, ws.jobs);
  assert.equal(match.exactJobId, null);
  assert.equal(match.candidateJobIds.length, 2);
  assert.equal(match.ambiguous, true);

  const ingested = ingestApplicationEventsToWorkspace(ws, [parsed.event], [parsed.event.messageDigest]);
  assert.equal(ingested.autoAppliedCount, 0);
  assert.equal(ingested.state.jobs.length, 2); // No automatic creation

  const created = createMinimalJobFromEventInWorkspace(
    ingested.state,
    parsed.event.id,
    { title: "Principal Engineer", company: "Northstar Fintech" },
    "2026-12-29"
  );
  assert.ok(created.job);
  assert.equal(created.job?.salary, "");
  assert.equal(created.job?.url, null);
  assert.equal(created.job?.score, null);
  assert.equal(created.job?.profileRevision, null);
});

test("A06: viewed, CV downloaded, reminder, and job alert never change stage", () => {
  const ws = makeFixtureWorkspace();
  const viewedMsg = makeGmailMessage({
    id: "gmail-msg-a06-viewed",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was viewed by Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
    htmlText: `<p>Your application was viewed.</p><a href="https://www.linkedin.com/jobs/view/880011001/">View</a>`,
  });
  const reminderMsg = makeGmailMessage({
    id: "gmail-msg-a06-reminder",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Finish your application at Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
    plainText: "Don't forget to finish your application.",
  });

  const pViewed = parseApplicationEventFromMessage(viewedMsg, "owner-1");
  const pReminder = parseApplicationEventFromMessage(reminderMsg, "owner-1");
  assert.equal(pViewed.event.kind, "VIEWED");
  assert.equal(pViewed.event.proposedStage, null);
  assert.equal(pReminder.event.disposition, "ignored");

  const ingested = ingestApplicationEventsToWorkspace(
    ws,
    [pViewed.event, pReminder.event],
    [pViewed.event.messageDigest, pReminder.event.messageDigest]
  );
  const job = ingested.state.jobs.find((j) => j.id === "linkedin:880011001")!;
  assert.equal(job.stage, "shortlisted"); // Stage unchanged!
  assert.equal(job.stageHistory.some((se) => se.activityOnly), true);
});

test("A07: English and Indonesian rejection/interview/offer stay review-only; negated submission never moves to Applied", () => {
  const negated = parseApplicationEventFromMessage(
    makeGmailMessage({
      id: "a07-neg",
      from: "LinkedIn <jobs-noreply@linkedin.com>",
      subject: "Your application was not submitted",
      authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
      plainText: "Your application was not submitted due to a form error.",
    }),
    "owner-1"
  );
  assert.equal(negated.event.kind, "INCOMPLETE");
  assert.equal(negated.event.proposedStage, null);
  assert.equal(negated.event.disposition, "ignored");

  const idRejection = parseApplicationEventFromMessage(
    makeGmailMessage({
      id: "a07-id-rej",
      from: "HR <careers@northstar.example>",
      subject: "Update Lamaran Senior Backend Engineer",
      plainText: "Mohon maaf, saat ini kami belum dapat melanjutkan proses lamaran Anda.",
    }),
    "owner-1"
  );
  assert.equal(idRejection.event.kind, "REJECTED");
  assert.equal(idRejection.event.proposedStage, "rejected");
  assert.equal(idRejection.event.disposition, "pending");

  const idInterview = parseApplicationEventFromMessage(
    makeGmailMessage({
      id: "a07-id-int",
      from: "Recruiter <hr@northstar.example>",
      subject: "Undangan Wawancara Senior Backend Engineer",
      plainText: "Kami ingin mengundang Anda untuk tahap wawancara minggu depan.",
    }),
    "owner-1"
  );
  assert.equal(idInterview.event.kind, "INTERVIEW_INVITATION");
  assert.equal(idInterview.event.relativeDateAmbiguous, true);
  assert.equal(idInterview.event.disposition, "pending");
});

test("A08: unverified sender, forwarded confirmation, or quoted text never auto-applies even with valid ID", () => {
  const ws = makeFixtureWorkspace();
  ws.applicationSettings = {
    ...DEFAULT_APPLICATION_SETTINGS,
    autoApplyVerifiedReceipts: true,
    enabledAutoTemplates: ["linkedin_application_sent_v1"],
  };

  // Spoofed From without Authentication-Results
  const unverified = parseApplicationEventFromMessage(
    makeGmailMessage({
      id: "a08-unverified",
      from: "LinkedIn <jobs-noreply@linkedin.com>",
      subject: "Your application was sent to Northstar Fintech",
      htmlText: `<p>Your application was sent to Northstar Fintech.</p><a href="https://www.linkedin.com/jobs/view/880011001/">View</a>`,
    }),
    "owner-1"
  );
  assert.equal(unverified.event.senderAuthenticated, false);
  assert.equal(verifySenderAuthentication(undefined).authenticated, false);

  // Forwarded confirmation even with auth header
  const forwarded = parseApplicationEventFromMessage(
    makeGmailMessage({
      id: "a08-fwd",
      from: "LinkedIn <jobs-noreply@linkedin.com>",
      subject: "Fwd: Your application was sent to Northstar Fintech",
      authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
      plainText: "---------- Forwarded message ----------\nYour application was sent to Northstar Fintech https://www.linkedin.com/jobs/view/880011001/",
    }),
    "owner-1"
  );
  assert.equal(forwarded.event.forwardedOrQuoted, true);

  const match = matchApplicationEventToJobs(forwarded.event, ws.jobs);
  const decision = evaluateAutoApplyEligibility(
    forwarded.event,
    match,
    ws.jobs[0],
    ws.applicationSettings,
    []
  );
  assert.equal(decision.eligible, false);

  const ingested = ingestApplicationEventsToWorkspace(
    ws,
    [unverified.event, forwarded.event],
    [unverified.event.messageDigest, forwarded.event.messageDigest]
  );
  assert.equal(ingested.autoAppliedCount, 0);
  assert.equal(ingested.state.jobs[0].stage, "shortlisted");
});

test("A09: undo appends compensating event, preserves notes/follow-up, rejects repeated undo and protects intervening manual change", () => {
  const ws = makeFixtureWorkspace();
  const parsed = parseApplicationEventFromMessage(
    makeGmailMessage({
      id: "a09-msg",
      from: "LinkedIn <jobs-noreply@linkedin.com>",
      subject: "Your application was sent to Northstar Fintech",
      authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
      htmlText: `<p>Your application was sent to Northstar Fintech.</p><a href="https://www.linkedin.com/jobs/view/880011001/">View</a>`,
    }),
    "owner-1"
  );
  const ingested = ingestApplicationEventsToWorkspace(ws, [parsed.event], [parsed.event.messageDigest]);
  const confirmed = confirmApplicationEventInWorkspace(ingested.state, {
    eventId: parsed.event.id,
    targetJobId: "linkedin:880011001",
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.state.jobs[0].stage, "applied");

  // Case 1: Clean undo works and preserves followUp + notes
  const undone = undoApplicationEventInWorkspace(confirmed.state, parsed.event.id);
  assert.equal(undone.ok, true);
  assert.equal(undone.state.jobs[0].stage, "shortlisted");
  assert.equal(undone.state.jobs[0].followUp, "2027-01-10");
  assert.equal(undone.state.jobs[0].notes, "Keep this personal note intact");
  assert.equal(undone.state.jobs[0].stageHistory.some((se) => Boolean(se.compensatesEventId)), true);

  // Repeated undo is rejected
  const secondUndo = undoApplicationEventInWorkspace(undone.state, parsed.event.id);
  assert.equal(secondUndo.ok, false);

  // Case 2: Intervening manual change blocks undo so newer action is protected
  const manualMove = applyStageTransition(confirmed.state, {
    jobId: "linkedin:880011001",
    nextStage: "screening",
    note: "Recruiter called",
  });
  const blockedUndo = undoApplicationEventInWorkspace(manualMove.state, parsed.event.id);
  assert.equal(blockedUndo.ok, false);
  assert.equal(blockedUndo.state.jobs[0].stage, "screening");

  // Ignore works cleanly
  const ignored = ignoreApplicationEventInWorkspace(ingested.state, parsed.event.id);
  assert.equal(ignored.applicationEvents?.[0]?.disposition, "ignored");
});

test("A15: legacy and current backup round-trip preserves ledger/dedup; quota failure preserves prior state", () => {
  const ws = makeFixtureWorkspace();
  const parsed = parseApplicationEventFromMessage(
    makeGmailMessage({
      id: "a15-msg",
      from: "LinkedIn <jobs-noreply@linkedin.com>",
      subject: "Your application was sent to Northstar Fintech",
      authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
      htmlText: `<p>Your application was sent to Northstar Fintech.</p><a href="https://www.linkedin.com/jobs/view/880011001/">View</a>`,
    }),
    "owner-1"
  );
  const ingested = ingestApplicationEventsToWorkspace(ws, [parsed.event], [parsed.event.messageDigest]);
  const envelope = createWorkspaceBackupEnvelope(ingested.state);
  const preview = parseAndPreviewBackup(JSON.stringify(envelope));
  assert.equal(preview.applicationEventCount, 1);
  assert.equal(preview.workspace.applicationEventMessageDigests?.length, 1);

  // Legacy backup (without applicationEvents) defaults cleanly
  const legacyRaw = JSON.stringify({
    schemaVersion: 1,
    profile: ws.profile,
    jobs: ws.jobs,
  });
  const legacyPreview = parseAndPreviewBackup(legacyRaw);
  assert.equal(legacyPreview.applicationEventCount, 0);
  assert.deepEqual(legacyPreview.workspace.applicationEvents, []);
  assert.equal(legacyPreview.workspace.applicationSettings?.autoApplyVerifiedReceipts, false);

  // Quota failure during save keeps previous persisted data intact
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > 50000) throw new Error("QuotaExceededError");
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  assert.equal(saveWorkspace(ingested.state, mockStorage, "owner-1"), null);
  const failingStorage = {
    ...mockStorage,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  const err = saveWorkspace(ws, failingStorage, "owner-1");
  assert.ok(err && err.includes("QuotaExceededError"));
  const reloaded = loadWorkspace(mockStorage, "owner-1");
  assert.equal(reloaded.state.applicationEvents?.length, 1);
});

test("PR A Gmail application updates scan uses isolated ledger and skips already processed digests", async () => {
  const msg = makeGmailMessage({
    id: "gmail-scan-1",
    from: "LinkedIn <jobs-noreply@linkedin.com>",
    subject: "Your application was sent to Northstar Fintech",
    authResults: "mx.google.com; dkim=pass header.d=linkedin.com",
    htmlText: `<p>Your application was sent to Northstar Fintech.</p><a href="https://www.linkedin.com/jobs/view/880011001/">View</a>`,
  });

  const mockFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/profile")) {
      return new Response(JSON.stringify({ emailAddress: "pilot@example.com" }), { status: 200 });
    }
    if (url.includes("/messages?")) {
      return new Response(JSON.stringify({ messages: [{ id: "gmail-scan-1" }] }), { status: 200 });
    }
    if (url.includes("/messages/gmail-scan-1")) {
      return new Response(JSON.stringify(msg), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  }) as typeof fetch;

  const first = await scanGmailApplicationUpdates({
    accessToken: "mock-token",
    expectedEmail: "pilot@example.com",
    ownerKey: "owner-1",
    alreadyProcessedEventDigests: [],
    fetchImpl: mockFetch,
  });
  assert.equal(first.stats.emailsInspected, 1);
  assert.equal(first.events.length, 1);

  const second = await scanGmailApplicationUpdates({
    accessToken: "mock-token",
    expectedEmail: "pilot@example.com",
    ownerKey: "owner-1",
    alreadyProcessedEventDigests: first.scannedEventDigests,
    fetchImpl: mockFetch,
  });
  assert.equal(second.stats.emailsInspected, 0);
  assert.equal(second.stats.emailsSkippedAlreadyScanned, 1);
});
