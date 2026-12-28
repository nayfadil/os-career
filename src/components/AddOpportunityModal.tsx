"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspace } from "@/context/WorkspaceContext";
import type { JobQuality } from "@/types/career";

const EMPTY_FORM = {
  title: "",
  company: "",
  location: "",
  source: "Manual",
  workMode: "",
  experienceLevel: "",
  salary: "",
  url: "",
  summary: "",
  quality: "partial" as JobQuality,
};

export function AddOpportunityModal() {
  const router = useRouter();
  const { isAddModalOpen, closeAddModal, addManualJob } = useWorkspace();
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isAddModalOpen) return;
    setForm(EMPTY_FORM);
    setError(null);
    setTouched({});
    triggerRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const firstInput = dialogRef.current?.querySelector<HTMLInputElement>("input[name='title']");
    firstInput?.focus();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeAddModal();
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
  }, [isAddModalOpen, closeAddModal]);

  if (!isAddModalOpen) return null;

  const titleInvalid = touched.title && !form.title.trim();
  const companyInvalid = touched.company && !form.company.trim();
  const sourceInvalid = touched.source && !form.source.trim();

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setTouched({ title: true, company: true, source: true });
    const res = addManualJob(form);
    if (!res.ok) {
      setError(res.error ?? "Please check the required fields.");
      return;
    }
    closeAddModal();
    router.push("/opportunities");
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) closeAddModal();
      }}
    >
      <div
        ref={dialogRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-job-title"
      >
        <div className="modal-header">
          <div>
            <h2 id="add-job-title">Add opportunity</h2>
            <p className="muted">
              Record a listing manually. New records stay unassessed until an external analysis is imported.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={closeAddModal}
            aria-label="Close add opportunity dialog"
          >
            Close
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="alert-banner alert-error" role="alert">
              <strong>Could not save:</strong> {error}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="form-grid">
            <div className="field-group">
              <label htmlFor="add-title">Job title (required)</label>
              <input
                id="add-title"
                name="title"
                required
                value={form.title}
                onChange={(ev) => setForm({ ...form, title: ev.target.value })}
                onBlur={() => setTouched((t) => ({ ...t, title: true }))}
                aria-invalid={titleInvalid ? "true" : "false"}
                aria-describedby={titleInvalid ? "add-title-err" : undefined}
                placeholder="Example: Lead Backend Engineer"
              />
              {titleInvalid && (
                <span id="add-title-err" className="field-error">
                  Enter a job title.
                </span>
              )}
            </div>

            <div className="field-group">
              <label htmlFor="add-company">Company (required)</label>
              <input
                id="add-company"
                name="company"
                required
                value={form.company}
                onChange={(ev) => setForm({ ...form, company: ev.target.value })}
                onBlur={() => setTouched((t) => ({ ...t, company: true }))}
                aria-invalid={companyInvalid ? "true" : "false"}
                aria-describedby={companyInvalid ? "add-company-err" : undefined}
                placeholder="Employer name"
              />
              {companyInvalid && (
                <span id="add-company-err" className="field-error">
                  Enter a company name.
                </span>
              )}
            </div>

            <div className="field-group">
              <label htmlFor="add-location">Location</label>
              <input
                id="add-location"
                name="location"
                value={form.location}
                onChange={(ev) => setForm({ ...form, location: ev.target.value })}
                placeholder="Unknown if not listed"
              />
            </div>

            <div className="field-group">
              <label htmlFor="add-source">Source (required)</label>
              <input
                id="add-source"
                name="source"
                required
                value={form.source}
                onChange={(ev) => setForm({ ...form, source: ev.target.value })}
                onBlur={() => setTouched((t) => ({ ...t, source: true }))}
                aria-invalid={sourceInvalid ? "true" : "false"}
                aria-describedby={sourceInvalid ? "add-source-err" : undefined}
              />
              {sourceInvalid && (
                <span id="add-source-err" className="field-error">
                  Enter where this listing came from.
                </span>
              )}
            </div>

            <div className="field-group">
              <label htmlFor="add-workmode">Work mode (optional)</label>
              <select
                id="add-workmode"
                name="workMode"
                value={form.workMode}
                onChange={(ev) => setForm({ ...form, workMode: ev.target.value })}
              >
                <option value="">Not provided</option>
                <option value="Onsite">Onsite</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Remote">Remote</option>
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="add-quality">Description completeness</label>
              <select
                id="add-quality"
                name="quality"
                value={form.quality}
                onChange={(ev) => setForm({ ...form, quality: ev.target.value as JobQuality })}
              >
                <option value="partial">Partial summary</option>
                <option value="full">Full description</option>
                <option value="unavailable">Description unavailable</option>
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="add-salary">Salary (optional)</label>
              <input
                id="add-salary"
                name="salary"
                value={form.salary}
                onChange={(ev) => setForm({ ...form, salary: ev.target.value })}
                placeholder="Include currency and period if listed"
              />
            </div>

            <div className="field-group">
              <label htmlFor="add-exp">Experience level (optional)</label>
              <input
                id="add-exp"
                name="experienceLevel"
                value={form.experienceLevel}
                onChange={(ev) => setForm({ ...form, experienceLevel: ev.target.value })}
                placeholder="As stated in listing"
              />
            </div>

            <div className="field-group field-full">
              <label htmlFor="add-url">Source URL (optional, HTTPS only)</label>
              <span id="add-url-hint" className="field-hint">
                Tracking query parameters are stripped automatically.
              </span>
              <input
                id="add-url"
                name="url"
                type="url"
                aria-describedby="add-url-hint"
                value={form.url}
                onChange={(ev) => setForm({ ...form, url: ev.target.value })}
                placeholder="https://company.example/careers/123"
              />
            </div>

            <div className="field-group field-full">
              <label htmlFor="add-summary">Job summary or pasted description</label>
              <textarea
                id="add-summary"
                name="summary"
                rows={4}
                value={form.summary}
                onChange={(ev) => setForm({ ...form, summary: ev.target.value })}
                placeholder="Paste key responsibilities and requirements"
              />
            </div>

            <div className="field-full modal-actions">
              <button type="button" className="btn btn-secondary" onClick={closeAddModal}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save opportunity
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
