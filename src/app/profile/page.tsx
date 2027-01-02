"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useWorkspace } from "@/context/WorkspaceContext";
import {
  buildHecaPromptSnapshot,
  buildJobDiscoveryPrompt,
  getProfileCompleteness,
} from "@/lib/jobService";
import type { EvidenceItem } from "@/types/career";

const CATEGORIES: EvidenceItem["category"][] = [
  "Technical",
  "Leadership",
  "Domain",
  "Eligibility",
  "Other",
];

const TIME_ZONES = [
  "Asia/Kuala_Lumpur",
  "Asia/Jakarta",
  "Asia/Singapore",
  "Asia/Bangkok",
  "UTC",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
];

export default function ProfilePage() {
  const {
    state,
    saveProfile,
    addEvidenceItem,
    removeEvidenceItem,
    markHecaProfileCopied,
    markDiscoveryPromptCopied,
    notify,
  } = useWorkspace();
  const [form, setForm] = useState({
    name: state.profile.name,
    title: state.profile.title,
    roles: state.profile.roles,
    markets: state.profile.markets,
    skills: state.profile.skills,
    pay: state.profile.pay,
    notes: state.profile.notes,
    timeZone: state.profile.timeZone || "Asia/Kuala_Lumpur",
  });

  const [editing, setEditing] = useState(false);
  const [editBase, setEditBase] = useState(state.profile);
  const [evCategory, setEvCategory] = useState<EvidenceItem["category"]>("Technical");
  const [evTitle, setEvTitle] = useState("");
  const [evDetail, setEvDetail] = useState("");
  const [evSource, setEvSource] = useState("Confirmed candidate profile");
  const [evError, setEvError] = useState<string | null>(null);
  const [promptMode, setPromptMode] = useState<"none" | "profile" | "discovery">("none");
  const [includeCompensation, setIncludeCompensation] = useState(true);

  useEffect(() => {
    if (editing) return;
    setEditBase(state.profile);
    setForm({
      name: state.profile.name,
      title: state.profile.title,
      roles: state.profile.roles,
      markets: state.profile.markets,
      skills: state.profile.skills,
      pay: state.profile.pay,
      notes: state.profile.notes,
      timeZone: state.profile.timeZone || "Asia/Kuala_Lumpur",
    });
  }, [state.profile, editing]);

  const completeness = useMemo(() => getProfileCompleteness(state.profile), [state.profile]);

  const handleSaveProfile = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (editing && editBase !== state.profile) return;
    saveProfile(form);
    setEditing(false);
  };

  const handleAddEvidence = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!evTitle.trim() || !evDetail.trim()) {
      setEvError("Enter both an evidence title and concrete detail.");
      return;
    }
    setEvError(null);
    addEvidenceItem({
      category: evCategory,
      title: evTitle.trim(),
      detail: evDetail.trim(),
      source: evSource.trim() || "Confirmed candidate profile",
    });
    setEvTitle("");
    setEvDetail("");
  };

  const promptText =
    promptMode === "profile"
      ? buildHecaPromptSnapshot(state.profile, null, { includeCompensation })
      : promptMode === "discovery"
      ? buildJobDiscoveryPrompt(state.profile, { includeCompensation, days: 7 })
      : "";

  const handleCopyPrompt = async () => {
    if (promptMode === "profile") {
      markHecaProfileCopied();
    } else if (promptMode === "discovery") {
      markDiscoveryPromptCopied();
    }
    try {
      await navigator.clipboard.writeText(promptText);
      notify(
        promptMode === "discovery"
          ? "Job Discovery Prompt copied for Heca."
          : "Redacted profile snapshot copied for Heca."
      );
    } catch {
      notify("Select and copy the text in the preview box.");
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Career Profile</h1>
          <p className="page-head-sub">
            Profile revision {state.profile.revision}. Meaningful changes increment the revision and mark existing scored opportunities stale so you never rely on outdated math.
          </p>
        </div>
        <div className="badge-row">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setPromptMode((m) => (m === "profile" ? "none" : "profile"))}
          >
            {promptMode === "profile" ? "Hide Heca brief" : "Copy for Heca"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setPromptMode((m) => (m === "discovery" ? "none" : "discovery"))}
          >
            {promptMode === "discovery" ? "Hide discovery prompt" : "Copy Job Discovery Prompt"}
          </button>
        </div>
      </div>

      {!completeness.isComplete && (
        <div className="alert-banner alert-warn" role="status">
          <div>
            <strong>Profile incomplete for real job analysis:</strong> Missing{" "}
            {completeness.missingFields.join(", ")}.
            {completeness.unconfirmedSampleCount > 0
              ? ` (${completeness.unconfirmedSampleCount} unconfirmed sample evidence item(s) are excluded from Heca exports by default.)`
              : ""}
          </div>
        </div>
      )}

      {promptMode !== "none" && (
        <section className="panel panel-pad" style={{ marginBottom: 20 }}>
          <h2>
            {promptMode === "discovery"
              ? `Job Discovery Prompt preview (Last 7 days · Rev ${state.profile.revision})`
              : `Candidate-approved Heca snapshot (Rev ${state.profile.revision})`}
          </h2>
          <p className="small muted" style={{ marginTop: 4, marginBottom: 10 }}>
            Includes only approved profile facts and confirmed evidence. Private notes, credentials, contact details, and unconfirmed sample items are excluded by default.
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
            aria-label={
              promptMode === "discovery"
                ? "Job discovery prompt preview"
                : "Profile Heca brief preview"
            }
            value={promptText}
          />
          <div className="badge-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" onClick={handleCopyPrompt}>
              Copy to clipboard
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setPromptMode("none")}>
              Close preview
            </button>
          </div>
        </section>
      )}

      <div className="profile-layout">
        <section className="panel panel-pad" aria-labelledby="profile-facts-heading">
          <div className="req-head">
            <h2 id="profile-facts-heading">Confirmed facts and preferences</h2>
            <span className="status-badge">Revision {state.profile.revision}</span>
          </div>
          <p className="small muted" style={{ marginTop: 4, marginBottom: 18 }}>
            Check the workspace sync status before leaving. Do not paste private resumes, government IDs, or credentials here.
          </p>

          {editing && editBase !== state.profile && (
            <div role="alert">
              Profile changed during editing. Copy your edits before loading the latest fields.
              <button type="button" onClick={() => setEditing(false)}>Load latest fields</button>
            </div>
          )}
          <form onChange={() => setEditing(true)} onSubmit={handleSaveProfile} className="form-grid">
            <div className="field-group">
              <label htmlFor="prof-name">Name</label>
              <input
                id="prof-name"
                required
                value={form.name}
                onChange={(ev) => setForm({ ...form, name: ev.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="prof-title">Current role</label>
              <input
                id="prof-title"
                required
                value={form.title}
                onChange={(ev) => setForm({ ...form, title: ev.target.value })}
              />
            </div>

            <div className="field-group field-full">
              <label htmlFor="prof-roles">Target roles</label>
              <input
                id="prof-roles"
                required
                value={form.roles}
                onChange={(ev) => setForm({ ...form, roles: ev.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="prof-markets">Target locations and work mode</label>
              <input
                id="prof-markets"
                required
                value={form.markets}
                onChange={(ev) => setForm({ ...form, markets: ev.target.value })}
              />
            </div>

            <div className="field-group">
              <label htmlFor="prof-tz">Local time zone (follow-ups)</label>
              <select
                id="prof-tz"
                value={form.timeZone}
                onChange={(ev) => setForm({ ...form, timeZone: ev.target.value })}
              >
                {TIME_ZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group field-full">
              <label htmlFor="prof-pay">Compensation preference</label>
              <input
                id="prof-pay"
                value={form.pay}
                onChange={(ev) => setForm({ ...form, pay: ev.target.value })}
              />
            </div>

            <div className="field-group field-full">
              <label htmlFor="prof-skills">Verified skills</label>
              <textarea
                id="prof-skills"
                rows={3}
                value={form.skills}
                onChange={(ev) => setForm({ ...form, skills: ev.target.value })}
              />
            </div>

            <div className="field-group field-full">
              <label htmlFor="prof-notes">Private eligibility and search notes (excluded from Heca copy)</label>
              <textarea
                id="prof-notes"
                rows={3}
                value={form.notes}
                onChange={(ev) => setForm({ ...form, notes: ev.target.value })}
              />
            </div>

            <div className="field-full">
              <button type="submit" className="btn btn-primary">
                Save profile
              </button>
            </div>
          </form>
        </section>

        <section className="panel panel-pad" aria-labelledby="evidence-heading">
          <h2 id="evidence-heading">
            Verified evidence ({state.profile.evidenceItems.length})
          </h2>
          <p className="small muted" style={{ marginTop: 4, marginBottom: 16 }}>
            Record specific proof points (architecture ownership, team size, regulated domain delivery, work authorization) to back up job match criteria.
          </p>

          {evError && (
            <div className="alert-banner alert-error" role="alert">
              {evError}
            </div>
          )}

          <form onSubmit={handleAddEvidence} noValidate className="form-grid">
            <div className="field-group">
              <label htmlFor="ev-category">Category</label>
              <select
                id="ev-category"
                value={evCategory}
                onChange={(ev) => setEvCategory(ev.target.value as EvidenceItem["category"])}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="ev-source">Source</label>
              <input
                id="ev-source"
                value={evSource}
                onChange={(ev) => setEvSource(ev.target.value)}
                placeholder="Confirmed candidate profile"
              />
            </div>

            <div className="field-group field-full">
              <label htmlFor="ev-title">Evidence title (required)</label>
              <input
                id="ev-title"
                required
                value={evTitle}
                onChange={(ev) => setEvTitle(ev.target.value)}
                placeholder="Example: Led 6-engineer payment settlement migration"
              />
            </div>

            <div className="field-group field-full">
              <label htmlFor="ev-detail">Concrete detail (required)</label>
              <textarea
                id="ev-detail"
                rows={2}
                required
                value={evDetail}
                onChange={(ev) => setEvDetail(ev.target.value)}
                placeholder="State measurable scope, systems, or authorization status"
              />
            </div>

            <div className="field-full">
              <button type="submit" className="btn btn-secondary">
                Add verified evidence
              </button>
            </div>
          </form>

          {state.profile.evidenceItems.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 18 }}>
              <strong>No verified evidence items yet.</strong>
              <p className="small muted">
                Add at least one proof point above so match analyses can reference confirmed facts.
              </p>
            </div>
          ) : (
            <ul className="evidence-list">
              {state.profile.evidenceItems.map((item) => (
                <li key={item.id} className="evidence-item">
                  <div className="evidence-item-head">
                    <div className="badge-row">
                      <span className="status-badge badge-strong">{item.category}</span>
                      {item.mock && (
                        <span className="status-badge badge-review">Sample starter item</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-text"
                      onClick={() => removeEvidenceItem(item.id)}
                      aria-label={`Remove evidence: ${item.title}`}
                    >
                      Remove
                    </button>
                  </div>
                  <strong>{item.title}</strong>
                  <p className="small muted">{item.detail}</p>
                  <span className="small muted">
                    {item.source} · Verified {item.verifiedAt}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
