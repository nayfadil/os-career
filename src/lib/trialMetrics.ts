import { compareJobsByRank, getDecisionBand } from "./jobService.ts";
import { selectRecommendations } from "./roleClassifier.ts";
import type {
  CandidateProfile,
  FrozenRecommendation,
  JobOpportunity,
  JobQuality,
  ReviewTimeLog,
  TrialBatchRecord,
  TrialState,
} from "../types/career.ts";

export interface TrialMetricsSummary {
  frozenCount: number;
  frozenRatedCount: number;
  frozenRelevantCount: number;
  frozenIrrelevantCount: number;
  frozenUnratedCount: number;
  relevanceDisplay: string;
  relevanceStatus: "awaiting" | "pending" | "pass" | "below_target";
  manualMinutes: number;
  manualJobs: number;
  assistedMinutes: number;
  assistedJobs: number;
  manualMinPerJob: number | null;
  assistedMinPerJob: number | null;
  timeSavedPct: number | null;
  timeSavedDisplay: string;
  totalAlertEmails: number;
  totalExtractedLinks: number;
  totalConfirmedLinks: number;
  extractionPrecisionPct: number | null;
  extractionDisplay: string;
  distinctRealRoles: number;
  firstSeenQualityCounts: {
    full: number;
    partial: number;
    unavailable: number;
  };
}

/**
 * Freezes up to the first 10 distinct ranked real recommendations before feedback.
 * When a CandidateProfile is supplied, uses the shared selectRecommendations selector
 * so Radar Recommended and frozen cohort capture follow identical rules.
 * Never rewrites or replaces previously frozen entries.
 */
export function collectFrozenTopTen(
  jobs: JobOpportunity[],
  existingCohort: FrozenRecommendation[],
  profileOrRevision: CandidateProfile | number,
  nowIso = new Date().toISOString()
): FrozenRecommendation[] {
  if (existingCohort.length >= 10) {
    return existingCohort;
  }

  const existingIds = new Set(existingCohort.map((item) => item.jobId));
  const profileRevision =
    typeof profileOrRevision === "number" ? profileOrRevision : profileOrRevision.revision;

  let candidates: JobOpportunity[];
  if (typeof profileOrRevision === "number") {
    // Legacy numeric-revision fallback (no profile role filtering)
    candidates = jobs
      .filter(
        (job) =>
          !job.mock &&
          !existingIds.has(job.id) &&
          job.eligibility !== "ineligible" &&
          job.feedback === "" &&
          !["dismissed", "rejected", "withdrawn"].includes(job.stage)
      )
      .sort((a, b) => compareJobsByRank(a, b) || a.id.localeCompare(b.id));
  } else {
    const selection = selectRecommendations(jobs, profileOrRevision);
    candidates = selection.recommended
      .map((entry) => entry.job)
      .filter((job) => !existingIds.has(job.id));
  }

  const nextCohort = [...existingCohort];
  for (const job of candidates) {
    if (nextCohort.length >= 10) break;
    nextCohort.push({
      jobId: job.id,
      title: job.title,
      company: job.company,
      rank: nextCohort.length + 1,
      decisionBand: getDecisionBand(job),
      score: job.score,
      quality: job.quality,
      profileRevision,
      frozenAt: nowIso,
    });
  }

  return nextCohort;
}

/**
 * Records a trial batch with cross-batch deduplication and preserves the
 * first-seen description quality snapshot for each unique role ID.
 */
