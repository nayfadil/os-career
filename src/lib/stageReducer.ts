import {
  evaluateAutoApplyEligibility,
  isStageAtOrPastApplied,
  matchApplicationEventToJobs,
} from "./applicationMatcher.ts";
import { DEFAULT_APPLICATION_SETTINGS } from "./seedData.ts";
import type {
  ApplicationEvent,
  ApplicationEventMethod,
  ApplicationStage,
  JobOpportunity,
  StageEvent,
  WorkspaceState,
} from "../types/career.ts";

export interface StageTransitionParams {
  jobId: string;
  nextStage: ApplicationStage;
  note?: string;
  nowIso?: string;
  sourceTimestamp?: string;
  applicationEventId?: string;
  method?: ApplicationEventMethod;
  expectedStage?: ApplicationStage;
  expectedHistoryLength?: number;
}

export interface StageTransitionOutcome {
  state: WorkspaceState;
  changed: boolean;
  stageEventId: string | null;
  reason?: string;
}

/**
 * Pure stage transition reducer extracted from WorkspaceContext so manual transitions,
 * inbox confirmations, auto-applied receipts, and undo all share identical guards.
 */
export function applyStageTransition(
  state: WorkspaceState,
  params: StageTransitionParams
): StageTransitionOutcome {
  const {
    jobId,
    nextStage,
    note,
    nowIso = new Date().toISOString(),
    sourceTimestamp,
    applicationEventId,
    method = "manual",
    expectedStage,
    expectedHistoryLength,
  } = params;

  const target = state.jobs.find((j) => j.id === jobId);
  if (!target) {
    return { state, changed: false, stageEventId: null, reason: "Job not found." };
  }
  if (expectedStage !== undefined && target.stage !== expectedStage) {
    return {
      state,
      changed: false,
      stageEventId: null,
      reason: `Expected stage ${expectedStage}, but job is currently ${target.stage}.`,
    };
  }
  if (
    expectedHistoryLength !== undefined &&
    target.stageHistory.length !== expectedHistoryLength
  ) {
    return {
      state,
      changed: false,
      stageEventId: null,
      reason: "Job stage history changed concurrently. Refresh and review again.",
    };
  }
  if (target.stage === nextStage) {
    return { state, changed: false, stageEventId: null, reason: "Already in target stage." };
  }

  const stageEventId = `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const nextEvent: StageEvent = {
    id: stageEventId,
    fromStage: target.stage,
    toStage: nextStage,
    at: nowIso,
    note: note?.trim() || undefined,
    sourceTimestamp,
    applicationEventId,
    method,
  };

  return {
    changed: true,
    stageEventId,
    state: {
      ...state,
      jobs: state.jobs.map((job) =>
        job.id === jobId
          ? {
              ...job,
              stage: nextStage,
              stageHistory: [...job.stageHistory, nextEvent],
            }
          : job
      ),
    },
  };
}

function appendActivityToJob(
  state: WorkspaceState,
  jobId: string,
  event: ApplicationEvent,
  nowIso: string
): { state: WorkspaceState; stageEventId: string | null } {
  const target = state.jobs.find((j) => j.id === jobId);
  if (!target) return { state, stageEventId: null };

  // Prevent duplicate activity entry for the same messageDigest + kind
  const alreadyLogged = target.stageHistory.some(
    (se) => se.applicationEventId === event.id
  );
  if (alreadyLogged) return { state, stageEventId: null };

  const stageEventId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const activityEntry: StageEvent = {
    id: stageEventId,
    fromStage: target.stage,
    toStage: target.stage,
    at: nowIso,
    sourceTimestamp: event.sourceTimestamp,
    applicationEventId: event.id,
    method: event.method,
    activityOnly: true,
    note:
      event.kind === "CV_DOWNLOADED"
        ? "Activity: Employer downloaded CV/resume (no stage change)"
        : "Activity: Application viewed by employer (no stage change)",
  };

  return {
    stageEventId,
    state: {
      ...state,
      jobs: state.jobs.map((job) =>
        job.id === jobId
          ? { ...job, stageHistory: [...job.stageHistory, activityEntry] }
          : job
      ),
    },
  };
}

export interface IngestEventsOutcome {
  state: WorkspaceState;
  addedEvents: number;
  autoAppliedCount: number;
  pendingCount: number;
  ignoredCount: number;
  skippedDuplicateCount: number;
}

/**
 * Ingests parsed ApplicationEvents into the workspace ledger with strict deduplication,
 * exact-ID matching, history-conflict detection, and opt-in auto-apply guards.
 * Never touches trial discovery batch counts or scannedMessageIds.
 */
export function ingestApplicationEventsToWorkspace(
  state: WorkspaceState,
  incomingEvents: ApplicationEvent[],
  scannedEventDigests: string[],
  nowIso = new Date().toISOString()
): IngestEventsOutcome {
  const settings = state.applicationSettings ?? DEFAULT_APPLICATION_SETTINGS;
  const existingEvents = state.applicationEvents ?? [];
  const existingDedupKeys = new Set(existingEvents.map((e) => e.dedupKey));
  const existingDigests = new Set(state.applicationEventMessageDigests ?? []);

  let workingState: WorkspaceState = state;
  const newEvents: ApplicationEvent[] = [];
  let autoAppliedCount = 0;
  let pendingCount = 0;
  let ignoredCount = 0;
  let skippedDuplicateCount = 0;

  for (const rawEvent of incomingEvents) {
    // Deduplicate by owner + message + canonical event + primary vacancy
    if (existingDedupKeys.has(rawEvent.dedupKey)) {
      skippedDuplicateCount += 1;
      continue;
    }
    existingDedupKeys.add(rawEvent.dedupKey);

    if (rawEvent.disposition === "ignored") {
      newEvents.push(rawEvent);
      ignoredCount += 1;
      continue;
    }

    const match = matchApplicationEventToJobs(rawEvent, workingState.jobs);
    const matchedJob = match.exactJobId
      ? workingState.jobs.find((j) => j.id === match.exactJobId) ?? null
      : null;

    const eventWithMatch: ApplicationEvent = {
      ...rawEvent,
      jobId: match.exactJobId,
      candidateJobIds: match.candidateJobIds,
    };

    // Check for historical conflict (e.g. older receipt after interview/rejected/dismissed) (A04)
    if (
      matchedJob &&
      eventWithMatch.kind === "SUBMITTED" &&
      isStageAtOrPastApplied(matchedJob.stage)
    ) {
      const conflictEvent: ApplicationEvent = {
        ...eventWithMatch,
        disposition: "conflict",
        reasonCode: "HISTORY_CONFLICT",
        reasonDetail: `Job is already in ${matchedJob.stage} stage. No automatic stage change applied.`,
        priorStage: matchedJob.stage,
        newStage: matchedJob.stage,
      };
      newEvents.push(conflictEvent);
      pendingCount += 1;
      continue;
    }

    // Activity-only events (VIEWED / CV_DOWNLOADED) with exact verified match attach activity without stage move (A06)
    if (
      matchedJob &&
      (eventWithMatch.kind === "VIEWED" || eventWithMatch.kind === "CV_DOWNLOADED") &&
      eventWithMatch.senderAuthenticated &&
      !eventWithMatch.forwardedOrQuoted
    ) {
      const actResult = appendActivityToJob(workingState, matchedJob.id, eventWithMatch, nowIso);
      workingState = actResult.state;
      newEvents.push({
        ...eventWithMatch,
        disposition: "confirmed",
        priorStage: matchedJob.stage,
        newStage: matchedJob.stage,
        stageEventId: actResult.stageEventId,
      });
      continue;
    }

    // Evaluate strict opt-in auto-apply eligibility (A01, A02, A03, A08)
    const allEventsSoFar = [...newEvents, ...existingEvents];
    const autoDecision = evaluateAutoApplyEligibility(
      eventWithMatch,
      match,
      matchedJob,
      settings,
      allEventsSoFar
    );

    if (autoDecision.eligible && matchedJob) {
      const transition = applyStageTransition(workingState, {
        jobId: matchedJob.id,
        nextStage: "applied",
        note: `Auto-applied from verified ${eventWithMatch.source} receipt`,
        nowIso,
        sourceTimestamp: eventWithMatch.sourceTimestamp,
        applicationEventId: eventWithMatch.id,
        method: "rule",
        expectedStage: matchedJob.stage,
        expectedHistoryLength: matchedJob.stageHistory.length,
      });
      if (transition.changed) {
        workingState = transition.state;
        newEvents.push({
          ...eventWithMatch,
          disposition: "auto_applied",
          priorStage: matchedJob.stage,
          newStage: "applied",
          stageEventId: transition.stageEventId,
          reasonDetail: autoDecision.reason,
        });
        autoAppliedCount += 1;
        continue;
      }
    }

    // Otherwise stays pending in Application Inbox for explicit owner review
    const pendingEvent: ApplicationEvent = {
      ...eventWithMatch,
      disposition: "pending",
      reasonCode:
        !matchedJob && match.ambiguous
          ? "AMBIGUOUS_MATCH"
          : !matchedJob && match.candidateJobIds.length === 0
          ? "MISSING_JOB"
          : eventWithMatch.reasonCode,
      reasonDetail:
        eventWithMatch.reasonDetail || match.reason,
    };
    newEvents.push(pendingEvent);
    pendingCount += 1;
  }

  for (const digest of scannedEventDigests) {
    if (digest) existingDigests.add(digest);
  }
  for (const ev of newEvents) {
    existingDigests.add(ev.messageDigest);
  }

  return {
    state: {
      ...workingState,
      applicationEvents: [...newEvents, ...existingEvents],
      applicationEventMessageDigests: Array.from(existingDigests),
    },
    addedEvents: newEvents.length,
    autoAppliedCount,
    pendingCount,
    ignoredCount,
    skippedDuplicateCount,
  };
}

export interface ConfirmEventParams {
  eventId: string;
  targetJobId: string;
  targetStage?: ApplicationStage | null;
  nowIso?: string;
}

export interface ConfirmEventOutcome {
  state: WorkspaceState;
  ok: boolean;
  message: string;
}

/**
 * Atomically confirms a pending/conflict ApplicationEvent against a specific job,
 * committing both event disposition and job stage/activity history in one reducer step.
 */
export function confirmApplicationEventInWorkspace(
  state: WorkspaceState,
  params: ConfirmEventParams
): ConfirmEventOutcome {
  const { eventId, targetJobId, targetStage, nowIso = new Date().toISOString() } = params;
  const events = state.applicationEvents ?? [];
  const ev = events.find((item) => item.id === eventId);
  if (!ev) return { state, ok: false, message: "Application event not found." };
  if (ev.disposition === "confirmed" || ev.disposition === "auto_applied") {
    return { state, ok: false, message: "This event was already applied." };
  }

  const job = state.jobs.find((j) => j.id === targetJobId);
  if (!job) return { state, ok: false, message: "Selected job was not found in your workspace." };

  const effectiveStage = targetStage !== undefined ? targetStage : ev.proposedStage;

  // Activity-only confirmation (VIEWED / CV_DOWNLOADED)
  if (!effectiveStage || ev.kind === "VIEWED" || ev.kind === "CV_DOWNLOADED") {
    const act = appendActivityToJob(state, job.id, ev, nowIso);
    const updatedEvents = events.map((item) =>
      item.id === eventId
        ? {
            ...item,
            jobId: job.id,
            disposition: "confirmed" as const,
            priorStage: job.stage,
            newStage: job.stage,
            stageEventId: act.stageEventId,
          }
        : item
    );
    return {
      state: { ...act.state, applicationEvents: updatedEvents },
      ok: true,
      message: `Logged activity on ${job.title} without changing stage.`,
    };
  }

  // Enforce one Applied transition if already applied/past applied and trying to confirm SUBMITTED
  if (ev.kind === "SUBMITTED" && effectiveStage === "applied" && isStageAtOrPastApplied(job.stage)) {
    const updatedEvents = events.map((item) =>
      item.id === eventId
        ? {
            ...item,
            jobId: job.id,
            disposition: "conflict" as const,
            reasonCode: "HISTORY_CONFLICT" as const,
            reasonDetail: `Job is already in ${job.stage}; duplicate Applied transition prevented.`,
          }
        : item
    );
    return {
      state: { ...state, applicationEvents: updatedEvents },
      ok: false,
      message: `Job is already in ${job.stage}; skipped duplicate Applied transition.`,
    };
  }

  const transition = applyStageTransition(state, {
    jobId: job.id,
    nextStage: effectiveStage,
    note: `Confirmed from ${ev.source} (${ev.method} event)`,
    nowIso,
    sourceTimestamp: ev.sourceTimestamp,
    applicationEventId: ev.id,
    method: ev.method,
    expectedStage: job.stage,
    expectedHistoryLength: job.stageHistory.length,
  });

  if (!transition.changed) {
    return {
      state,
      ok: false,
      message: transition.reason || "Could not update job stage.",
    };
  }

  const updatedEvents = (transition.state.applicationEvents ?? []).map((item) =>
    item.id === eventId
      ? {
          ...item,
          jobId: job.id,
          disposition: "confirmed" as const,
          priorStage: job.stage,
          newStage: effectiveStage,
          stageEventId: transition.stageEventId,
        }
      : item
  );

  return {
    state: {
      ...transition.state,
      applicationEvents: updatedEvents,
    },
    ok: true,
    message: `Moved ${job.title} to ${effectiveStage}.`,
  };
}

export function ignoreApplicationEventInWorkspace(
  state: WorkspaceState,
  eventId: string
): WorkspaceState {
  return {
    ...state,
    applicationEvents: (state.applicationEvents ?? []).map((ev) =>
      ev.id === eventId ? { ...ev, disposition: "ignored" } : ev
    ),
  };
}

export interface UndoEventOutcome {
  state: WorkspaceState;
  ok: boolean;
  message: string;
}

/**
 * Reversibly undoes a confirmed or auto-applied event by appending a compensating StageEvent.
 * Refuses to overwrite newer intervening manual or inbox stage changes (A09).
 * Preserves follow-up dates, notes, score, feedback, and message digest ledger.
 */
export function undoApplicationEventInWorkspace(
  state: WorkspaceState,
  eventId: string,
  nowIso = new Date().toISOString()
): UndoEventOutcome {
  const events = state.applicationEvents ?? [];
  const ev = events.find((item) => item.id === eventId);
  if (!ev) return { state, ok: false, message: "Application event not found." };
  if (ev.disposition === "undone") {
    return { state, ok: false, message: "This event was already undone." };
  }
  if (ev.disposition !== "confirmed" && ev.disposition !== "auto_applied") {
    return { state, ok: false, message: "Only confirmed or auto-applied events can be undone." };
  }
  if (!ev.jobId || !ev.priorStage || !ev.stageEventId) {
    return { state, ok: false, message: "No stage change is linked to this event." };
  }

  const job = state.jobs.find((j) => j.id === ev.jobId);
  if (!job) {
    return { state, ok: false, message: "Linked job no longer exists in your workspace." };
  }

  // Check if any later non-activity stage transition happened after this event (A09)
  const stageMutatingHistory = job.stageHistory.filter((se) => !se.activityOnly);
  const latestStageEvent = stageMutatingHistory[stageMutatingHistory.length - 1];
  if (!latestStageEvent || latestStageEvent.id !== ev.stageEventId) {
    return {
      state,
      ok: false,
      message:
        "A newer stage change was recorded after this event. Update the stage manually to avoid overwriting newer history.",
    };
  }

  const compensatingId = `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const compensatingEvent: StageEvent = {
    id: compensatingId,
    fromStage: job.stage,
    toStage: ev.priorStage,
    at: nowIso,
    note: `Undid ${ev.method} event (${ev.kind})`,
    applicationEventId: ev.id,
    method: "manual",
    compensatesEventId: ev.stageEventId,
  };

  return {
    ok: true,
    message: `Restored ${job.title} to ${ev.priorStage}. Notes and follow-up date preserved.`,
    state: {
      ...state,
      jobs: state.jobs.map((j) =>
        j.id === job.id
          ? {
              ...j,
              stage: ev.priorStage!,
              stageHistory: [...j.stageHistory, compensatingEvent],
            }
          : j
      ),
      applicationEvents: events.map((item) =>
        item.id === eventId
          ? {
              ...item,
              disposition: "undone",
              undoneByEventId: compensatingId,
            }
          : item
      ),
    },
  };
}

