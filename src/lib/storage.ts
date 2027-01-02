import {
  DEFAULT_APPLICATION_SETTINGS,
  DEFAULT_TIME_ZONE,
  EMPTY_TRIAL_STATE,
  INITIAL_WORKSPACE,
  createEmptyWorkspace,
} from "./seedData.ts";
import type {
  AnalysisSnapshot,
  ApplicationEvent,
  ApplicationInboxSettings,
  ApplicationStage,
  BackupPreview,
  CandidateProfile,
  EvidenceItem,
  JobOpportunity,
  JobQuality,
  TrialState,
  WorkspaceBackupEnvelope,
  WorkspaceState,
} from "../types/career.ts";

export const STORAGE_KEY = "os-career-workspace-v2";
export const LEGACY_KEYS = ["os-career-prototype-v1", "nukta-career-prototype-v1"];

const VALID_STAGES: ApplicationStage[] = [
  "discovered",
  "shortlisted",
  "applied",
  "screening",
  "interview",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
  "dismissed",
];

const VALID_QUALITIES: JobQuality[] = ["full", "partial", "unavailable"];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadWorkspaceResult {
  state: WorkspaceState;
  error: string | null;
  corruptedRaw: string | null;
  exists: boolean;
}

export function getStorageKeyForOwner(ownerKey: string | null = null): string {
  if (!ownerKey || !ownerKey.trim()) {
    return STORAGE_KEY;
  }
  return `${STORAGE_KEY}::acct::${ownerKey.trim()}`;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasStoredWorkspaceForOwner(
  ownerKey: string | null,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(getStorageKeyForOwner(ownerKey)) !== null;
  } catch {
    return false;
  }
}

export function normalizeJob(raw: Partial<JobOpportunity>, idx: number): JobOpportunity {
  const stage: ApplicationStage = VALID_STAGES.includes(raw.stage as ApplicationStage)
    ? (raw.stage as ApplicationStage)
    : "discovered";
  const quality: JobQuality = VALID_QUALITIES.includes(raw.quality as JobQuality)
    ? (raw.quality as JobQuality)
    : "partial";

  const analysisHistory: AnalysisSnapshot[] = Array.isArray(raw.analysisHistory)
    ? raw.analysisHistory.filter(
        (item): item is AnalysisSnapshot => Boolean(item && typeof item === "object")
      )
    : [];

  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `migrated-${idx}`,
    title: typeof raw.title === "string" ? raw.title : "Untitled role",
    company: typeof raw.company === "string" ? raw.company : "Unknown company",
    location: typeof raw.location === "string" ? raw.location : "Unknown",
    source: typeof raw.source === "string" ? raw.source : "Manual",
    url: typeof raw.url === "string" ? raw.url : null,
    urlFallbackWarning: Boolean(raw.urlFallbackWarning),
    workMode: typeof raw.workMode === "string" ? raw.workMode : "",
    salary: typeof raw.salary === "string" ? raw.salary : "",
    experienceLevel: typeof raw.experienceLevel === "string" ? raw.experienceLevel : "",
    postedAt: typeof raw.postedAt === "string" ? raw.postedAt : "",
    importedAt: typeof raw.importedAt === "string" ? raw.importedAt : undefined,
    sourceQuality: VALID_QUALITIES.includes(raw.sourceQuality as JobQuality)
      ? (raw.sourceQuality as JobQuality)
      : quality,
    profileRevision:
      typeof raw.profileRevision === "number" && Number.isFinite(raw.profileRevision)
        ? raw.profileRevision
        : null,
    quality,
    eligibility:
      raw.eligibility === "eligible" ||
      raw.eligibility === "ineligible" ||
      raw.eligibility === "unknown"
        ? raw.eligibility
        : "unknown",
    score: typeof raw.score === "number" && Number.isFinite(raw.score) ? raw.score : null,
    coverage: typeof raw.coverage === "number" && Number.isFinite(raw.coverage) ? raw.coverage : null,
    summary: typeof raw.summary === "string" ? raw.summary : "",
    recommendation: typeof raw.recommendation === "string" ? raw.recommendation : "",
    requirements: Array.isArray(raw.requirements) ? raw.requirements : [],
    analysisHistory,
    fitKey: typeof raw.fitKey === "string" ? raw.fitKey : undefined,
    fitAt: typeof raw.fitAt === "string" ? raw.fitAt : undefined,
    stage,
    stageHistory:
      Array.isArray(raw.stageHistory) && raw.stageHistory.length > 0
        ? raw.stageHistory
        : [
            {
              id: `mig-${idx}`,
              fromStage: null,
              toStage: stage,
              at: raw.postedAt ? `${raw.postedAt}T08:00:00Z` : "2026-12-28T00:00:00Z",
            },
          ],
    followUp: typeof raw.followUp === "string" ? raw.followUp : "",
    notes: typeof raw.notes === "string" ? raw.notes : "",
    feedback:
      raw.feedback === "Relevant" || raw.feedback === "Not relevant" ? raw.feedback : "",
    feedbackReason: typeof raw.feedbackReason === "string" ? raw.feedbackReason : "",
    stale: Boolean(raw.stale),
    mock: Boolean(raw.mock),
  };
}

