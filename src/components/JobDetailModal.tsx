"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  ALL_STAGES,
  FEEDBACK_REASONS,
  buildHecaPromptSnapshot,
  decisionBandLabel,
  eligibilityLabel,
  formatScoreMeta,
  getDecisionBand,
  isFollowUpDueToday,
  isFollowUpOverdue,
  qualityLabel,
  requirementStatusLabel,
  sanitizeHttpsUrl,
  stageLabel,
} from "@/lib/jobService";
import { classifyJobRole, roleAlignmentLabel } from "@/lib/roleClassifier";
import type { ApplicationStage, FeedbackReason } from "@/types/career";

export function JobDetailModal() {
  const {
    state,
    localTodayIso,
    selectedJobId,
    closeJobDetail,
    updateJobStage,
    toggleShortlist,
    updateDescription,
    updateJobNotes,
    updateJobFollowUp,
    setJobFeedback,
    confirmAnalysisForCurrentProfile,
    removeJob,
    notify,
  } = useWorkspace();

  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [stageNote, setStageNote] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [reason, setReason] = useState<FeedbackReason>("");
  const [showHecaPreview, setShowHecaPreview] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const job = state.jobs.find((j) => j.id === selectedJobId) ?? null;

  const jobId = job?.id ?? null;
  const jobNotes = job?.notes ?? "";
  const jobFeedbackReason = job?.feedbackReason ?? "";

  useEffect(() => {
    if (!jobId) return;
    setDraftNotes(jobNotes);
    setReason(jobFeedbackReason);
    setStageNote("");
    setShowHecaPreview(false);
    setConfirmRemove(false);
  }, [jobId, jobNotes, jobFeedbackReason]);

  useEffect(() => {
    if (!selectedJobId) return;
    triggerRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const closeBtn = dialogRef.current?.querySelector<HTMLButtonElement>("[data-modal-close]");
    closeBtn?.focus();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeJobDetail();
        return;
      }
      if (ev.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (triggerRef.current && triggerRef.current.isConnected) {
        triggerRef.current.focus();
      }
    };
  }, [selectedJobId, closeJobDetail]);

  if (!job) return null;

  const band = getDecisionBand(job);
  const roleInfo = classifyJobRole(job, state.profile);
  const isProvisional =
    job.score !== null &&
    (job.profileRevision === null ||
      job.profileRevision === undefined ||
      job.quality !== "full");
  const safeExternalUrl = sanitizeHttpsUrl(job.url);
  const overdue = isFollowUpOverdue(job.followUp, localTodayIso);
  const dueToday = isFollowUpDueToday(job.followUp, localTodayIso);
  const isInFrozenCohort = state.trial.frozenTopTen.some((f) => f.jobId === job.id);
  const hecaSnapshot = showHecaPreview ? buildHecaPromptSnapshot(state.profile, job) : "";

  const handleCopyHeca = async () => {
    try {
      await navigator.clipboard.writeText(hecaSnapshot);
      notify("Redacted Heca brief copied to clipboard.");
    } catch {
      notify("Select and copy the text in the preview box.");
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) closeJobDetail();
      }}
    >
      <div
        ref={dialogRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="job-detail-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="job-detail-title">{job.title}</h2>
            <p className="muted">
              {job.company} · {job.source}
              {job.postedAt ? ` · Posted ${job.postedAt}` : ""}
              {job.importedAt ? ` · Imported ${job.importedAt.slice(0, 10)}` : ""}
              {job.mock ? " · Sample record" : ""}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            data-modal-close
            onClick={closeJobDetail}
            aria-label="Close opportunity detail dialog"
          >
            Close
          </button>
        </div>

        <div className="modal-body">
          <dl className="meta-strip">
            <div>
              <dt>Location</dt>
              <dd>{job.location || "Not provided"}</dd>
            </div>
            <div>
              <dt>Work mode</dt>
              <dd>{job.workMode || "Not provided"}</dd>
            </div>
            <div>
              <dt>Salary</dt>
              <dd>{job.salary || "Not provided"}</dd>
            </div>
            <div>
              <dt>Experience</dt>
              <dd>{job.experienceLevel || "Not provided"}</dd>
            </div>
          </dl>

          <div className="badge-row">
            <span className={`status-badge badge-${band}`}>
              {decisionBandLabel(band, job.stale)}
            </span>
            {roleInfo.profileConfigured && (
              <span
                className={`status-badge ${
                  roleInfo.alignment === "target" || roleInfo.alignment === "adjacent"
                    ? "badge-strong"
                    : roleInfo.alignment === "uncertain"
                    ? "badge-review"
                    : "badge-ineligible"
                }`}
              >
                {roleAlignmentLabel(roleInfo.alignment)}
              </span>
            )}
            <span className={`status-badge ${job.quality === "full" ? "badge-strong" : "badge-review"}`}>
              {qualityLabel(job.quality)}
            </span>
            <span
              className={`status-badge ${
                job.eligibility === "eligible"
                  ? "badge-strong"
                  : job.eligibility === "ineligible"
                  ? "badge-ineligible"
                  : "badge-review"
              }`}
            >
              {eligibilityLabel(job.eligibility)}
            </span>
            <span className={`status-badge ${isProvisional ? "badge-review" : ""}`}>
              {job.profileRevision
                ? `Analyzed on Profile Rev ${job.profileRevision}`
                : job.score !== null
                ? "Provisional score (unversioned)"
                : "No profile revision recorded"}
            </span>
          </div>

          <section className="assessment-box" aria-label="Fit assessment summary">
            <div className="assessment-lead">
              <strong className="assessment-verdict">
                {decisionBandLabel(band, job.stale)}
              </strong>
              <span className="small muted">{formatScoreMeta(job)} · Not hiring probability</span>
            </div>
            <p className="small" style={{ color: "var(--ink)" }}>
              <strong>Role alignment:</strong> {roleInfo.reason}
            </p>
            {job.fitAt && <p className="small">AI match · {new Date(job.fitAt).toLocaleString()} · Full matches count 1, partial matches ½. Coverage excludes unknowns.</p>}
            <p className="assessment-note">
              {job.stale
                ? `Profile is now revision ${state.profile.revision}. Re-analyze in Radar or confirm that this analysis was already run on Profile revision ${state.profile.revision}.`
                : job.recommendation || "No external analysis imported yet."}
            </p>
            {isProvisional && !job.profileRevision && (
              <p className="small muted">
                This score has no confirmed profile revision. For a verified reassessment, open{" "}
                <Link href="/profile" onClick={closeJobDetail}>
                  Career Profile &rarr; Copy for Heca
                </Link>{" "}
                or use Copy for Heca below.
              </p>
            )}
            {job.stale && job.score !== null && (
              <div className="badge-row" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => confirmAnalysisForCurrentProfile(job.id)}
                >
                  Confirm analysis for Profile Rev {state.profile.revision}
                </button>
              </div>
            )}
          </section>

          {job.urlFallbackWarning && (
            <div className="alert-banner alert-warn" role="status">
              <div>
                <strong>Manual link check needed:</strong> Stripping tracking parameters left a
                generic path ({safeExternalUrl}). Confirm the direct vacancy URL on the employer site.
              </div>
            </div>
          )}

          <section className="detail-section">
            <div className="req-head">
              <h3>Role summary</h3>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowHecaPreview((v) => !v)}
              >
                {showHecaPreview
                  ? "Hide Heca brief"
                  : job.stale || isProvisional
                  ? "Re-analyze with Heca"
                  : "Copy for Heca"}
              </button>
            </div>
            <p className="body-copy">{job.summary || "No job description imported."}</p>

            <details key={job.id + job.summary}>
              <summary>Update full job description for matching</summary>
              <form onSubmit={e => {
                e.preventDefault();
                updateDescription(job.id, String(new FormData(e.currentTarget).get("description")));
              }}>
                <textarea aria-label="Full job description" name="description" rows={6} required
                  minLength={120} maxLength={8000} defaultValue={job.summary} />
                <button className="btn btn-secondary" type="submit">Save full description</button>
              </form>
            </details>
            {showHecaPreview && (
              <div className="panel panel-pad" style={{ background: "var(--canvas)" }}>
                <p className="small muted" style={{ marginBottom: 8 }}>
                  Preview of candidate-approved facts (Profile Rev {state.profile.revision}) and
                  selected vacancy details. Private notes, contact details, and unconfirmed samples
                  are excluded. This vacancy stays unverified until updated JSON is imported.
                </p>
                <textarea
                  readOnly
                  className="code-textarea"
                  aria-label="Heca prompt brief preview"
                  value={hecaSnapshot}
                />
                <div className="badge-row" style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-primary" onClick={handleCopyHeca}>
                    Copy to clipboard
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="detail-section">
            <h3>Requirement evidence</h3>
            {job.requirements.length === 0 ? (
              <p className="muted">
                No structured requirements imported for this listing. Add full description text or
                import an analysis batch to see matched and missing criteria.
              </p>
            ) : (
              <ul className="req-list">
                {job.requirements.map((req, idx) => (
                  <li key={`${req.label}-${idx}`} className="req-item">
                    <div className="req-head">
                      <strong>{req.label}</strong>
                      <span
                        className={`status-badge ${
                          req.status === "match"
                            ? "badge-strong"
                            : req.status === "gap"
                            ? "badge-ineligible"
                            : "badge-review"
                        }`}
                      >
                        {requirementStatusLabel(req.status)}
                      </span>
                    </div>
                    <p className="small muted">{req.evidence || "No supporting evidence recorded."}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {job.analysisHistory && job.analysisHistory.length > 0 && (
            <section className="detail-section">
              <h3>Previous analyses ({job.analysisHistory.length})</h3>
              <ol className="history-list">
                {[...job.analysisHistory].reverse().map((snap, idx) => (
                  <li key={`${snap.analyzedAt}-${idx}`} className="history-item">
                    <span>
                      Score {snap.score === null ? "Unassessed" : `${snap.score}/100`} (
                      {snap.coverage ?? 0}% evidence) · {qualityLabel(snap.quality)} ·{" "}
                      {snap.profileRevision ? `Rev ${snap.profileRevision}` : "No rev"}
                    </span>
                    <span className="small muted">{snap.analyzedAt.slice(0, 10)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="detail-section">
            <h3>Pipeline tracking</h3>
            <div className="form-grid">
              <div className="field-group">
                <label htmlFor="detail-stage">Application stage</label>
                <select
                  id="detail-stage"
                  value={job.stage}
                  onChange={(ev) => {
                    updateJobStage(job.id, ev.target.value as ApplicationStage, stageNote);
                    setStageNote("");
                  }}
                >
                  {ALL_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {stageLabel(st)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="detail-followup">
                  Follow-up date {overdue ? "(Overdue)" : dueToday ? "(Due today)" : ""}
                </label>
                <input
                  id="detail-followup"
                  type="date"
                  value={job.followUp}
                  onChange={(ev) => updateJobFollowUp(job.id, ev.target.value)}
                />
              </div>

              <div className="field-group field-full">
                <label htmlFor="detail-stage-note">Optional note for next stage change</label>
                <input
                  id="detail-stage-note"
                  type="text"
                  value={stageNote}
                  onChange={(ev) => setStageNote(ev.target.value)}
                  placeholder="Example: Sent recruiter reply about sponsorship"
                />
              </div>

              <div className="field-group field-full">
                <label htmlFor="detail-notes">Your working notes</label>
                <textarea
                  id="detail-notes"
                  rows={3}
                  value={draftNotes}
                  onChange={(ev) => setDraftNotes(ev.target.value)}
                  onBlur={() => {
                    if (draftNotes !== job.notes) {
                      updateJobNotes(job.id, draftNotes);
                    }
                  }}
                  placeholder="Record interview questions, recruiter contacts, or gaps to verify"
                />
              </div>
            </div>
          </section>

          <section className="detail-section">
            <h3>Relevance judgment</h3>
            <p className="small muted">
              Your relevance rating stays separate from the imported fit score.
            </p>
            <div className="form-grid">
              <div className="field-group">
                <label htmlFor="detail-feedback-reason">Optional reason if not relevant</label>
                <select
                  id="detail-feedback-reason"
                  value={reason}
                  onChange={(ev) => {
                    const nextReason = ev.target.value as FeedbackReason;
                    setReason(nextReason);
                    if (job.feedback === "Not relevant") {
                      setJobFeedback(job.id, "Not relevant", nextReason);
                    }
                  }}
                >
                  {FEEDBACK_REASONS.map((r) => (
                    <option key={r || "none"} value={r}>
                      {r || "No reason selected"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="badge-row" style={{ alignSelf: "end" }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={job.feedback === "Relevant"}
                  onClick={() => setJobFeedback(job.id, "Relevant")}
                >
                  {job.feedback === "Relevant" ? "Marked relevant" : "Mark relevant"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={job.feedback === "Not relevant"}
                  onClick={() => setJobFeedback(job.id, "Not relevant", reason)}
                >
                  {job.feedback === "Not relevant" ? "Marked not relevant" : "Mark not relevant"}
                </button>
              </div>
            </div>
          </section>

          <section className="detail-section">
            <h3>Stage history</h3>
            <ol className="history-list">
              {[...job.stageHistory].reverse().map((entry) => (
                <li key={entry.id} className="history-item">
                  <span>
                    {entry.activityOnly
                      ? entry.note || "Activity recorded (no stage change)"
                      : entry.fromStage
                      ? `${stageLabel(entry.fromStage)} to ${stageLabel(entry.toStage)}${
                          entry.note ? `: ${entry.note}` : ""
                        }`
                      : `Added as ${stageLabel(entry.toStage)}${
                          entry.note ? `: ${entry.note}` : ""
                        }`}
                    {entry.method ? ` [${entry.method}]` : ""}
                  </span>
                  <span className="small muted">
                    {entry.sourceTimestamp
                      ? `Email ${entry.sourceTimestamp.slice(0, 10)} · Logged ${entry.at.slice(0, 10)}`
                      : entry.at.slice(0, 10)}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => toggleShortlist(job.id)}
            >
              {job.stage === "shortlisted" ? "Remove shortlist" : "Shortlist"}
            </button>
            {safeExternalUrl ? (
              <a
                className="btn btn-primary"
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open original listing
              </a>
            ) : (
              <span className="small muted">No external HTTPS link in this record.</span>
            )}
            <button
              type="button"
              className="btn btn-danger"
              style={{ marginLeft: "auto" }}
              onClick={() => setConfirmRemove(true)}
            >
              Remove job
            </button>
          </div>

          {confirmRemove && (
            <div className="inline-confirm" role="alertdialog" aria-labelledby="remove-job-title">
              <strong id="remove-job-title">Remove {job.title} from this workspace?</strong>
              <p className="small">
                Impact preview: removes stage ({stageLabel(job.stage)}), {job.stageHistory.length}{" "}
                stage {job.stageHistory.length === 1 ? "event" : "events"},
                {job.notes ? " saved notes," : ""}
                {job.followUp ? ` follow-up (${job.followUp}),` : ""} and feedback from this
                browser.
                {isInFrozenCohort
                  ? " Note: this role is part of your frozen top-10 trial cohort."
                  : ""}
              </p>
              <div className="badge-row">
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => removeJob(job.id)}
                >
                  Confirm removal
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setConfirmRemove(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
