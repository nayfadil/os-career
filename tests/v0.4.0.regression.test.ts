import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  ACTIVE_FUNNEL_STAGES,
  applyImportPreview,
  buildHecaPromptSnapshot,
  getDecisionBand,
  getLocalDateIso,
  isFollowUpOverdue,
  previewFlexibleImport,
  sanitizeHttpsUrlWithInfo,
} from "../src/lib/jobService.ts";
import { INITIAL_WORKSPACE, createEmptyWorkspace } from "../src/lib/seedData.ts";
import {
  LEGACY_KEYS,
  STORAGE_KEY,
  clearPersistedWorkspace,
  loadWorkspace,
  parseAndPreviewBackup,
  saveWorkspace,
  serializeWorkspaceBackup,
} from "../src/lib/storage.ts";
import type { StorageLike } from "../src/lib/storage.ts";
import {
  appendReviewTimeLog,
  collectFrozenTopTen,
  computeTrialMetrics,
  recordTrialBatch,
} from "../src/lib/trialMetrics.ts";
import type { JobOpportunity, TrialState, WorkspaceState } from "../src/types/career.ts";

const QA_JSON_PATH = path.resolve(process.cwd(), "docs/OS-Career-v0.4.0-QA.json");
const QA_JSON_RAW = fs.readFileSync(QA_JSON_PATH, "utf8");

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  public failWrites = false;

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error("QuotaExceededError: simulated storage write failure");
    }
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

test("R01: Start trial with mixed demo and real data preserves real work and excludes fixtures from metrics", () => {
  const ws: WorkspaceState = structuredClone(INITIAL_WORKSPACE);
  const realJob: JobOpportunity = {
    ...ws.jobs[0],
    id: "real-1",
    title: "Principal Backend Engineer",
    company: "Real Employer",
    eligibility: "eligible",
    score: 88,
    coverage: 85,
    quality: "full",
    mock: false,
  };
  ws.jobs.push(realJob);

  // Confirm sample job removal preserves real jobs
  const afterTrialStartJobs = ws.jobs.filter((j) => !j.mock);
  assert.equal(afterTrialStartJobs.length, 1);
  assert.equal(afterTrialStartJobs[0].id, "real-1");

  // Even if mock jobs were still present, frozen cohort and trial batch exclude fixtures
  const frozen = collectFrozenTopTen(ws.jobs, [], 1, "2026-12-28T09:00:00Z");
  assert.equal(frozen.length, 1);
  assert.equal(frozen[0].jobId, "real-1");
});

test("R02: Import companion QA file twice yields 6 distinct jobs, unchanged replay, and zero duplicate events", () => {
  const firstPreview = previewFlexibleImport(QA_JSON_RAW, [], "OS-Career-v0.4.0-QA.json", "2026-12-28T09:00:00Z");
  assert.equal(firstPreview.canCommit, true);
  assert.equal(firstPreview.counts.new, 6);
  assert.equal(firstPreview.counts.changed, 0);
  assert.equal(firstPreview.counts.rejected, 0);
  assert.equal(firstPreview.counts.conflict, 0);

  const firstCommit = applyImportPreview([], firstPreview, 1, "2026-12-28T09:00:00Z");
  assert.equal(firstCommit.nextJobs.length, 6);
  assert.equal(firstCommit.added, 6);

  const secondPreview = previewFlexibleImport(
    QA_JSON_RAW,
    firstCommit.nextJobs,
    "OS-Career-v0.4.0-QA.json",
    "2026-12-28T09:05:00Z"
  );
  assert.equal(secondPreview.canCommit, true);
  assert.equal(secondPreview.counts.new, 0);
  assert.equal(secondPreview.counts.changed, 0);
  assert.equal(secondPreview.counts.unchanged, 6);

  const secondCommit = applyImportPreview(
    firstCommit.nextJobs,
    secondPreview,
    1,
    "2026-12-28T09:05:00Z"
  );
  assert.equal(secondCommit.nextJobs.length, 6);
  assert.equal(secondCommit.unchanged, 6);
  for (const job of secondCommit.nextJobs) {
    assert.equal(job.stageHistory.length, 1, `Duplicate stage history on ${job.id}`);
  }
});