function normalizeProfile(raw: Partial<CandidateProfile> | undefined): CandidateProfile {
  const base = INITIAL_WORKSPACE.profile;
  if (!raw || typeof raw !== "object") {
    return structuredClone(base);
  }
  const evidenceItems: EvidenceItem[] = Array.isArray(raw.evidenceItems)
    ? raw.evidenceItems.map((ev, idx) => ({
        id: typeof ev?.id === "string" && ev.id ? ev.id : `ev-mig-${idx}`,
        category:
          ev?.category === "Technical" ||
          ev?.category === "Leadership" ||
          ev?.category === "Domain" ||
          ev?.category === "Eligibility" ||
          ev?.category === "Other"
            ? ev.category
            : "Other",
        title: typeof ev?.title === "string" ? ev.title : "",
        detail: typeof ev?.detail === "string" ? ev.detail : "",
        source: typeof ev?.source === "string" ? ev.source : "Confirmed candidate profile",
        verifiedAt: typeof ev?.verifiedAt === "string" ? ev.verifiedAt : "2026-12-28",
        mock: Boolean(ev?.mock),
      }))
    : structuredClone(base.evidenceItems);

  return {
    name: typeof raw.name === "string" ? raw.name : base.name,
    title: typeof raw.title === "string" ? raw.title : base.title,
    roles: typeof raw.roles === "string" ? raw.roles : base.roles,
    markets: typeof raw.markets === "string" ? raw.markets : base.markets,
    skills: typeof raw.skills === "string" ? raw.skills : base.skills,
    pay: typeof raw.pay === "string" ? raw.pay : base.pay,
    notes: typeof raw.notes === "string" ? raw.notes : base.notes,
    revision:
      typeof raw.revision === "number" && Number.isInteger(raw.revision) && raw.revision >= 1
        ? raw.revision
        : 1,
    timeZone:
      typeof raw.timeZone === "string" && raw.timeZone.trim()
        ? raw.timeZone.trim()
        : DEFAULT_TIME_ZONE,
    sampleConfirmed:
      typeof raw.sampleConfirmed === "boolean" ? raw.sampleConfirmed : false,
    evidenceItems,
  };
}

function normalizeTrial(raw: Partial<TrialState> | undefined): TrialState {
  if (!raw || typeof raw !== "object") {
    return structuredClone(EMPTY_TRIAL_STATE);
  }
  return {
    startedAt: typeof raw.startedAt === "string" ? raw.startedAt : null,
    onboardingDismissed: Boolean(raw.onboardingDismissed),
    lastHecaProfileCopyAt:
      typeof raw.lastHecaProfileCopyAt === "string" ? raw.lastHecaProfileCopyAt : null,
    lastDiscoveryPromptCopyAt:
      typeof raw.lastDiscoveryPromptCopyAt === "string" ? raw.lastDiscoveryPromptCopyAt : null,
    scannedMessageIds: Array.isArray(raw.scannedMessageIds)
      ? raw.scannedMessageIds.filter((x): x is string => typeof x === "string" && x.length > 0)
      : [],
    batches: Array.isArray(raw.batches) ? raw.batches : [],
    firstSeenQuality:
      raw.firstSeenQuality && typeof raw.firstSeenQuality === "object"
        ? { ...raw.firstSeenQuality }
        : {},
    frozenTopTen: Array.isArray(raw.frozenTopTen) ? raw.frozenTopTen : [],
    timeLogs: Array.isArray(raw.timeLogs) ? raw.timeLogs : [],
  };
}

