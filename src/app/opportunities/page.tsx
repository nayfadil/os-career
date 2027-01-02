"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FitPanel } from "@/components/FitPanel";
import Link from "next/link";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  ALL_STAGES,
  decisionBandLabel,
  eligibilityLabel,
  formatScoreMeta,
  qualityLabel,
  stageLabel,
} from "@/lib/jobService";
import {
  exclusionReasonLabel,
  roleAlignmentLabel,
  selectRecommendations,
} from "@/lib/roleClassifier";
import type { ExclusionReasonKey, RoleAlignment } from "@/lib/roleClassifier";
import { computeTrialMetrics } from "@/lib/trialMetrics";
import type { DecisionBand } from "@/types/career";

type RadarView = "recommended" | "all";

const ROLE_BADGE_CLASS: Record<RoleAlignment, string> = {
  target: "badge-strong",
  adjacent: "badge-strong",
  uncertain: "badge-review",
  outside: "badge-ineligible",
};

export default function OpportunitiesPage() {
  const { state, openJobDetail, toggleShortlist, openAddModal, freezeTopTenCohort } =
    useWorkspace();
  const [view, setView] = useState<RadarView>("recommended");
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [qualityFilter, setQualityFilter] = useState("all");
  const [bandFilter, setBandFilter] = useState<"all" | DecisionBand>("all");
  const [cohortFilter, setCohortFilter] = useState<"all" | "frozen" | "unrated">("all");
  const [sortBy, setSortBy] = useState<"rank" | "date">("rank");

  const [userPickedView, setUserPickedView] = useState(false);

  // Support deep link from Overview ("/opportunities?cohort=unrated") or Sources ("/opportunities?view=all")
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("cohort") === "unrated") {
      setView("all");
      setUserPickedView(true);
      setCohortFilter("unrated");
    } else if (params.get("view") === "all") {
      setView("all");
      setUserPickedView(true);
    }
  }, []);

  const selection = useMemo(
    () => selectRecommendations(state.jobs, state.profile),
    [state.jobs, state.profile]
  );

  // If no jobs qualify for Recommended yet (e.g. newly scanned unassessed Gmail jobs),
  // show All jobs automatically until the user explicitly switches tabs.
  useEffect(() => {
    if (!userPickedView && view === "recommended" && selection.recommended.length === 0 && selection.allEvaluated.length > 0) {
      setView("all");
    }
  }, [userPickedView, view, selection.recommended.length, selection.allEvaluated.length]);

  const frozenIds = useMemo(
    () => new Set(state.trial.frozenTopTen.map((item) => item.jobId)),
    [state.trial.frozenTopTen]
  );

  const trialSummary = useMemo(
    () => computeTrialMetrics(state.jobs, state.trial),
    [state.jobs, state.trial]
  );

  const sourceList = view === "recommended" ? selection.recommended : selection.allEvaluated;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = sourceList.filter(({ job, decisionBand }) => {
      if (stageFilter !== "all" && job.stage !== stageFilter) return false;
      if (qualityFilter !== "all" && job.quality !== qualityFilter) return false;
      if (bandFilter !== "all" && decisionBand !== bandFilter) return false;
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

    if (sortBy === "date") {
      return [...list].sort(
        (a, b) =>
          String(b.job.postedAt || "").localeCompare(String(a.job.postedAt || "")) ||
          a.job.id.localeCompare(b.job.id)
      );
    }
    return list;
  }, [sourceList, query, stageFilter, qualityFilter, bandFilter, cohortFilter, frozenIds, sortBy]);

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

  const nonZeroExclusions = (Object.entries(selection.excludedCounts) as [
    ExclusionReasonKey,
    number
  ][]).filter(([, count]) => count > 0);

  // Visual hierarchy variation (R-14): ready-to-act Strong Fit roles get a prominent full-width band
  const strongFits = filtered.filter(
    ({ job, decisionBand }) =>
      decisionBand === "strong" &&
      !["dismissed", "rejected", "withdrawn"].includes(job.stage)
  );
  const strongIds = new Set(strongFits.map((item) => item.job.id));
  const otherJobs = filtered.filter((item) => !strongIds.has(item.job.id));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Opportunity Radar</h1>
          <p className="page-head-sub">
            Compare imported listings by target occupation fit, confirmed eligibility, description completeness, and requirement evidence.
          </p>
        </div>
        <Link href="/sources" className="btn btn-primary">
          Import batch
        </Link>
      </div>

      <FitPanel />
      {!selection.profileConfigured && (
        <div className="alert-banner alert-warn" role="status">
          <div>
            <strong>Target roles not configured:</strong> Legacy ranking is active. Set your target
            roles in Career Profile to enable occupation-aware filtering.
          </div>
          <Link href="/profile" className="btn btn-secondary">
            Configure target roles
          </Link>
        </div>
      )}

      <section className="panel panel-pad" style={{ marginBottom: 18 }} aria-labelledby="cohort-heading">
        <div className="req-head">
          <div>
            <h2 id="cohort-heading">
              Trial top-10 cohort ({trialSummary.frozenCount}/10 collected)
            </h2>
            <p className="small muted">
              Collected: {trialSummary.frozenCount}/10 · Rated: {trialSummary.frozenRatedCount} ·
              Relevant: {trialSummary.frozenRelevantCount} · Status: {trialSummary.relevanceDisplay}.
              Frozen entries are never silently replaced.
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
                onClick={() => {
                  if (cohortFilter === "unrated") {
                    setCohortFilter("all");
                  } else {
                    setView("all");
                    setCohortFilter("unrated");
                  }
                }}
              >
                {cohortFilter === "unrated"
                  ? "Show all roles"
                  : `Show unrated frozen (${trialSummary.frozenUnratedCount})`}
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="radar-view-bar">
        <div className="view-tabs" role="tablist" aria-label="Opportunity views">
          <button
            type="button"
            role="tab"
            id="tab-recommended"
            aria-selected={view === "recommended"}
            className={`view-tab ${view === "recommended" ? "view-tab-active" : ""}`}
            onClick={() => {
              setUserPickedView(true);
              setView("recommended");
              if (cohortFilter !== "all") setCohortFilter("all");
            }}
          >
            Recommended ({selection.recommended.length})
          </button>
          <button
            type="button"
            role="tab"
            id="tab-all-jobs"
            aria-selected={view === "all"}
            className={`view-tab ${view === "all" ? "view-tab-active" : ""}`}
            onClick={() => {
              setUserPickedView(true);
              setView("all");
            }}
          >
            All jobs ({selection.allEvaluated.length})
          </button>
        </div>

        {nonZeroExclusions.length > 0 && (
          <div className="excluded-summary small muted" aria-label="Excluded counts by reason">
            <span>
              Excluded from Recommended:{" "}
              {nonZeroExclusions
                .map(([key, count]) => `${exclusionReasonLabel(key)} (${count})`)
                .join(", ")}
            </span>
            {view === "recommended" && (
              <button
                type="button"
                className="btn btn-text"
                onClick={() => setView("all")}
              >
                Inspect in All jobs
              </button>
            )}
          </div>
        )}
      </div>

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
              : view === "recommended" && selection.allEvaluated.length > 0
              ? "No jobs currently qualify for Recommended."
              : "Your opportunity radar is empty."}
          </strong>
          <p className="small muted">
            {hasActiveFilters
              ? "Clear one or more filters to view the rest of your saved records."
              : view === "recommended" && selection.allEvaluated.length > 0
              ? `All ${selection.allEvaluated.length} saved record(s) are visible in All jobs with their exclusion reasons (samples, outside-target roles, uncertain roles, low priority, or already rated items stay out of Recommended).`
              : "Paste a Heca JSON batch, import a file, or add a listing manually to start tracking."}
          </p>
          <div className="badge-row">
            {hasActiveFilters ? (
              <button type="button" className="btn btn-primary" onClick={clearFilters}>
                Clear all filters
              </button>
            ) : view === "recommended" && selection.allEvaluated.length > 0 ? (
              <>
                <button type="button" className="btn btn-primary" onClick={() => setView("all")}>
                  Open All jobs ({selection.allEvaluated.length})
                </button>
                <Link href="/sources" className="btn btn-secondary">
                  Import real jobs
                </Link>
              </>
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
                {strongFits.map(({ job, role, isProvisional, explanation }) => (
                  <article key={job.id} className="panel featured-card">
                    <div className="stack-md" style={{ gap: 8 }}>
                      <div className="badge-row">
                        <span className="status-badge badge-strong">Strong fit</span>
                        {role.profileConfigured && (
                          <span className={`status-badge ${ROLE_BADGE_CLASS[role.alignment]}`}>
                            {roleAlignmentLabel(role.alignment)}
                          </span>
                        )}
                        <span className="status-badge">{stageLabel(job.stage)}</span>
                        {isProvisional && (
                          <span className="status-badge badge-review">Provisional score</span>
                        )}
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
                      <p className="small muted">{explanation}</p>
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
                  : view === "recommended"
                  ? `Recommended roles (${otherJobs.length})`
                  : `All matching opportunities (${otherJobs.length})`}
              </h2>
              <p className="small muted">
                {view === "recommended"
                  ? "Target and adjacent roles in Strong or Review bands ordered by occupation fit, evidence tier, and score."
                  : "All saved listings including uncertain, outside-target, low-priority, stale, unassessed, and sample records."}
              </p>
              <div className="radar-grid">
                {otherJobs.map(({ job, decisionBand, role, isProvisional, explanation }) => (
                  <article key={job.id} className="panel radar-card">
                    <div className="radar-card-head">
                      <div>
                        <span className="job-title">{job.title}</span>
                        <p className="small muted">
                          {job.company} · {job.location}
                          {job.workMode ? ` · ${job.workMode}` : ""}
                        </p>
                      </div>
                      <span className={`status-badge badge-${decisionBand}`}>
                        {decisionBandLabel(decisionBand, job.stale)}
                      </span>
                    </div>

                    <div className="badge-row">
                      {role.profileConfigured && (
                        <span className={`status-badge ${ROLE_BADGE_CLASS[role.alignment]}`}>
                          {roleAlignmentLabel(role.alignment)}
                        </span>
                      )}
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
                      {isProvisional && (
                        <span className="status-badge badge-review">Provisional score</span>
                      )}
                      {frozenIds.has(job.id) && (
                        <span className="status-badge">Frozen top-10</span>
                      )}
                      <span className="small muted">{formatScoreMeta(job)}</span>
                    </div>

                    <p className="small" style={{ color: "var(--ink)" }}>
                      {explanation}
                    </p>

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
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
