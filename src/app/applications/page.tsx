"use client";

import React from "react";
import Link from "next/link";
import { ApplicationInboxPanel } from "@/components/ApplicationInboxPanel";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  ACTIVE_FUNNEL_STAGES,
  ALL_STAGES,
  isFollowUpDueToday,
  isFollowUpOverdue,
  stageLabel,
} from "@/lib/jobService";
import type { ApplicationStage } from "@/types/career";

const ACTIVE_COLUMNS: ApplicationStage[] = [
  "shortlisted",
  "applied",
  "screening",
  "interview",
  "offer",
];

const CLOSED_STAGES: ApplicationStage[] = [
  "accepted",
  "rejected",
  "withdrawn",
  "dismissed",
];

export default function ApplicationsPage() {
  const { state, localTodayIso, updateJobStage, updateJobFollowUp, openJobDetail } =
    useWorkspace();

  const overdueJobs = state.jobs.filter(
    (j) =>
      ACTIVE_FUNNEL_STAGES.includes(j.stage) &&
      isFollowUpOverdue(j.followUp, localTodayIso)
  );

  const closedJobs = state.jobs.filter((j) => CLOSED_STAGES.includes(j.stage));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Applications</h1>
          <p className="page-head-sub">
            Manage active stages, follow-up dates ({state.profile.timeZone}), Application Inbox
            reviews, and stage history. Submitting applications stays under your control on the
            employer site.
          </p>
        </div>
        <Link href="/opportunities" className="btn btn-secondary">
          Browse radar
        </Link>
      </div>

      {overdueJobs.length > 0 && (
        <div className="alert-banner alert-warn" role="status">
          <div>
            <strong>
              {overdueJobs.length}{" "}
              {overdueJobs.length === 1 ? "follow-up is overdue:" : "follow-ups are overdue:"}
            </strong>{" "}
            {overdueJobs.map((j) => `${j.title} at ${j.company} (${j.followUp})`).join("; ")}.
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => openJobDetail(overdueJobs[0].id)}
          >
            Open first overdue
          </button>
        </div>
      )}

      <ApplicationInboxPanel />

      <section aria-labelledby="active-pipeline-heading">
        <h2 id="active-pipeline-heading" style={{ marginBottom: 14 }}>
          Active pipeline
        </h2>
        <div className="stage-board">
          {ACTIVE_COLUMNS.map((stage) => {
            const jobsInStage = state.jobs.filter((j) => j.stage === stage);
            return (
              <section key={stage} className="stage-col" aria-label={`${stageLabel(stage)} stage`}>
                <div className="stage-col-head">
                  <h3>{stageLabel(stage)}</h3>
                  <span className="status-badge">{jobsInStage.length}</span>
                </div>

                {jobsInStage.length === 0 ? (
                  <p className="small muted" style={{ padding: "8px 4px" }}>
                    No roles in {stageLabel(stage).toLowerCase()} yet.
                  </p>
                ) : (
                  jobsInStage.map((job) => {
                    const overdue =
                      ACTIVE_FUNNEL_STAGES.includes(job.stage) &&
                      isFollowUpOverdue(job.followUp, localTodayIso);
                    const dueToday =
                      ACTIVE_FUNNEL_STAGES.includes(job.stage) &&
                      isFollowUpDueToday(job.followUp, localTodayIso);
                    const lastEvent = job.stageHistory[job.stageHistory.length - 1];

                    return (
                      <article
                        key={job.id}
                        className={`app-card ${overdue ? "app-card-overdue" : ""}`}
                      >
                        <div>
                          <div className="badge-row">
                            {overdue && (
                              <span className="status-badge badge-overdue">Overdue follow-up</span>
                            )}
                            {!overdue && dueToday && (
                              <span className="status-badge badge-review">Due today</span>
                            )}
                            {job.mock && <span className="small muted">Sample</span>}
                          </div>
                          <strong className="job-title" style={{ display: "block", marginTop: 2 }}>
                            {job.title}
                          </strong>
                          <span className="small muted">
                            {job.company} · {job.location}
                          </span>
                        </div>

                        <div className="field-group">
                          <label htmlFor={`stage-${job.id}`}>Stage</label>
                          <select
                            id={`stage-${job.id}`}
                            value={job.stage}
                            onChange={(ev) =>
                              updateJobStage(job.id, ev.target.value as ApplicationStage)
                            }
                          >
                            {ALL_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {stageLabel(st)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="field-group">
                          <label htmlFor={`follow-${job.id}`}>Follow-up date</label>
                          <input
                            id={`follow-${job.id}`}
                            type="date"
                            value={job.followUp}
                            onChange={(ev) => updateJobFollowUp(job.id, ev.target.value)}
                          />
                        </div>

                        {job.notes && (
                          <p className="small muted">
                            <strong>Note:</strong> {job.notes.slice(0, 120)}
                            {job.notes.length > 120 ? "..." : ""}
                          </p>
                        )}

                        {lastEvent && (
                          <span className="small muted">
                            Updated {lastEvent.at.slice(0, 10)} ({job.stageHistory.length}{" "}
                            {job.stageHistory.length === 1 ? "event" : "events"})
                          </span>
                        )}

                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => openJobDetail(job.id)}
                        >
                          Details and history
                        </button>
                      </article>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>
      </section>

      <section className="panel closed-section" aria-labelledby="closed-outcomes-heading">
        <div className="panel-header">
          <div>
            <h2 id="closed-outcomes-heading">Closed outcomes ({closedJobs.length})</h2>
            <p className="small muted">
              Accepted, rejected, withdrawn, and dismissed opportunities stay separate from your active funnel and overdue alerts.
            </p>
          </div>
        </div>

        {closedJobs.length === 0 ? (
          <div className="panel-pad">
            <p className="small muted">No closed outcomes recorded yet.</p>
          </div>
        ) : (
          <div className="closed-list">
            {closedJobs.map((job) => (
              <div key={job.id} className="closed-row">
                <div>
                  <strong>{job.title}</strong>
                  <span className="small muted" style={{ display: "block" }}>
                    {job.company} · {job.location}
                  </span>
                </div>
                <div className="badge-row">
                  <span className="status-badge">{stageLabel(job.stage)}</span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => openJobDetail(job.id)}
                  >
                    Inspect
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
