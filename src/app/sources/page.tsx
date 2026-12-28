"use client";

import React, { useMemo, useRef, useState } from "react";
import { GmailIntegrationPanel } from "@/components/GmailIntegrationPanel";
import { useWorkspace } from "@/context/WorkspaceContext";
import { buildJobDiscoveryPrompt } from "@/lib/jobService";
import { SAMPLE_HECA_JSON } from "@/lib/seedData";
import { parseAndPreviewBackup } from "@/lib/storage";
import { computeTrialMetrics } from "@/lib/trialMetrics";
import type {
  BackupPreview,
  ImportPreviewResult,
  ImportSummary,
  TrialBatchSourceType,
} from "@/types/career";

const SAMPLE_TSV = `title\tcompany\tlocation\tsource\tworkMode\tsalary\tsummary
Backend Lead, Core Banking\tKuala Pay\tKuala Lumpur, Malaysia\tGoogle Sheet\tHybrid\tMYR 18,000/month\tLead Java and Spring Boot ledger services for regional settlement.`;

export default function SourcesPage() {
  const {
    state,
    localTodayIso,
    hasSampleEvidence,
    previewImport,
    commitImportPreview,
    exportWorkspace,
    restoreWorkspaceBackup,
    startPersonalTrial,
    clearWorkspace,
    resetDemoWorkspace,
    logReviewTime,
    exportTrialSummary,
    markDiscoveryPromptCopied,
    openAddModal,
    notify,
  } = useWorkspace();

  const jobFileInputRef = useRef<HTMLInputElement>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  // WP2 Import preview state (kept in memory only)
  const [pasteText, setPasteText] = useState("");
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null);
  const [lastResult, setLastResult] = useState<ImportSummary | null>(null);
  const [batchSourceType, setBatchSourceType] = useState<TrialBatchSourceType>("email_alerts");
  const [batchEmails, setBatchEmails] = useState("");
  const [batchExtracted, setBatchExtracted] = useState("");
  const [batchConfirmed, setBatchConfirmed] = useState("");
  const [batchDuplicates, setBatchDuplicates] = useState("");

  // Phase 5 Job Discovery Prompt preview
  const [showDiscoveryPrompt, setShowDiscoveryPrompt] = useState(false);
  const [includeCompensation, setIncludeCompensation] = useState(true);

  // WP1 Backup restore state
  const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  // WP1 Start personal trial state
  const [showTrialSetup, setShowTrialSetup] = useState(false);
  const [clearSampleEvidence, setClearSampleEvidence] = useState(false);

  // WP1 Clear vs Reset confirmations
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  // WP3 Time log state
  const [timeMode, setTimeMode] = useState<"manual" | "assisted">("manual");
  const [timeMinutes, setTimeMinutes] = useState("");
  const [timeJobs, setTimeJobs] = useState("");
  const [timeError, setTimeError] = useState<string | null>(null);

  const sampleJobs = useMemo(() => state.jobs.filter((j) => j.mock), [state.jobs]);
  const realJobs = useMemo(() => state.jobs.filter((j) => !j.mock), [state.jobs]);
  const sampleEvidenceCount = useMemo(
    () => state.profile.evidenceItems.filter((ev) => ev.mock).length,
    [state.profile.evidenceItems]
  );

  const trialSummary = useMemo(
    () => computeTrialMetrics(state.jobs, state.trial, localTodayIso),
    [state.jobs, state.trial, localTodayIso]
  );

  const discoveryPromptText = useMemo(
    () =>
      showDiscoveryPrompt
        ? buildJobDiscoveryPrompt(state.profile, { includeCompensation, days: 7 })
        : "",
    [showDiscoveryPrompt, state.profile, includeCompensation]
  );

  const handleCopyDiscoveryPrompt = async () => {
    markDiscoveryPromptCopied();
    try {
      await navigator.clipboard.writeText(discoveryPromptText);
      notify("Job Discovery Prompt copied for Heca.");
    } catch {
      notify("Select and copy the prompt text from the preview box.");
    }
  };

  const handlePreviewPaste = (ev: React.FormEvent) => {
    ev.preventDefault();
    setLastResult(null);
    const result = previewImport(pasteText, "Direct paste");
    setImportPreview(result);
  };

  const handleJobFileChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setLastResult(null);
    try {
      if (file.size > 5 * 1024 * 1024) {
        setImportPreview({
          rows: [
            {
              rowNumber: 1,
              id: "",
              title: file.name,
              company: "",
              status: "rejected",
              reason: "File exceeds the 5 MB safety limit.",
            },
          ],
          counts: { new: 0, changed: 0, unchanged: 0, rejected: 1, conflict: 0 },
          canCommit: false,
          sourceLabel: file.name,
        });
        return;
      }
      const text = await file.text();
      setPasteText(text);
      setImportPreview(previewImport(text, file.name));
    } finally {
      ev.target.value = "";
    }
  };

  const handleCommitPreview = () => {
    if (!importPreview || !importPreview.canCommit) return;
    const emails = Number(batchEmails) || 0;
    const extracted = Number(batchExtracted) || 0;
    const confirmed = Number(batchConfirmed) || 0;
    const duplicates = Number(batchDuplicates) || 0;
    const summary = commitImportPreview(
      importPreview,
      emails > 0 || extracted > 0 || confirmed > 0 || duplicates > 0 || batchSourceType === "public_discovery"
        ? {
            sourceType: batchSourceType,
            alertEmailsExamined: batchSourceType === "public_discovery" ? 0 : emails,
            extractedLinks: extracted,
            confirmedCorrectLinks: confirmed,
            duplicateCount: duplicates,
          }
        : undefined
    );
    setLastResult(summary);
    setImportPreview(null);
    setPasteText("");
    setBatchEmails("");
    setBatchExtracted("");
    setBatchConfirmed("");
    setBatchDuplicates("");
  };

  const handleBackupFileChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setBackupPreview(null);
    try {
      if (file.size > 10 * 1024 * 1024) {
        throw new Error("Backup file exceeds the 10 MB safety limit.");
      }
      const text = await file.text();
      const preview = parseAndPreviewBackup(text);
      setBackupPreview(preview);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : "Could not validate backup file.");
    } finally {
      ev.target.value = "";
    }
  };

  const handleConfirmRestore = () => {
    if (!backupPreview) return;
    const res = restoreWorkspaceBackup(backupPreview);
    if (!res.ok) {
      setBackupError(res.error ?? "Restore failed.");
      return;
    }
    setBackupPreview(null);
    setBackupError(null);
  };

  const handleLogTime = (ev: React.FormEvent) => {
    ev.preventDefault();
    setTimeError(null);
    const mins = Number(timeMinutes);
    const jobs = Number(timeJobs);
    if (!Number.isFinite(mins) || mins <= 0 || !Number.isFinite(jobs) || jobs <= 0) {
      setTimeError("Enter positive numbers for both review minutes and unique jobs reviewed.");
      return;
    }
    try {
      logReviewTime({ mode: timeMode, minutes: mins, uniqueJobsReviewed: jobs });
      setTimeMinutes("");
      setTimeJobs("");
    } catch (err) {
      setTimeError(err instanceof Error ? err.message : "Could not log review time.");
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Sources &amp; Import</h1>
          <p className="page-head-sub">
            Generate a Heca Job Discovery Prompt, preview and commit JSON or spreadsheet batches, protect your local workspace with versioned backups, and log personal trial measurements.
          </p>
        </div>
        <div className="badge-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowDiscoveryPrompt((v) => !v)}
          >
            {showDiscoveryPrompt ? "Hide discovery prompt" : "Copy Job Discovery Prompt"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={openAddModal}>
            Add single opportunity
          </button>
        </div>
      </div>

      <GmailIntegrationPanel />

      {showDiscoveryPrompt && (
        <section className="panel panel-pad" style={{ marginBottom: 20 }} aria-labelledby="discovery-prompt-heading">
          <h2 id="discovery-prompt-heading">
            Job Discovery Prompt for Heca (Last 7 days · Profile Rev {state.profile.revision})
          </h2>
          <p className="small muted" style={{ marginTop: 4, marginBottom: 10 }}>
            Preview before copying. Instructs Heca to inspect authorized Gmail job alerts from the last 7 days (LinkedIn, JobStreet, Indeed, Glassdoor, recruiters), return schemaVersion 1 JSON, and never apply or modify your inbox.
          </p>
          <label className="checkbox-row" style={{ marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={includeCompensation}
              onChange={(ev) => setIncludeCompensation(ev.target.checked)}
            />
            <span className="small">Include approved compensation preference in prompt</span>
          </label>
          <textarea
            readOnly
            className="code-textarea"
            aria-label="Job Discovery Prompt preview"
            value={discoveryPromptText}
          />
          <div className="badge-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" onClick={handleCopyDiscoveryPrompt}>
              Copy prompt to clipboard
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowDiscoveryPrompt(false)}
            >
              Close preview
            </button>
          </div>
        </section>
      )}

      <div className="sources-layout">
        <div className="stack-md">
          <section className="panel panel-pad" aria-labelledby="paste-import-heading">
            <h2 id="paste-import-heading">1. Job batch import (preview before commit)</h2>
            <p className="small muted" style={{ marginTop: 4, marginBottom: 14 }}>
              Paste <code>schemaVersion: 1</code> JSON or tab-separated spreadsheet rows, or load a <code>.json</code> file. A job batch never replaces your profile, notes, stage history, or workspace backup.
            </p>

            {lastResult && (
              <div className="alert-banner alert-success" role="status">
                <div>
                  <strong>Import committed ({lastResult.sourceLabel}):</strong> {lastResult.added}{" "}
                  added, {lastResult.updated} updated, {lastResult.unchanged} unchanged at{" "}
                  {lastResult.importedAt}.
                </div>
              </div>
            )}

            <form onSubmit={handlePreviewPaste} className="stack-md">
              <div className="field-group">
                <label htmlFor="paste-payload">Job batch payload (kept in memory until committed)</label>
                <textarea
                  id="paste-payload"
                  className="code-textarea"
                  value={pasteText}
                  onChange={(ev) => {
                    setPasteText(ev.target.value);
                    setImportPreview(null);
                  }}
                  placeholder='{"schemaVersion": 1, "jobs": [...]}'
                />
              </div>

              <div className="badge-row">
                <button type="submit" className="btn btn-primary">
                  Preview import
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => jobFileInputRef.current?.click()}
                >
                  Choose JSON file
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setPasteText(SAMPLE_HECA_JSON);
                    setImportPreview(null);
                  }}
                >
                  Load sample Heca JSON
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setPasteText(SAMPLE_TSV);
                    setImportPreview(null);
                  }}
                >
                  Load sample Sheet rows
                </button>
              </div>
            </form>

            <input
              ref={jobFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleJobFileChange}
              hidden
            />

            {importPreview && (
              <div className="preview-box" style={{ marginTop: 18 }}>
                <div className="req-head">
                  <h3>Import preview ({importPreview.sourceLabel})</h3>
                  <div className="badge-row">
                    <span className="status-badge badge-strong">
                      New: {importPreview.counts.new}
                    </span>
                    <span className="status-badge badge-review">
                      Changed: {importPreview.counts.changed}
                    </span>
                    <span className="status-badge">
                      Unchanged: {importPreview.counts.unchanged}
                    </span>
                    {importPreview.counts.rejected > 0 && (
                      <span className="status-badge badge-ineligible">
                        Rejected: {importPreview.counts.rejected}
                      </span>
                    )}
                    {importPreview.counts.conflict > 0 && (
                      <span className="status-badge badge-ineligible">
                        Conflicts: {importPreview.counts.conflict}
                      </span>
                    )}
                  </div>
                </div>

                {!importPreview.canCommit && (
                  <div className="alert-banner alert-error" role="alert" style={{ marginTop: 12 }}>
                    Commit blocked: fix the rejected or conflicting rows below and preview again.
                    Your input remains in the editor above.
                  </div>
                )}

                <ul className="req-list" style={{ marginTop: 10 }}>
                  {importPreview.rows.map((row) => (
                    <li key={`${row.rowNumber}-${row.id}-${row.status}`} className="req-item">
                      <div className="req-head">
                        <strong>
                          Row {row.rowNumber}: {row.title}
                          {row.company ? ` (${row.company})` : ""}
                        </strong>
                        <span
                          className={`status-badge ${
                            row.status === "new"
                              ? "badge-strong"
                              : row.status === "changed"
                              ? "badge-review"
                              : row.status === "unchanged"
                              ? ""
                              : "badge-ineligible"
                          }`}
                        >
                          {row.status}
                        </span>
                      </div>
                      <p className="small muted">{row.reason}</p>
                    </li>
                  ))}
                </ul>

                {importPreview.canCommit && (
                  <div className="stack-md" style={{ marginTop: 14 }}>
                    <div className="form-grid">
                      <div className="field-group field-full">
                        <label htmlFor="batch-source-type">Batch source type (keeps public discoveries separate from email alerts)</label>
                        <select
                          id="batch-source-type"
                          value={batchSourceType}
                          onChange={(ev) =>
                            setBatchSourceType(ev.target.value as TrialBatchSourceType)
                          }
                        >
                          <option value="email_alerts">Authorized Gmail job alerts</option>
                          <option value="public_discovery">Public job discovery (excluded from email count)</option>
                        </select>
                      </div>
                      {batchSourceType === "email_alerts" && (
                        <div className="field-group">
                          <label htmlFor="batch-emails">Alert emails examined (optional)</label>
                          <input
                            id="batch-emails"
                            type="number"
                            min="0"
                            value={batchEmails}
                            onChange={(ev) => setBatchEmails(ev.target.value)}
                            placeholder="0"
                          />
                        </div>
                      )}
                      <div className="field-group">
                        <label htmlFor="batch-extracted">Extracted vacancy links (optional)</label>
                        <input
                          id="batch-extracted"
                          type="number"
                          min="0"
                          value={batchExtracted}
                          onChange={(ev) => setBatchExtracted(ev.target.value)}
                          placeholder="0"
                        />
                      </div>
                      <div className="field-group">
                        <label htmlFor="batch-confirmed">
                          Confirmed valid links (optional)
                        </label>
                        <input
                          id="batch-confirmed"
                          type="number"
                          min="0"
                          value={batchConfirmed}
                          onChange={(ev) => setBatchConfirmed(ev.target.value)}
                          placeholder="0"
                        />
                      </div>
                      <div className="field-group">
                        <label htmlFor="batch-duplicates">
                          Duplicate vacancies reported (optional)
                        </label>
                        <input
                          id="batch-duplicates"
                          type="number"
                          min="0"
                          value={batchDuplicates}
                          onChange={(ev) => setBatchDuplicates(ev.target.value)}
                          placeholder="0"
                        />
                      </div>
                    </div>

                    <div className="badge-row">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleCommitPreview}
                      >
                        Commit import ({importPreview.counts.new} new,{" "}
                        {importPreview.counts.changed} changed)
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setImportPreview(null)}
                      >
                        Cancel preview
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="panel panel-pad" aria-labelledby="trial-metrics-heading">
            <div className="req-head">
              <div>
                <h2 id="trial-metrics-heading">2. Personal trial measurements</h2>
                <p className="small muted">
                  Record manual baseline and assisted review sessions (including Heca prep, corrections, and import time).
                </p>
              </div>
              <button type="button" className="btn btn-secondary" onClick={exportTrialSummary}>
                Export redacted summary
              </button>
            </div>

            <dl className="trial-mini-list" style={{ marginTop: 14 }}>
              <div>
                <dt>Authorized alert emails evaluated (target 20 to 50)</dt>
                <dd>
                  {trialSummary.totalAlertEmails > 0
                    ? `${trialSummary.totalAlertEmails} emails (${trialSummary.publicDiscoveryBatches} separate public batch(es))`
                    : "Awaiting data"}
                </dd>
              </div>
              <div>
                <dt>Frozen top-10 relevance</dt>
                <dd>{trialSummary.relevanceDisplay}</dd>
              </div>
              <div>
                <dt>Time saved</dt>
                <dd>{trialSummary.timeSavedDisplay}</dd>
              </div>
              <div>
                <dt>Link extraction precision</dt>
                <dd>
                  {trialSummary.extractionDisplay}
                  {trialSummary.totalDuplicates > 0
                    ? ` · ${trialSummary.totalDuplicates} duplicates logged`
                    : ""}
                </dd>
              </div>
              <div>
                <dt>First-seen description quality (real roles)</dt>
                <dd>
                  {trialSummary.distinctRealRoles > 0
                    ? `${trialSummary.firstSeenQualityCounts.full} full, ${trialSummary.firstSeenQualityCounts.partial} partial, ${trialSummary.firstSeenQualityCounts.unavailable} unavailable (${trialSummary.distinctRealRoles} distinct)`
                    : "Awaiting data"}
                </dd>
              </div>
            </dl>

            {timeError && (
              <div className="alert-banner alert-error" role="alert" style={{ marginTop: 12 }}>
                {timeError}
              </div>
            )}

            <form onSubmit={handleLogTime} className="form-grid" style={{ marginTop: 14 }}>
              <div className="field-group">
                <label htmlFor="time-mode">Session type</label>
                <select
                  id="time-mode"
                  value={timeMode}
                  onChange={(ev) => setTimeMode(ev.target.value as "manual" | "assisted")}
                >
                  <option value="manual">Manual baseline</option>
                  <option value="assisted">Assisted (Heca + OS Career)</option>
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="time-mins">Duration (minutes)</label>
                <input
                  id="time-mins"
                  type="number"
                  min="1"
                  step="0.5"
                  value={timeMinutes}
                  onChange={(ev) => setTimeMinutes(ev.target.value)}
                  placeholder="Example: 20"
                />
              </div>
              <div className="field-group field-full">
                <label htmlFor="time-jobs">Unique jobs reviewed</label>
                <input
                  id="time-jobs"
                  type="number"
                  min="1"
                  value={timeJobs}
                  onChange={(ev) => setTimeJobs(ev.target.value)}
                  placeholder="Example: 10"
                />
              </div>
              <div className="field-full">
                <button type="submit" className="btn btn-secondary">
                  Log review session
                </button>
              </div>
            </form>
          </section>
        </div>

        <div className="stack-md">
          <section className="panel panel-pad" aria-labelledby="trial-start-heading">
            <h2 id="trial-start-heading">Start personal trial</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              Remove sample job fixtures while preserving your real jobs ({realJobs.length} real,{" "}
              {sampleJobs.length} sample), and review starter profile facts before analysis.
            </p>
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowTrialSetup((v) => !v)}
              >
                {showTrialSetup ? "Hide trial setup" : "Configure and start personal trial"}
              </button>
            </div>

            {showTrialSetup && (
              <div className="preview-box" style={{ marginTop: 14 }}>
                <p className="small">
                  <strong>Sample jobs to remove ({sampleJobs.length}):</strong>{" "}
                  {sampleJobs.length > 0
                    ? sampleJobs.map((j) => j.title).join(", ")
                    : "None remaining."}
                </p>
                <p className="small" style={{ marginTop: 6 }}>
                  <strong>Real jobs preserved:</strong> {realJobs.length}
                </p>
                <p className="small" style={{ marginTop: 6 }}>
                  <strong>Profile &amp; starter evidence:</strong>{" "}
                  {hasSampleEvidence
                    ? `${sampleEvidenceCount} sample evidence item(s) found.`
                    : "Profile already confirmed."}
                </p>
                <label className="checkbox-row" style={{ marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={clearSampleEvidence}
                    onChange={(ev) => setClearSampleEvidence(ev.target.checked)}
                  />
                  <span className="small">
                    Clear sample evidence items instead of confirming them as mine
                  </span>
                </label>
                <div className="badge-row" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      startPersonalTrial({
                        removeSampleJobs: true,
                        clearSampleEvidence,
                        confirmProfile: !clearSampleEvidence,
                      });
                      setShowTrialSetup(false);
                    }}
                  >
                    Confirm and start trial
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowTrialSetup(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="panel panel-pad" aria-labelledby="backup-restore-heading">
            <h2 id="backup-restore-heading">Workspace backup and restore</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              Local browser storage is specific to this device and browser profile. Backups include your profile, verified evidence, all jobs, analysis history, stage history, notes, follow-ups, feedback, and pilot records. Downloaded backups are separate local copies and do not auto-sync.
            </p>
            <p className="small" style={{ marginTop: 8 }}>
              <strong>Last backup:</strong>{" "}
              {state.lastBackupAt ? state.lastBackupAt.slice(0, 19).replace("T", " ") + " UTC" : "No backup downloaded yet"}
            </p>
            <div className="badge-row" style={{ marginTop: 14 }}>
              <button type="button" className="btn btn-secondary" onClick={exportWorkspace}>
                Download workspace backup
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => backupFileInputRef.current?.click()}
              >
                Restore from backup file
              </button>
            </div>

            <input
              ref={backupFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileChange}
              hidden
            />

            {backupError && (
              <div className="alert-banner alert-error" role="alert" style={{ marginTop: 14 }}>
                <strong>Restore rejected:</strong> {backupError}
              </div>
            )}

            {backupPreview && (
              <div className="preview-box" style={{ marginTop: 14 }} role="region" aria-label="Backup restore preview">
                <h3>Backup preview</h3>
                <dl className="trial-mini-list" style={{ marginTop: 8 }}>
                  <div>
                    <dt>Candidate</dt>
                    <dd>
                      {backupPreview.candidateName} (Profile Rev {backupPreview.profileRevision})
                    </dd>
                  </div>
                  <div>
                    <dt>Exported at</dt>
                    <dd>{backupPreview.exportedAt}</dd>
                  </div>
                  <div>
                    <dt>Records</dt>
                    <dd>
                      {backupPreview.totalJobs} jobs ({backupPreview.realJobs} real,{" "}
                      {backupPreview.sampleJobs} sample), {backupPreview.evidenceCount} evidence,{" "}
                      {backupPreview.stageEventCount} stage events
                    </dd>
                  </div>
                  <div>
                    <dt>Trial data</dt>
                    <dd>
                      {backupPreview.trialBatchCount} batches, {backupPreview.frozenCount} frozen
                      top-10, {backupPreview.timeLogCount} time logs
                    </dd>
                  </div>
                </dl>
                <div className="badge-row" style={{ marginTop: 12 }}>
                  <button type="button" className="btn btn-secondary" onClick={exportWorkspace}>
                    Export current workspace first
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleConfirmRestore}
                  >
                    Confirm restore
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setBackupPreview(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="panel panel-pad" aria-labelledby="workspace-reset-heading">
            <h2 id="workspace-reset-heading">Clear workspace or reset demo</h2>
            <p className="small muted" style={{ marginTop: 4 }}>
              Last import: {state.lastImport ?? "None in this workspace"}. Clearing the workspace removes all local jobs and legacy keys so refreshing stays empty.
            </p>
            <div className="badge-row" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmClear(true);
                  setConfirmReset(false);
                }}
              >
                Clear workspace
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setConfirmReset(true);
                  setConfirmClear(false);
                }}
              >
                Reset demo
              </button>
            </div>

            {confirmClear && (
              <div className="inline-confirm" role="alertdialog" aria-labelledby="clear-confirm-title">
                <strong id="clear-confirm-title">Clear all workspace records?</strong>
                <p className="small">
                  Removes all {state.jobs.length} jobs, trial logs, and legacy storage keys. Refreshing will keep the workspace empty. Export a backup first if needed.
                </p>
                <div className="badge-row">
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      clearWorkspace();
                      setConfirmClear(false);
                    }}
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setConfirmClear(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {confirmReset && (
              <div className="inline-confirm" role="alertdialog" aria-labelledby="reset-confirm-title">
                <strong id="reset-confirm-title">Restore the starter sample dataset?</strong>
                <p className="small">
                  Replaces your current browser workspace with the 6 starter sample jobs.
                </p>
                <div className="badge-row">
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      resetDemoWorkspace();
                      setConfirmReset(false);
                    }}
                  >
                    Confirm reset
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setConfirmReset(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="panel panel-pad" aria-labelledby="handoff-status-heading">
            <h2 id="handoff-status-heading">Connector status</h2>
            <div className="source-row">
              <div>
                <strong>Heca / ChatGPT handoff</strong>
                <p className="small muted">Manual prompt copy and JSON/TSV import. No direct API active.</p>
              </div>
              <span className="status-badge badge-review">Manual only</span>
            </div>
            <div className="source-row">
              <div>
                <strong>Gmail job alerts</strong>
                <p className="small muted">Authorized manually through Heca only. Not connected directly to this app.</p>
              </div>
              <span className="status-badge">Not connected</span>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