export function recordTrialBatch(
  trial: TrialState,
  input: {
    alertEmailsExamined: number;
    extractedLinks: number;
    confirmedCorrectLinks: number;
    roles: Array<{ id: string; quality: JobQuality; mock?: boolean }>;
    notes?: string;
  },
  nowIso = new Date().toISOString()
): TrialState {
  const realRoles = input.roles.filter((r) => !r.mock);
  const seenInBatch = new Set<string>();
  const uniqueRoleIds: string[] = [];
  const qualityCounts = { full: 0, partial: 0, unavailable: 0 };
  const nextFirstSeen = { ...trial.firstSeenQuality };

  for (const role of realRoles) {
    if (seenInBatch.has(role.id)) continue;
    seenInBatch.add(role.id);
    uniqueRoleIds.push(role.id);
    qualityCounts[role.quality] += 1;
    if (!(role.id in nextFirstSeen)) {
      nextFirstSeen[role.id] = role.quality;
    }
  }

  const batch: TrialBatchRecord = {
    id: `batch-${trial.batches.length + 1}-${nowIso.slice(0, 10)}`,
    recordedAt: nowIso,
    alertEmailsExamined: Math.max(0, Math.floor(input.alertEmailsExamined)),
    extractedLinks: Math.max(0, Math.floor(input.extractedLinks)),
    confirmedCorrectLinks: Math.max(0, Math.floor(input.confirmedCorrectLinks)),
    uniqueRoleIds,
    qualityCounts,
    notes: input.notes?.trim() || undefined,
  };

  return {
    ...trial,
    startedAt: trial.startedAt ?? nowIso,
    batches: [batch, ...trial.batches],
    firstSeenQuality: nextFirstSeen,
  };
}

