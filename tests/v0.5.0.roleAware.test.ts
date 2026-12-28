import assert from "node:assert/strict";
import test from "node:test";
import {
  applyImportPreview,
  getDecisionBand,
  previewFlexibleImport,
} from "../src/lib/jobService.ts";
import {
  classifyJobRole,
  selectRecommendations,
} from "../src/lib/roleClassifier.ts";
import { INITIAL_WORKSPACE } from "../src/lib/seedData.ts";
import {
  appendReviewTimeLog,
  collectFrozenTopTen,
  computeTrialMetrics,
} from "../src/lib/trialMetrics.ts";
import type {
  CandidateProfile,
  FrozenRecommendation,
  JobOpportunity,
  TrialState,
} from "../src/types/career.ts";

const BACKEND_LEAD_PROFILE: CandidateProfile = {
  ...structuredClone(INITIAL_WORKSPACE.profile),
  roles: "Technical Lead, Lead Backend Engineer, Engineering Manager",
  revision: 1,
};

function makeJob(overrides: Partial<JobOpportunity> & { id: string; title: string }): JobOpportunity {
  return {
    id: overrides.id,
    title: overrides.title,
    company: overrides.company ?? "Synthetic Co",
    location: overrides.location ?? "Kuala Lumpur, Malaysia",
    source: overrides.source ?? "LinkedIn",
    url: overrides.url ?? `https://example.com/jobs/${overrides.id}`,
    workMode: overrides.workMode ?? "Hybrid",
    salary: overrides.salary ?? "",
    experienceLevel: overrides.experienceLevel ?? "",
    postedAt: overrides.postedAt ?? "2026-12-28",
    importedAt: overrides.importedAt ?? "2026-12-28T08:00:00Z",
    sourceQuality: overrides.sourceQuality ?? "full",
    profileRevision: overrides.profileRevision ?? 1,
    quality: overrides.quality ?? "full",
    eligibility: overrides.eligibility ?? "unknown",
    score: overrides.score !== undefined ? overrides.score : 82,
    coverage: overrides.coverage !== undefined ? overrides.coverage : 80,
    summary: overrides.summary ?? "",
    recommendation: overrides.recommendation ?? "Synthetic test role.",
    requirements: overrides.requirements ?? [],
    analysisHistory: [],
    stage: overrides.stage ?? "discovered",
    stageHistory: [
      { id: `sh-${overrides.id}`, fromStage: null, toStage: overrides.stage ?? "discovered", at: "2026-12-28T08:00:00Z" },
    ],
    followUp: overrides.followUp ?? "",
    notes: overrides.notes ?? "",
    feedback: overrides.feedback ?? "",
    feedbackReason: overrides.feedbackReason ?? "",
    stale: overrides.stale ?? false,
    mock: overrides.mock ?? false,
  };
}

test("v0.5 Case 1: 3 target, 2 adjacent, 1 uncertain, 2 outside -> 5 recommended & frozen, 8 in All jobs, high-scoring analyst stays out", () => {
  const jobs: JobOpportunity[] = [
    makeJob({ id: "t1", title: "Lead Java Engineer", summary: "Lead Spring Boot microservices and backend architecture.", score: 88 }),
    makeJob({ id: "t2", title: "Engineering Manager", summary: "Manage backend engineering team delivering Java APIs and PostgreSQL services.", score: 85 }),
    makeJob({ id: "t3", title: "Backend Technical Lead", summary: "Own distributed systems architecture and mentor engineers.", score: 84 }),
    makeJob({ id: "a1", title: "Senior Backend Developer", summary: "Build Java REST APIs and Redis caches.", score: 86 }),
    makeJob({ id: "a2", title: "Staff Software Engineer", summary: "Set architecture direction for platform engineering and Kafka pipelines.", score: 83 }),
    makeJob({ id: "u1", title: "Team Lead", summary: "Coordinate cross-functional deliverables for regional initiatives.", score: 85 }),
    makeJob({ id: "o1", title: "Finance Analyst", summary: "Own financial modeling, variance analysis, and general ledger reconciliation.", score: 96 }),
    makeJob({ id: "o2", title: "Waste Data Coordinator", summary: "Coordinate municipal waste collection and recycling program reporting.", score: 89 }),
  ];

  const selection = selectRecommendations(jobs, BACKEND_LEAD_PROFILE);
  assert.equal(selection.profileConfigured, true);
  assert.equal(selection.allEvaluated.length, 8);
  assert.equal(selection.recommended.length, 5);
  assert.deepEqual(
    selection.recommended.map((r) => r.job.id),
    ["t1", "t2", "t3", "a1", "a2"]
  );
  assert.equal(selection.excludedCounts.outside_target, 2);
  assert.equal(selection.excludedCounts.uncertain_role, 1);

  const frozen = collectFrozenTopTen(jobs, [], BACKEND_LEAD_PROFILE, "2026-12-28T09:00:00Z");
  assert.equal(frozen.length, 5);
  assert.deepEqual(
    frozen.map((f) => f.jobId),
    ["t1", "t2", "t3", "a1", "a2"]
  );
  assert.equal(frozen.some((f) => f.jobId === "o1"), false);
});

