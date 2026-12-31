"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  GmailClientError,
  scanGmailApplicationUpdates,
  scanGmailJobAlerts,
} from "@/lib/gmailClient";
import { computeCandidateDedupKey } from "@/lib/gmailExtractor";
import {
  computePollBackoffMs,
  evaluateForegroundPollEligibility,
  releaseSingleTabLease,
  tryAcquireSingleTabLease,
} from "@/lib/pollingGuard";
import { DEFAULT_APPLICATION_SETTINGS } from "@/lib/seedData";
import type {
  AlertSenderKey,
  ApplicationScanStats,
  GmailScanResult,
  ImportSummary,
} from "@/types/career";

const SENDER_OPTIONS: Array<{ key: AlertSenderKey; label: string }> = [
  { key: "linkedin", label: "LinkedIn alerts" },
  { key: "jobstreet", label: "JobStreet / SEEK alerts" },
  { key: "indeed", label: "Indeed alerts" },
  { key: "glassdoor", label: "Glassdoor alerts" },
];

export function GmailIntegrationPanel() {
  const {
    state,
    authSession,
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
    ingestApplicationEvents,
    updateApplicationSettings,
    notify,
  } = useWorkspace();

  const [days, setDays] = useState(7);
  const [maxMessages, setMaxMessages] = useState(25);
  const [selectedSenders, setSelectedSenders] = useState<AlertSenderKey[]>([
    "linkedin",
    "jobstreet",
    "indeed",
    "glassdoor",
  ]);
  const [gmailLabel, setGmailLabel] = useState("");
  const [recruiterSender, setRecruiterSender] = useState("");

  const [scanning, setScanning] = useState(false);
  const [scanProgressText, setScanProgressText] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<GmailScanResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [manualConfirmedInput, setManualConfirmedInput] = useState("0");
  const [lastGmailImport, setLastGmailImport] = useState<ImportSummary | null>(null);
  const [authUrlNotice, setAuthUrlNotice] = useState<string | null>(null);
  const [includeAlreadyScanned, setIncludeAlreadyScanned] = useState(false);

  // Independent Application Updates sync state (v0.7)
  const [appSyncing, setAppSyncing] = useState(false);
  const [appSyncProgress, setAppSyncProgress] = useState<string | null>(null);
  const [appSyncError, setAppSyncError] = useState<string | null>(null);
  const [lastAppSyncStats, setLastAppSyncStats] = useState<ApplicationScanStats | null>(null);
  const [pollFailures, setPollFailures] = useState(0);

  const localAbortRef = useRef<AbortController | null>(null);
  const appSyncAbortRef = useRef<AbortController | null>(null);
  const tabIdRef = useRef<string>(`tab_${Math.random().toString(36).slice(2, 10)}`);

  const appSettings = state.applicationSettings ?? DEFAULT_APPLICATION_SETTINGS;

  const existingWorkspaceMatch = useMemo(() => {
    const ids = new Set<string>();
    const contentKeys = new Set<string>();
    for (const job of state.jobs) {
      if (job.mock) continue;
      ids.add(job.id);
      contentKeys.add(
        computeCandidateDedupKey({
          source: job.source,
          title: job.title,
          company: job.company,
          location: job.location,
        })
      );
    }
    return { ids, contentKeys };
  }, [state.jobs]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get("authError");
    if (authErr) {
      setAuthUrlNotice(authErr);
    }
  }, []);

  // Clear local scan previews and abort application sync whenever session generation changes
  useEffect(() => {
    appSyncAbortRef.current?.abort();
    appSyncAbortRef.current = null;
    setScanResult(null);
    setScanProgressText(null);
    setScanError(null);
    setSelectedIds({});
    setLastGmailImport(null);
    setLastAppSyncStats(null);
    setAppSyncError(null);
    setAppSyncProgress(null);
    setAppSyncing(false);
  }, [sessionGeneration]);

  const runApplicationUpdatesSync = useCallback(async () => {
    if (!gmailAccessToken || !authSession.user) {
      setAppSyncError("Connect read-only Gmail access first.");
      return;
    }
    if (appSyncing) return;

    const ownerKey = authSession.user.ownerKey;
    const storage = typeof window !== "undefined" ? window.localStorage : null;
    if (!tryAcquireSingleTabLease(ownerKey, tabIdRef.current, storage)) {
      setAppSyncError("Another tab is already syncing application updates for this account.");
      return;
    }

    const controller = new AbortController();
    appSyncAbortRef.current = controller;
    const genAtStart = sessionGeneration;

    setAppSyncing(true);
    setAppSyncError(null);
    setAppSyncProgress("Starting 7-day application updates scan...");

    try {
      const scanRes = await scanGmailApplicationUpdates({
        accessToken: gmailAccessToken,
        expectedEmail: authSession.user.email,
        ownerKey,
        days: 7,
        maxMessages: 25,
        alreadyProcessedEventDigests: state.applicationEventMessageDigests ?? [],
        signal: controller.signal,
        onProgress: (text) => setAppSyncProgress(text),
      });

      if (genAtStart !== sessionGeneration) return;

      const ingested = await ingestApplicationEvents(
        scanRes.events,
        scanRes.scannedEventDigests,
        scanRes.ephemeralExcerptsByEventId
      );

      if (genAtStart !== sessionGeneration) return;

      setLastAppSyncStats({
        ...scanRes.stats,
        autoApplied: ingested.autoAppliedCount,
        pending: ingested.pendingCount,
        ignored: ingested.ignoredCount,
      });
      setPollFailures(0);
      notify(
        `Application updates synced: ${scanRes.stats.emailsInspected} inspected, ${ingested.pendingCount} pending review, ${ingested.autoAppliedCount} auto-applied.`
      );
    } catch (err) {
      if (genAtStart === sessionGeneration) {
        const msg = err instanceof Error ? err.message : "Application updates sync failed.";
        setAppSyncError(msg);
        setPollFailures((n) => n + 1);
        if (err instanceof GmailClientError && err.code === "TOKEN_EXPIRED") {
          updateApplicationSettings({ pollingEnabled: false });
          clearGmailTokenMemory(msg);
        }
      }
    } finally {
      releaseSingleTabLease(ownerKey, tabIdRef.current, storage);
      appSyncAbortRef.current = null;
      if (genAtStart === sessionGeneration) {
        setAppSyncing(false);
        setAppSyncProgress(null);
      }
    }
  }, [
    appSyncing,
    authSession.user,
    clearGmailTokenMemory,
    gmailAccessToken,
    ingestApplicationEvents,
    notify,
    sessionGeneration,
    state.applicationEventMessageDigests,
    updateApplicationSettings,
  ]);

  // Foreground-only polling (15 min default, strictly off unless enabled by owner, single tab, visible + online only)
  useEffect(() => {
    if (!appSettings.pollingEnabled) return;
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const delayMs = computePollBackoffMs(pollFailures);
    const timer = window.setInterval(() => {
      const check = evaluateForegroundPollEligibility({
        pollingEnabled: appSettings.pollingEnabled,
        isVisible: document.visibilityState === "visible",
        isOnline: navigator.onLine,
        isSignedIn: authSession.authenticated,
        hasGmailToken: Boolean(gmailAccessToken),
        inFlight: appSyncing,
        tokenExpired: !gmailAccessToken,
      });
      if (check.shouldDisablePolling) {
        updateApplicationSettings({ pollingEnabled: false });
        return;
      }
      if (check.allowed) {
        void runApplicationUpdatesSync();
      }
    }, delayMs);

    return () => window.clearInterval(timer);
  }, [
    appSettings.pollingEnabled,
    appSyncing,
    authSession.authenticated,
    gmailAccessToken,
    pollFailures,
    runApplicationUpdatesSync,
    updateApplicationSettings,
  ]);

  const toggleSender = (key: AlertSenderKey) => {
    setSelectedSenders((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const selectedCandidates = useMemo(() => {
    if (!scanResult) return [];
    return scanResult.candidates.filter((c) => selectedIds[c.id]);
  }, [scanResult, selectedIds]);

  const startManagedScan = async () => {
    if (!gmailAccessToken || !authSession.user) {
      setScanError("Connect read-only Gmail access first.");
      return;
    }
    if (selectedSenders.length === 0 && !gmailLabel.trim() && !recruiterSender.trim()) {
      setScanError("Select at least one job alert sender, a Gmail label, or a recruiter sender.");
      return;
    }

    const controller = new AbortController();
    localAbortRef.current = controller;
    registerGmailScanController(controller);
    const genAtStart = sessionGeneration;

    setScanning(true);
    setScanError(null);
    setScanResult(null);
    setLastGmailImport(null);
    setScanProgressText("Starting manual Gmail alert scan...");

    try {
      const result = await scanGmailJobAlerts({
        accessToken: gmailAccessToken,
        expectedEmail: authSession.user.email,
        ownerKey: authSession.user.ownerKey,
        filter: {
          days,
          senders: selectedSenders,
          label: gmailLabel.trim(),
          recruiterSender: recruiterSender.trim(),
          maxMessages,
        },
        alreadyScannedDigests: includeAlreadyScanned
          ? []
          : (state.trial.scannedMessageIds ?? []),
        signal: controller.signal,
        onProgress: (text) => setScanProgressText(text),
      });

      if (genAtStart !== sessionGeneration) return;

      setScanResult(result);
      const nextSelected: Record<string, boolean> = {};
      for (const candidate of result.candidates) {
        const alreadySaved =
          existingWorkspaceMatch.ids.has(candidate.id) ||
          existingWorkspaceMatch.contentKeys.has(computeCandidateDedupKey(candidate));
        nextSelected[candidate.id] = !alreadySaved;
      }
      setSelectedIds(nextSelected);
      setManualConfirmedInput("0");

      if (result.stats.cancelled) {
        setScanError("Scan cancelled. Partial results are shown below for review.");
      }
    } catch (err) {
      if (genAtStart === sessionGeneration) {
        const msg = err instanceof Error ? err.message : "Gmail scan failed.";
        setScanError(msg);
        if (err instanceof GmailClientError && err.code === "TOKEN_EXPIRED") {
          clearGmailTokenMemory(msg);
        }
      }
    } finally {
      localAbortRef.current = null;
      registerGmailScanController(null);
      if (genAtStart === sessionGeneration) {
        setScanning(false);
        setScanProgressText(null);
      }
    }
  };

  const cancelManagedScan = () => {
    localAbortRef.current?.abort();
  };

  const handleConfirmImport = () => {
    if (!scanResult) return;
    const confirmedLinks = Number(manualConfirmedInput) || 0;
    const summary = commitGmailCandidates(selectedCandidates, scanResult, confirmedLinks);
    setLastGmailImport(summary);
    setScanResult(null);
    setSelectedIds({});
  };

  const handleDiscardPreview = () => {
    setScanResult(null);
    setSelectedIds({});
    setScanError(null);
    notify("Gmail scan preview discarded. No workspace or trial counts were changed.");
  };

  return (
    <section
      className="panel panel-pad"
      style={{ marginBottom: 20 }}
      aria-labelledby="gmail-integration-heading"
    >
      <div className="section-head" style={{ marginBottom: 12 }}>
        <div>
          <h2 id="gmail-integration-heading">Google Sign-In &amp; Manual Gmail Job Alert Scan</h2>
          <p className="small muted" style={{ marginTop: 4 }}>
            Optional local-first integration. Sign-in protects account-specific browser storage; Gmail access is strictly read-only, requested only on click, and never runs in the background.
          </p>
        </div>
        <span className="pill">
          {authSession.authenticated && authSession.user
            ? `Signed in: ${authSession.user.email}`
            : "Local guest mode"}
        </span>
      </div>

      {authUrlNotice && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: 12 }}>
          <div>
            <strong>Google sign-in notice:</strong> {authUrlNotice}
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setAuthUrlNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {!authSession.authenticated ? (
        <div
          style={{
            padding: 14,
            border: "1px solid var(--border)",
            borderRadius: 10,
            background: "var(--surface-soft)",
          }}
        >
          <div className="badge-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <strong>Continue locally or sign in with Google</strong>
              <p className="small muted" style={{ marginTop: 4 }}>
                {authSession.configured
                  ? "Signing in scopes your browser workspace to your Google account and unlocks optional read-only Gmail alert scanning."
                  : "Google sign-in is disabled in this environment (local OAuth environment variables are not set). All local features, Heca prompts, JSON/TSV imports, and backups work normally."}
              </p>
            </div>
            <div className="badge-row">
              {authSession.configured ? (
                <a href="/api/auth/google/start" className="btn btn-primary">
                  Sign in with Google
                </a>
              ) : (
                <span className="pill">Google Auth Off (Local Mode)</span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          <div
            style={{
              padding: 14,
              border: "1px solid var(--border)",
              borderRadius: 10,
              background: "var(--surface-soft)",
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
            }}
          >
            <div>
              <strong>Google Account: {authSession.user?.email}</strong>
              <p className="small muted" style={{ marginTop: 4 }}>
                Workspace storage is isolated to this account on this browser. Signing out clears in-memory Gmail tokens and returns to your separate local guest workspace.
              </p>
            </div>
            <button type="button" className="btn btn-secondary" onClick={signOutGoogle}>
              Sign out
            </button>
          </div>

          {pendingAccountLink && (
            <div className="alert-banner alert-warn" role="region" aria-label="First sign-in workspace choice">
              <div>
                <strong>Choose how to initialize your account workspace</strong>
                <p className="small" style={{ marginTop: 4 }}>
                  A local guest workspace ({pendingAccountLink.guestJobCount} jobs) already exists in this browser, while {pendingAccountLink.email} does not have an account workspace yet. Back up first if needed, then choose whether to copy your guest workspace or start empty.
                </p>
              </div>
              <div className="badge-row" style={{ marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={exportGuestBackup}>
                  1. Download guest backup
                </button>
                <button type="button" className="btn btn-primary" onClick={linkGuestToAccount}>
                  Link existing guest workspace
                </button>
                <button type="button" className="btn btn-secondary" onClick={startEmptyAccountWorkspace}>
                  Start empty account workspace
                </button>
              </div>
            </div>
          )}

          {!pendingAccountLink && (
            <div
              style={{
                padding: 14,
                border: "1px solid var(--border)",
                borderRadius: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 10,
                }}
              >
                <div style={{ maxWidth: 680 }}>
                  <strong>Step 2: Read-Only Gmail Connection</strong>
                  <p className="small muted" style={{ marginTop: 4 }}>
                    Google&apos;s <code>gmail.readonly</code> scope grants read-only access across Gmail. OS Career only searches your selected job-alert senders or label during a manual scan, never sends, deletes, or marks mail as read, and keeps the short-lived access token in browser memory only (reloading the page may require reconnecting).
                  </p>
                  {gmailVerifiedEmail && (
                    <p className="small" style={{ marginTop: 6, color: "var(--good)" }}>
                      <strong>Connected mailbox:</strong> {gmailVerifiedEmail} (verified against signed-in account)
                    </p>
                  )}
                </div>

                <div className="badge-row">
                  {!gmailAccessToken ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={connectGmail}
                      disabled={gmailConnecting}
                    >
                      {gmailConnecting ? "Connecting Gmail..." : "Connect Gmail (Read-Only)"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={disconnectGmail}
                      disabled={scanning}
                    >
                      Disconnect Gmail
                    </button>
                  )}
                </div>
              </div>

              {gmailAuthError && (
                <p className="small" style={{ color: "var(--bad)", marginTop: 8 }} role="alert">
                  {gmailAuthError}
                </p>
              )}

              {gmailRevokeWarning && (
                <p className="small" style={{ color: "var(--warn)", marginTop: 8 }} role="alert">
                  {gmailRevokeWarning}{" "}
                  <a
                    href="https://myaccount.google.com/permissions"
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Manage Google Account permissions
                  </a>
                </p>
              )}

              <p className="small muted" style={{ marginTop: 8 }}>
                Disconnecting revokes the in-memory Gmail token without deleting already imported jobs. Note: revoking a Google token may also revoke related grants under the same Google OAuth client. You can always review access at{" "}
                <a
                  href="https://myaccount.google.com/permissions"
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  myaccount.google.com/permissions
                </a>
                .
              </p>

              {gmailAccessToken && (
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border)" }}>
                  <h3 style={{ marginBottom: 8 }}>Manual Alert Scan Filters</h3>
                  <div className="form-grid" style={{ marginBottom: 10 }}>
                    <label className="field">
                      <span>Lookback window (days, 1 to 30)</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={days}
                        onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 7)))}
                        disabled={scanning}
                      />
                    </label>
                    <label className="field">
                      <span>Max emails per scan (1 to 50)</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={maxMessages}
                        onChange={(e) =>
                          setMaxMessages(Math.max(1, Math.min(50, Number(e.target.value) || 25)))
                        }
                        disabled={scanning}
                      />
                    </label>
                    <label className="field">
                      <span>Optional Gmail label (e.g. job-alerts)</span>
                      <input
                        type="text"
                        value={gmailLabel}
                        onChange={(e) => setGmailLabel(e.target.value)}
                        placeholder="Optional label name"
                        disabled={scanning}
                      />
                    </label>
                    <label className="field">
                      <span>Optional recruiter sender or domain</span>
                      <input
                        type="text"
                        value={recruiterSender}
                        onChange={(e) => setRecruiterSender(e.target.value)}
                        placeholder="e.g. talent@example.com or example.com"
                        disabled={scanning}
                      />
                    </label>
                  </div>

                  <div className="badge-row" style={{ marginBottom: 12 }}>
                    {SENDER_OPTIONS.map((opt) => (
                      <label key={opt.key} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={selectedSenders.includes(opt.key)}
                          onChange={() => toggleSender(opt.key)}
                          disabled={scanning}
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="badge-row" style={{ alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={startManagedScan}
                      disabled={scanning}
                    >
                      {scanning ? "Scanning Gmail alerts..." : "Scan Gmail alerts"}
                    </button>
                    {scanning && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={cancelManagedScan}
                      >
                        Cancel scan
                      </button>
                    )}
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={includeAlreadyScanned}
                        onChange={(e) => setIncludeAlreadyScanned(e.target.checked)}
                        disabled={scanning}
                      />
                      <span className="small">Include already-scanned emails (re-scan)</span>
                    </label>
                    <Link href="/opportunities?view=all" className="btn btn-secondary">
                      View all jobs ({state.jobs.filter((j) => !j.mock).length})
                    </Link>
                  </div>

                  {scanProgressText && (
                    <p className="small muted" style={{ marginTop: 8 }} aria-live="polite">
                      {scanProgressText}
                    </p>
                  )}

                  {scanError && (
                    <p className="small" style={{ color: "var(--bad)", marginTop: 8 }} role="alert">
                      {scanError}
                    </p>
                  )}

                  {lastGmailImport && (
                    <p className="small" style={{ color: "var(--good)", marginTop: 8 }} role="status">
                      Imported from Gmail scan: {lastGmailImport.added} added, {lastGmailImport.updated} updated, {lastGmailImport.unchanged} unchanged.{" "}
                      <Link href="/opportunities?view=all">Open in Opportunity Radar &rarr;</Link>
                    </p>
                  )}

                  {scanResult && (
                    <div
                      style={{
                        marginTop: 14,
                        padding: 14,
                        border: "1px solid var(--border)",
                        borderRadius: 10,
                        background: "var(--surface-soft)",
                      }}
                    >
                      <div className="badge-row" style={{ marginBottom: 10 }}>
                        <span className="pill">
                          Emails inspected: {scanResult.stats.emailsInspected}
                        </span>
                        <span className="pill">
                          Skipped (already scanned): {scanResult.stats.emailsSkippedAlreadyScanned}
                        </span>
                        <span className="pill">
                          Extracted links: {scanResult.stats.extractedLinks}
                        </span>
                        <span className="pill">
                          Duplicates: {scanResult.stats.duplicateLinks}
                        </span>
                        <span className="pill">
                          Rejected links: {scanResult.stats.rejectedLinks}
                        </span>
                        <span className="pill">
                          Unique candidates: {scanResult.candidates.length}
                        </span>
                      </div>

                      {scanResult.stats.truncatedByCap && (
                        <p className="small" style={{ color: "var(--warn)", marginBottom: 8 }}>
                          Scan reached your cap of {maxMessages} messages. Narrow the date window or label to inspect older alerts.
                        </p>
                      )}

                      {scanResult.candidates.length === 0 ? (
                        <p className="small muted">
                          No new unique job vacancies were extracted from this scan.
                        </p>
                      ) : (
                        <>
                          <div className="table-wrap" style={{ marginBottom: 12 }}>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Import</th>
                                  <th>Role</th>
                                  <th>Company</th>
                                  <th>Source</th>
                                  <th>Quality</th>
                                  <th>Link</th>
                                </tr>
                              </thead>
                              <tbody>
                                {scanResult.candidates.map((cand) => {
                                  const alreadySaved =
                                    existingWorkspaceMatch.ids.has(cand.id) ||
                                    existingWorkspaceMatch.contentKeys.has(
                                      computeCandidateDedupKey(cand)
                                    );
                                  return (
                                    <tr key={cand.id}>
                                      <td>
                                        <input
                                          type="checkbox"
                                          style={{ width: 18, height: 18, cursor: "pointer" }}
                                          aria-label={`Select ${cand.title}`}
                                          checked={Boolean(selectedIds[cand.id])}
                                          onChange={(e) =>
                                            setSelectedIds((prev) => ({
                                              ...prev,
                                              [cand.id]: e.target.checked,
                                            }))
                                          }
                                        />
                                      </td>
                                      <td>
                                        <strong>{cand.title}</strong>
                                        <div className="small muted">
                                          {cand.location}
                                          {cand.workMode ? ` · ${cand.workMode}` : ""}
                                          {cand.salary ? ` · ${cand.salary}` : ""}
                                          {alreadySaved ? " · Already in workspace" : ""}
                                        </div>
                                      </td>
                                      <td>{cand.company}</td>
                                      <td>{cand.source}</td>
                                      <td>{cand.quality}</td>
                                      <td>
                                        {cand.url ? (
                                          <a href={cand.url} target="_blank" rel="noreferrer noopener">
                                            Open link
                                          </a>
                                        ) : (
                                          <span className="small muted">No link</span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          <div className="form-grid" style={{ marginBottom: 12 }}>
                            <label className="field">
                              <span>Manually confirmed valid links (for pilot precision)</span>
                              <input
                                type="number"
                                min={0}
                                max={scanResult.stats.extractedLinks}
                                value={manualConfirmedInput}
                                onChange={(e) => setManualConfirmedInput(e.target.value)}
                              />
                            </label>
                          </div>
                        </>
                      )}

                      {scanResult.rejected.length > 0 && (
                        <details style={{ marginBottom: 12 }}>
                          <summary className="small muted" style={{ cursor: "pointer" }}>
                            View {scanResult.rejected.length} rejected links and reasons
                          </summary>
                          <ul className="small muted" style={{ marginTop: 6, paddingLeft: 18 }}>
                            {scanResult.rejected.slice(0, 20).map((rej, idx) => (
                              <li key={`${rej.rowNumber}-${idx}`}>
                                <strong>{rej.reason}</strong>
                                {rej.domain ? ` (${rej.domain})` : ""}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}

                      <div className="badge-row">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={handleConfirmImport}
                          disabled={
                            selectedCandidates.length === 0 &&
                            scanResult.scannedMessageDigests.length === 0
                          }
                        >
                          Confirm &amp; import {selectedCandidates.length} selected
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={handleDiscardPreview}
                        >
                          Cancel (discard preview)
                        </button>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: 16,
                      paddingTop: 14,
                      borderTop: "1px solid var(--border)",
                      display: "grid",
                      gap: 10,
                    }}
                  >
                    <div className="badge-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                      <div>
                        <strong>Application Updates Scan (7-day lookback)</strong>
                        <p className="small muted" style={{ marginTop: 2 }}>
                          Independent from job alert discovery. Inspects application receipts,
                          viewed notices, and recruiter correspondence and routes them to{" "}
                          <Link href="/applications">Applications &rarr; Inbox</Link>.
                        </p>
                      </div>
                      <span className="pill">
                        {appSettings.pollingEnabled ? "Foreground poll: 15m" : "Manual sync only"}
                      </span>
                    </div>

                    <div className="badge-row" style={{ flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={appSyncing}
                        onClick={() => void runApplicationUpdatesSync()}
                      >
                        {appSyncing ? "Syncing updates..." : "Sync now"}
                      </button>
                      {appSyncing && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => appSyncAbortRef.current?.abort()}
                        >
                          Cancel sync
                        </button>
                      )}
                      <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <input
                          type="checkbox"
                          checked={appSettings.pollingEnabled}
                          onChange={(e) =>
                            updateApplicationSettings({ pollingEnabled: e.target.checked })
                          }
                        />
                        <span className="small">
                          Poll every 15 min while tab is visible &amp; online (single tab)
                        </span>
                      </label>
                      {appSettings.pollingEnabled && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => updateApplicationSettings({ pollingEnabled: false })}
                        >
                          Stop polling
                        </button>
                      )}
                    </div>

                    {appSyncProgress && (
                      <p className="small muted" role="status">
                        {appSyncProgress}
                      </p>
                    )}

                    {appSyncError && (
                      <div className="alert-banner alert-error" role="alert">
                        <span>{appSyncError}</span>
                      </div>
                    )}

                    {lastAppSyncStats && (
                      <div
                        className="small"
                        style={{
                          padding: 10,
                          borderRadius: 8,
                          background: "var(--canvas)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        <strong>Last Application Updates Sync:</strong>{" "}
                        {lastAppSyncStats.emailsInspected} inspected ·{" "}
                        {lastAppSyncStats.eventsFound} events found ·{" "}
                        {lastAppSyncStats.autoApplied} auto-applied ·{" "}
                        {lastAppSyncStats.pending} pending review ·{" "}
                        {lastAppSyncStats.ignored} ignored · {lastAppSyncStats.failed} failed.{" "}
                        <Link href="/applications">Review in Applications &rarr; Inbox</Link>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
