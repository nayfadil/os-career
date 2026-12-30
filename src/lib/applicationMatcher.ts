import type {
  ApplicationEvent,
  ApplicationInboxSettings,
  ApplicationStage,
  JobOpportunity,
} from "../types/career.ts";

export interface MatchCandidateResult {
  exactJobId: string | null;
  candidateJobIds: string[];
  ambiguous: boolean;
  reason: string;
}

export interface AutoApplyDecision {
  eligible: boolean;
  reason: string;
}

const STAGE_ORDER: Record<ApplicationStage, number> = {
  discovered: 0,
  shortlisted: 1,
  applied: 2,
  screening: 3,
  interview: 4,
  offer: 5,
  accepted: 6,
  rejected: 6,
  withdrawn: 6,
  dismissed: 6,
};

export function isStageAtOrPastApplied(stage: ApplicationStage): boolean {
  return STAGE_ORDER[stage] >= STAGE_ORDER.applied;
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function tokenOverlapScore(a: string, b: string): number {
  const tokensA = new Set(normalizeToken(a).split(/\s+/).filter((t) => t.length >= 2));
  const tokensB = new Set(normalizeToken(b).split(/\s+/).filter((t) => t.length >= 2));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap += 1;
  }
  return overlap / Math.max(tokensA.size, tokensB.size);
}

/**
 * Matches an ApplicationEvent against workspace jobs.
 * ONLY a unique exact primarySourceId (or previously bound unique jobId) can produce
 * an exactJobId for automatic matching. Fails closed when multiple jobs share an ID
 * or when only company/title matches exist.
 */
export function matchApplicationEventToJobs(
  event: ApplicationEvent,
  jobs: JobOpportunity[]
): MatchCandidateResult {
  const realJobs = jobs.filter((j) => !j.mock);
  const pool = realJobs.length > 0 ? realJobs : jobs;

  if (event.primarySourceId) {
    const exactMatches = pool.filter((j) => j.id === event.primarySourceId);
    if (exactMatches.length === 1) {
      return {
        exactJobId: exactMatches[0].id,
        candidateJobIds: [exactMatches[0].id],
        ambiguous: false,
        reason: `Exact unique source ID match (${event.primarySourceId}).`,
      };
    }
    if (exactMatches.length > 1) {
      return {
        exactJobId: null,
        candidateJobIds: exactMatches.map((j) => j.id),
        ambiguous: true,
        reason: `Conflicting records share source ID ${event.primarySourceId}. Choose manually.`,
      };
    }
  }

  // Narrow manual choices using company, title, and location similarity
  const scored: Array<{ id: string; score: number }> = [];
  const normEventCompany = normalizeToken(event.companyLabel);
  const normEventRole = normalizeToken(event.roleLabel);

  for (const job of pool) {
    const normJobCompany = normalizeToken(job.company);
    const companyExact =
      normEventCompany.length >= 2 &&
      normJobCompany.length >= 2 &&
      (normJobCompany === normEventCompany ||
        normJobCompany.includes(normEventCompany) ||
        normEventCompany.includes(normJobCompany));
    const titleScore = tokenOverlapScore(event.roleLabel, job.title);
    const companyScore = companyExact ? 1 : tokenOverlapScore(event.companyLabel, job.company);
    const total = companyScore * 0.6 + titleScore * 0.4;

    if (companyExact || total >= 0.35 || (normEventRole.length >= 4 && titleScore >= 0.5)) {
      scored.push({ id: job.id, score: total });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const candidateJobIds = scored.slice(0, 6).map((s) => s.id);

  if (candidateJobIds.length === 0) {
    return {
      exactJobId: null,
      candidateJobIds: [],
      ambiguous: false,
      reason: "No matching job in workspace. Choose an existing job or create a minimal record.",
    };
  }

  return {
    exactJobId: null,
    candidateJobIds,
    ambiguous: true,
    reason:
      candidateJobIds.length === 1
        ? "Candidate matched by company/title only (no verified source ID). Manual confirmation required."
        : `${candidateJobIds.length} possible roles matched by employer/title. Choose the exact role manually.`,
  };
}

/**
 * Evaluates whether a SUBMITTED event is eligible for automatic transition to Applied.
 * Enforces every guard in the v0.7 specification:
 * 1. Explicit opt-in autoApplyVerifiedReceipts enabled
 * 2. Event is SUBMITTED with verified sender authentication and non-forwarded/non-quoted source
 * 3. Tested submission template explicitly enabled in settings.enabledAutoTemplates
 * 4. Exact unique primarySourceId match to a single job
 * 5. Current stage is strictly discovered or shortlisted (no regression or duplicate applied)
 * 6. No prior Applied transition for this job in existing events or stage history
 * 7. Event timestamp is not older than the latest stage event on the job
 */
export function evaluateAutoApplyEligibility(
  event: ApplicationEvent,
  match: MatchCandidateResult,
  matchedJob: JobOpportunity | null,
  settings: ApplicationInboxSettings,
  existingEvents: ApplicationEvent[]
): AutoApplyDecision {
  if (!settings.autoApplyVerifiedReceipts) {
    return { eligible: false, reason: "Review-only mode is active." };
  }
  if (event.kind !== "SUBMITTED" || event.proposedStage !== "applied") {
    return { eligible: false, reason: "Only verified application receipts can auto-apply." };
  }
  if (event.forwardedOrQuoted) {
    return { eligible: false, reason: "Forwarded or quoted messages require manual review." };
  }
  if (!event.senderAuthenticated) {
    return { eligible: false, reason: "Sender authentication could not be verified." };
  }
  if (!event.templateId || !settings.enabledAutoTemplates.includes(event.templateId)) {
    return {
      eligible: false,
      reason: "Submission template is not explicitly enabled for automatic Applied transitions.",
    };
  }
  if (!match.exactJobId || match.ambiguous || !matchedJob) {
    return { eligible: false, reason: "Requires an exact unique source job ID match." };
  }
  if (matchedJob.stage !== "discovered" && matchedJob.stage !== "shortlisted") {
    return {
      eligible: false,
      reason: `Job is already in ${matchedJob.stage} stage; automatic transition skipped.`,
    };
  }

  // Never apply an older receipt if the job already has a newer stage transition
  const lastStageAt = matchedJob.stageHistory[matchedJob.stageHistory.length - 1]?.at;
  if (lastStageAt) {
    const eventMs = Date.parse(event.sourceTimestamp);
    const lastMs = Date.parse(lastStageAt);
    if (Number.isFinite(eventMs) && Number.isFinite(lastMs) && eventMs < lastMs && matchedJob.stageHistory.length > 1) {
      return {
        eligible: false,
        reason: "Receipt timestamp is older than the latest stage history entry.",
      };
    }
  }

  // Enforce at most one Applied transition across independent receipts (A03)
  const alreadyHasAppliedTransition =
    matchedJob.stageHistory.some((se) => se.toStage === "applied" && !se.activityOnly) ||
    existingEvents.some(
      (existing) =>
        existing.jobId === matchedJob.id &&
        existing.kind === "SUBMITTED" &&
        (existing.disposition === "auto_applied" || existing.disposition === "confirmed")
    );
  if (alreadyHasAppliedTransition) {
    return {
      eligible: false,
      reason: "An Applied transition was already recorded for this job.",
    };
  }

  return {
    eligible: true,
    reason: `Verified receipt (${event.templateId}) matched unique job ${matchedJob.id}.`,
  };
}
