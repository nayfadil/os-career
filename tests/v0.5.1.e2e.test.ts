import assert from "node:assert/strict";
import test from "node:test";
import {
  applyImportPreview,
  buildHecaPromptSnapshot,
  buildJobDiscoveryPrompt,
  getProfileCompleteness,
  previewFlexibleImport,
} from "../src/lib/jobService.ts";
import { selectRecommendations } from "../src/lib/roleClassifier.ts";
import { INITIAL_WORKSPACE, createEmptyWorkspace } from "../src/lib/seedData.ts";
import {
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
import type { CandidateProfile, WorkspaceState } from "../src/types/career.ts";

class IsolatedStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

test("E01, E02, E24: Profile completeness, Copy for Heca privacy, and sample evidence exclusion", () => {
  const empty = createEmptyWorkspace().profile;
  const incomplete = getProfileCompleteness(empty);
  assert.equal(incomplete.isComplete, false);
  assert.ok(incomplete.missingFields.length >= 5);

  // Unconfirmed starter sample evidence MUST NOT leak into Copy for Heca
  const starterProfile: CandidateProfile = structuredClone(INITIAL_WORKSPACE.profile);
  starterProfile.notes = "SECRET_PRIVATE_NOTE_XYZ";
  const starterBrief = buildHecaPromptSnapshot(starterProfile);
  assert.equal(starterBrief.includes("SECRET_PRIVATE_NOTE_XYZ"), false);
  assert.equal(starterBrief.includes("Sample starter profile"), false);
  assert.equal(starterBrief.includes("No confirmed candidate evidence recorded yet"), true);

  // Confirmed profile with verified evidence
  const confirmedProfile: CandidateProfile = {
    ...starterProfile,
    pay: "MYR 20,000/month",
    revision: 2,
    sampleConfirmed: true,
    evidenceItems: [
      {
        id: "real-ev-1",
        category: "Technical",
        title: "Distributed Java payment gateway",
        detail: "Architected high-throughput Spring Boot settlement services.",
        source: "Confirmed candidate profile",
        verifiedAt: "2026-12-28",
        mock: false,
      },
    ],
  };

  assert.equal(getProfileCompleteness(confirmedProfile).isComplete, true);

  const briefWithComp = buildHecaPromptSnapshot(confirmedProfile, null, {
    includeCompensation: true,
  });
  assert.equal(briefWithComp.includes("Profile revision: 2"), true);
  assert.equal(briefWithComp.includes("Distributed Java payment gateway"), true);
  assert.equal(briefWithComp.includes("MYR 20,000/month"), true);
  assert.equal(briefWithComp.includes("SECRET_PRIVATE_NOTE_XYZ"), false);

  const briefNoComp = buildHecaPromptSnapshot(confirmedProfile, null, {
    includeCompensation: false,
  });
  assert.equal(briefNoComp.includes("MYR 20,000/month"), false);
});

test("E03: Job Discovery Prompt includes all required Heca guardrails and approved profile", () => {
  const profile: CandidateProfile = {
    ...structuredClone(INITIAL_WORKSPACE.profile),
    notes: "DO_NOT_EXPORT_PRIVATE_NOTE",
    revision: 3,
    evidenceItems: [
      {
        id: "ev-real",
        category: "Leadership",
        title: "Led 5-engineer backend squad",
        detail: "Owned roadmap, architecture reviews, and production reliability.",
        source: "Confirmed candidate profile",
        verifiedAt: "2026-12-28",
        mock: false,
      },
    ],
  };

  const prompt = buildJobDiscoveryPrompt(profile, { days: 7 });
  assert.equal(prompt.includes("last 7 days"), true);
  assert.equal(prompt.includes("LinkedIn, JobStreet, Indeed, Glassdoor"), true);
  assert.equal(prompt.includes("schemaVersion"), true);
  assert.equal(prompt.includes("profileRevision: 3"), true);
  assert.equal(prompt.includes("Never submit job applications"), true);
  assert.equal(prompt.includes("never modify, archive, label, or delete anything in the inbox"), true);
  assert.equal(prompt.includes("Led 5-engineer backend squad"), true);
  assert.equal(prompt.includes("DO_NOT_EXPORT_PRIVATE_NOTE"), false);
});

test("E14 & E15: Time savings (positive, zero baseline, negative) and separate email vs public discovery metrics", () => {
  const ws = createEmptyWorkspace();
  let trial = ws.trial;

  // Zero baseline -> Awaiting data
  const emptyMetrics = computeTrialMetrics([], trial, "2026-12-28");
  assert.equal(emptyMetrics.timeSavedPct, null);
  assert.equal(emptyMetrics.timeSavedLabel, "Awaiting data");
  assert.equal(emptyMetrics.emailProgressLabel, "Awaiting data");

  // Negative time savings (assisted slower than manual) -> Below target
  let slowTrial = appendReviewTimeLog(trial, { mode: "manual", minutes: 10, uniqueJobsReviewed: 10 });
  slowTrial = appendReviewTimeLog(slowTrial, { mode: "assisted", minutes: 15, uniqueJobsReviewed: 10 });
  const slowMetrics = computeTrialMetrics([], slowTrial, "2026-12-28");
  assert.equal(slowMetrics.timeSavedPct, -50);
  assert.equal(slowMetrics.timeSavedLabel, "Below target");
  assert.equal(slowMetrics.timeSavedDisplay.includes("slower than manual baseline"), true);

  // Positive 50% time savings -> Target achieved
  trial = appendReviewTimeLog(trial, { mode: "manual", minutes: 20, uniqueJobsReviewed: 10 });
  trial = appendReviewTimeLog(trial, { mode: "assisted", minutes: 12, uniqueJobsReviewed: 12 });

  // Email batch vs Public discovery batch (public must NOT inflate email alert count)
  trial = recordTrialBatch(
    trial,
    {
      sourceType: "email_alerts",
      alertEmailsExamined: 12,
      extractedLinks: 20,
      confirmedCorrectLinks: 18,
      duplicateCount: 3,
      roles: [
        { id: "r1", quality: "full", mock: false },
        { id: "r2", quality: "partial", mock: false },
      ],
    },
    "2026-12-28T09:00:00Z"
  );
  trial = recordTrialBatch(
    trial,
    {
      sourceType: "public_discovery",
      alertEmailsExamined: 99, // must be ignored for public_discovery
      extractedLinks: 5,
      confirmedCorrectLinks: 5,
      duplicateCount: 1,
      roles: [{ id: "r3", quality: "unavailable", mock: false }],
    },
    "2026-12-28T10:00:00Z"
  );

  const metrics = computeTrialMetrics([], trial, "2026-12-28");
  assert.equal(metrics.timeSavedPct, 50);
  assert.equal(metrics.timeSavedLabel, "Target achieved");
  assert.equal(metrics.totalAlertEmails, 12);
  assert.equal(metrics.publicDiscoveryBatches, 1);
  assert.equal(metrics.totalDuplicates, 4);
  assert.equal(metrics.totalExtractedLinks, 25);
  assert.equal(metrics.totalConfirmedLinks, 23);
  assert.equal(metrics.extractionPrecisionPct, 92);
  assert.deepEqual(metrics.firstSeenQualityCounts, { full: 1, partial: 1, unavailable: 1 });
});

test("E08-E11, E16-E20, E25: Full daily workflow (import, lifecycle, stale reassessment, backup/restore, reload)", () => {
  const storage = new IsolatedStorage();
  const ws: WorkspaceState = createEmptyWorkspace();
  ws.cleared = false;
  ws.profile = {
    ...ws.profile,
    name: "Synthetic Candidate",
    title: "Senior Backend Engineer",
    roles: "Technical Lead, Lead Backend Engineer, Engineering Manager",
    markets: "Kuala Lumpur, Remote",
    skills: "Java, Spring Boot, PostgreSQL",
    revision: 1,
    sampleConfirmed: true,
    evidenceItems: [
      {
        id: "ev-1",
        category: "Technical",
        title: "Java microservices",
        detail: "10 years building Spring Boot APIs.",
        source: "Confirmed",
        verifiedAt: "2026-12-28",
        mock: false,
      },
    ],
  };

  // E04: Import valid batch
  const batchJson = JSON.stringify({
    schemaVersion: 1,
    jobs: [
      {
        id: "daily-1",
        title: "Lead Java Engineer",
        company: "Fintech One",
        location: "Kuala Lumpur",
        source: "LinkedIn",
        url: "https://example.com/jobs/daily-1",
        quality: "full",
        eligibility: "eligible",
        score: 88,
        coverage: 85,
        profileRevision: 1,
        summary: "Lead Spring Boot backend architecture.",
        mock: false,
      },
      {
        id: "daily-2",
        title: "Finance Analyst",
        company: "Bank Two",
        location: "Kuala Lumpur",
        source: "LinkedIn",
        url: "https://example.com/jobs/daily-2",
        quality: "full",
        eligibility: "eligible",
        score: 92,
        coverage: 90,
        profileRevision: 1,
        summary: "Own budgeting and financial modeling.",
        mock: false,
      },
    ],
  });

  const p1 = previewFlexibleImport(batchJson, ws.jobs, "Daily batch");
  assert.equal(p1.counts.new, 2);
  ws.jobs = applyImportPreview(ws.jobs, p1, ws.profile.revision).nextJobs;

  // E07: Recommended excludes Finance Analyst
  const sel = selectRecommendations(ws.jobs, ws.profile);
  assert.deepEqual(sel.recommended.map((r) => r.job.id), ["daily-1"]);

  // E13: Freeze cohort
  ws.trial.frozenTopTen = collectFrozenTopTen(ws.jobs, [], ws.profile, "2026-12-28T09:00:00Z");
  assert.equal(ws.trial.frozenTopTen.length, 1);

  // E08-E11: Lifecycle Shortlisted -> Applied -> Interview -> Offer + follow-up + feedback
  ws.jobs[0].stage = "offer";
  ws.jobs[0].followUp = "2026-12-29";
  ws.jobs[0].notes = "Offer call scheduled";
  ws.jobs[0].feedback = "Relevant";
  ws.jobs[0].stageHistory.push(
    { id: "e1", fromStage: "discovered", toStage: "shortlisted", at: "2026-12-28T09:10:00Z" },
    { id: "e2", fromStage: "shortlisted", toStage: "applied", at: "2026-12-28T09:20:00Z" },
    { id: "e3", fromStage: "applied", toStage: "interview", at: "2026-12-28T09:30:00Z" },
    { id: "e4", fromStage: "interview", toStage: "offer", at: "2026-12-28T09:40:00Z" }
  );

  const funnel = computeTrialMetrics(ws.jobs, ws.trial, "2026-12-28");
  assert.equal(funnel.applicationsSubmitted, 1);
  assert.equal(funnel.interviewsReceived, 1);
  assert.equal(funnel.offersReceived, 1);
  assert.equal(funnel.outstandingFollowUps, 1);

  // E16-E17: Profile revision bump marks stale; reassessment clears stale and preserves history
  ws.profile.revision = 2;
  ws.jobs = ws.jobs.map((j) => (j.score !== null ? { ...j, stale: true } : j));
  assert.equal(ws.jobs[0].stale, true);

  const reassessedBatch = batchJson.replace('"profileRevision":1', '"profileRevision":2').replace('"score":88', '"score":91');
  const pRe = previewFlexibleImport(reassessedBatch, ws.jobs, "Reassessment");
  ws.jobs = applyImportPreview(ws.jobs, pRe, ws.profile.revision).nextJobs;
  assert.equal(ws.jobs[0].stale, false);
  assert.equal(ws.jobs[0].score, 91);
  assert.equal(ws.jobs[0].stage, "offer");
  assert.equal(ws.jobs[0].notes, "Offer call scheduled");
  assert.equal(ws.jobs[0].analysisHistory?.length, 1);

  // E18-E20: Backup export (with lastBackupAt), restore into fresh storage, and reload
  ws.lastBackupAt = "2026-12-28T10:00:00Z";
  const backupStr = serializeWorkspaceBackup(ws);
  const preview = parseAndPreviewBackup(backupStr);
  assert.equal(preview.workspace.lastBackupAt, "2026-12-28T10:00:00Z");
  assert.equal(saveWorkspace(preview.workspace, storage), null);

  const reloaded = loadWorkspace(storage);
  assert.equal(reloaded.error, null);
  assert.equal(reloaded.state.jobs[0].stage, "offer");
  assert.equal(reloaded.state.jobs[0].score, 91);
  assert.equal(reloaded.state.lastBackupAt, "2026-12-28T10:00:00Z");
});