test("v0.5 Case 2: Backend lead in payments qualifies while hotel maintenance Duty Engineer stays outside recommendations", () => {
  const paymentsLead = makeJob({
    id: "pay-lead",
    title: "Backend Lead",
    company: "Regional Finance Corp",
    summary: "Lead Java and Spring Boot payment services and PostgreSQL ledger APIs.",
    requirements: [{ label: "Spring Boot", status: "match", evidence: "Verified" }],
    score: 86,
  });

  const hotelDuty = makeJob({
    id: "hotel-duty",
    title: "Duty Engineer",
    company: "Grand Hotel KL",
    summary: "Manage hotel maintenance, HVAC chillers, plumbing, and preventive maintenance for guest rooms.",
    score: 90,
  });

  const sel = selectRecommendations([paymentsLead, hotelDuty], BACKEND_LEAD_PROFILE);
  assert.deepEqual(sel.recommended.map((r) => r.job.id), ["pay-lead"]);
  assert.equal(sel.allEvaluated.length, 2);
  assert.equal(classifyJobRole(paymentsLead, BACKEND_LEAD_PROFILE).alignment, "target");
  assert.equal(classifyJobRole(hotelDuty, BACKEND_LEAD_PROFILE).alignment, "outside");
});

test("v0.5 Case 3: Low-scoring backend lead stays out; unknown-eligibility high scorer never becomes Strong fit", () => {
  const lowLead = makeJob({
    id: "low-lead",
    title: "Java Technical Lead",
    summary: "Lead Spring Boot APIs.",
    eligibility: "eligible",
    score: 58,
    coverage: 80,
  });

  const unknownHigh = makeJob({
    id: "unk-high",
    title: "Lead Backend Engineer",
    summary: "Lead distributed Java backend systems.",
    eligibility: "unknown",
    score: 95,
    coverage: 95,
  });

  assert.equal(getDecisionBand(lowLead), "low");
  assert.equal(getDecisionBand(unknownHigh), "review");
  assert.notEqual(getDecisionBand(unknownHigh), "strong");

  const sel = selectRecommendations([lowLead, unknownHigh], BACKEND_LEAD_PROFILE);
  assert.deepEqual(sel.recommended.map((r) => r.job.id), ["unk-high"]);
  assert.equal(sel.excludedCounts.low_priority, 1);
});

test("v0.5 Case 4: Unconfigured profile preserves legacy fallback; analyst profile aligns with Finance Analyst (no Java-only global rule)", () => {
  const financeAnalyst = makeJob({
    id: "fin-1",
    title: "Finance Analyst",
    summary: "Own budgeting, forecasting, and variance analysis.",
    score: 88,
  });
  const javaLead = makeJob({
    id: "java-1",
    title: "Lead Java Engineer",
    summary: "Lead Spring Boot backend architecture.",
    score: 88,
  });

  const blankProfile: CandidateProfile = { ...BACKEND_LEAD_PROFILE, roles: "" };
  const legacySel = selectRecommendations([financeAnalyst, javaLead], blankProfile);
  assert.equal(legacySel.profileConfigured, false);
  assert.equal(legacySel.recommended.length, 2);

  const analystProfile: CandidateProfile = {
    ...BACKEND_LEAD_PROFILE,
    roles: "Finance Analyst, Financial Analyst",
  };
  const analystSel = selectRecommendations([financeAnalyst, javaLead], analystProfile);
  assert.equal(analystSel.profileConfigured, true);
  assert.deepEqual(analystSel.recommended.map((r) => r.job.id), ["fin-1"]);
  assert.equal(classifyJobRole(javaLead, analystProfile).alignment, "outside");
});

test("v0.5 Case 5: Existing cohort of 8 (including off-target role) + 4 new qualifying jobs -> original 8 unchanged, 2 appended", () => {
  const existingCohort: FrozenRecommendation[] = Array.from({ length: 8 }, (_, idx) => ({
    jobId: idx === 7 ? "legacy-off-target" : `old-${idx + 1}`,
    title: idx === 7 ? "Finance Analyst" : `Legacy Role ${idx + 1}`,
    company: "Legacy Co",
    rank: idx + 1,
    decisionBand: "review",
    score: 75,
    quality: "full",
    profileRevision: 1,
    frozenAt: "2026-12-27T08:00:00Z",
  }));

  const newQualifying = Array.from({ length: 4 }, (_, idx) =>
    makeJob({
      id: `new-${idx + 1}`,
      title: `Lead Backend Engineer ${idx + 1}`,
      summary: "Lead Java Spring Boot backend services.",
      score: 90 - idx,
    })
  );

  const updatedCohort = collectFrozenTopTen(
    newQualifying,
    existingCohort,
    BACKEND_LEAD_PROFILE,
    "2026-12-28T10:00:00Z"
  );

  assert.equal(updatedCohort.length, 10);
  // Original 8 completely untouched (including legacy-off-target at rank 8)
  assert.deepEqual(updatedCohort.slice(0, 8), existingCohort);
  assert.equal(updatedCohort[8].jobId, "new-1");
  assert.equal(updatedCohort[8].rank, 9);
  assert.equal(updatedCohort[9].jobId, "new-2");
  assert.equal(updatedCohort[9].rank, 10);

  // Replay and rating do not replace entries
  const ratedJobs = newQualifying.map((j) =>
    j.id === "new-1" ? { ...j, feedback: "Not relevant" as const } : j
  );
  const afterRating = collectFrozenTopTen(ratedJobs, updatedCohort, BACKEND_LEAD_PROFILE);
  assert.deepEqual(afterRating, updatedCohort);
});