function normalizeApplicationSettings(
  raw: Partial<ApplicationInboxSettings> | undefined
): ApplicationInboxSettings {
  if (!raw || typeof raw !== "object") {
    return structuredClone(DEFAULT_APPLICATION_SETTINGS);
  }
  return {
    autoApplyVerifiedReceipts: Boolean(raw.autoApplyVerifiedReceipts),
    enabledAutoTemplates: Array.isArray(raw.enabledAutoTemplates)
      ? raw.enabledAutoTemplates.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      : [],
    pollingEnabled: Boolean(raw.pollingEnabled),
    aiConsentGranted: Boolean(raw.aiConsentGranted),
    aiPolicyReviewed: Boolean(raw.aiPolicyReviewed),
  };
}

function normalizeApplicationEvents(raw: unknown): ApplicationEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: ApplicationEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const ev = item as Partial<ApplicationEvent>;
    if (typeof ev.id !== "string" || !ev.id.trim()) continue;
    if (typeof ev.messageDigest !== "string" || !ev.messageDigest.trim()) continue;
    // Strip any accidental disallowed raw-mail fields on restore/load
    out.push({
      id: ev.id.trim(),
      messageDigest: ev.messageDigest.trim(),
      dedupKey:
        typeof ev.dedupKey === "string" && ev.dedupKey.trim()
          ? ev.dedupKey.trim()
          : `${ev.messageDigest}::${ev.kind ?? "UNKNOWN"}::${ev.primarySourceId ?? "none"}`,
      kind: ev.kind ?? "UNKNOWN",
      source: typeof ev.source === "string" ? ev.source.slice(0, 80) : "Email",
      sourceTimestamp:
        typeof ev.sourceTimestamp === "string" && ev.sourceTimestamp
          ? ev.sourceTimestamp
          : new Date().toISOString(),
      capturedAt:
        typeof ev.capturedAt === "string" && ev.capturedAt
          ? ev.capturedAt
          : new Date().toISOString(),
      relativeDateAmbiguous: Boolean(ev.relativeDateAmbiguous),
      jobId: typeof ev.jobId === "string" && ev.jobId.trim() ? ev.jobId.trim() : null,
      candidateJobIds: Array.isArray(ev.candidateJobIds)
        ? ev.candidateJobIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        : undefined,
      primarySourceId:
        typeof ev.primarySourceId === "string" && ev.primarySourceId.trim()
          ? ev.primarySourceId.trim()
          : null,
      roleLabel: typeof ev.roleLabel === "string" ? ev.roleLabel.slice(0, 140) : "Unknown role",
      companyLabel:
        typeof ev.companyLabel === "string" ? ev.companyLabel.slice(0, 120) : "Unknown employer",
      proposedStage:
        ev.proposedStage && VALID_STAGES.includes(ev.proposedStage) ? ev.proposedStage : null,
      method: ev.method === "deepseek" || ev.method === "manual" ? ev.method : "rule",
      reasonCode: ev.reasonCode ?? "MANUAL_REVIEW",
      reasonDetail: typeof ev.reasonDetail === "string" ? ev.reasonDetail.slice(0, 260) : "",
      senderAuthenticated: Boolean(ev.senderAuthenticated),
      templateId: typeof ev.templateId === "string" ? ev.templateId : null,
      confidence:
        typeof ev.confidence === "number" && Number.isFinite(ev.confidence)
          ? Math.min(1, Math.max(0, ev.confidence))
          : null,
      disposition:
        ev.disposition === "auto_applied" ||
        ev.disposition === "confirmed" ||
        ev.disposition === "ignored" ||
        ev.disposition === "undone" ||
        ev.disposition === "conflict"
          ? ev.disposition
          : "pending",
      priorStage: ev.priorStage && VALID_STAGES.includes(ev.priorStage) ? ev.priorStage : null,
      newStage: ev.newStage && VALID_STAGES.includes(ev.newStage) ? ev.newStage : null,
      stageEventId: typeof ev.stageEventId === "string" ? ev.stageEventId : null,
      undoneByEventId: typeof ev.undoneByEventId === "string" ? ev.undoneByEventId : null,
      language: ev.language === "en" || ev.language === "id" ? ev.language : "unknown",
      forwardedOrQuoted: Boolean(ev.forwardedOrQuoted),
    });
  }
  return out;
}

