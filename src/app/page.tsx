"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  ACTIVE_FUNNEL_STAGES,
  compareJobsByRank,
  decisionBandLabel,
  formatScoreMeta,
  getDecisionBand,
  isFollowUpDueToday,
  isFollowUpOverdue,
  stageLabel,
} from "@/lib/jobService";
import { computeTrialMetrics } from "@/lib/trialMetrics";

export default function OverviewPage() {
  const { state, localTodayIso, openJobDetail, toggleShortlist, openAddModal } = useWorkspace();

  const activeJobs = state.jobs.filter(
    (j) => !["dismissed", "withdrawn", "rejected"].includes(j.stage)
  );

  const triageQueue = activeJobs
    .filter((j) => ["discovered", "shortlisted"].includes(j.stage))
    .sort(compareJobsByRank);

  const followUps = activeJobs
    .filter((j) => ACTIVE_FUNNEL_STAGES.includes(j.stage) && Boolean(j.followUp))
    .sort((a, b) => a.followUp.localeCompare(b.followUp));

  const needsVerification = activeJobs.filter(
    (j) =>
      ["discovered", "shortlisted"].includes(j.stage) &&
      (j.quality !== "full" || j.eligibility === "unknown" || Boolean(j.stale))
  );

  const trialSummary = useMemo(
    () => computeTrialMetrics(state.jobs, state.trial),
    [state.jobs, state.trial]
  );

  const funnelCounts = (["shortlisted", "applied", "screening", "interview", "offer"] as const).map(
    (stage) => ({
      stage,
      label: stageLabel(stage),
      count: state.jobs.filter((j) => j.stage === stage).length,
    })
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Today&apos;s triage</h1>
          <p className="page-head-sub">
            Review roles waiting for a decision, verify missing details, and keep active follow-ups on schedule ({localTodayIso}, {state.profile.timeZone}).
          </p>
        </div>
        <Link href="/opportunities" className="btn btn-primary">
          Open full radar ({activeJobs.length})
        </Link>
      </div>

      <div className="triage-grid">
        <section className="panel" aria-labelledby="triage-heading">
          <div className="panel-header">
            <div>
              <h2 id="triage-heading">Waiting for your decision</h2>
              <p className="small muted">
                Ranked by confirmed eligibility, description completeness, and verified evidence.
              </p>
            </div>
            <Link href="/opportunities" className="btn btn-text">
              View all in radar
            </Link>
          </div>

          {triageQueue.length === 0 ? (
            <div className="panel-pad">
              <div className="empty-state">
                <strong>No roles waiting for triage.</strong>
                <p className="small muted">
                  Import a batch from Heca or paste rows from a spreadsheet to populate your queue.
                </p>
                <div className="badge-row">
                  <Link href="/sources" className="btn btn-primary">
                    Import opportunities
                  </Link>
                  <button type="button" className="btn btn-secondary" onClick={openAddModal}>
                    Add manually
                  </button>
                </div>
              </div>
            </div>
          ) : (
            triageQueue.slice(0, 5).map((job) => {
              const band = getDecisionBand(job);
              const matchedCount = job.requirements.filter((r) => r.status === "match").length;
              const unknownCount = job.requirements.filter(
                (r) => r.status === "unknown" || r.status === "review"
              ).length;

              return (
                <article key={job.id} className="triage-row">
                  <div className="triage-row-main">
                    <div className="badge-row">
                      <span className={`status-badge badge-${band}`}>
                        {decisionBandLabel(band, job.stale)}
                      </span>
                      <span className="status-badge">{stageLabel(job.stage)}</span>
                      {job.mock && <span className="small muted">Sample record</span>}
                    </div>
                    <span className="job-title">{job.title}</span>
                    <span className="small muted">
                      {job.company} · {job.location}
                      {job.workMode ? ` · ${job.workMode}` : ""} · {formatScoreMeta(job)}
                    </span>
                    {job.requirements.length > 0 && (
                      <span className="small muted">
                        Criteria: {matchedCount} matched, {unknownCount} to verify
                      </span>
                    )}
                  </div>
                  <div className="triage-row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => toggleShortlist(job.id)}
                    >
                      {job.stage === "shortlisted" ? "Unshortlist" : "Shortlist"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openJobDetail(job.id)}
                    >
                      Review fit
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>

        <div className="stack-md">
          <section className="panel" aria-labelledby="followups-heading">
            <div className="panel-header">
              <div>
                <h2 id="followups-heading">Follow-ups</h2>
                <p className="small muted">Scheduled check-ins in {state.profile.timeZone}.</p>
              </div>
              <Link href="/applications" className="btn btn-text">
                Open tracker
              </Link>
            </div>

            {followUps.length === 0 ? (
              <div className="panel-pad">
                <p className="small muted">
                  No follow-up dates scheduled yet. Set a date on any active application in Applications.
                </p>
              </div>
            ) : (
              followUps.map((job) => {
                const overdue = isFollowUpOverdue(job.followUp, localTodayIso);
                const dueToday = isFollowUpDueToday(job.followUp, localTodayIso);
                return (
                  <div key={job.id} className="followup-item">
                    <div>
                      <div className="badge-row">
                        <span
                          className={`status-badge ${
                            overdue
                              ? "badge-overdue"
                              : dueToday
                              ? "badge-review"
                              : "badge-strong"
                          }`}
                        >
                          {overdue ? "Overdue" : dueToday ? "Due today" : "Scheduled"} ·{" "}
                          {job.followUp}
                        </span>
                        <span className="small muted">{stageLabel(job.stage)}</span>
                      </div>
                      <strong className="job-title" style={{ display: "block", marginTop: 4 }}>
                        {job.title}
                      </strong>
                      <span className="small muted">{job.company}</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => openJobDetail(job.id)}
                    >
                      Open
                    </button>
                  </div>
                );
              })
            )}
          </section>

          <section className="panel panel-pad" aria-labelledby="verify-heading">
            <h2 id="verify-heading">Verification needed</h2>
            <p className="small muted" style={{ marginTop: 6 }}>
              {needsVerification.length}{" "}
              {needsVerification.length === 1 ? "role has" : "roles have"} unconfirmed eligibility,
              partial descriptions, or stale scores (Profile Rev {state.profile.revision}).
            </p>
            <div className="badge-row" style={{ marginTop: 14 }}>
              <Link href="/opportunities" className="btn btn-secondary">
                Filter in radar
              </Link>
              <Link href="/profile" className="btn btn-text">
                Update evidence ({state.profile.evidenceItems.length})
              </Link>
            </div>
          </section>

          <section className="panel panel-pad" aria-labelledby="trial-overview-heading">
            <div className="req-head">
              <h2 id="trial-overview-heading">Personal trial summary</h2>
              <Link href="/sources" className="btn btn-text">
                Log trial data
              </Link>
            </div>
            <p className="small muted" style={{ marginTop: 4 }}>
              Real records only. Sample listings are excluded from every metric.
            </p>
            <dl className="trial-mini-list">
              <div>
                <dt>Frozen top-10 relevance</dt>
                <dd>{trialSummary.relevanceDisplay}</dd>
              </div>
              <div>
                <dt>Time saved (manual vs assisted)</dt>
                <dd>{trialSummary.timeSavedDisplay}</dd>
              </div>
              <div>
                <dt>Link extraction precision</dt>
                <dd>{trialSummary.extractionDisplay}</dd>
              </div>
            </dl>
            {trialSummary.frozenUnratedCount > 0 && (
              <div style={{ marginTop: 12 }}>
                <Link href="/opportunities?cohort=unrated" className="btn btn-secondary">
                  Rate {trialSummary.frozenUnratedCount} unrated frozen{" "}
                  {trialSummary.frozenUnratedCount === 1 ? "role" : "roles"}
                </Link>
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="panel pipeline-strip" aria-labelledby="pipeline-heading">
        <div className="req-head">
          <div>
            <h2 id="pipeline-heading">Active pipeline</h2>
            <p className="small muted">Live counts derived from your workspace records.</p>
          </div>
          <Link href="/applications" className="btn btn-text">
            Manage stages
          </Link>
        </div>
        <div className="pipeline-bar-grid">
          {funnelCounts.map((item) => (
            <div key={item.stage} className="pipeline-cell">
              <span className="pipeline-cell-label">{item.label}</span>
              <span className="pipeline-cell-count">{item.count}</span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