test("R03: Eligibility, quality, and boundary cases allow only qa-01 into Strong fit", () => {
  const preview = previewFlexibleImport(QA_JSON_RAW, [], "QA");
  const { nextJobs } = applyImportPreview([], preview, 1);
  const bands = Object.fromEntries(nextJobs.map((j) => [j.id, getDecisionBand(j)]));

  assert.equal(bands["qa-01"], "strong"); // full, eligible, score 80, coverage 70
  assert.equal(bands["qa-02"], "review"); // unknown eligibility
  assert.equal(bands["qa-03"], "ineligible"); // ineligible always wins despite 96/98
  assert.equal(bands["qa-04"], "review"); // partial quality
  assert.equal(bands["qa-05"], "review"); // coverage 69 (< 70) despite score 99
  assert.equal(bands["qa-06"], "unassessed"); // unavailable, null score

  const strongOnly = nextJobs.filter((j) => getDecisionBand(j) === "strong").map((j) => j.id);
  assert.deepEqual(strongOnly, ["qa-01"]);
});

test("R04: Shortlist qa-01, add notes, date, feedback, then enrich preserves all personal fields and event order", () => {
  const p1 = previewFlexibleImport(QA_JSON_RAW, [], "QA", "2026-12-28T08:00:00Z");
  const { nextJobs } = applyImportPreview([], p1, 1, "2026-12-28T08:00:00Z");

  const mutated = nextJobs.map((j) =>
    j.id === "qa-01"
      ? {
          ...j,
          stage: "shortlisted" as const,
          stageHistory: [
            ...j.stageHistory,
            {
              id: "sh-user-1",
              fromStage: "discovered" as const,
              toStage: "shortlisted" as const,
              at: "2026-12-28T08:30:00Z",
              note: "Confirmed strong Java match",
            },
          ],
          notes: "Ask about Kuala Lumpur relocation package",
          followUp: "2026-12-30",
          feedback: "Relevant" as const,
        }
      : j
  );

  // Enrich qa-01 with updated summary and salary
  const enrichedPayload = JSON.stringify({
    schemaVersion: 1,
    jobs: [
      {
        id: "qa-01",
        title: "QA 01 · Java Technical Lead",
        company: "Synthetic Employer 1",
        location: "Kuala Lumpur",
        source: "Manual",
        url: "https://example.com/jobs/qa-01",
        workMode: "Onsite",
        salary: "MYR 20,000/month",
        experienceLevel: "8+ years",
        postedAt: "2026-12-28",
        quality: "full",
        eligibility: "eligible",
        score: 84,
        coverage: 78,
        profileRevision: 1,
        summary: "Enriched full description with team mentoring details.",
        requirements: [{ label: "Spring Boot", status: "match", evidence: "Verified" }],
        recommendation: "Updated recommendation after enrichment.",
        mock: true,
      },
    ],
  });

  const p2 = previewFlexibleImport(enrichedPayload, mutated, "Enrichment", "2026-12-28T09:00:00Z");
  assert.equal(p2.counts.changed, 1);
  const { nextJobs: afterEnrich } = applyImportPreview(mutated, p2, 1, "2026-12-28T09:00:00Z");
  const qa01 = afterEnrich.find((j) => j.id === "qa-01")!;

  assert.equal(qa01.stage, "shortlisted");
  assert.equal(qa01.notes, "Ask about Kuala Lumpur relocation package");
  assert.equal(qa01.followUp, "2026-12-30");
  assert.equal(qa01.feedback, "Relevant");
  assert.equal(qa01.stageHistory.length, 2);
  assert.equal(qa01.stageHistory[1].id, "sh-user-1");
  assert.equal(qa01.salary, "MYR 20,000/month");
  assert.equal(qa01.analysisHistory?.length, 1);
  assert.equal(qa01.analysisHistory?.[0].score, 80);
});

