"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  requestGmailReadonlyToken,
  revokeGmailAccessToken,
  verifyGmailMailbox,
} from "@/lib/gmailClient";
import { candidatesToSchemaVersion1Json } from "@/lib/gmailExtractor";
import {
  applyImportPreview,
  getLocalDateIso,
  previewFlexibleImport,
  sanitizeHttpsUrlWithInfo,
  stageLabel,
} from "@/lib/jobService";
import type { AiApplicationEventOutput } from "@/lib/aiEventSchema";
import {
  DEFAULT_APPLICATION_SETTINGS,
  INITIAL_WORKSPACE,
  createEmptyWorkspace,
} from "@/lib/seedData";
import {
  applyStageTransition,
  confirmApplicationEventInWorkspace,
  createMinimalJobFromEventInWorkspace,
  ignoreApplicationEventInWorkspace,
  ingestApplicationEventsToWorkspace,
  runWithWorkspaceLock,
  undoApplicationEventInWorkspace,
} from "@/lib/stageReducer";
import {
  clearPersistedWorkspace,
  getStorageKeyForOwner,
  hasStoredWorkspaceForOwner,
  linkGuestWorkspaceToAccount,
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
  ApplicationEvent,
  ApplicationInboxSettings,
  ApplicationStage,
  AuthSessionResponse,
  BackupPreview,
  CandidateProfile,
  EvidenceItem,
  FeedbackReason,
  GmailExtractedCandidate,
  GmailScanResult,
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
  rejectedLinks?: number;
  scannedMessageDigests?: string[];
  notes?: string;
}

export interface PendingAccountLink {
  ownerKey: string;
  email: string;
  guestJobCount: number;
}

export interface AiServerStatus {
  aiEnabled: boolean;
  emailAnalysisEnabled: boolean;
  configured: boolean;
  dailyRequestLimit: number;
  remainingToday: number | null;
}

export interface EphemeralEventExcerpt {
  language: "en" | "id" | "unknown";
  rawText: string;
}