/**
 * Creates a user-confirmed minimal job record from an unmatched ApplicationEvent.
 * Never invents salary, job URL, profile revision, or score.
 */
export function createMinimalJobFromEventInWorkspace(
  state: WorkspaceState,
  eventId: string,
  overrides: { title: string; company: string; location?: string },
  localTodayIso: string,
  nowIso = new Date().toISOString()
): { state: WorkspaceState; job: JobOpportunity | null; error?: string } {
  const events = state.applicationEvents ?? [];
  const ev = events.find((item) => item.id === eventId);
  if (!ev) return { state, job: null, error: "Application event not found." };

  const title = overrides.title.trim();
  const company = overrides.company.trim();
  if (!title || !company) {
    return { state, job: null, error: "Role title and company are required." };
  }

  const id =
    ev.primarySourceId && !state.jobs.some((j) => j.id === ev.primarySourceId)
      ? ev.primarySourceId
      : `inbox:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const newJob: JobOpportunity = {
    id,
    title,
    company,
    location: overrides.location?.trim() || "Unknown",
    source: ev.source || "Email",
    url: null,
    workMode: "",
    salary: "",
    experienceLevel: "",
    postedAt: localTodayIso,
    importedAt: nowIso,
    sourceQuality: "unavailable",
    profileRevision: null,
    quality: "unavailable",
    eligibility: "unknown",
    score: null,
    coverage: null,
    summary: "Minimal record confirmed from Application Inbox. No job description or score imported.",
    recommendation: "",
    requirements: [],
    analysisHistory: [],
    stage: "discovered",
    stageHistory: [
      {
        id: `sh-${Date.now()}`,
        fromStage: null,
        toStage: "discovered",
        at: nowIso,
        sourceTimestamp: ev.sourceTimestamp,
        note: "Minimal record created from Application Inbox",
        method: "manual",
      },
    ],
    followUp: "",
    notes: "",
    feedback: "",
    feedbackReason: "",
    mock: false,
  };

  return {
    job: newJob,
    state: {
      ...state,
      cleared: false,
      jobs: [newJob, ...state.jobs],
      applicationEvents: events.map((item) =>
        item.id === eventId ? { ...item, jobId: newJob.id } : item
      ),
    },
  };
}

/**
 * Serializes cross-tab workspace writes using Web Locks when available.
 */
export async function runWithWorkspaceLock<T>(
  ownerKey: string | null,
  fn: () => Promise<T> | T
): Promise<T> {
  const lockName = `os-career-workspace-lock::${ownerKey || "guest"}`;
  if (typeof navigator !== "undefined" && navigator.locks && typeof navigator.locks.request === "function") {
    return navigator.locks.request(lockName, async () => fn());
  }
  return fn();
}