test("R05: Change evidence (Profile Rev 2), replay old batch keeps stale, fresh Rev 2 analysis clears only that job", () => {
  const p1 = previewFlexibleImport(QA_JSON_RAW, [], "QA");
  const { nextJobs } = applyImportPreview([], p1, 1);

  // Simulate profile evidence edit -> Rev 2, all scored jobs marked stale
  const profileRev = 2;
  const staleJobs = nextJobs.map((j) => (j.score !== null ? { ...j, stale: true } : j));

  // Replay unchanged old batch -> stale must NOT clear
  const replayPreview = previewFlexibleImport(QA_JSON_RAW, staleJobs, "Replay");
  assert.equal(replayPreview.counts.unchanged, 6);
  const afterReplay = applyImportPreview(staleJobs, replayPreview, profileRev).nextJobs;
  assert.equal(afterReplay.find((j) => j.id === "qa-01")!.stale, true);
  assert.equal(getDecisionBand(afterReplay.find((j) => j.id === "qa-01")!), "unassessed");

  // Import fresh Rev 2 analysis for qa-01 only
  const freshQa01 = JSON.stringify({
    schemaVersion: 1,
    jobs: [
      {
        id: "qa-01",
        title: "QA 01 · Java Technical Lead",
        company: "Synthetic Employer 1",
        location: "Kuala Lumpur",
        source: "Manual",
        url: "https://example.com/jobs/qa-01",
        quality: "full",
        eligibility: "eligible",
        score: 86,
        coverage: 80,
        profileRevision: 2,
        summary: "Synthetic decision-band test. Never apply.",
        recommendation: "Re-evaluated against Profile Rev 2.",
        mock: true,
      },
    ],
  });

  const pFresh = previewFlexibleImport(freshQa01, afterReplay, "Rev 2 refresh");
  const afterFresh = applyImportPreview(afterReplay, pFresh, profileRev).nextJobs;

  assert.equal(afterFresh.find((j) => j.id === "qa-01")!.stale, false);
  assert.equal(getDecisionBand(afterFresh.find((j) => j.id === "qa-01")!), "strong");
  assert.equal(afterFresh.find((j) => j.id === "qa-02")!.stale, true);
});

test("R06: Invalid JSON, conflicting identifiers, and bad TSV row are rejected without mutating state", () => {
  const p1 = previewFlexibleImport(QA_JSON_RAW, [], "QA");
  const { nextJobs } = applyImportPreview([], p1, 1);

  // Invalid JSON
  const badJson = previewFlexibleImport("{ broken json", nextJobs, "Bad JSON");
  assert.equal(badJson.canCommit, false);
  assert.equal(badJson.counts.rejected, 1);

  // Conflicting identifier: ID matches qa-01 while URL matches qa-02
  const conflictJson = JSON.stringify({
    schemaVersion: 1,
    jobs: [
      {
        id: "qa-01",
        title: "Conflict test",
        company: "Synthetic Employer 1",
        location: "Kuala Lumpur",
        source: "Manual",
        url: "https://example.com/jobs/qa-02",
        quality: "full",
      },
    ],
  });
  const conflictPreview = previewFlexibleImport(conflictJson, nextJobs, "Conflict");
  assert.equal(conflictPreview.canCommit, false);
  assert.equal(conflictPreview.counts.conflict, 1);
  assert.throws(() => applyImportPreview(nextJobs, conflictPreview, 1));

  // Bad TSV row (missing company on row 2)
  const badTsv = "title\tcompany\tlocation\turl\nGood Role\tGood Co\tKL\thttps://example.com/1\nMissing Co\t\tKL\thttp://insecure.example.com";
  const tsvPreview = previewFlexibleImport(badTsv, nextJobs, "Bad TSV");
  assert.equal(tsvPreview.canCommit, false);
  assert.equal(tsvPreview.counts.rejected, 1);
});

test("R07: Export backup, restore into fresh storage, and reload preserves equivalent data without reintroducing samples", () => {
  const original = createEmptyWorkspace();
  original.cleared = false;
  original.profile.name = "Test Candidate";
  original.profile.revision = 3;
  original.jobs = [
    {
      ...INITIAL_WORKSPACE.jobs[1],
      id: "real-restore-1",
      mock: false,
      notes: "Restored note",
    },
  ];

  const backupJson = serializeWorkspaceBackup(original);
  const preview = parseAndPreviewBackup(backupJson);
  assert.equal(preview.candidateName, "Test Candidate");
  assert.equal(preview.profileRevision, 3);
  assert.equal(preview.realJobs, 1);
  assert.equal(preview.sampleJobs, 0);

  // Fresh browser profile storage
  const freshStorage = new MemoryStorage();
  const writeErr = saveWorkspace(preview.workspace, freshStorage);
  assert.equal(writeErr, null);

  const reloaded = loadWorkspace(freshStorage);
  assert.equal(reloaded.error, null);
  assert.equal(reloaded.state.jobs.length, 1);
  assert.equal(reloaded.state.jobs[0].id, "real-restore-1");
  assert.equal(reloaded.state.jobs[0].notes, "Restored note");
  assert.equal(reloaded.state.jobs.some((j) => j.mock), false);
});