interface WorkspaceContextValue {
  state: WorkspaceState;
  isLoading: boolean;
  authSession: AuthSessionResponse;
  aiServerStatus: AiServerStatus;
  activeOwnerKey: string | null;
  pendingAccountLink: PendingAccountLink | null;
  exportGuestBackup: () => void;
  linkGuestToAccount: () => { ok: boolean; error?: string };
  startEmptyAccountWorkspace: () => void;
  signOutGoogle: () => Promise<void>;
  gmailAccessToken: string | null;
  gmailVerifiedEmail: string | null;
  gmailAuthError: string | null;
  gmailRevokeWarning: string | null;
  gmailConnecting: boolean;
  sessionGeneration: number;
  connectGmail: () => Promise<boolean>;
  disconnectGmail: () => Promise<void>;
  clearGmailTokenMemory: (reason?: string) => void;
  registerGmailScanController: (controller: AbortController | null) => void;
  commitGmailCandidates: (
    selectedCandidates: GmailExtractedCandidate[],
    scanResult: GmailScanResult,
    manuallyConfirmedValidLinks: number
  ) => ImportSummary;
  ephemeralExcerpts: Record<string, EphemeralEventExcerpt>;
  ingestApplicationEvents: (
    incomingEvents: ApplicationEvent[],
    scannedEventDigests: string[],
    ephemeralByEventId?: Record<string, EphemeralEventExcerpt>
  ) => Promise<{
    addedEvents: number;
    autoAppliedCount: number;
    pendingCount: number;
    ignoredCount: number;
    skippedDuplicateCount: number;
  }>;
  confirmApplicationEvent: (
    eventId: string,
    targetJobId: string,
    targetStage?: ApplicationStage | null
  ) => { ok: boolean; message: string };
  ignoreApplicationEvent: (eventId: string) => void;
  undoApplicationEvent: (eventId: string) => { ok: boolean; message: string };
  createMinimalJobFromEvent: (
    eventId: string,
    overrides: { title: string; company: string; location?: string }
  ) => { ok: boolean; jobId?: string; error?: string };
  updateApplicationSettings: (patch: Partial<ApplicationInboxSettings>) => void;
  applyAiSuggestionToEvent: (eventId: string, suggestion: AiApplicationEventOutput) => void;
  refreshAiServerStatus: () => Promise<void>;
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

const DEFAULT_AUTH_SESSION: AuthSessionResponse = {
  authenticated: false,
  configured: false,
  user: null,
  googleClientIdConfigured: false,
};

const DEFAULT_AI_STATUS: AiServerStatus = {
  aiEnabled: false,
  emailAnalysisEnabled: false,
  configured: false,
  dailyRequestLimit: 50,
  remainingToday: null,
};

function downloadJsonFile(content: string, filename: string) {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const GMAIL_SESSION_KEY_PREFIX = "os-career-gmail-tab-token::";

interface StoredTabGmailToken {
  accessToken: string;
  verifiedEmail: string;
  expiresAtMs: number;
}

function saveTabGmailToken(ownerKey: string, data: StoredTabGmailToken) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${GMAIL_SESSION_KEY_PREFIX}${ownerKey}`, JSON.stringify(data));
  } catch {
    // Ignore sessionStorage restriction
  }
}

function loadTabGmailToken(ownerKey: string, expectedEmail: string): StoredTabGmailToken | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${GMAIL_SESSION_KEY_PREFIX}${ownerKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTabGmailToken>;
    if (
      typeof parsed.accessToken !== "string" ||
      typeof parsed.verifiedEmail !== "string" ||
      typeof parsed.expiresAtMs !== "number"
    ) {
      return null;
    }
    if (
      parsed.verifiedEmail.trim().toLowerCase() !== expectedEmail.trim().toLowerCase() ||
      Date.now() >= parsed.expiresAtMs - 60_000
    ) {
      window.sessionStorage.removeItem(`${GMAIL_SESSION_KEY_PREFIX}${ownerKey}`);
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      verifiedEmail: parsed.verifiedEmail,
      expiresAtMs: parsed.expiresAtMs,
    };
  } catch {
    return null;
  }
}

function clearTabGmailToken(ownerKey: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (ownerKey) {
      window.sessionStorage.removeItem(`${GMAIL_SESSION_KEY_PREFIX}${ownerKey}`);
    }
  } catch {
    // Ignore
  }
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<WorkspaceState>(() => structuredClone(INITIAL_WORKSPACE));
  const [isLoading, setIsLoading] = useState(true);
  const [authSession, setAuthSession] = useState<AuthSessionResponse>(DEFAULT_AUTH_SESSION);
  const [aiServerStatus, setAiServerStatus] = useState<AiServerStatus>(DEFAULT_AI_STATUS);
  const [ephemeralExcerpts, setEphemeralExcerpts] = useState<Record<string, EphemeralEventExcerpt>>(
    {}
  );
  const [activeOwnerKey, setActiveOwnerKey] = useState<string | null>(null);
  const [pendingAccountLink, setPendingAccountLink] = useState<PendingAccountLink | null>(null);
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(null);
  const [gmailVerifiedEmail, setGmailVerifiedEmail] = useState<string | null>(null);
  const [gmailAuthError, setGmailAuthError] = useState<string | null>(null);
  const [gmailRevokeWarning, setGmailRevokeWarning] = useState<string | null>(null);
  const [gmailConnecting, setGmailConnecting] = useState(false);
  const [sessionGeneration, setSessionGeneration] = useState(0);

  const [storageError, setStorageError] = useState<string | null>(null);
  const [corruptedRaw, setCorruptedRaw] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  const activeOwnerKeyRef = useRef<string | null>(null);
  const sessionGenRef = useRef(0);
  const gmailScanAbortRef = useRef<AbortController | null>(null);
  const sqliteWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastSyncedUpdatedAtRef = useRef<string | null>(null);

  const syncToSqlite = useCallback((nextState: WorkspaceState) => {
    sqliteWriteQueueRef.current = sqliteWriteQueueRef.current
      .then(async () => {
        try {
          const res = await fetch("/api/workspace", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ workspace: nextState }),
          });
          if (res.ok) {
            const data = (await res.json()) as { ok?: boolean; updatedAt?: string };
            if (data.updatedAt) {
              lastSyncedUpdatedAtRef.current = data.updatedAt;
            }
          }
        } catch {
          // Local storage cache remains intact if server is temporarily unreachable
        }
      })
      .catch(() => undefined);
  }, []);

  const refreshAiServerStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/ai/status", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as AiServerStatus;
        setAiServerStatus(data);
      }
    } catch {
      // Offline or local fallback
    }
  }, []);

  const registerGmailScanController = useCallback((controller: AbortController | null) => {
    gmailScanAbortRef.current = controller;
  }, []);

  const clearGmailTokenMemory = useCallback((reason?: string) => {
    if (gmailScanAbortRef.current) {
      gmailScanAbortRef.current.abort();
      gmailScanAbortRef.current = null;
    }
    clearTabGmailToken(activeOwnerKeyRef.current);
    setGmailAccessToken(null);
    setGmailVerifiedEmail(null);
    setEphemeralExcerpts({});
    if (reason) {
      setGmailAuthError(reason);
    }
  }, []);

  // Load auth session and matching owner-scoped workspace from SQLite (with localStorage migration fallback)
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      let nextSession: AuthSessionResponse = DEFAULT_AUTH_SESSION;
      try {
        const res = await fetch("/api/auth/session", { cache: "no-store" });
        if (res.ok) {
          nextSession = (await res.json()) as AuthSessionResponse;
        }
      } catch {
        // Offline or local-only fallback
      }

      if (cancelled) return;

      setAuthSession(nextSession);
      void refreshAiServerStatus();

      const ownerKey =
        nextSession.authenticated && nextSession.user ? nextSession.user.ownerKey : null;
      activeOwnerKeyRef.current = ownerKey;
      setActiveOwnerKey(ownerKey);

      // Restore unexpired short-lived Gmail token for this tab across page refreshes
      if (ownerKey && nextSession.user?.email) {
        const cachedGmail = loadTabGmailToken(ownerKey, nextSession.user.email);
        if (cachedGmail) {
          setGmailAccessToken(cachedGmail.accessToken);
          setGmailVerifiedEmail(cachedGmail.verifiedEmail);
        }
      }

      // 1. Try SQLite server store first so user & agent browsers share one source of truth
      let sqliteLoaded: { exists: boolean; workspace: WorkspaceState | null; updatedAt: string | null } | null = null;
      try {
        const wsRes = await fetch("/api/workspace", { cache: "no-store" });
        if (wsRes.ok) {
          const wsJson = (await wsRes.json()) as {
            ok?: boolean;
            exists?: boolean;
            workspace?: WorkspaceState | null;
            updatedAt?: string | null;
          };
          if (wsJson.ok) {
            sqliteLoaded = {
              exists: Boolean(wsJson.exists),
              workspace: wsJson.workspace ?? null,
              updatedAt: wsJson.updatedAt ?? null,
            };
          }
        }
      } catch {
        // Fall back to browser localStorage if server route is unavailable
      }

      if (cancelled) return;

      if (sqliteLoaded?.exists && sqliteLoaded.workspace) {
        lastSyncedUpdatedAtRef.current = sqliteLoaded.updatedAt;
        setState(sqliteLoaded.workspace);
        saveWorkspace(sqliteLoaded.workspace, undefined, ownerKey);
        setStorageError(null);
        setCorruptedRaw(null);
        setPendingAccountLink(null);
      } else if (ownerKey && nextSession.user) {
        const accountExists = hasStoredWorkspaceForOwner(ownerKey);
        const guestExists = hasStoredWorkspaceForOwner(null);

        if (!accountExists && guestExists) {
          const guestPreview = loadWorkspace(undefined, null);
          setPendingAccountLink({
            ownerKey,
            email: nextSession.user.email,
            guestJobCount: guestPreview.state.jobs.length,
          });
          setState(createEmptyWorkspace());
          setStorageError(null);
          setCorruptedRaw(null);
        } else {
          const loaded = loadWorkspace(undefined, ownerKey);
          setState(loaded.state);
          setStorageError(loaded.error);
          setCorruptedRaw(loaded.corruptedRaw);
          setPendingAccountLink(null);
          if (loaded.exists && !loaded.error) {
            syncToSqlite(loaded.state);
          }
        }
      } else {
        setPendingAccountLink(null);
        const loaded = loadWorkspace(undefined, null);
        setState(loaded.state);
        setStorageError(loaded.error);
        setCorruptedRaw(loaded.corruptedRaw);
        if (loaded.exists && !loaded.error) {
          syncToSqlite(loaded.state);
        }
      }

      setIsLoading(false);
    }

    bootstrap();

    return () => {
      cancelled = true;
    };
  }, [refreshAiServerStatus, syncToSqlite]);

  // Live refresh from SQLite when tab regains focus/visibility (so agent browser edits appear immediately)
  useEffect(() => {
    const syncFromServerIfNewer = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/workspace", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          exists?: boolean;
          updatedAt?: string | null;
          workspace?: WorkspaceState | null;
        };
        if (
          data.ok &&
          data.exists &&
          data.workspace &&
          data.updatedAt &&
          data.updatedAt !== lastSyncedUpdatedAtRef.current
        ) {
          lastSyncedUpdatedAtRef.current = data.updatedAt;
          setState(data.workspace);
          saveWorkspace(data.workspace, undefined, activeOwnerKeyRef.current);
          setStorageError(null);
        }
      } catch {
        // Ignore transient network errors on focus sync
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncFromServerIfNewer();
      }
    };
    const onFocus = () => {
      void syncFromServerIfNewer();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Cross-tab storage guard for the currently active owner only
  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      const expectedKey = getStorageKeyForOwner(activeOwnerKeyRef.current);
      if (ev.key !== expectedKey) return;
      const reloaded = loadWorkspace(undefined, activeOwnerKeyRef.current);
      setState(reloaded.state);
      setStorageError(reloaded.error);
      setCorruptedRaw(reloaded.corruptedRaw);
      setSelectedJobId(null);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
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

  const commit = useCallback(
    (updater: (prev: WorkspaceState) => WorkspaceState): boolean => {
      let writeOk = true;
      const owner = activeOwnerKeyRef.current;
      let nextToSync: WorkspaceState | null = null;
      setState((prev) => {
        const next = updater(prev);
        const err = saveWorkspace(next, undefined, owner);
        if (err) {
          setStorageError(err);
          writeOk = false;
          return prev;
        }
        setStorageError(null);
        setCorruptedRaw(null);
        nextToSync = next;
        return next;
      });
      if (nextToSync) {
        syncToSqlite(nextToSync);
      }
      return writeOk;
    },
    [syncToSqlite]
  );

  const exportGuestBackup = useCallback(() => {
    const guest = loadWorkspace(undefined, null);
    const json = serializeWorkspaceBackup(guest.state);
    downloadJsonFile(json, `os-career-guest-backup-${localTodayIso}.json`);
    notify("Guest workspace backup downloaded.");
  }, [localTodayIso, notify]);

  const linkGuestToAccount = useCallback((): { ok: boolean; error?: string } => {
    const pending = pendingAccountLink;
    if (!pending) return { ok: false, error: "No pending account link." };
    const result = linkGuestWorkspaceToAccount(pending.ownerKey);
    if (result.error || !result.state) {
      setStorageError(result.error || "Could not link guest workspace.");
      return { ok: false, error: result.error || "Could not link guest workspace." };
    }
    setState(result.state);
    syncToSqlite(result.state);
    setPendingAccountLink(null);
    setStorageError(null);
    notify("Existing local workspace copied to your Google account workspace.");
    return { ok: true };
  }, [notify, pendingAccountLink, syncToSqlite]);

  const startEmptyAccountWorkspace = useCallback(() => {
    const pending = pendingAccountLink;
    if (!pending) return;
    const empty = createEmptyWorkspace();
    const err = saveWorkspace(empty, undefined, pending.ownerKey);
    if (err) {
      setStorageError(err);
      return;
    }
    setState(empty);
    syncToSqlite(empty);
    setPendingAccountLink(null);
    setStorageError(null);
    notify("Started an empty workspace for this Google account. Your guest workspace remains untouched.");
  }, [notify, pendingAccountLink, syncToSqlite]);

  const signOutGoogle = useCallback(async () => {
    // Abort any running Gmail scan and advance session generation immediately
    sessionGenRef.current += 1;
    setSessionGeneration(sessionGenRef.current);
    if (gmailScanAbortRef.current) {
      gmailScanAbortRef.current.abort();
      gmailScanAbortRef.current = null;
    }

    const tokenToRevoke = gmailAccessToken;
    clearTabGmailToken(activeOwnerKeyRef.current);
    setGmailAccessToken(null);
    setGmailVerifiedEmail(null);
    setGmailAuthError(null);
    setGmailRevokeWarning(null);
    setEphemeralExcerpts({});
    setSelectedJobId(null);
    setPendingAccountLink(null);

    if (tokenToRevoke) {
      await revokeGmailAccessToken(tokenToRevoke).catch(() => undefined);
    }

    try {
      await fetch("/api/auth/signout", { method: "POST" });
    } catch {
      // Clear local state even if network request fails
    }

    activeOwnerKeyRef.current = null;
    setActiveOwnerKey(null);
    setAuthSession((prev) => ({
      authenticated: false,
      configured: prev.configured,
      googleClientIdConfigured: prev.googleClientIdConfigured,
      user: null,
    }));

    const guest = loadWorkspace(undefined, null);
    setState(guest.state);
    setStorageError(guest.error);
    setCorruptedRaw(guest.corruptedRaw);
    notify("Signed out. Switched back to your local guest workspace.");
  }, [gmailAccessToken, notify]);

  const connectGmail = useCallback(async (): Promise<boolean> => {
    if (!authSession.authenticated || !authSession.user) {
      setGmailAuthError("Sign in with Google first before requesting read-only Gmail access.");
      return false;
    }

    const clientId = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim();
    if (!clientId) {
      setGmailAuthError(
        "Google Client ID is not configured in this local environment. See docs/Google-Cloud-Setup-Guide.md."
      );
      return false;
    }

    const genAtStart = sessionGenRef.current;
    const expectedEmail = authSession.user.email;

    setGmailConnecting(true);
    setGmailAuthError(null);
    setGmailRevokeWarning(null);

    try {
      const tokenResult = await requestGmailReadonlyToken(clientId, expectedEmail);

      // Discard stale response if user signed out or switched accounts during consent
      if (sessionGenRef.current !== genAtStart) {
        await revokeGmailAccessToken(tokenResult.accessToken).catch(() => undefined);
        return false;
      }

      let verified: { mailboxEmail: string };
      try {
        verified = await verifyGmailMailbox(tokenResult.accessToken, expectedEmail);
      } catch (verifyErr) {
        await revokeGmailAccessToken(tokenResult.accessToken).catch(() => undefined);
        if (sessionGenRef.current === genAtStart) {
          clearTabGmailToken(authSession.user.ownerKey);
          setGmailAccessToken(null);
          setGmailVerifiedEmail(null);
          setGmailAuthError(
            verifyErr instanceof Error ? verifyErr.message : "Gmail mailbox verification failed."
          );
        }
        return false;
      }

      if (sessionGenRef.current !== genAtStart) {
        await revokeGmailAccessToken(tokenResult.accessToken).catch(() => undefined);
        return false;
      }

      saveTabGmailToken(authSession.user.ownerKey, {
        accessToken: tokenResult.accessToken,
        verifiedEmail: verified.mailboxEmail,
        expiresAtMs: tokenResult.expiresAtMs,
      });
      setGmailAccessToken(tokenResult.accessToken);
      setGmailVerifiedEmail(verified.mailboxEmail);
      notify(`Connected read-only Gmail access for ${verified.mailboxEmail}.`);
      return true;
    } catch (err) {
      if (sessionGenRef.current === genAtStart) {
        setGmailAuthError(
          err instanceof Error ? err.message : "Could not connect read-only Gmail access."
        );
      }
      return false;
    } finally {
      if (sessionGenRef.current === genAtStart) {
        setGmailConnecting(false);
      }
    }
  }, [authSession.authenticated, authSession.user, notify]);

  const disconnectGmail = useCallback(async () => {
    if (gmailScanAbortRef.current) {
      gmailScanAbortRef.current.abort();
      gmailScanAbortRef.current = null;
    }

    const tokenToRevoke = gmailAccessToken;
    clearTabGmailToken(activeOwnerKeyRef.current);
    setGmailAccessToken(null);
    setGmailVerifiedEmail(null);
    setGmailAuthError(null);
    setEphemeralExcerpts({});

    if (!tokenToRevoke) {
      notify("Gmail connection cleared.");
      return;
    }

    const res = await revokeGmailAccessToken(tokenToRevoke);
    if (!res.ok) {
      setGmailRevokeWarning(
        res.message ||
          "Local Gmail token was cleared, but Google token revocation could not be confirmed. Review permissions in your Google Account."
      );
      notify("Gmail token cleared locally. Check Google Account permissions to confirm revocation.");
    } else {
      setGmailRevokeWarning(null);
      notify(
        "Gmail disconnected and token revoked. Already imported jobs remain in your local workspace."
      );
    }
  }, [gmailAccessToken, notify]);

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
      let didChange = false;
      commit((prev) => {
        const res = applyStageTransition(prev, {
          jobId: id,
          nextStage,
          note,
          method: "manual",
        });
        didChange = res.changed;
        return res.state;
      });
      if (didChange) {
        notify(`Moved to ${stageLabel(nextStage)}.`);
      }
    },
    [commit, notify]
  );

  const ingestApplicationEvents = useCallback(
    async (
      incomingEvents: ApplicationEvent[],
      scannedEventDigests: string[],
      ephemeralByEventId?: Record<string, EphemeralEventExcerpt>
    ) => {
      const ownerAtStart = activeOwnerKeyRef.current;
      const genAtStart = sessionGenRef.current;

      return runWithWorkspaceLock(ownerAtStart, () => {
        if (
          activeOwnerKeyRef.current !== ownerAtStart ||
          sessionGenRef.current !== genAtStart
        ) {
          return {
            addedEvents: 0,
            autoAppliedCount: 0,
            pendingCount: 0,
            ignoredCount: 0,
            skippedDuplicateCount: 0,
          };
        }

        let summary = {
          addedEvents: 0,
          autoAppliedCount: 0,
          pendingCount: 0,
          ignoredCount: 0,
          skippedDuplicateCount: 0,
        };

        commit((prev) => {
          const outcome = ingestApplicationEventsToWorkspace(
            prev,
            incomingEvents,
            scannedEventDigests
          );
          summary = {
            addedEvents: outcome.addedEvents,
            autoAppliedCount: outcome.autoAppliedCount,
            pendingCount: outcome.pendingCount,
            ignoredCount: outcome.ignoredCount,
            skippedDuplicateCount: outcome.skippedDuplicateCount,
          };
          return outcome.state;
        });

        if (ephemeralByEventId && Object.keys(ephemeralByEventId).length > 0) {
          setEphemeralExcerpts((prev) => ({ ...prev, ...ephemeralByEventId }));
        }

        return summary;
      });
    },
    [commit]
  );

  const confirmApplicationEvent = useCallback(
    (
      eventId: string,
      targetJobId: string,
      targetStage?: ApplicationStage | null
    ): { ok: boolean; message: string } => {
      let outcome: { ok: boolean; message: string } = {
        ok: false,
        message: "Could not confirm event.",
      };
      commit((prev) => {
        const res = confirmApplicationEventInWorkspace(prev, {
          eventId,
          targetJobId,
          targetStage,
        });
        outcome = { ok: res.ok, message: res.message };
        return res.state;
      });
      notify(outcome.message);
      return outcome;
    },
    [commit, notify]
  );

  const ignoreApplicationEvent = useCallback(
    (eventId: string) => {
      commit((prev) => ignoreApplicationEventInWorkspace(prev, eventId));
      notify("Application event ignored.");
    },
    [commit, notify]
  );

  const undoApplicationEvent = useCallback(
    (eventId: string): { ok: boolean; message: string } => {
      let outcome: { ok: boolean; message: string } = {
        ok: false,
        message: "Could not undo event.",
      };
      commit((prev) => {
        const res = undoApplicationEventInWorkspace(prev, eventId);
        outcome = { ok: res.ok, message: res.message };
        return res.state;
      });
      notify(outcome.message);
      return outcome;
    },
    [commit, notify]
  );

  const createMinimalJobFromEvent = useCallback(
    (
      eventId: string,
      overrides: { title: string; company: string; location?: string }
    ): { ok: boolean; jobId?: string; error?: string } => {
      let outcome: { ok: boolean; jobId?: string; error?: string } = {
        ok: false,
        error: "Could not create minimal job record.",
      };
      commit((prev) => {
        const res = createMinimalJobFromEventInWorkspace(
          prev,
          eventId,
          overrides,
          localTodayIso
        );
        if (res.job) {
          outcome = { ok: true, jobId: res.job.id };
        } else {
          outcome = { ok: false, error: res.error || "Could not create job." };
        }
        return res.state;
      });
      if (outcome.ok) {
        notify("Created minimal unassessed job record and linked it to this inbox event.");
      }
      return outcome;
    },
    [commit, localTodayIso, notify]
  );

  const updateApplicationSettings = useCallback(
    (patch: Partial<ApplicationInboxSettings>) => {
      commit((prev) => ({
        ...prev,
        applicationSettings: {
          ...(prev.applicationSettings ?? DEFAULT_APPLICATION_SETTINGS),
          ...patch,
        },
      }));
    },
    [commit]
  );

  const applyAiSuggestionToEvent = useCallback(
    (eventId: string, suggestion: AiApplicationEventOutput) => {
      const stageByKind: Partial<Record<AiApplicationEventOutput["event"], ApplicationStage>> = {
        SUBMITTED: "applied",
        SCREENING_INVITATION: "screening",
        INTERVIEW_INVITATION: "interview",
        REJECTED: "rejected",
        OFFER: "offer",
      };
      commit((prev) => ({
        ...prev,
        applicationEvents: (prev.applicationEvents ?? []).map((ev) =>
          ev.id === eventId
            ? {
                ...ev,
                kind: suggestion.event,
                proposedStage: stageByKind[suggestion.event] ?? null,
                method: "deepseek",
                reasonCode: "AI_CLASSIFIED",
                reasonDetail: `DeepSeek suggestion (${Math.round(suggestion.confidence * 100)}% confidence, ${suggestion.reasonCode}). Manual confirmation required.`,
                confidence: suggestion.confidence,
                sourceTimestamp: suggestion.eventAt ?? ev.sourceTimestamp,
                disposition: "pending",
              }
            : ev
        ),
      }));
      notify("DeepSeek suggestion loaded for manual review. No stage was changed automatically.");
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
            (batchMeta.rejectedLinks ?? 0) > 0 ||
            (batchMeta.scannedMessageDigests?.length ?? 0) > 0 ||
            importedRoles.some((r) => !r.mock))
            ? recordTrialBatch(
                prev.trial,
                {
                  sourceType: batchMeta.sourceType ?? "email_alerts",
                  alertEmailsExamined: batchMeta.alertEmailsExamined,
                  extractedLinks: batchMeta.extractedLinks,
                  confirmedCorrectLinks: batchMeta.confirmedCorrectLinks,
                  duplicateCount: batchMeta.duplicateCount ?? 0,
                  rejectedLinks: batchMeta.rejectedLinks ?? 0,
                  scannedMessageDigests: batchMeta.scannedMessageDigests,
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

  const commitGmailCandidates = useCallback(
    (
      selectedCandidates: GmailExtractedCandidate[],
      scanResult: GmailScanResult,
      manuallyConfirmedValidLinks: number
    ): ImportSummary => {
      const json = candidatesToSchemaVersion1Json(selectedCandidates);
      const preview = previewFlexibleImport(json, state.jobs, "Gmail manual scan");
      return commitImportPreview(preview, {
        sourceType: "email_alerts",
        alertEmailsExamined: scanResult.stats.emailsInspected,
        extractedLinks: scanResult.stats.extractedLinks,
        confirmedCorrectLinks: Math.max(0, Math.floor(manuallyConfirmedValidLinks)),
        duplicateCount: scanResult.stats.duplicateLinks,
        rejectedLinks: scanResult.stats.rejectedLinks,
        scannedMessageDigests: scanResult.scannedMessageDigests,
        notes: scanResult.stats.truncatedByCap
          ? "Manual Gmail scan (capped; narrowed filter recommended for remaining alerts)"
          : "Manual Gmail job alert scan",
      });
    },
    [commitImportPreview, state.jobs]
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
    const res = clearPersistedWorkspace(undefined, activeOwnerKeyRef.current);
    setState(res.state);
    syncToSqlite(res.state);
    setSelectedJobId(null);
    setCorruptedRaw(null);
    if (res.error) {
      setStorageError(res.error);
    } else {
      setStorageError(null);
      notify(
        activeOwnerKeyRef.current
          ? "Account workspace cleared. Guest workspace remains separate."
          : "Workspace cleared. Legacy demo keys removed."
      );
    }
  }, [notify, syncToSqlite]);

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
      authSession,
      aiServerStatus,
      activeOwnerKey,
      pendingAccountLink,
      exportGuestBackup,
      linkGuestToAccount,
      startEmptyAccountWorkspace,
      signOutGoogle,
      gmailAccessToken,
      gmailVerifiedEmail,
      gmailAuthError,
      gmailRevokeWarning,
      gmailConnecting,
      sessionGeneration,
      connectGmail,
      disconnectGmail,
      clearGmailTokenMemory,
      registerGmailScanController,
      commitGmailCandidates,
      ephemeralExcerpts,
      ingestApplicationEvents,
      confirmApplicationEvent,
      ignoreApplicationEvent,
      undoApplicationEvent,
      createMinimalJobFromEvent,
      updateApplicationSettings,
      applyAiSuggestionToEvent,
      refreshAiServerStatus,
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
      authSession,
      aiServerStatus,
      activeOwnerKey,
      pendingAccountLink,
      exportGuestBackup,
      linkGuestToAccount,
      startEmptyAccountWorkspace,
      signOutGoogle,
      gmailAccessToken,
      gmailVerifiedEmail,
      gmailAuthError,
      gmailRevokeWarning,
      gmailConnecting,
      sessionGeneration,
      connectGmail,
      disconnectGmail,
      clearGmailTokenMemory,
      registerGmailScanController,
      commitGmailCandidates,
      ephemeralExcerpts,
      ingestApplicationEvents,
      confirmApplicationEvent,
      ignoreApplicationEvent,
      undoApplicationEvent,
      createMinimalJobFromEvent,
      updateApplicationSettings,
      applyAiSuggestionToEvent,
      refreshAiServerStatus,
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
