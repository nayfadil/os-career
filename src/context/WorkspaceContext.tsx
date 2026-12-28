"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  applyImportPreview,
  getLocalDateIso,
  previewFlexibleImport,
  sanitizeHttpsUrlWithInfo,
  stageLabel,
} from "@/lib/jobService";
import { INITIAL_WORKSPACE } from "@/lib/seedData";
import {
  clearPersistedWorkspace,
  loadWorkspace,
  saveWorkspace,
  serializeWorkspaceBackup,
} from "@/lib/storage";
import {
  appendReviewTimeLog,
  collectFrozenTopTen,
  recordTrialBatch,
  serializeRedactedTrialSummary,
} from "@/lib/trialMetrics";
import type {
  ApplicationStage,
  BackupPreview,
  CandidateProfile,
  EvidenceItem,
  FeedbackReason,
  ImportPreviewResult,
  ImportSummary,
  JobOpportunity,
  JobQuality,
  TrialBatchSourceType,
  WorkspaceState,
} from "@/types/career";

export interface ManualJobInput {
  title: string;
  company: string;
  location: string;
  source: string;
  workMode: string;
  experienceLevel: string;
  salary: string;
  url: string;
  summary: string;
  quality: JobQuality;
}

export interface TrialBatchMetaInput {
  sourceType?: TrialBatchSourceType;
  alertEmailsExamined: number;
  extractedLinks: number;
  confirmedCorrectLinks: number;
  duplicateCount?: number;
  notes?: string;
}