test("R08: Malformed backup, job-only file in restore, storage write failure, and legacy key non-resurrection", () => {
  // Reject malformed JSON and job-only batch in backup restore
  assert.throws(() => parseAndPreviewBackup("{bad"));
  assert.throws(() => parseAndPreviewBackup(QA_JSON_RAW), /job-only import batch/i);

  // Simulated write failure keeps last good persisted workspace intact
  const storage = new MemoryStorage();
  const goodWs = createEmptyWorkspace();
  goodWs.profile.name = "Good Persisted";
  assert.equal(saveWorkspace(goodWs, storage), null);

  storage.failWrites = true;
  const modifiedWs = structuredClone(goodWs);
  modifiedWs.profile.name = "Should Not Persist";
  const err = saveWorkspace(modifiedWs, storage);
  assert.ok(err && err.includes("previous persisted workspace"));

  storage.failWrites = false;
  const recovered = loadWorkspace(storage);
  assert.equal(recovered.state.profile.name, "Good Persisted");

  // Corrupted read must NOT load sample data silently
  storage.setItem(STORAGE_KEY, "{corrupt_json");
  const corruptLoad = loadWorkspace(storage);
  assert.ok(corruptLoad.error);
  assert.equal(corruptLoad.corruptedRaw, "{corrupt_json");
  assert.equal(corruptLoad.state.jobs.length, 0);

  // Clearing workspace removes legacy keys so reload stays empty
  storage.setItem(LEGACY_KEYS[0], JSON.stringify(INITIAL_WORKSPACE));
  clearPersistedWorkspace(storage);
  assert.equal(storage.getItem(LEGACY_KEYS[0]), null);
  const afterClearReload = loadWorkspace(storage);
  assert.equal(afterClearReload.state.jobs.length, 0);
});

test("R09: Tracking params stripped, unsafe schemes rejected, and Heca brief excludes private notes", () => {
  const tracked = sanitizeHttpsUrlWithInfo(
    "https://careers.example.com/jobs/123?jobId=abc&utm_source=email&token=secret_tok_999&auth=xyz"
  );
  assert.equal(tracked.url, "https://careers.example.com/jobs/123?jobId=abc");
  assert.equal(tracked.url?.includes("secret_tok_999"), false);
  assert.equal(tracked.fallbackWarning, false);

  const genericFallback = sanitizeHttpsUrlWithInfo(
    "https://portal.example.com/jobs?trk=12345&session=abc"
  );
  assert.equal(genericFallback.url, "https://portal.example.com/jobs");
  assert.equal(genericFallback.fallbackWarning, true);

  assert.equal(sanitizeHttpsUrlWithInfo("javascript:alert(1)").url, null);
  assert.equal(sanitizeHttpsUrlWithInfo("http://insecure.example.com/job/1").url, null);
  assert.equal(sanitizeHttpsUrlWithInfo("https://user:pass@example.com/job/1").url, null);

  // Heca snapshot excludes private profile notes and private job notes
  const profile = structuredClone(INITIAL_WORKSPACE.profile);
  profile.notes = "PRIVATE_SECRET_NOTE_DO_NOT_LEAK";
  const job = { ...INITIAL_WORKSPACE.jobs[0], notes: "PRIVATE_JOB_NOTE_DO_NOT_LEAK" };
  const brief = buildHecaPromptSnapshot(profile, job);
  assert.equal(brief.includes("PRIVATE_SECRET_NOTE_DO_NOT_LEAK"), false);
  assert.equal(brief.includes("PRIVATE_JOB_NOTE_DO_NOT_LEAK"), false);
});

