"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  ALL_STAGES,
  compareJobsByRank,
  decisionBandLabel,
  eligibilityLabel,
  formatScoreMeta,
  getDecisionBand,
  qualityLabel,
  stageLabel,
} from "@/lib/jobService";
import { computeTrialMetrics } from "@/lib/trialMetrics";
import type { DecisionBand } from "@/types/career";

export default function OpportunitiesPage() {
  const { state, openJobDetail, toggleShortlist, openAddModal, freezeTopTenCohort } =
    useWorkspace();
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [qualityFilter, setQualityFilter] = useState("all");
  const [bandFilter, setBandFilter] = useState<"all" | DecisionBand>("all");
  const [cohortFilter, setCohortFilter] = useState<"all" | "frozen" | "unrated">("all");
  const [sortBy, setSortBy] = useState<"rank" | "date">("rank");

  const frozenIds = useMemo(
    () => new Set(state.trial.frozenTopTen.map((item) => item.jobId)),
    [state.trial.frozenTopTen]
  );

  const trialSummary = useMemo(
    () => computeTrialMetrics(state.jobs, state.trial),
    [state.jobs, state.trial]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = state.jobs.filter((job) => {
      if (stageFilter !== "all" && job.stage !== stageFilter) return false;
      if (qualityFilter !== "all" && job.quality !== qualityFilter) return false;
      if (bandFilter !== "all" && getDecisionBand(job) !== bandFilter) return false;
      if (cohortFilter === "frozen" && !frozenIds.has(job.id)) return false;
      if (cohortFilter === "unrated" && (!frozenIds.has(job.id) || job.feedback !== "")) {
        return false;
      }
      if (q) {
        const haystack = [job.title, job.company, job.location, job.source, job.workMode]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) =>
      sortBy === "date"
        ? String(b.postedAt || "").localeCompare(String(a.postedAt || ""))
        : compareJobsByRank(a, b)
    );
  }, [state.jobs, query, stageFilter, qualityFilter, bandFilter, cohortFilter, frozenIds, sortBy]);

  const hasActiveFilters =
    Boolean(query.trim()) ||
    stageFilter !== "all" ||
    qualityFilter !== "all" ||
    bandFilter !== "all" ||
    cohortFilter !== "all";

  const clearFilters = () => {
    setQuery("");
    setStageFilter("all");
    setQualityFilter("all");
    setBandFilter("all");
    setCohortFilter("all");
  };

  // Visual hierarchy variation (R-14): ready-to-act Strong Fit roles get a prominent full-width band
  const strongFits = filtered.filter(
    (j) =>
      getDecisionBand(j) === "strong" &&
      !["dismissed", "rejected", "withdrawn"].includes(j.stage)
  );
  const strongIds = new Set(strongFits.map((j) => j.id));
  const otherJobs = filtered.filter((j) => !strongIds.has(j.id));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Opportunity Radar</h1>
          <p className="page-head-sub">
            Compare imported listings by confirmed eligibility, description completeness, and requirement evidence.
          </p>
        </div>
        <Link href="/sources" className="btn btn-primary">
          Import batch
        </Link>
      </div>

      <section className="panel panel-pad" style={{ marginBottom: 18 }} aria-labelledby="cohort-heading">
        <div className="req-head">
          <div>
            <h2 id="cohort-heading">
              Trial top-10 cohort ({trialSummary.frozenCount}/10 frozen)
            </h2>
            <p className="small muted">
              Relevance: {trialSummary.relevanceDisplay}. Excludes samples, duplicates, previously
              rated roles, and ineligible roles. Frozen entries are never silently replaced.
            </p>
          </div>
          <div className="badge-row">
            {trialSummary.frozenCount < 10 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={freezeTopTenCohort}
              >
                Freeze eligible top roles
              </button>
            )}
            {trialSummary.frozenCount > 0 && (
              <button
                type="button"
                className="btn btn-text"
                onClick={() =>
                  setCohortFilter((prev) => (prev === "unrated" ? "all" : "unrated"))
                }
              >
                {cohortFilter === "unrated"
                  ? "Show all roles"
                  : `Show unrated frozen (${trialSummary.frozenUnratedCount})`}
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="toolbar" role="search" aria-label="Filter opportunities">
        <label htmlFor="radar-search" className="skip-link">
          Search role, company, or location
        </label>
        <input
          id="radar-search"
          type="search"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          placeholder="Search title, company, location, or source"
        />

        <select
          aria-label="Filter by decision band"
          value={bandFilter}
          onChange={(ev) => setBandFilter(ev.target.value as "all" | DecisionBand)}
        >
          <option value="all">All fit bands</option>
          <option value="strong">Strong fit</option>
          <option value="review">Needs review</option>
          <option value="unassessed">Not assessed / stale</option>
          <option value="low">Low priority</option>
          <option value="ineligible">Ineligible</option>
        </select>

        <select
          aria-label="Filter by application stage"
          value={stageFilter}
          onChange={(ev) => setStageFilter(ev.target.value)}
        >
          <option value="all">All stages</option>
          {ALL_STAGES.map((st) => (
            <option key={st} value={st}>
              {stageLabel(st)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by description quality"
          value={qualityFilter}
          onChange={(ev) => setQualityFilter(ev.target.value)}
        >
          <option value="all">All detail levels</option>
          <option value="full">Full description</option>
          <option value="partial">Partial summary</option>
          <option value="unavailable">Description unavailable</option>
        </select>

        <select
          aria-label="Sort opportunities"
          value={sortBy}
          onChange={(ev) => setSortBy(ev.target.value as "rank" | "date")}
        >
          <option value="rank">Best evidence and fit</option>
          <option value="date">Newest posted</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <strong>
            {hasActiveFilters
              ? "No opportunities match your current filters."
              : "Your opportunity radar is empty."}
          </strong>
          <p className="small muted">
            {hasActiveFilters
              ? "Clear one or more filters to view the rest of your saved records."
              : "Paste a Heca JSON batch, import a file, or add a listing manually to start tracking."}
          </p>
          <div className="badge-row">
            {hasActiveFilters ? (
              <button type="button" className="btn btn-primary" onClick={clearFilters}>
                Clear all filters
              </button>
            ) : (
              <>
                <Link href="/sources" className="btn btn-primary">
                  Go to Sources &amp; Import
                </Link>
                <button type="button" className="btn btn-secondary" onClick={openAddModal}>
                  Add manually
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {strongFits.length > 0 && (
            <section className="featured-band" aria-labelledby="strong-fits-heading">
              <h2 id="strong-fits-heading">Ready to prioritize ({strongFits.length})</h2>
              <p className="small muted">
                Eligible roles with full descriptions, current analysis, and verified technical evidence.
              </p>
              <div className="featured-list">
                {strongFits.map((job) => (
                  <article key={job.id} className="panel featured-card">
                    <div className="stack-md" style={{ gap: 8 }}>
                      <div className="badge-row">
                        <span className="status-badge badge-strong">Strong fit</span>
                        <span className="status-badge">{stageLabel(job.stage)}</span>
                        {frozenIds.has(job.id) && (
                          <span className="status-badge">Frozen top-10</span>
                        )}
                        <span className="small muted">{formatScoreMeta(job)}</span>
                        {job.mock && <span className="small muted">Sample record</span>}
                      </div>
                      <div>
                        <span className="job-title">{job.title}</span>
                        <p className="small muted">
                          {job.company} · {job.location}
                          {job.workMode ? ` · ${job.workMode}` : ""}
                          {job.salary ? ` · ${job.salary}` : ""}
                        </p>
                      </div>
                      <p className="body-copy small">{job.summary || "No summary imported."}</p>
                    </div>
                    <div className="triage-row-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => toggleShortlist(job.id)}
                      >
                        {job.stage === "shortlisted" ? "Remove shortlist" : "Shortlist"}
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
                ))}
              </div>
            </section>
          )}

          {otherJobs.length > 0 && (
            <section aria-labelledby="triage-grid-heading">
              <h2 id="triage-grid-heading">
                {strongFits.length > 0
                  ? `Needs review or unassessed (${otherJobs.length})`
                  : `All matching opportunities (${otherJobs.length})`}
              </h2>
              <p className="small muted">
                Listings with unconfirmed eligibility, partial details, stale scores, or closed stages.
              </p>
              <div className="radar-grid">
                {otherJobs.map((job) => {
                  const band = getDecisionBand(job);
                  return (
                    <article key={job.id} className="panel radar-card">
                      <div className="radar-card-head">
                        <div>
                          <span className="job-title">{job.title}</span>
                          <p className="small muted">
                            {job.company} · {job.location}
                            {job.workMode ? ` · ${job.workMode}` : ""}
                          </p>
                        </div>
                        <span className={`status-badge badge-${band}`}>
                          {decisionBandLabel(band, job.stale)}
                        </span>
                      </div>

                      <div className="badge-row">
                        <span
                          className={`status-badge ${
                            job.quality === "full" ? "badge-strong" : "badge-review"
                          }`}
                        >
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
                        {frozenIds.has(job.id) && (
                          <span className="status-badge">Frozen top-10</span>
                        )}
                        <span className="small muted">{formatScoreMeta(job)}</span>
                      </div>

                      <p className="small muted">
                        {job.summary || "No job description imported yet."}
                      </p>

                      <div className="small muted">
                        {job.source} · {job.postedAt || "Date unknown"}
                        {job.salary ? ` · ${job.salary}` : ""}
                        {job.mock ? " · Sample record" : ""}
                      </div>

                      <div className="radar-card-foot">
                        <span className="status-badge">{stageLabel(job.stage)}</span>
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
                            View analysis
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