export function normalizeWorkspaceState(raw: Partial<WorkspaceState>): WorkspaceState {
  const applicationEvents = normalizeApplicationEvents(raw.applicationEvents);
  const applicationEventMessageDigests = Array.isArray(raw.applicationEventMessageDigests)
    ? Array.from(
        new Set(
          raw.applicationEventMessageDigests.filter(
            (x): x is string => typeof x === "string" && x.length > 0
          )
        )
      )
    : Array.from(new Set(applicationEvents.map((e) => e.messageDigest)));

  return {
    schemaVersion: 1,
    cleared: Boolean(raw.cleared),
    lastImport: typeof raw.lastImport === "string" ? raw.lastImport : null,
    lastBackupAt: typeof raw.lastBackupAt === "string" ? raw.lastBackupAt : null,
    profile: normalizeProfile(raw.profile),
    jobs: Array.isArray(raw.jobs) ? raw.jobs.map((j, i) => normalizeJob(j, i)) : [],
    trial: normalizeTrial(raw.trial),
    applicationEvents,
    applicationEventMessageDigests,
    applicationSettings: normalizeApplicationSettings(raw.applicationSettings),
  };
}

/**
 * Loads the persisted workspace strictly scoped to `ownerKey` (null = local guest).
 * Signed-in accounts NEVER inherit legacy guest keys or sample data automatically.
 * On read/parse failure, preserves raw data without loading sample data over it.
 */
export function loadWorkspace(
  storage: StorageLike | null = getDefaultStorage(),
  ownerKey: string | null = null
): LoadWorkspaceResult {
  if (!storage) {
    return {
      state: ownerKey ? createEmptyWorkspace() : structuredClone(INITIAL_WORKSPACE),
      error: null,
      corruptedRaw: null,
      exists: false,
    };
  }

  const targetKey = getStorageKeyForOwner(ownerKey);
  let primaryRaw: string | null = null;
  try {
    primaryRaw = storage.getItem(targetKey);
  } catch (err) {
    return {
      state: createEmptyWorkspace(),
      error: `Browser storage could not be read (${err instanceof Error ? err.message : "access error"}). Sample data was not loaded over your storage.`,
      corruptedRaw: null,
      exists: false,
    };
  }

  if (primaryRaw !== null) {
    try {
      const parsed = JSON.parse(primaryRaw) as Partial<WorkspaceState>;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.jobs) || !parsed.profile) {
        throw new Error("Stored workspace is missing required profile or jobs fields.");
      }
      return {
        state: normalizeWorkspaceState(parsed),
        error: null,
        corruptedRaw: null,
        exists: true,
      };
    } catch (err) {
      return {
        state: createEmptyWorkspace(),
        error: `Saved workspace data could not be parsed (${err instanceof Error ? err.message : "invalid JSON"}). Your raw stored record has been preserved without loading sample data over it.`,
        corruptedRaw: primaryRaw,
        exists: true,
      };
    }
  }

  // Signed-in accounts do NOT auto-migrate legacy keys or auto-seed sample data
  if (ownerKey) {
    return {
      state: createEmptyWorkspace(),
      error: null,
      corruptedRaw: null,
      exists: false,
    };
  }

  // Guest mode only: migrate legacy keys when primary guest key is absent
  for (const legacyKey of LEGACY_KEYS) {
    try {
      const legacyRaw = storage.getItem(legacyKey);
      if (!legacyRaw) continue;
      const parsed = JSON.parse(legacyRaw) as Partial<WorkspaceState>;
      if (parsed && Array.isArray(parsed.jobs) && parsed.profile) {
        const migrated = normalizeWorkspaceState(parsed);
        storage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return { state: migrated, error: null, corruptedRaw: null, exists: true };
      }
    } catch {
      // Ignore corrupt legacy keys when primary is absent
    }
  }

  return {
    state: structuredClone(INITIAL_WORKSPACE),
    error: null,
    corruptedRaw: null,
    exists: false,
  };
}

export function saveWorkspace(
  state: WorkspaceState,
  storage: StorageLike | null = getDefaultStorage(),
  ownerKey: string | null = null
): string | null {
  if (!storage) return null;
  try {
    const serialized = JSON.stringify(state);
    storage.setItem(getStorageKeyForOwner(ownerKey), serialized);
    return null;
  } catch (err) {
    return `Could not write to browser storage (${err instanceof Error ? err.message : "quota or access error"}). Your previous persisted workspace was kept intact. Export a backup copy before closing this tab.`;
  }
}

/**
 * Copies the existing guest workspace into a signed-in account's owner-scoped key.
 * Preserves the original guest workspace if the copy fails.
 */
export function linkGuestWorkspaceToAccount(
  ownerKey: string,
  storage: StorageLike | null = getDefaultStorage()
): { state: WorkspaceState | null; error: string | null } {
  if (!ownerKey || !storage) {
    return { state: null, error: "Account owner key and browser storage are required." };
  }
  const guest = loadWorkspace(storage, null);
  if (guest.error) {
    return { state: null, error: guest.error };
  }
  const cloned = normalizeWorkspaceState(structuredClone(guest.state));
  const writeErr = saveWorkspace(cloned, storage, ownerKey);
  if (writeErr) {
    return { state: null, error: writeErr };
  }
  return { state: cloned, error: null };
}