test("v0.5 Case 6: Same title and company with distinct IDs and URLs are both retained and reimport preserves user data", () => {
  const batch = JSON.stringify({
    schemaVersion: 1,
    jobs: [
      {
        id: "dup-1",
        title: "Lead Backend Engineer",
        company: "Same Corp",
        location: "Kuala Lumpur",
        source: "LinkedIn",
        url: "https://example.com/jobs/101",
        quality: "full",
        eligibility: "eligible",
        score: 85,
        coverage: 80,
        profileRevision: 1,
        summary: "Lead payments backend APIs.",
      },
      {
        id: "dup-2",
        title: "Lead Backend Engineer",
        company: "Same Corp",
        location: "Jakarta",
        source: "LinkedIn",
        url: "https://example.com/jobs/102",
        quality: "full",
        eligibility: "eligible",
        score: 84,
        coverage: 80,
        profileRevision: 1,
        summary: "Lead core banking backend APIs.",
      },
    ],
  });

  const p1 = previewFlexibleImport(batch, [], "Batch 1");
  assert.equal(p1.counts.new, 2);
  const { nextJobs } = applyImportPreview([], p1, 1);
  assert.equal(nextJobs.length, 2);

  const annotated = nextJobs.map((j) =>
    j.id === "dup-1"
      ? {
          ...j,
          stage: "applied" as const,
          notes: "Sent portfolio link",
          followUp: "2026-12-31",
          feedback: "Relevant" as const,
          stageHistory: [
            ...j.stageHistory,
            { id: "ev-app", fromStage: "discovered" as const, toStage: "applied" as const, at: "2026-12-28T10:00:00Z" },
          ],
        }
      : j
  );

  // Reimport with enriched summary on dup-1
  const enriched = batch.replace("Lead payments backend APIs.", "Lead payments backend APIs and mentor 5 engineers.");
  const p2 = previewFlexibleImport(enriched, annotated, "Batch 2");
  assert.equal(p2.counts.changed, 1);
  assert.equal(p2.counts.unchanged, 1);
  const { nextJobs: afterReimport } = applyImportPreview(annotated, p2, 1);
  assert.equal(afterReimport.length, 2);
  const d1 = afterReimport.find((j) => j.id === "dup-1")!;
  assert.equal(d1.stage, "applied");
  assert.equal(d1.notes, "Sent portfolio link");
  assert.equal(d1.followUp, "2026-12-31");
  assert.equal(d1.feedback, "Relevant");
  assert.equal(d1.stageHistory.length, 2);
});

test("v0.5 Case 7: Trial metrics integrity (8/10 pending vs pass, 50% time saved, zero baseline unavailable)", () => {
  const jobs = Array.from({ length: 10 }, (_, idx) =>
    makeJob({
      id: `m-${idx + 1}`,
      title: `Lead Backend Engineer ${idx + 1}`,
      summary: "Lead Java Spring Boot backend systems.",
      score: 85,
    })
  );

  const frozen = collectFrozenTopTen(jobs, [], BACKEND_LEAD_PROFILE, "2026-12-28T09:00:00Z");
  assert.equal(frozen.length, 10);

  let trial: TrialState = {
    startedAt: "2026-12-28T09:00:00Z",
    batches: [],
    firstSeenQuality: {},
    frozenTopTen: frozen,
    timeLogs: [],
  };

  // 8 relevant, 2 unrated -> pending + zero baseline stays Awaiting data
  const partialRated = jobs.map((j, i) => (i < 8 ? { ...j, feedback: "Relevant" as const } : j));
  const m1 = computeTrialMetrics(partialRated, trial);
  assert.equal(m1.relevanceStatus, "pending");
  assert.equal(m1.frozenCount, 10);
  assert.equal(m1.frozenRatedCount, 8);
  assert.equal(m1.frozenRelevantCount, 8);
  assert.equal(m1.timeSavedPct, null);
  assert.equal(m1.timeSavedDisplay, "Awaiting data");

  // 8 relevant, 2 not relevant -> pass; 20m/10j manual vs 12m/12j assisted -> 50% saved
  const allRated = partialRated.map((j, i) => (i >= 8 ? { ...j, feedback: "Not relevant" as const } : j));
  trial = appendReviewTimeLog(trial, { mode: "manual", minutes: 20, uniqueJobsReviewed: 10 });
  trial = appendReviewTimeLog(trial, { mode: "assisted", minutes: 12, uniqueJobsReviewed: 12 });
  const m2 = computeTrialMetrics(allRated, trial);
  assert.equal(m2.relevanceStatus, "pass");
  assert.equal(m2.timeSavedPct, 50);
});
