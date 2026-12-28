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
  getProfileCompleteness,
  isFollowUpDueToday,
  isFollowUpOverdue,
  stageLabel,
} from "@/lib/jobService";
import { classifyJobRole } from "@/lib/roleClassifier";
import { computeTrialMetrics } from "@/lib/trialMetrics";
import type { PilotMetricStatusLabel } from "@/lib/trialMetrics";

function statusBadgeClass(label: PilotMetricStatusLabel): string {
  if (label === "Target achieved") return "badge-strong";
  if (label === "Below target") return "badge-ineligible";
  if (label === "In progress") return "badge-review";
  return "";
}

export default function OverviewPage() {
  const {
    state,
    localTodayIso,
    openJobDetail,
    toggleShortlist,
    openAddModal,
    dismissOnboarding,
    restoreOnboarding,
    exportWorkspace,
  } = useWorkspace();

  const activeJobs = state.jobs.filter(
    (j) => !["dismissed", "withdrawn", "rejected"].includes(j.stage)
  );
  const realJobs = state.jobs.filter((j) => !j.mock);

  const triageQueue = activeJobs
    .filter((j) => {
      if (!["discovered", "shortlisted"].includes(j.stage)) return false;
      const role = classifyJobRole(j, state.profile);
      return !(role.profileConfigured && role.alignment === "outside");
    })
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
    () => computeTrialMetrics(state.jobs, state.trial, localTodayIso),
    [state.jobs, state.trial, localTodayIso]
  );

  const profileCheck = useMemo(
    () => getProfileCompleteness(state.profile),
    [state.profile]
  );

  const onboardingSteps = useMemo(() => {
    const hasRealJobs = realJobs.length > 0;
    const hasShortlistedReal = realJobs.some((j) =>
      ["shortlisted", "applied", "screening", "interview", "offer", "accepted"].includes(j.stage)
    );
    const hasTrackedApp = realJobs.some((j) =>
      ["applied", "screening", "interview", "offer", "accepted"].includes(j.stage)
    );
    const hasFeedback = realJobs.some((j) => j.feedback !== "");

    return [
      {
        id: "profile",
        label: "Configure career profile and confirmed evidence",
        done: profileCheck.isComplete,
        href: "/profile",
        cta: "Edit profile",
      },
      {
        id: "heca-profile",
        label: "Export approved profile via Copy for Heca",
        done: Boolean(state.trial.lastHecaProfileCopyAt),
        href: "/profile",
        cta: "Open profile",
      },
      {
        id: "discovery-prompt",
        label: "Generate Job Discovery Prompt for Heca",
        done: Boolean(state.trial.lastDiscoveryPromptCopyAt),
        href: "/sources",
        cta: "Get prompt",
      },
      {
        id: "import-json",
        label: "Import real opportunities JSON from Heca",
        done: hasRealJobs,
        href: "/sources",
        cta: "Import batch",
      },
      {
        id: "review-radar",
        label: "Review Recommended opportunities in Radar",
        done: hasRealJobs && (state.trial.frozenTopTen.length > 0 || hasShortlistedReal || hasFeedback),
        href: "/opportunities",
        cta: "Open radar",
      },
      {
        id: "shortlist",
        label: "Shortlist a relevant vacancy",
        done: hasShortlistedReal,
        href: "/opportunities",
        cta: "Shortlist",
      },
      {
        id: "track-app",
        label: "Track a manual application and follow-up",
        done: hasTrackedApp,
        href: "/applications",
        cta: "Open tracker",
      },
      {
        id: "evaluate",
        label: "Record relevance feedback on recommendations",
        done: hasFeedback,
        href: "/opportunities",
        cta: "Rate roles",
      },
    ];
  }, [profileCheck.isComplete, realJobs, state.trial]);

  const completedOnboarding = onboardingSteps.filter((s) => s.done).length;

  const needsBackupReminder = useMemo(() => {
    if (realJobs.length === 0) return false;
    if (!state.lastBackupAt) return true;
    const ageMs = Date.now() - Date.parse(state.lastBackupAt);
    return Number.isFinite(ageMs) && ageMs > 7 * 86_400_000;
  }, [realJobs.length, state.lastBackupAt]);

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
        <div className="badge-row">
          {state.trial.onboardingDismissed && (
            <button type="button" className="btn btn-text" onClick={restoreOnboarding}>
              Show pilot checklist
            </button>
          )}
          <Link href="/opportunities" className="btn btn-primary">
            Open full radar ({activeJobs.length})
          </Link>
        </div>
      </div>

      {needsBackupReminder && (
        <div className="alert-banner alert-warn" role="status">
          <div>
            <strong>Backup reminder:</strong> Local browser storage is specific to this device.{" "}
            {state.lastBackupAt
              ? `Last backup was ${state.lastBackupAt.slice(0, 10)}.`
              : "You have not downloaded a workspace backup yet."}
          </div>
          <div className="badge-row">
            <button type="button" className="btn btn-secondary" onClick={exportWorkspace}>
              Download backup now
            </button>
            <Link href="/sources" className="btn btn-text">
              Backup settings
            </Link>
          </div>
        </div>
      )}

      {!state.trial.onboardingDismissed && (
        <section
          className="panel panel-pad"
          style={{ marginBottom: 20 }}
          aria-labelledby="onboarding-heading"
        >
          <div className="req-head">
            <div>
              <h2 id="onboarding-heading">
                Personal pilot checklist ({completedOnboarding}/{onboardingSteps.length} completed)
              </h2>
              <p className="small muted">
                Progress updates automatically from your real workspace actions. Dismiss anytime.
              </p>
            </div>
            <button type="button" className="btn btn-text" onClick={dismissOnboarding}>
              Dismiss checklist
            </button>
          </div>
          <ol className="onboarding-grid">
            {onboardingSteps.map((step, idx) => (
              <li
                key={step.id}
                className={`onboarding-step ${step.done ? "onboarding-step-done" : ""}`}
              >
                <div>
                  <span className={`status-badge ${step.done ? "badge-strong" : ""}`}>
                    {step.done ? "Done" : `Step ${idx + 1}`}
                  </span>
                  <p className="small" style={{ marginTop: 6, fontWeight: 600 }}>
                    {step.label}
                  </p>
                </div>
                {!step.done && (
                  <Link href={step.href} className="btn btn-text" style={{ paddingLeft: 0 }}>
                    {step.cta}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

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
        </div>
      </div>

      <section
        className="panel panel-pad"
        style={{ marginTop: 22 }}
        aria-labelledby="pilot-dashboard-heading"
      >
        <div className="req-head">
          <div>
            <h2 id="pilot-dashboard-heading">Personal pilot dashboard</h2>
            <p className="small muted">
              Real records only (sample fixtures excluded).{" "}
              {trialSummary.pilotStartDate
                ? `Started ${trialSummary.pilotStartDate} (Day ${trialSummary.pilotDurationDays}).`
                : "Pilot not started yet."}
            </p>
          </div>
          <Link href="/sources" className="btn btn-secondary">
            Log sessions &amp; batches
          </Link>
        </div>

        <div className="pilot-metrics-grid">
          <div className="pilot-metric-card">
            <div className="req-head">
              <strong>Authorized alert emails</strong>
              <span className={`status-badge ${statusBadgeClass(trialSummary.emailProgressLabel)}`}>
                {trialSummary.emailProgressLabel}
              </span>
            </div>
            <p className="pilot-metric-value">
              {trialSummary.totalAlertEmails > 0
                ? `${trialSummary.totalAlertEmails} / 20–50 emails`
                : "Awaiting data"}
            </p>
            <p className="small muted">
              Target: 20 to 50 real alert emails over 2 to 4 weeks. Public discovery batches (
              {trialSummary.publicDiscoveryBatches}) are tracked separately.
            </p>
          </div>

          <div className="pilot-metric-card">
            <div className="req-head">
              <strong>Recommendation relevance</strong>
              <span className={`status-badge ${statusBadgeClass(trialSummary.relevanceLabel)}`}>
                {trialSummary.relevanceLabel}
              </span>
            </div>
            <p className="pilot-metric-value">{trialSummary.relevanceDisplay}</p>
            <p className="small muted">
              Target: at least 8/10 relevant after all 10 frozen recommendations are rated.
            </p>
          </div>

          <div className="pilot-metric-card">
            <div className="req-head">
              <strong>Time saved</strong>
              <span className={`status-badge ${statusBadgeClass(trialSummary.timeSavedLabel)}`}>
                {trialSummary.timeSavedLabel}
              </span>
            </div>
            <p className="pilot-metric-value">{trialSummary.timeSavedDisplay}</p>
            <p className="small muted">
              Target: at least 50% faster per reviewed job (including Heca prep and imports) vs manual baseline.
            </p>
          </div>

          <div className="pilot-metric-card">
            <div className="req-head">
              <strong>Extraction precision</strong>
              <span className={`status-badge ${statusBadgeClass(trialSummary.extractionLabel)}`}>
                {trialSummary.extractionLabel}
              </span>
            </div>
            <p className="pilot-metric-value">{trialSummary.extractionDisplay}</p>
            <p className="small muted">
              Confirmed valid vacancy links divided by extracted links. Duplicates logged:{" "}
              {trialSummary.totalDuplicates}.
            </p>
          </div>
        </div>

        <dl className="pilot-outcomes-strip">
          <div>
            <dt>Manual applications (real)</dt>
            <dd>{trialSummary.applicationsSubmitted}</dd>
          </div>
          <div>
            <dt>Interviews received (real)</dt>
            <dd>{trialSummary.interviewsReceived}</dd>
          </div>
          <div>
            <dt>Offers received (real)</dt>
            <dd>{trialSummary.offersReceived}</dd>
          </div>
          <div>
            <dt>Outstanding follow-ups (real)</dt>
            <dd>
              {trialSummary.outstandingFollowUps}
              {trialSummary.overdueFollowUps > 0
                ? ` (${trialSummary.overdueFollowUps} overdue)`
                : ""}
            </dd>
          </div>
        </dl>

        {trialSummary.frozenUnratedCount > 0 && (
          <div style={{ marginTop: 14 }}>
            <Link href="/opportunities?cohort=unrated" className="btn btn-secondary">
              Rate {trialSummary.frozenUnratedCount} unrated frozen{" "}
              {trialSummary.frozenUnratedCount === 1 ? "role" : "roles"}
            </Link>
          </div>
        )}
      </section>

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