/**
 * Clears the workspace strictly for `ownerKey`.
 * Removes legacy keys only when clearing guest mode.
 */
export function clearPersistedWorkspace(
  storage: StorageLike | null = getDefaultStorage(),
  ownerKey: string | null = null
): { state: WorkspaceState; error: string | null } {
  const empty = createEmptyWorkspace();
  if (!storage) return { state: empty, error: null };
  try {
    if (!ownerKey) {
      for (const legacyKey of LEGACY_KEYS) {
        storage.removeItem(legacyKey);
      }
    }
    storage.setItem(getStorageKeyForOwner(ownerKey), JSON.stringify(empty));
    return { state: empty, error: null };
  } catch (err) {
    return {
      state: empty,
      error: `Could not clear browser storage (${err instanceof Error ? err.message : "write error"}).`,
    };
  }
}

export function createWorkspaceBackupEnvelope(
  state: WorkspaceState,
  exportedAt = new Date().toISOString()
): WorkspaceBackupEnvelope {
  return {
    backupVersion: 2,
    schemaVersion: 1,
    kind: "os-career-workspace-backup",
    exportedAt,
    workspace: normalizeWorkspaceState(state),
  };
}

export function serializeWorkspaceBackup(state: WorkspaceState): string {
  return JSON.stringify(createWorkspaceBackupEnvelope(state), null, 2);
}

/**
 * Validates and previews a full workspace backup file.
 * Strictly rejects job-only import payloads so a job batch can never replace a workspace.
 */
export function parseAndPreviewBackup(rawText: string): BackupPreview {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Backup file is empty.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(
      `Backup file is not valid JSON: ${err instanceof Error ? err.message : "syntax error"}.`
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Backup file must be a JSON object.");
  }

  const obj = parsed as Record<string, unknown>;

  let workspaceRaw: Partial<WorkspaceState>;
  let exportedAt = "Unknown timestamp";

  if (obj.kind === "os-career-workspace-backup" && obj.backupVersion === 2) {
    if (!obj.workspace || typeof obj.workspace !== "object") {
      throw new Error("Backup envelope is missing the workspace payload.");
    }
    workspaceRaw = obj.workspace as Partial<WorkspaceState>;
    if (typeof obj.exportedAt === "string") exportedAt = obj.exportedAt;
  } else if (obj.schemaVersion === 1 && obj.profile && Array.isArray(obj.jobs)) {
    workspaceRaw = obj as Partial<WorkspaceState>;
    if (typeof obj.exportedAt === "string") exportedAt = obj.exportedAt;
  } else if (obj.schemaVersion === 1 && Array.isArray(obj.jobs) && !obj.profile) {
    throw new Error(
      "This file is a job-only import batch, not a workspace backup. Use the Job Import section instead so your profile and history are not replaced."
    );
  } else {
    throw new Error(
      "Unrecognized backup format. Expected an OS Career workspace backup (backupVersion 2 or v0.3.0 export with profile and jobs)."
    );
  }

  if (!workspaceRaw.profile || typeof workspaceRaw.profile !== "object") {
    throw new Error("Backup is missing a valid candidate profile.");
  }
  if (!Array.isArray(workspaceRaw.jobs)) {
    throw new Error("Backup is missing a valid jobs array.");
  }

  const normalized = normalizeWorkspaceState(workspaceRaw);
  const sampleJobs = normalized.jobs.filter((j) => j.mock).length;
  const realJobs = normalized.jobs.length - sampleJobs;
  const stageEventCount = normalized.jobs.reduce(
    (sum, j) => sum + (j.stageHistory?.length ?? 0),
    0
  );

  return {
    exportedAt,
    candidateName: normalized.profile.name || "Unnamed candidate",
    profileRevision: normalized.profile.revision,
    totalJobs: normalized.jobs.length,
    realJobs,
    sampleJobs,
    evidenceCount: normalized.profile.evidenceItems.length,
    stageEventCount,
    trialBatchCount: normalized.trial.batches.length,
    timeLogCount: normalized.trial.timeLogs.length,
    frozenCount: normalized.trial.frozenTopTen.length,
    applicationEventCount: (normalized.applicationEvents ?? []).length,
    workspace: normalized,
  };
}
