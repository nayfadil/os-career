import {
  ACTIVE_FUNNEL_STAGES,
  compareJobsByRank,
  getDecisionBand,
  getLocalDateIso,
  isFollowUpOverdue,
} from "./jobService.ts";
import { selectRecommendations } from "./roleClassifier.ts";
import type {
  CandidateProfile,
  FrozenRecommendation,
  JobOpportunity,
  JobQuality,
  ReviewTimeLog,
  TrialBatchRecord,
  TrialBatchSourceType,
  TrialState,
} from "../types/career.ts";

export type PilotMetricStatusLabel =
  | "Awaiting data"
  | "In progress"
  | "Target achieved"
  | "Below target";

export interface TrialMetricsSummary {
  pilotStartDate: string | null;
  pilotDurationDays: number | null;
  frozenCount: number;
  frozenRatedCount: number;
  frozenRelevantCount: number;
  frozenIrrelevantCount: number;
  frozenUnratedCount: number;
  relevanceDisplay: string;
  relevanceStatus: "awaiting" | "pending" | "pass" | "below_target";
  relevanceLabel: PilotMetricStatusLabel;
  manualMinutes: number;
  manualJobs: number;
  assistedMinutes: number;
  assistedJobs: number;
  manualMinPerJob: number | null;
  assistedMinPerJob: number | null;
  timeSavedPct: number | null;
  timeSavedDisplay: string;
  timeSavedLabel: PilotMetricStatusLabel;
  totalAlertEmails: number;
  publicDiscoveryBatches: number;
  emailProgressLabel: PilotMetricStatusLabel;
  totalExtractedLinks: number;
  totalConfirmedLinks: number;
  totalDuplicates: number;
  totalRejectedLinks: number;
  extractionPrecisionPct: number | null;
  extractionDisplay: string;
  extractionLabel: PilotMetricStatusLabel;
  distinctRealRoles: number;
  firstSeenQualityCounts: {
    full: number;
    partial: number;
    unavailable: number;
  };
  applicationsSubmitted: number;
  interviewsReceived: number;
  offersReceived: number;
  outstandingFollowUps: number;
  overdueFollowUps: number;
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
 * Records a trial batch with cross-batch deduplication, separate public vs email-alert
 * accounting, duplicate count tracking, and first-seen description quality snapshot.
 */
export function recordTrialBatch(
  trial: TrialState,
  input: {
    sourceType?: TrialBatchSourceType;
    alertEmailsExamined: number;
    extractedLinks: number;
    confirmedCorrectLinks: number;
    duplicateCount?: number;
    rejectedLinks?: number;
    scannedMessageDigests?: string[];
    roles: Array<{ id: string; quality: JobQuality; mock?: boolean }>;
    notes?: string;
  },
  nowIso = new Date().toISOString()
): TrialState {
  const sourceType: TrialBatchSourceType = input.sourceType ?? "email_alerts";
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

  const existingScanned = Array.isArray(trial.scannedMessageIds) ? trial.scannedMessageIds : [];
  const scannedSet = new Set(existingScanned);
  const incomingDigests = Array.isArray(input.scannedMessageDigests)
    ? input.scannedMessageDigests.filter((d) => typeof d === "string" && d.trim().length > 0)
    : [];
  const newDigests: string[] = [];
  for (const digest of incomingDigests) {
    if (!scannedSet.has(digest)) {
      scannedSet.add(digest);
      newDigests.push(digest);
    }
  }
  const nextScannedMessageIds = [...existingScanned, ...newDigests].slice(-5000);

  const batch: TrialBatchRecord = {
    id: `batch-${trial.batches.length + 1}-${nowIso.slice(0, 10)}`,
    recordedAt: nowIso,
    sourceType,
    // Public discoveries are kept separate from authorized email alert counts
    alertEmailsExamined:
      sourceType === "public_discovery"
        ? 0
        : Math.max(0, Math.floor(input.alertEmailsExamined)),
    extractedLinks: Math.max(0, Math.floor(input.extractedLinks)),
    confirmedCorrectLinks: Math.max(0, Math.floor(input.confirmedCorrectLinks)),
    duplicateCount: Math.max(0, Math.floor(input.duplicateCount ?? 0)),
    rejectedLinks: Math.max(0, Math.floor(input.rejectedLinks ?? 0)),
    uniqueRoleIds,
    qualityCounts,
    notes: input.notes?.trim() || undefined,
  };

  return {
    ...trial,
    startedAt: trial.startedAt ?? nowIso,
    batches: [batch, ...trial.batches],
    firstSeenQuality: nextFirstSeen,
    scannedMessageIds: nextScannedMessageIds,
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

function reachedStage(job: JobOpportunity, stages: readonly string[]): boolean {
  if (stages.includes(job.stage)) return true;
  return job.stageHistory.some((ev) => stages.includes(ev.toStage));
}

export function computeTrialMetrics(
  jobs: JobOpportunity[],
  trial: TrialState,
  localTodayIso = getLocalDateIso("Asia/Kuala_Lumpur")
): TrialMetricsSummary {
  const realJobs = jobs.filter((j) => !j.mock);
  const jobMap = new Map(jobs.map((j) => [j.id, j]));

  // Pilot start & duration
  const pilotStartDate = trial.startedAt ? trial.startedAt.slice(0, 10) : null;
  let pilotDurationDays: number | null = null;
  if (pilotStartDate) {
    const startMs = Date.parse(`${pilotStartDate}T00:00:00Z`);
    const todayMs = Date.parse(`${localTodayIso}T00:00:00Z`);
    if (Number.isFinite(startMs) && Number.isFinite(todayMs)) {
      pilotDurationDays = Math.max(1, Math.floor((todayMs - startMs) / 86_400_000) + 1);
    }
  }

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
  let relevanceLabel: PilotMetricStatusLabel = "Awaiting data";

  if (frozenCount > 0) {
    if (frozenCount === 10 && frozenUnratedCount === 0) {
      relevanceDisplay = `${frozenRelevantCount}/10 relevant`;
      relevanceStatus = frozenRelevantCount >= 8 ? "pass" : "below_target";
      relevanceLabel = frozenRelevantCount >= 8 ? "Target achieved" : "Below target";
    } else {
      relevanceDisplay = `${frozenRelevantCount}/${frozenCount} relevant (${frozenRatedCount}/${frozenCount} rated, pending)`;
      relevanceStatus = "pending";
      relevanceLabel = "In progress";
    }
  }

  // Time saved: (1 - assisted min/job / manual min/job) * 100
  const manualLogs = trial.timeLogs.filter((l) => l.mode === "manual");
  const assistedLogs = trial.timeLogs.filter((l) => l.mode === "assisted");

  const manualMinutes = manualLogs.reduce((sum, l) => sum + l.minutes, 0);
  const manualJobs = manualLogs.reduce((sum, l) => sum + l.uniqueJobsReviewed, 0);
  const assistedMinutes = assistedLogs.reduce((sum, l) => sum + l.minutes, 0);
  const assistedJobs = assistedLogs.reduce((sum, l) => sum + l.uniqueJobsReviewed, 0);

  const manualMinPerJob = manualJobs > 0 ? Math.round((manualMinutes / manualJobs) * 100) / 100 : null;
  const assistedMinPerJob =
    assistedJobs > 0 ? Math.round((assistedMinutes / assistedJobs) * 100) / 100 : null;

  let timeSavedPct: number | null = null;
  let timeSavedDisplay = "Awaiting data";
  let timeSavedLabel: PilotMetricStatusLabel = "Awaiting data";

  if (manualMinPerJob !== null && manualMinPerJob > 0 && assistedMinPerJob !== null) {
    timeSavedPct = Math.round((1 - assistedMinPerJob / manualMinPerJob) * 1000) / 10;
    if (timeSavedPct < 0) {
      timeSavedDisplay = `${timeSavedPct}% (slower than manual baseline; ${manualJobs} manual, ${assistedJobs} assisted)`;
      timeSavedLabel = "Below target";
    } else if (timeSavedPct >= 50) {
      timeSavedDisplay = `${timeSavedPct}% time saved (${manualJobs} manual, ${assistedJobs} assisted)`;
      timeSavedLabel = "Target achieved";
    } else {
      timeSavedDisplay = `${timeSavedPct}% time saved (${manualJobs} manual, ${assistedJobs} assisted)`;
      timeSavedLabel = "Below target";
    }
  } else if (manualJobs > 0 || assistedJobs > 0) {
    timeSavedDisplay =
      manualJobs > 0
        ? `Manual baseline recorded (${manualMinPerJob} min/job); awaiting assisted sessions`
        : `Assisted sessions recorded (${assistedMinPerJob} min/job); awaiting manual baseline`;
    timeSavedLabel = "In progress";
  }

  // Extraction precision & detail coverage across trial batches
  const emailBatches = trial.batches.filter((b) => (b.sourceType ?? "email_alerts") === "email_alerts");
  const publicDiscoveryBatches = trial.batches.filter(
    (b) => b.sourceType === "public_discovery"
  ).length;

  const totalAlertEmails = emailBatches.reduce((sum, b) => sum + b.alertEmailsExamined, 0);
  const totalExtractedLinks = trial.batches.reduce((sum, b) => sum + b.extractedLinks, 0);
  const totalConfirmedLinks = trial.batches.reduce((sum, b) => sum + b.confirmedCorrectLinks, 0);
  const totalDuplicates = trial.batches.reduce((sum, b) => sum + (b.duplicateCount ?? 0), 0);
  const totalRejectedLinks = trial.batches.reduce((sum, b) => sum + (b.rejectedLinks ?? 0), 0);

  const emailProgressLabel: PilotMetricStatusLabel =
    totalAlertEmails === 0
      ? "Awaiting data"
      : totalAlertEmails >= 20
      ? "Target achieved"
      : "In progress";

  const extractionPrecisionPct =
    totalExtractedLinks > 0
      ? Math.round((totalConfirmedLinks / totalExtractedLinks) * 1000) / 10
      : null;

  const extractionDisplay =
    extractionPrecisionPct !== null
      ? `${totalConfirmedLinks}/${totalExtractedLinks} (${extractionPrecisionPct}%)`
      : "Awaiting data";

  const extractionLabel: PilotMetricStatusLabel =
    extractionPrecisionPct === null ? "Awaiting data" : "In progress";

  const firstSeenQualityCounts = { full: 0, partial: 0, unavailable: 0 };
  const firstSeenValues = Object.values(trial.firstSeenQuality);
  for (const q of firstSeenValues) {
    firstSeenQualityCounts[q] += 1;
  }

  // Real-world funnel outcomes (real jobs only, never sample records)
  const applicationsSubmitted = realJobs.filter((j) =>
    reachedStage(j, ["applied", "screening", "interview", "offer", "accepted", "rejected", "withdrawn"])
  ).length;
  const interviewsReceived = realJobs.filter((j) =>
    reachedStage(j, ["interview", "offer", "accepted"])
  ).length;
  const offersReceived = realJobs.filter((j) => reachedStage(j, ["offer", "accepted"])).length;
  const outstandingFollowUps = realJobs.filter(
    (j) => ACTIVE_FUNNEL_STAGES.includes(j.stage) && Boolean(j.followUp)
  ).length;
  const overdueFollowUps = realJobs.filter(
    (j) =>
      ACTIVE_FUNNEL_STAGES.includes(j.stage) &&
      isFollowUpOverdue(j.followUp, localTodayIso)
  ).length;

  return {
    pilotStartDate,
    pilotDurationDays,
    frozenCount,
    frozenRatedCount,
    frozenRelevantCount,
    frozenIrrelevantCount,
    frozenUnratedCount,
    relevanceDisplay,
    relevanceStatus,
    relevanceLabel,
    manualMinutes,
    manualJobs,
    assistedMinutes,
    assistedJobs,
    manualMinPerJob,
    assistedMinPerJob,
    timeSavedPct,
    timeSavedDisplay,
    timeSavedLabel,
    totalAlertEmails,
    publicDiscoveryBatches,
    emailProgressLabel,
    totalExtractedLinks,
    totalConfirmedLinks,
    totalDuplicates,
    totalRejectedLinks,
    extractionPrecisionPct,
    extractionDisplay,
    extractionLabel,
    distinctRealRoles: firstSeenValues.length,
    firstSeenQualityCounts,
    applicationsSubmitted,
    interviewsReceived,
    offersReceived,
    outstandingFollowUps,
    overdueFollowUps,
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