interface WorkspaceContextValue {
  state: WorkspaceState;
  isLoading: boolean;
  storageError: string | null;
  corruptedRaw: string | null;
  dismissStorageError: () => void;
  exportCorruptedRaw: () => void;
  hasMockData: boolean;
  hasSampleEvidence: boolean;
  localTodayIso: string;
  selectedJobId: string | null;
  openJobDetail: (id: string) => void;
  closeJobDetail: () => void;
  isAddModalOpen: boolean;
  openAddModal: () => void;
  closeAddModal: () => void;
  toastMessage: string;
  notify: (msg: string) => void;
  addManualJob: (input: ManualJobInput) => { ok: boolean; error?: string };
  removeJob: (id: string) => void;
  updateJobStage: (id: string, nextStage: ApplicationStage, note?: string) => void;
  toggleShortlist: (id: string) => void;
  updateJobNotes: (id: string, notes: string) => void;
  updateJobFollowUp: (id: string, followUp: string) => void;
  setJobFeedback: (
    id: string,
    feedback: "Relevant" | "Not relevant",
    reason?: FeedbackReason
  ) => void;
  confirmAnalysisForCurrentProfile: (id: string) => void;
  saveProfile: (
    next: Omit<CandidateProfile, "evidenceItems" | "revision" | "sampleConfirmed">
  ) => { changed: boolean };
  addEvidenceItem: (item: Omit<EvidenceItem, "id" | "verifiedAt">) => void;
  removeEvidenceItem: (id: string) => void;
  previewImport: (rawText: string, sourceLabel: string) => ImportPreviewResult;
  commitImportPreview: (
    preview: ImportPreviewResult,
    batchMeta?: TrialBatchMetaInput
  ) => ImportSummary;
  exportWorkspace: () => void;
  restoreWorkspaceBackup: (backup: BackupPreview) => { ok: boolean; error?: string };
  startPersonalTrial: (opts: {
    removeSampleJobs: boolean;
    clearSampleEvidence: boolean;
    confirmProfile: boolean;
  }) => void;
  clearWorkspace: () => void;
  resetDemoWorkspace: () => void;
  freezeTopTenCohort: () => number;
  logReviewTime: (input: {
    mode: "manual" | "assisted";
    minutes: number;
    uniqueJobsReviewed: number;
    notes?: string;
  }) => void;
  exportTrialSummary: () => void;
  dismissOnboarding: () => void;
  restoreOnboarding: () => void;
  markHecaProfileCopied: () => void;
  markDiscoveryPromptCopied: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function downloadJsonFile(content: string, filename: string) {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<WorkspaceState>(() => structuredClone(INITIAL_WORKSPACE));
  const [isLoading, setIsLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [corruptedRaw, setCorruptedRaw] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  useEffect(() => {
    const loaded = loadWorkspace();
    setState(loaded.state);
    if (loaded.error) setStorageError(loaded.error);
    if (loaded.corruptedRaw) setCorruptedRaw(loaded.corruptedRaw);
    setIsLoading(false);
  }, []);

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(""), 4000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const localTodayIso = useMemo(
    () => getLocalDateIso(state.profile.timeZone || "Asia/Kuala_Lumpur"),
    [state.profile.timeZone]
  );

  const commit = useCallback((updater: (prev: WorkspaceState) => WorkspaceState): boolean => {
    let writeOk = true;
    setState((prev) => {
      const next = updater(prev);
      const err = saveWorkspace(next);
      if (err) {
        setStorageError(err);
        writeOk = false;
        return prev;
      }
      setStorageError(null);
      setCorruptedRaw(null);
      return next;
    });
    return writeOk;
  }, []);

  const addManualJob = useCallback(
    (input: ManualJobInput): { ok: boolean; error?: string } => {
      const title = input.title.trim();
      const company = input.company.trim();
      const source = input.source.trim();
      if (!title || !company || !source) {
        return { ok: false, error: "Job title, company, and source are required." };
      }

      const rawUrl = input.url.trim();
      const urlInfo = rawUrl ? sanitizeHttpsUrlWithInfo(rawUrl) : { url: null, fallbackWarning: false };
      if (rawUrl && !urlInfo.url) {
        return {
          ok: false,
          error: "Source URL must be a valid HTTPS link without embedded credentials.",
        };
      }

      if (
        urlInfo.url &&
        state.jobs.some((j) => j.url && sanitizeHttpsUrlWithInfo(j.url).url === urlInfo.url)
      ) {
        return { ok: false, error: "A job with this sanitized HTTPS URL is already in your radar." };
      }

      const nowIso = new Date().toISOString();
      const quality: JobQuality = input.summary.trim() ? input.quality : "unavailable";
      const newJob: JobOpportunity = {
        id: `manual:${Date.now()}`,
        title,
        company,
        location: input.location.trim() || "Unknown",
        source,
        url: urlInfo.url,
        urlFallbackWarning: urlInfo.fallbackWarning,
        workMode: input.workMode.trim(),
        salary: input.salary.trim(),
        experienceLevel: input.experienceLevel.trim(),
        postedAt: localTodayIso,
        importedAt: nowIso,
        sourceQuality: quality,
        profileRevision: null,
        quality,
        eligibility: "unknown",
        score: null,
        coverage: null,
        summary: input.summary.trim(),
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
            note: "Added manually",
          },
        ],
        followUp: "",
        notes: "",
        feedback: "",
        feedbackReason: "",
        mock: false,
      };

      const saved = commit((prev) => ({
        ...prev,
        cleared: false,
        jobs: [newJob, ...prev.jobs],
      }));
      if (!saved) {
        return { ok: false, error: "Could not save opportunity to browser storage." };
      }
      notify("Opportunity saved as unassessed.");
      return { ok: true };
    },
    [commit, localTodayIso, notify, state.jobs]
  );