export function appendReviewTimeLog(
  trial: TrialState,
  input: {
    mode: "manual" | "assisted";
    minutes: number;
    uniqueJobsReviewed: number;
    notes?: string;
  },
  nowIso = new Date().toISOString()
): TrialState {
  if (!Number.isFinite(input.minutes) || input.minutes <= 0) {
    throw new Error("Review duration must be greater than 0 minutes.");
  }
  if (!Number.isFinite(input.uniqueJobsReviewed) || input.uniqueJobsReviewed <= 0) {
    throw new Error("Unique jobs reviewed must be at least 1.");
  }

  const entry: ReviewTimeLog = {
    id: `tlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode: input.mode,
    minutes: Math.round(input.minutes * 10) / 10,
    uniqueJobsReviewed: Math.floor(input.uniqueJobsReviewed),
    recordedAt: nowIso,
    notes: input.notes?.trim() || undefined,
  };

  return {
    ...trial,
    startedAt: trial.startedAt ?? nowIso,
    timeLogs: [entry, ...trial.timeLogs],
  };
}

export function computeTrialMetrics(
  jobs: JobOpportunity[],
  trial: TrialState
): TrialMetricsSummary {
  const jobMap = new Map(jobs.map((j) => [j.id, j]));

  // Frozen top-10 relevance (excluding mock items strictly)
  const frozenValid = trial.frozenTopTen.filter((item) => {
    const job = jobMap.get(item.jobId);
    return !job?.mock;
  });

  const frozenCount = frozenValid.length;
  let frozenRelevantCount = 0;
  let frozenIrrelevantCount = 0;
  let frozenUnratedCount = 0;

  for (const item of frozenValid) {
    const job = jobMap.get(item.jobId);
    if (job?.feedback === "Relevant") {
      frozenRelevantCount += 1;
    } else if (job?.feedback === "Not relevant") {
      frozenIrrelevantCount += 1;
    } else {
      frozenUnratedCount += 1;
    }
  }

  const frozenRatedCount = frozenRelevantCount + frozenIrrelevantCount;

  let relevanceDisplay = "Awaiting data";
  let relevanceStatus: TrialMetricsSummary["relevanceStatus"] = "awaiting";

  if (frozenCount > 0) {
    if (frozenCount === 10 && frozenUnratedCount === 0) {
      relevanceDisplay = `${frozenRelevantCount}/10 relevant`;
      relevanceStatus = frozenRelevantCount >= 8 ? "pass" : "below_target";
    } else {
      relevanceDisplay = `${frozenRelevantCount}/${frozenCount} relevant (${frozenRatedCount}/${frozenCount} rated, pending)`;
      relevanceStatus = "pending";
    }
  }

  // Time saved: 1 - (assisted min/job) / (manual min/job)
  const manualLogs = trial.timeLogs.filter((l) => l.mode === "manual");
  const assistedLogs = trial.timeLogs.filter((l) => l.mode === "assisted");

  const manualMinutes = manualLogs.reduce((sum, l) => sum + l.minutes, 0);
  const manualJobs = manualLogs.reduce((sum, l) => sum + l.uniqueJobsReviewed, 0);
  const assistedMinutes = assistedLogs.reduce((sum, l) => sum + l.minutes, 0);
  const assistedJobs = assistedLogs.reduce((sum, l) => sum + l.uniqueJobsReviewed, 0);

  const manualMinPerJob = manualJobs > 0 ? manualMinutes / manualJobs : null;
  const assistedMinPerJob = assistedJobs > 0 ? assistedMinutes / assistedJobs : null;

  let timeSavedPct: number | null = null;
  let timeSavedDisplay = "Awaiting data";

  if (manualMinPerJob !== null && manualMinPerJob > 0 && assistedMinPerJob !== null) {
    timeSavedPct = Math.round((1 - assistedMinPerJob / manualMinPerJob) * 1000) / 10;
    timeSavedDisplay = `${timeSavedPct}% time saved (${manualJobs} manual, ${assistedJobs} assisted)`;
  }

  // Extraction precision & detail coverage across trial batches
  const totalAlertEmails = trial.batches.reduce((sum, b) => sum + b.alertEmailsExamined, 0);
  const totalExtractedLinks = trial.batches.reduce((sum, b) => sum + b.extractedLinks, 0);
  const totalConfirmedLinks = trial.batches.reduce((sum, b) => sum + b.confirmedCorrectLinks, 0);

  const extractionPrecisionPct =
    totalExtractedLinks > 0
      ? Math.round((totalConfirmedLinks / totalExtractedLinks) * 1000) / 10
      : null;

  const extractionDisplay =
    extractionPrecisionPct !== null
      ? `${totalConfirmedLinks}/${totalExtractedLinks} (${extractionPrecisionPct}%)`
      : "Awaiting data";

  const firstSeenQualityCounts = { full: 0, partial: 0, unavailable: 0 };
  const firstSeenValues = Object.values(trial.firstSeenQuality);
  for (const q of firstSeenValues) {
    firstSeenQualityCounts[q] += 1;
  }

  return {
    frozenCount,
    frozenRatedCount,
    frozenRelevantCount,
    frozenIrrelevantCount,
    frozenUnratedCount,
    relevanceDisplay,
    relevanceStatus,
    manualMinutes,
    manualJobs,
    assistedMinutes,
    assistedJobs,
    manualMinPerJob,
    assistedMinPerJob,
    timeSavedPct,
    timeSavedDisplay,
    totalAlertEmails,
    totalExtractedLinks,
    totalConfirmedLinks,
    extractionPrecisionPct,
    extractionDisplay,
    distinctRealRoles: firstSeenValues.length,
    firstSeenQualityCounts,
  };
}

/**
 * Exports a small redacted trial summary with zero private notes, emails, or descriptions.
 */
export function serializeRedactedTrialSummary(
  jobs: JobOpportunity[],
  trial: TrialState,
  exportedAt = new Date().toISOString()
): string {
  const summary = computeTrialMetrics(jobs, trial);
  return JSON.stringify(
    {
      kind: "os-career-trial-summary",
      version: 1,
      exportedAt,
      startedAt: trial.startedAt,
      metrics: summary,
      batchCount: trial.batches.length,
      timeLogCount: trial.timeLogs.length,
      frozenCohort: trial.frozenTopTen.map((item) => ({
        rank: item.rank,
        decisionBand: item.decisionBand,
        score: item.score,
        quality: item.quality,
        profileRevision: item.profileRevision,
        frozenAt: item.frozenAt,
        feedback: jobs.find((j) => j.id === item.jobId)?.feedback || "Unrated",
        feedbackReason: jobs.find((j) => j.id === item.jobId)?.feedbackReason || "",
      })),
    },
    null,
    2
  );
}