test("R10: Local midnight crossover in Asia/Kuala_Lumpur and closed applications excluded from overdue", () => {
  // 2026-12-28T15:59:00Z is 2026-12-28 23:59 in Asia/Kuala_Lumpur (UTC+8)
  const beforeMidnight = getLocalDateIso("Asia/Kuala_Lumpur", new Date("2026-12-28T15:59:00Z"));
  assert.equal(beforeMidnight, "2026-12-28");
  assert.equal(isFollowUpOverdue("2026-12-28", beforeMidnight), false);

  // 2026-12-28T16:01:00Z is 2026-12-29 00:01 in Asia/Kuala_Lumpur (next local day)
  const afterMidnight = getLocalDateIso("Asia/Kuala_Lumpur", new Date("2026-12-28T16:01:00Z"));
  assert.equal(afterMidnight, "2026-12-29");
  assert.equal(isFollowUpOverdue("2026-12-28", afterMidnight), true);

  // Closed application with past follow-up is excluded from active overdue count
  const closedJob = { ...INITIAL_WORKSPACE.jobs[2], stage: "rejected" as const, followUp: "2026-12-27" };
  const activeOverdue = [closedJob].filter(
    (j) => ACTIVE_FUNNEL_STAGES.includes(j.stage) && isFollowUpOverdue(j.followUp, afterMidnight)
  );
  assert.equal(activeOverdue.length, 0);
});

test("R11: Frozen top-10 cohort stays immutable and trial metric calculations match spec", () => {
  const realJobs: JobOpportunity[] = Array.from({ length: 12 }, (_, i) => ({
    ...INITIAL_WORKSPACE.jobs[1],
    id: `real-job-${i + 1}`,
    title: `Backend Lead ${i + 1}`,
    score: 95 - i,
    coverage: 85,
    eligibility: "eligible",
    quality: "full",
    stage: "discovered",
    feedback: "",
    mock: false,
  }));

  const frozen = collectFrozenTopTen(realJobs, [], 1, "2026-12-28T09:00:00Z");
  assert.equal(frozen.length, 10);

  // Rate 8 relevant, 2 unrated -> pending
  const ratedPartial = realJobs.map((j, idx) =>
    idx < 8 ? { ...j, feedback: "Relevant" as const } : j
  );
  let trial: TrialState = {
    startedAt: "2026-12-28T09:00:00Z",
    batches: [],
    firstSeenQuality: {},
    frozenTopTen: frozen,
    timeLogs: [],
  };

  const pendingMetrics = computeTrialMetrics(ratedPartial, trial);
  assert.equal(pendingMetrics.relevanceStatus, "pending");
  assert.equal(pendingMetrics.frozenRelevantCount, 8);
  assert.equal(pendingMetrics.frozenUnratedCount, 2);
  assert.equal(pendingMetrics.timeSavedDisplay, "Awaiting data");

  // Rate remaining 2 irrelevant -> 8/10 pass, and cohort does not replace them even if scores change
  const ratedAll = ratedPartial.map((j, idx) =>
    idx === 8 || idx === 9
      ? { ...j, feedback: "Not relevant" as const, score: 10 }
      : j
  );
  const frozenAfter = collectFrozenTopTen(ratedAll, frozen, 1);
  assert.deepEqual(
    frozenAfter.map((x) => x.jobId),
    frozen.map((x) => x.jobId)
  );

  // Time saved: 20 manual mins / 10 jobs = 2.0 min/job; 12 assisted mins / 12 jobs = 1.0 min/job -> 50%
  trial = appendReviewTimeLog(trial, { mode: "manual", minutes: 20, uniqueJobsReviewed: 10 });
  trial = appendReviewTimeLog(trial, { mode: "assisted", minutes: 12, uniqueJobsReviewed: 12 });
  trial = recordTrialBatch(trial, {
    alertEmailsExamined: 5,
    extractedLinks: 10,
    confirmedCorrectLinks: 9,
    roles: realJobs.slice(0, 6).map((j) => ({ id: j.id, quality: j.quality, mock: false })),
  });

  const fullMetrics = computeTrialMetrics(ratedAll, trial);
  assert.equal(fullMetrics.relevanceStatus, "pass");
  assert.equal(fullMetrics.relevanceDisplay, "8/10 relevant");
  assert.equal(fullMetrics.timeSavedPct, 50);
  assert.equal(fullMetrics.extractionPrecisionPct, 90);
});