  const removeJob = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        jobs: prev.jobs.filter((j) => j.id !== id),
      }));
      setSelectedJobId((curr) => (curr === id ? null : curr));
      notify("Opportunity and its local records removed.");
    },
    [commit, notify]
  );

  const updateJobStage = useCallback(
    (id: string, nextStage: ApplicationStage, note?: string) => {
      commit((prev) => ({
        ...prev,
        jobs: prev.jobs.map((job) => {
          if (job.id !== id || job.stage === nextStage) return job;
          return {
            ...job,
            stage: nextStage,
            stageHistory: [
              ...job.stageHistory,
              {
                id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                fromStage: job.stage,
                toStage: nextStage,
                at: new Date().toISOString(),
                note: note?.trim() || undefined,
              },
            ],
          };
        }),
      }));
      notify(`Moved to ${stageLabel(nextStage)}.`);
    },
    [commit, notify]
  );

  const toggleShortlist = useCallback(
    (id: string) => {
      const target = state.jobs.find((j) => j.id === id);
      if (!target) return;
      if (!["discovered", "shortlisted", "dismissed"].includes(target.stage)) {
        notify("Already in active pipeline. Update its stage in Applications.");
        return;
      }
      const nextStage: ApplicationStage =
        target.stage === "shortlisted" ? "discovered" : "shortlisted";
      updateJobStage(id, nextStage);
    },
    [notify, state.jobs, updateJobStage]
  );

  const updateJobNotes = useCallback(
    (id: string, notes: string) => {
      commit((prev) => ({
        ...prev,
        jobs: prev.jobs.map((job) => (job.id === id ? { ...job, notes } : job)),
      }));
    },
    [commit]
  );

  const updateJobFollowUp = useCallback(
    (id: string, followUp: string) => {
      commit((prev) => ({
        ...prev,
        jobs: prev.jobs.map((job) => (job.id === id ? { ...job, followUp } : job)),
      }));
      notify(followUp ? `Follow-up set for ${followUp}.` : "Follow-up date cleared.");
    },
    [commit, notify]
  );

  const setJobFeedback = useCallback(
    (id: string, feedback: "Relevant" | "Not relevant", reason?: FeedbackReason) => {
      commit((prev) => ({
        ...prev,
        jobs: prev.jobs.map((job) =>
          job.id === id
            ? {
                ...job,
                feedback,
                feedbackReason:
                  feedback === "Not relevant" ? (reason ?? job.feedbackReason ?? "") : "",
              }
            : job
        ),
      }));
      notify(`Marked as ${feedback.toLowerCase()}.`);
    },
    [commit, notify]
  );

  const confirmAnalysisForCurrentProfile = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        jobs: prev.jobs.map((job) =>
          job.id === id
            ? {
                ...job,
                stale: false,
                profileRevision: prev.profile.revision,
              }
            : job
        ),
      }));
      notify(`Confirmed analysis against Profile revision ${state.profile.revision}.`);
    },
    [commit, notify, state.profile.revision]
  );

  const saveProfile = useCallback(
    (
      nextFields: Omit<CandidateProfile, "evidenceItems" | "revision" | "sampleConfirmed">
    ): { changed: boolean } => {
      const currentComparable = {
        name: state.profile.name,
        title: state.profile.title,
        roles: state.profile.roles,
        markets: state.profile.markets,
        skills: state.profile.skills,
        pay: state.profile.pay,
        notes: state.profile.notes,
        timeZone: state.profile.timeZone,
      };
      if (JSON.stringify(currentComparable) === JSON.stringify(nextFields)) {
        notify("No profile changes to save.");
        return { changed: false };
      }

      const meaningfulScoringChange =
        state.profile.title !== nextFields.title ||
        state.profile.roles !== nextFields.roles ||
        state.profile.markets !== nextFields.markets ||
        state.profile.skills !== nextFields.skills ||
        state.profile.pay !== nextFields.pay ||
        state.profile.notes !== nextFields.notes;

      commit((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          ...nextFields,
          sampleConfirmed: true,
          revision: meaningfulScoringChange ? prev.profile.revision + 1 : prev.profile.revision,
        },
        jobs: meaningfulScoringChange
          ? prev.jobs.map((job) => (job.score !== null ? { ...job, stale: true } : job))
          : prev.jobs,
      }));
      notify(
        meaningfulScoringChange
          ? `Profile saved (revision ${state.profile.revision + 1}). Existing scored jobs marked stale.`
          : "Profile preferences saved."
      );
      return { changed: true };
    },
    [commit, notify, state.profile]
  );

  const addEvidenceItem = useCallback(
    (item: Omit<EvidenceItem, "id" | "verifiedAt">) => {
      const nextItem: EvidenceItem = {
        ...item,
        id: `ev-${Date.now()}`,
        verifiedAt: localTodayIso,
        mock: false,
      };
      commit((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          revision: prev.profile.revision + 1,
          sampleConfirmed: true,
          evidenceItems: [nextItem, ...prev.profile.evidenceItems],
        },
        jobs: prev.jobs.map((job) => (job.score !== null ? { ...job, stale: true } : job)),
      }));
      notify(
        `Verified evidence added (Profile revision ${state.profile.revision + 1}). Existing scores marked stale.`
      );
    },
    [commit, localTodayIso, notify, state.profile.revision]
  );

  const removeEvidenceItem = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          revision: prev.profile.revision + 1,
          evidenceItems: prev.profile.evidenceItems.filter((ev) => ev.id !== id),
        },
        jobs: prev.jobs.map((job) => (job.score !== null ? { ...job, stale: true } : job)),
      }));
      notify(
        `Evidence removed (Profile revision ${state.profile.revision + 1}). Existing scores marked stale.`
      );
    },
    [commit, notify, state.profile.revision]
  );

  const previewImport = useCallback(
    (rawText: string, sourceLabel: string): ImportPreviewResult => {
      return previewFlexibleImport(rawText, state.jobs, sourceLabel);
    },
    [state.jobs]
  );

  const commitImportPreview = useCallback(
    (preview: ImportPreviewResult, batchMeta?: TrialBatchMetaInput): ImportSummary => {
      const nowIso = new Date().toISOString();
      const { nextJobs, added, updated, unchanged } = applyImportPreview(
        state.jobs,
        preview,
        state.profile.revision,
        nowIso
      );

      const importedRoles = preview.rows
        .filter((r) => r.job && (r.status === "new" || r.status === "changed" || r.status === "unchanged"))
        .map((r) => ({
          id: r.matchedJobId ?? r.job!.id,
          quality: r.job!.quality,
          mock: r.job!.mock,
        }));

      const importedAt = new Date(nowIso).toLocaleString();
      commit((prev) => {
        const nextTrial =
          batchMeta &&
          (batchMeta.alertEmailsExamined > 0 ||
            batchMeta.extractedLinks > 0 ||
            (batchMeta.duplicateCount ?? 0) > 0 ||
            importedRoles.some((r) => !r.mock))
            ? recordTrialBatch(
                prev.trial,
                {
                  sourceType: batchMeta.sourceType ?? "email_alerts",
                  alertEmailsExamined: batchMeta.alertEmailsExamined,
                  extractedLinks: batchMeta.extractedLinks,
                  confirmedCorrectLinks: batchMeta.confirmedCorrectLinks,
                  duplicateCount: batchMeta.duplicateCount ?? 0,
                  roles: importedRoles,
                  notes: batchMeta.notes,
                },
                nowIso
              )
            : prev.trial;

        return {
          ...prev,
          cleared: false,
          jobs: nextJobs,
          lastImport: `${importedAt} (${preview.sourceLabel})`,
          trial: nextTrial,
        };
      });

      notify(
        `Import committed: ${added} added, ${updated} updated, ${unchanged} unchanged.`
      );
      return { added, updated, unchanged, importedAt, sourceLabel: preview.sourceLabel };
    },
    [commit, notify, state.jobs, state.profile.revision]
  );

  const exportWorkspace = useCallback(() => {
    const nowIso = new Date().toISOString();
    const nextState: WorkspaceState = { ...state, lastBackupAt: nowIso };
    const json = serializeWorkspaceBackup(nextState);
    downloadJsonFile(json, `os-career-backup-${localTodayIso}.json`);
    commit((prev) => ({ ...prev, lastBackupAt: nowIso }));
    notify("Versioned workspace backup downloaded.");
  }, [commit, localTodayIso, notify, state]);

  const exportCorruptedRaw = useCallback(() => {
    if (!corruptedRaw) return;
    downloadJsonFile(corruptedRaw, `os-career-corrupted-raw-${localTodayIso}.json`);
    notify("Raw stored payload downloaded for inspection.");
  }, [corruptedRaw, localTodayIso, notify]);

  const restoreWorkspaceBackup = useCallback(
    (backup: BackupPreview): { ok: boolean; error?: string } => {
      const saved = commit(() => backup.workspace);
      if (!saved) {
        return {
          ok: false,
          error: "Could not persist restored backup to browser storage. Prior state was preserved.",
        };
      }
      setSelectedJobId(null);
      notify(`Workspace restored (${backup.totalJobs} jobs, Profile revision ${backup.profileRevision}).`);
      return { ok: true };
    },
    [commit, notify]
  );

  const startPersonalTrial = useCallback(
    (opts: {
      removeSampleJobs: boolean;
      clearSampleEvidence: boolean;
      confirmProfile: boolean;
    }) => {
      const nowIso = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        cleared: false,
        jobs: opts.removeSampleJobs ? prev.jobs.filter((j) => !j.mock) : prev.jobs,
        profile: {
          ...prev.profile,
          sampleConfirmed: opts.confirmProfile ? true : prev.profile.sampleConfirmed,
          evidenceItems: opts.clearSampleEvidence
            ? prev.profile.evidenceItems.filter((ev) => !ev.mock)
            : prev.profile.evidenceItems.map((ev) =>
                opts.confirmProfile ? { ...ev, mock: false } : ev
              ),
        },
        trial: {
          ...prev.trial,
          startedAt: prev.trial.startedAt ?? nowIso,
        },
      }));
      notify("Personal trial initialized. Real records preserved and samples excluded from metrics.");
    },
    [commit, notify]
  );

  const clearWorkspace = useCallback(() => {
    const res = clearPersistedWorkspace();
    setState(res.state);
    setSelectedJobId(null);
    setCorruptedRaw(null);
    if (res.error) {
      setStorageError(res.error);
    } else {
      setStorageError(null);
      notify("Workspace cleared. Legacy demo keys removed.");
    }
  }, [notify]);

  const resetDemoWorkspace = useCallback(() => {
    commit(() => structuredClone(INITIAL_WORKSPACE));
    setSelectedJobId(null);
    notify("Starter demo workspace restored.");
  }, [commit, notify]);

  const freezeTopTenCohort = useCallback((): number => {
    let addedCount = 0;
    commit((prev) => {
      const nextCohort = collectFrozenTopTen(
        prev.jobs,
        prev.trial.frozenTopTen,
        prev.profile
      );
      addedCount = nextCohort.length - prev.trial.frozenTopTen.length;
      if (addedCount === 0) return prev;
      return {
        ...prev,
        trial: {
          ...prev.trial,
          startedAt: prev.trial.startedAt ?? new Date().toISOString(),
          frozenTopTen: nextCohort,
        },
      };
    });
    if (addedCount > 0) {
      notify(`Froze ${addedCount} new real recommendation${addedCount === 1 ? "" : "s"} into top-10 cohort.`);
    } else {
      notify("No additional unrated eligible real roles available to freeze.");
    }
    return addedCount;
  }, [commit, notify]);

  const logReviewTime = useCallback(
    (input: {
      mode: "manual" | "assisted";
      minutes: number;
      uniqueJobsReviewed: number;
      notes?: string;
    }) => {
      commit((prev) => ({
        ...prev,
        trial: appendReviewTimeLog(prev.trial, input),
      }));
      notify(`Logged ${input.minutes} min (${input.mode}) for ${input.uniqueJobsReviewed} jobs.`);
    },
    [commit, notify]
  );

  const exportTrialSummary = useCallback(() => {
    const json = serializeRedactedTrialSummary(state.jobs, state.trial);
    downloadJsonFile(json, `os-career-trial-summary-${localTodayIso}.json`);
    notify("Redacted trial summary exported.");
  }, [localTodayIso, notify, state.jobs, state.trial]);

  const dismissOnboarding = useCallback(() => {
    commit((prev) => ({
      ...prev,
      trial: { ...prev.trial, onboardingDismissed: true },
    }));
  }, [commit]);

  const restoreOnboarding = useCallback(() => {
    commit((prev) => ({
      ...prev,
      trial: { ...prev.trial, onboardingDismissed: false },
    }));
  }, [commit]);

  const markHecaProfileCopied = useCallback(() => {
    const nowIso = new Date().toISOString();
    commit((prev) => ({
      ...prev,
      trial: { ...prev.trial, lastHecaProfileCopyAt: nowIso },
    }));
  }, [commit]);

  const markDiscoveryPromptCopied = useCallback(() => {
    const nowIso = new Date().toISOString();
    commit((prev) => ({
      ...prev,
      trial: { ...prev.trial, lastDiscoveryPromptCopyAt: nowIso },
    }));
  }, [commit]);

  const hasMockData = useMemo(() => state.jobs.some((j) => j.mock), [state.jobs]);
  const hasSampleEvidence = useMemo(
    () => state.profile.evidenceItems.some((ev) => ev.mock) || !state.profile.sampleConfirmed,
    [state.profile.evidenceItems, state.profile.sampleConfirmed]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      state,
      isLoading,
      storageError,
      corruptedRaw,
      dismissStorageError: () => setStorageError(null),
      exportCorruptedRaw,
      hasMockData,
      hasSampleEvidence,
      localTodayIso,
      selectedJobId,
      openJobDetail: (id) => setSelectedJobId(id),
      closeJobDetail: () => setSelectedJobId(null),
      isAddModalOpen,
      openAddModal: () => setIsAddModalOpen(true),
      closeAddModal: () => setIsAddModalOpen(false),
      toastMessage,
      notify,
      addManualJob,
      removeJob,
      updateJobStage,
      toggleShortlist,
      updateJobNotes,
      updateJobFollowUp,
      setJobFeedback,
      confirmAnalysisForCurrentProfile,
      saveProfile,
      addEvidenceItem,
      removeEvidenceItem,
      previewImport,
      commitImportPreview,
      exportWorkspace,
      restoreWorkspaceBackup,
      startPersonalTrial,
      clearWorkspace,
      resetDemoWorkspace,
      freezeTopTenCohort,
      logReviewTime,
      exportTrialSummary,
      dismissOnboarding,
      restoreOnboarding,
      markHecaProfileCopied,
      markDiscoveryPromptCopied,
    }),
    [
      state,
      isLoading,
      storageError,
      corruptedRaw,
      exportCorruptedRaw,
      hasMockData,
      hasSampleEvidence,
      localTodayIso,
      selectedJobId,
      isAddModalOpen,
      toastMessage,
      notify,
      addManualJob,
      removeJob,
      updateJobStage,
      toggleShortlist,
      updateJobNotes,
      updateJobFollowUp,
      setJobFeedback,
      confirmAnalysisForCurrentProfile,
      saveProfile,
      addEvidenceItem,
      removeEvidenceItem,
      previewImport,
      commitImportPreview,
      exportWorkspace,
      restoreWorkspaceBackup,
      startPersonalTrial,
      clearWorkspace,
      resetDemoWorkspace,
      freezeTopTenCohort,
      logReviewTime,
      exportTrialSummary,
      dismissOnboarding,
      restoreOnboarding,
      markHecaProfileCopied,
      markDiscoveryPromptCopied,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider.");
  }
  return ctx;
}
