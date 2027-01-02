"use client";

import React, { useMemo, useRef, useState } from "react";
import { useWorkspace } from "@/context/WorkspaceContext";
import { validateAiApplicationEventObject } from "@/lib/aiEventSchema";
import { sanitizeExcerptForAi } from "@/lib/aiSanitizer";
import { KNOWN_SUBMISSION_TEMPLATES } from "@/lib/applicationEvents";
import { ALL_STAGES, stageLabel } from "@/lib/jobService";
import { DEFAULT_APPLICATION_SETTINGS } from "@/lib/seedData";
import type { ApplicationEvent, ApplicationStage, JobOpportunity } from "@/types/career";

import { cleanRole } from "@/lib/applicationEvents";
import { isStageAtOrPastApplied } from "@/lib/applicationMatcher";

type InboxTab = "pending" | "applied" | "archive" | "settings";

function methodLabel(method: ApplicationEvent["method"]): string {
  if (method === "deepseek") return "DeepSeek";
  if (method === "manual") return "Manual";
  return "Rule";
}

function formatEventTime(iso: string): string {
  if (!iso) return "Unknown time";
  return iso.slice(0, 16).replace("T", " ") + " UTC";
}

export function ApplicationInboxPanel() {
  const {
    state,
    authSession,
    shared,
    syncStatus,
    fit,
    aiServerStatus,
    ephemeralExcerpts,
    sessionGeneration,
    confirmApplicationEvent,
    ignoreApplicationEvent,
    undoApplicationEvent,
    createMinimalJobFromEvent,
    updateApplicationSettings,
    applyAiSuggestionToEvent,
    openJobDetail,
    notify,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<InboxTab>("pending");
  const [jobSelectionByEvent, setJobSelectionByEvent] = useState<Record<string, string>>({});
  const [stageSelectionByEvent, setStageSelectionByEvent] = useState<Record<string, string>>({});
  const [createFormEventId, setCreateFormEventId] = useState<string | null>(null);
  const [createTitle, setCreateTitle] = useState("");
  const [createCompany, setCreateCompany] = useState("");
  const [createLocation, setCreateLocation] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  const [aiPreviewEventId, setAiPreviewEventId] = useState<string | null>(null);
  const [aiManualExcerpt, setAiManualExcerpt] = useState("");
  const [aiSubmitting, setAiSubmitting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const settings = state.applicationSettings ?? DEFAULT_APPLICATION_SETTINGS;
  const events = useMemo(() => state.applicationEvents ?? [], [state.applicationEvents]);

  const pendingEvents = useMemo(
    () => events.filter((e) => e.disposition === "pending" || e.disposition === "conflict"),
    [events]
  );
  const appliedEvents = useMemo(
    () => events.filter((e) => e.disposition === "confirmed" || e.disposition === "auto_applied"),
    [events]
  );
  const archiveEvents = useMemo(
    () => events.filter((e) => e.disposition === "ignored" || e.disposition === "undone"),
    [events]
  );

  const jobsById = useMemo(() => {
    const map = new Map<string, JobOpportunity>();
    for (const j of state.jobs) map.set(j.id, j);
    return map;
  }, [state.jobs]);

  const aiReason = !authSession.authenticated ? "Sign in with Google in Sources"
    : !aiServerStatus.aiEnabled || !aiServerStatus.emailAnalysisEnabled || !aiServerStatus.configured ? "Server unavailable"
    : !settings.aiPolicyReviewed || !settings.aiConsentGranted ? "Review permissions in Controls"
    : syncStatus !== "Synced" ? "Waiting for workspace sync" : "";

  const canUseAi = !aiReason;

  const getSelectedJobId = (ev: ApplicationEvent): string => {
    if (jobSelectionByEvent[ev.id] !== undefined) return jobSelectionByEvent[ev.id];
    if (ev.jobId) return ev.jobId;
    if (ev.candidateJobIds && ev.candidateJobIds.length === 1) return ev.candidateJobIds[0];
    return "";
  };

  const getSelectedStage = (ev: ApplicationEvent): string => {
    if (stageSelectionByEvent[ev.id] !== undefined) return stageSelectionByEvent[ev.id];
    if (ev.kind === "VIEWED" || ev.kind === "CV_DOWNLOADED") return "__activity__";
    return ev.proposedStage ?? "";
  };

  const openCreateMinimalForm = (ev: ApplicationEvent) => {
    setCreateFormEventId(ev.id);
    setCreateTitle(ev.roleLabel === "Unresolved role" ? "" : cleanRole(ev.roleLabel));
    setCreateCompany(ev.companyLabel === "Unresolved employer" ? "" : ev.companyLabel);
    setCreateLocation("");
    setCreateError(null);
  };

  const handleCreateMinimalSubmit = (eventId: string) => {
    const res = createMinimalJobFromEvent(eventId, {
      title: createTitle,
      company: createCompany,
      location: createLocation,
    });
    if (!res.ok || !res.jobId) {
      setCreateError(res.error || "Role title and company are required.");
      return;
    }
    setJobSelectionByEvent((prev) => ({ ...prev, [eventId]: res.jobId! }));
    setCreateFormEventId(null);
    setCreateError(null);
  };

  const openAiPreview = (ev: ApplicationEvent) => {
    setAiPreviewEventId(ev.id);
    setAiError(null);
    const ephemeral = ephemeralExcerpts[ev.id];
    setAiManualExcerpt(ephemeral?.rawText ?? "");
  };

  const handleSendToDeepSeek = async (ev: ApplicationEvent) => {
    if (!canUseAi) {
      setAiError("DeepSeek AI is disabled or consent has not been granted.");
      return;
    }
    const sanitized = sanitizeExcerptForAi(aiManualExcerpt);
    if (!sanitized.safeToSend) {
      setAiError(`Blocked before network: ${sanitized.blockedReasons.join(" ")}`);
      return;
    }

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const genAtStart = sessionGeneration;

    setAiSubmitting(true);
    setAiError(null);

    try {
      const response = await fetch("/api/ai/application-event", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-OS-Career-Request": "1",
        },
        signal: controller.signal,
        body: JSON.stringify({
          messageDigest: ev.messageDigest,
          language: ev.language ?? "unknown",
          excerpt: sanitized.excerpt,
          consentConfirmed: true,
        }),
      });

      if (genAtStart !== sessionGeneration) return;

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        suggestion?: unknown;
        message?: string;
      } | null;

      if (!response.ok || !payload?.ok) {
        setAiError(payload?.message || `AI analysis unavailable (HTTP ${response.status}). Choose a stage manually.`);
        return;
      }

      // Client revalidates the returned JSON object strictly before updating suggestion state
      const validated = validateAiApplicationEventObject(payload.suggestion);
      if (!validated.valid || !validated.data) {
        setAiError(validated.error || "AI response failed client schema validation. Use manual review.");
        return;
      }

      applyAiSuggestionToEvent(ev.id, validated.data);
      setAiPreviewEventId(null);
    } catch (err) {
      if (genAtStart === sessionGeneration) {
        setAiError(
          err instanceof Error && err.name === "AbortError"
            ? "AI request cancelled."
            : "Could not reach server AI endpoint. Manual review remains available."
        );
      }
    } finally {
      if (genAtStart === sessionGeneration) {
        setAiSubmitting(false);
      }
    }
  };

  const toggleAutoTemplate = (templateId: string) => {
    const current = new Set(settings.enabledAutoTemplates);
    if (current.has(templateId)) current.delete(templateId);
    else current.add(templateId);
    updateApplicationSettings({ enabledAutoTemplates: Array.from(current) });
  };

  const handleRollbackAutomation = () => {
    aiAbortRef.current?.abort();
    fit.change("off");
    setAiPreviewEventId(null);
    updateApplicationSettings({
      autoApplyVerifiedReceipts: false,
      enabledAutoTemplates: [],
      pollingEnabled: false,
      aiConsentGranted: false,
    });
    notify("Automation, polling, and AI consent disabled. All review history retained.");
  };

  const renderEventList = (items: ApplicationEvent[], emptyMessage: string) => {
    if (items.length === 0) {
      return (
        <div className="panel-pad">
          <p className="small muted">{emptyMessage}</p>
        </div>
      );
    }

    return (
      <div className="panel-pad" style={{ display: "grid", gap: 12 }}>
        {items.map((ev) => {
          const selectedJobId = getSelectedJobId(ev);
          const matchedJob = selectedJobId ? jobsById.get(selectedJobId) ?? null : null;
          const selectedStage = getSelectedStage(ev);
          const duplicateStage = matchedJob && ev.kind === "SUBMITTED" && selectedStage === "applied" && isStageAtOrPastApplied(matchedJob.stage);
          const role = (ev.jobId && jobsById.get(ev.jobId)?.title) || cleanRole(ev.roleLabel) || "Unresolved role";
          const similar = !ev.jobId && ev.companyLabel !== "Unresolved employer" && items.some(other =>
            other.id !== ev.id && !other.jobId && other.companyLabel === ev.companyLabel && other.kind === ev.kind &&
            cleanRole(other.roleLabel) === cleanRole(ev.roleLabel) &&
            Math.abs(Date.parse(other.sourceTimestamp) - Date.parse(ev.sourceTimestamp)) < 86400000);
          const isPending = ev.disposition === "pending" || ev.disposition === "conflict";
          const isApplied = ev.disposition === "confirmed" || ev.disposition === "auto_applied";
          const sanitizedPreview =
            aiPreviewEventId === ev.id ? sanitizeExcerptForAi(aiManualExcerpt) : null;

          return (
            <article
              key={ev.id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 10,
                padding: 14,
                background: "var(--surface)",
                display: "grid",
                gap: 10,
              }}
              aria-label={`Inbox event: ${role} at ${ev.companyLabel}`}
            >
              <div className="badge-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <div className="badge-row" style={{ flexWrap: "wrap" }}>
                  <span className="status-badge">{ev.kind}</span>
                  <span className="status-badge">{methodLabel(ev.method)}</span>
                  <span className="status-badge">{ev.source}</span>
                  <span
                    className={`status-badge ${
                      ev.senderAuthenticated ? "badge-strong" : "badge-review"
                    }`}
                  >
                    {ev.senderAuthenticated ? "Authenticated sender" : "Unverified sender"}
                  </span>
                  {ev.disposition === "conflict" && (
                    <span className="status-badge badge-overdue">History conflict</span>
                  )}
                  {ev.relativeDateAmbiguous && (
                    <span className="status-badge badge-review">Relative date flagged</span>
                  )}
                </div>
                <span className="small muted">Email: {formatEventTime(ev.sourceTimestamp)}</span>
              </div>

              <div>
                <strong>{role}</strong>{" "}
                <span className="muted">at {ev.companyLabel}</span>
                {similar && <p className="small">Possible duplicate within 24 hours. Compare the messages before linking.</p>}
                <p className="small muted" style={{ marginTop: 4 }}>
                  <strong>Current stage:</strong>{" "}
                  {matchedJob ? stageLabel(matchedJob.stage) : "Unmatched"} ·{" "}
                  <strong>Proposed action:</strong>{" "}
                  {duplicateStage ? "Already recorded. Keep current stage." : ev.kind === "VIEWED" || ev.kind === "CV_DOWNLOADED"
                    ? "Log activity only (no stage change)"
                    : ev.proposedStage
                    ? `Move to ${stageLabel(ev.proposedStage)}`
                    : "Manual stage selection"}
                </p>
                <p className="small" style={{ marginTop: 4 }}>
                  <strong>Reason:</strong> {ev.reasonDetail}
                </p>
              </div>

              {isPending && (
                <div
                  style={{
                    display: "grid",
                    gap: 10,
                    gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  }}
                >
                  <div className="field-group">
                    <label htmlFor={`inbox-job-${ev.id}`}>Choose job</label>
                    <select
                      id={`inbox-job-${ev.id}`}
                      value={selectedJobId}
                      onChange={(e) =>
                        setJobSelectionByEvent((prev) => ({ ...prev, [ev.id]: e.target.value }))
                      }
                    >
                      <option value="">Select a workspace job...</option>
                      {state.jobs.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.title} · {j.company} ({stageLabel(j.stage)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor={`inbox-stage-${ev.id}`}>Target stage</label>
                    <select
                      id={`inbox-stage-${ev.id}`}
                      value={selectedStage}
                      onChange={(e) =>
                        setStageSelectionByEvent((prev) => ({ ...prev, [ev.id]: e.target.value }))
                      }
                    >
                      <option value="__activity__">Activity only (no stage change)</option>
                      {ALL_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {stageLabel(st)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="badge-row" style={{ flexWrap: "wrap" }}>
                {isPending && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!selectedJobId || Boolean(duplicateStage)}
                      onClick={() => {
                        const targetStage =
                          selectedStage === "__activity__" || !selectedStage
                            ? null
                            : (selectedStage as ApplicationStage);
                        confirmApplicationEvent(ev.id, selectedJobId, targetStage);
                      }}
                    >
                      {duplicateStage ? "Already applied" : "Confirm"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => openCreateMinimalForm(ev)}
                    >
                      Create minimal job
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => ignoreApplicationEvent(ev.id)}
                    >
                      Ignore
                    </button>
                    {canUseAi ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() =>
                          aiPreviewEventId === ev.id ? setAiPreviewEventId(null) : openAiPreview(ev)
                        }
                      >
                        {aiPreviewEventId === ev.id
                          ? "Hide DeepSeek preview"
                          : "Analyze with DeepSeek"}
                      </button>
                    ) : (
                      <span className="small muted">
                        DeepSeek · {aiReason}
                      </span>
                    )}
                  </>
                )}

                {isApplied && (
                  <>
                    {ev.jobId && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => openJobDetail(ev.jobId!)}
                      >
                        Inspect job timeline
                      </button>
                    )}
                    {ev.priorStage && ev.stageEventId && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => undoApplicationEvent(ev.id)}
                      >
                        Undo
                      </button>
                    )}
                  </>
                )}
              </div>

              {createFormEventId === ev.id && (
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    padding: 12,
                    background: "var(--canvas)",
                    display: "grid",
                    gap: 10,
                  }}
                >
                  <strong>Create minimal job record (unassessed)</strong>
                  <p className="small muted">
                    Creates a local placeholder with no fabricated salary, URL, profile revision, or score.
                  </p>
                  <div
                    style={{
                      display: "grid",
                      gap: 8,
                      gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                    }}
                  >
                    <div className="field-group">
                      <label htmlFor={`min-title-${ev.id}`}>Role title</label>
                      <input
                        id={`min-title-${ev.id}`}
                        type="text"
                        value={createTitle}
                        onChange={(e) => setCreateTitle(e.target.value)}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`min-company-${ev.id}`}>Company</label>
                      <input
                        id={`min-company-${ev.id}`}
                        type="text"
                        value={createCompany}
                        onChange={(e) => setCreateCompany(e.target.value)}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`min-loc-${ev.id}`}>Location (optional)</label>
                      <input
                        id={`min-loc-${ev.id}`}
                        type="text"
                        value={createLocation}
                        onChange={(e) => setCreateLocation(e.target.value)}
                      />
                    </div>
                  </div>
                  {createError && <p className="small" role="alert">{createError}</p>}
                  <div className="badge-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleCreateMinimalSubmit(ev.id)}
                    >
                      Save minimal job
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setCreateFormEventId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {aiPreviewEventId === ev.id && sanitizedPreview && (
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    padding: 12,
                    background: "var(--canvas)",
                    display: "grid",
                    gap: 10,
                  }}
                >
                  <strong>Outbound Privacy Preview (DeepSeek)</strong>
                  <p className="small muted">
                    Only the redacted excerpt below and language ({ev.language ?? "unknown"}) leave
                    the browser. Signatures, links, emails, phones, and tokens are stripped. AI
                    never changes a stage automatically.
                  </p>
                  <div className="field-group">
                    <label htmlFor={`ai-input-${ev.id}`}>
                      Editable source snippet (kept in memory only)
                    </label>
                    <textarea
                      id={`ai-input-${ev.id}`}
                      rows={3}
                      value={aiManualExcerpt}
                      onChange={(e) => setAiManualExcerpt(e.target.value)}
                      placeholder="Paste or review the short email sentence to classify..."
                    />
                  </div>
                  <div className="field-group">
                    <label htmlFor={`ai-preview-${ev.id}`}>
                      Exact redacted payload that will be transmitted
                    </label>
                    <textarea
                      id={`ai-preview-${ev.id}`}
                      readOnly
                      rows={3}
                      className="code-textarea"
                      value={sanitizedPreview.excerpt}
                    />
                  </div>
                  {sanitizedPreview.removedPatterns.length > 0 && (
                    <p className="small muted">
                      Redacted automatically: {sanitizedPreview.removedPatterns.join(", ")}.
                    </p>
                  )}
                  {!sanitizedPreview.safeToSend && (
                    <p className="small" role="alert">
                      Blocked: {sanitizedPreview.blockedReasons.join(" ")}
                    </p>
                  )}
                  {aiError && (
                    <p className="small" role="alert">
                      {aiError}
                    </p>
                  )}
                  <div className="badge-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={aiSubmitting || !sanitizedPreview.safeToSend}
                      onClick={() => void handleSendToDeepSeek(ev)}
                    >
                      {aiSubmitting ? "Analyzing..." : "Send redacted excerpt to DeepSeek"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setAiPreviewEventId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    );
  };

  return (
    <section
      className="panel"
      style={{ marginBottom: 20 }}
      aria-labelledby="application-inbox-heading"
    >
      <div className="panel-header">
        <div>
          <h2 id="application-inbox-heading">Application Inbox</h2>
          <p className="small muted">
            Review read-only email status events before updating stages. Review-only mode is active
            by default; AI suggestions and automatic Applied transitions stay off unless explicitly
            enabled.
          </p>
        </div>
        <div className="badge-row" role="tablist" aria-label="Application Inbox views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "pending"}
            className={`btn ${activeTab === "pending" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("pending")}
          >
            Pending ({pendingEvents.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "applied"}
            className={`btn ${activeTab === "applied" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("applied")}
          >
            Applied ({appliedEvents.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "archive"}
            className={`btn ${activeTab === "archive" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("archive")}
          >
            Archive ({archiveEvents.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "settings"}
            className={`btn ${activeTab === "settings" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setActiveTab("settings")}
          >
            Controls
          </button>
        </div>
      </div>

      {activeTab === "pending" &&
        renderEventList(
          pendingEvents,
          "No pending application updates. Run Sync now in Sources -> Application updates to inspect recent correspondence."
        )}

      {activeTab === "applied" &&
        renderEventList(
          appliedEvents,
          "No confirmed or auto-applied inbox events recorded yet."
        )}

      {activeTab === "archive" &&
        renderEventList(archiveEvents, "No ignored or undone inbox events.")}

      {activeTab === "settings" && (
        <div className="panel-pad" style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "grid", gap: 6 }}>
            <strong>1. Verified Submission Auto-Apply (Off by default)</strong>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={settings.autoApplyVerifiedReceipts}
                onChange={(e) =>
                  updateApplicationSettings({ autoApplyVerifiedReceipts: e.target.checked })
                }
              />
              <span>
                Allow automatic move to Applied for future verified receipts matching an exact
                source job ID (no bulk historical changes).
              </span>
            </label>
            <div style={{ paddingLeft: 24, display: "grid", gap: 6 }}>
              {KNOWN_SUBMISSION_TEMPLATES.map((tpl) => (
                <label key={tpl.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="checkbox"
                    disabled={!settings.autoApplyVerifiedReceipts}
                    checked={settings.enabledAutoTemplates.includes(tpl.id)}
                    onChange={() => toggleAutoTemplate(tpl.id)}
                  />
                  <span className="small">{tpl.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: "grid", gap: 6 }}>
            <strong>2. Optional DeepSeek AI Suggestions (Off by default)</strong>
            <p>{shared ? "Shared Admin and Google owner workspace" : "Separate Admin and Google workspaces. Permissions may differ."}</p>
            <p>Workspace permission · {settings.aiConsentGranted ? "Enabled" : "Off"} · {syncStatus}</p>
            <p>Current session · {aiReason || "Ready for manual analysis"}</p>
            <p className="small muted">
              Server status:{" "}
              {aiServerStatus.aiEnabled && aiServerStatus.emailAnalysisEnabled && aiServerStatus.configured
                ? aiServerStatus.remainingToday === null ? "Configured · quota unavailable" : `Configured (${aiServerStatus.remainingToday}/${aiServerStatus.dailyRequestLimit} remaining today)`
                : "Disabled or unconfigured on server (manual review active)"}
            </p>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={settings.aiPolicyReviewed}
                onChange={(e) =>
                  updateApplicationSettings({
                    aiPolicyReviewed: e.target.checked,
                    ...(e.target.checked ? {} : { aiConsentGranted: false }),
                  })
                }
              />
              <span className="small">
                I have verified router/provider data retention, deletion, training, and Google
                Workspace policy terms for redacted Gmail excerpts.
              </span>
            </label>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="checkbox"
                disabled={!settings.aiPolicyReviewed}
                checked={settings.aiConsentGranted}
                onChange={(e) =>
                  updateApplicationSettings({ aiConsentGranted: e.target.checked })
                }
              />
              <span className="small">
                Enable manual &ldquo;Analyze with DeepSeek&rdquo; review button (always previews
                exact redacted text before sending).
              </span>
            </label>
          </div>

          <div className="badge-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleRollbackAutomation}
            >
              Rollback: disable polling, AI, and auto-apply
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
