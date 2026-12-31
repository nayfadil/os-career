import { normalizeWorkspaceState } from "../storage.ts";
import type { WorkspaceState } from "../../types/career.ts";

export const SUPABASE_WORKSPACES_TABLE = "os_career_workspaces";
export const SUPABASE_PROFILES_TABLE = "os_career_profiles";
export const SUPABASE_EVIDENCE_TABLE = "os_career_evidence_items";
export const SUPABASE_JOBS_TABLE = "os_career_jobs";
export const SUPABASE_APP_EVENTS_TABLE = "os_career_application_events";
export const SUPABASE_TIME_LOGS_TABLE = "os_career_review_time_logs";
export const SUPABASE_TRIAL_BATCHES_TABLE = "os_career_trial_batches";
export const SUPABASE_GUEST_OWNER_KEY = "guest";

export type SupabaseKeyKind = "secret" | "legacy_jwt" | "none";

export interface SupabaseServerConfig {
  url: string;
  secretKey: string;
  keyKind: SupabaseKeyKind;
  configured: boolean;
  configError: string | null;
}

/**
 * Reads server-only Supabase configuration following the Supabase API Keys spec:
 * - Primary: SUPABASE_SECRET_KEY (format: sb_secret_...)
 * - Legacy migration fallback: SUPABASE_SERVICE_ROLE_KEY (JWT)
 * Rejects publishable keys (sb_publishable_...) on the server.
 */
export function getSupabaseServerConfig(
  env: Record<string, string | undefined> = process.env
): SupabaseServerConfig {
  const url = (env.SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const primarySecret = (env.SUPABASE_SECRET_KEY ?? "").trim();
  const legacyServiceRole = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const rawKey = primarySecret || legacyServiceRole;

  const hasValidUrl = /^https:\/\/[^\s]+$/i.test(url) && !url.includes("your-project");

  if (rawKey.startsWith("sb_publishable_")) {
    return {
      url,
      secretKey: "",
      keyKind: "none",
      configured: false,
      configError:
        "A publishable key (sb_publishable_...) cannot be used as the server secret key. Set SUPABASE_SECRET_KEY to a secret key (sb_secret_...) from Supabase Settings -> API Keys.",
    };
  }

  const hasValidKey =
    Boolean(rawKey) &&
    !rawKey.startsWith("your-") &&
    !rawKey.startsWith("replace-") &&
    rawKey !== "sb_secret_...";

  const keyKind: SupabaseKeyKind = !hasValidKey
    ? "none"
    : rawKey.startsWith("sb_secret_")
    ? "secret"
    : "legacy_jwt";

  return {
    url,
    secretKey: hasValidKey ? rawKey : "",
    keyKind,
    configured: hasValidUrl && hasValidKey,
    configError: null,
  };
}

function normalizeOwnerKey(ownerKey: string | null | undefined): string {
  const trimmed = (ownerKey ?? "").trim();
  return trimmed || SUPABASE_GUEST_OWNER_KEY;
}

/**
 * Builds PostgREST headers per Supabase API Keys specification:
 * - Secret keys (sb_secret_...) are NOT JWTs and MUST be sent on the `apikey` header only
 *   (NOT on `Authorization: Bearer`).
 * - Legacy JWT service_role keys include both `apikey` and `Authorization: Bearer`.
 */
function buildHeaders(config: SupabaseServerConfig, extra: Record<string, string> = {}): HeadersInit {
  const headers: Record<string, string> = {
    apikey: config.secretKey,
    Accept: "application/json",
    ...extra,
  };
  if (config.keyKind === "legacy_jwt") {
    headers.Authorization = `Bearer ${config.secretKey}`;
  }
  return headers;
}

export interface SupabaseWorkspaceRecord {
  exists: boolean;
  ownerKey: string;
  state: WorkspaceState | null;
  updatedAt: string | null;
}

interface SupabaseWorkspaceRow {
  owner_key?: string;
  schema_version?: number;
  payload?: Partial<WorkspaceState>;
  updated_at?: string;
}

/**
 * Maps a normalized WorkspaceState into relational rows for all 6 normalized
 * Supabase tables (profiles, evidence, jobs, application events, time logs, trial batches).
 */
export function mapWorkspaceToNormalizedRows(
  ownerKey: string,
  state: WorkspaceState,
  nowIso: string
) {
  const profileRow = {
    owner_key: ownerKey,
    name: state.profile.name,
    title: state.profile.title,
    roles: state.profile.roles,
    markets: state.profile.markets,
    skills: state.profile.skills,
    pay: state.profile.pay,
    notes: state.profile.notes,
    revision: state.profile.revision,
    time_zone: state.profile.timeZone,
    sample_confirmed: Boolean(state.profile.sampleConfirmed),
    updated_at: nowIso,
  };

  const evidenceRows = state.profile.evidenceItems.map((ev) => ({
    owner_key: ownerKey,
    id: ev.id,
    category: ev.category,
    title: ev.title,
    detail: ev.detail,
    source: ev.source,
    verified_at: ev.verifiedAt,
    is_mock: Boolean(ev.mock),
    updated_at: nowIso,
  }));

  const jobRows = state.jobs.map((job) => ({
    owner_key: ownerKey,
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    source: job.source,
    url: job.url,
    work_mode: job.workMode,
    salary: job.salary,
    experience_level: job.experienceLevel,
    posted_at: job.postedAt,
    imported_at: job.importedAt ?? null,
    quality: job.quality,
    eligibility: job.eligibility,
    score: job.score,
    coverage: job.coverage,
    profile_revision: job.profileRevision ?? null,
    summary: job.summary,
    recommendation: job.recommendation,
    stage: job.stage,
    follow_up: job.followUp,
    notes: job.notes,
    feedback: job.feedback,
    feedback_reason: job.feedbackReason ?? "",
    stale: Boolean(job.stale),
    is_mock: Boolean(job.mock),
    requirements: job.requirements,
    stage_history: job.stageHistory,
    analysis_history: job.analysisHistory ?? [],
    updated_at: nowIso,
  }));

  const appEventRows = (state.applicationEvents ?? []).map((ev) => ({
    owner_key: ownerKey,
    id: ev.id,
    message_digest: ev.messageDigest,
    dedup_key: ev.dedupKey,
    kind: ev.kind,
    source: ev.source,
    source_timestamp: ev.sourceTimestamp,
    captured_at: ev.capturedAt,
    job_id: ev.jobId,
    primary_source_id: ev.primarySourceId ?? null,
    role_label: ev.roleLabel,
    company_label: ev.companyLabel,
    proposed_stage: ev.proposedStage,
    method: ev.method,
    reason_code: ev.reasonCode,
    reason_detail: ev.reasonDetail,
    sender_authenticated: ev.senderAuthenticated,
    disposition: ev.disposition,
    prior_stage: ev.priorStage ?? null,
    new_stage: ev.newStage ?? null,
    stage_event_id: ev.stageEventId ?? null,
    undone_by_event_id: ev.undoneByEventId ?? null,
    updated_at: nowIso,
  }));

  const timeLogRows = state.trial.timeLogs.map((log) => ({
    owner_key: ownerKey,
    id: log.id,
    mode: log.mode,
    minutes: log.minutes,
    unique_jobs_reviewed: log.uniqueJobsReviewed,
    recorded_at: log.recordedAt,
    notes: log.notes ?? "",
  }));

  const trialBatchRows = state.trial.batches.map((batch) => ({
    owner_key: ownerKey,
    id: batch.id,
    recorded_at: batch.recordedAt,
    source_type: batch.sourceType ?? "email_alerts",
    alert_emails_examined: batch.alertEmailsExamined,
    extracted_links: batch.extractedLinks,
    confirmed_correct_links: batch.confirmedCorrectLinks,
    rejected_links: batch.rejectedLinks ?? 0,
    duplicate_count: batch.duplicateCount ?? 0,
    unique_role_ids: batch.uniqueRoleIds,
    quality_counts: batch.qualityCounts,
    notes: batch.notes ?? "",
  }));

  return {
    profileRow,
    evidenceRows,
    jobRows,
    appEventRows,
    timeLogRows,
    trialBatchRows,
  };
}

async function replaceOwnerTableRows(
  table: string,
  ownerKey: string,
  rows: Record<string, unknown>[],
  config: SupabaseServerConfig,
  fetchImpl: typeof fetch
): Promise<void> {
  const delUrl = new URL(`${config.url}/rest/v1/${table}`);
  delUrl.searchParams.set("owner_key", `eq.${ownerKey}`);
  const delRes = await fetchImpl(delUrl.toString(), {
    method: "DELETE",
    headers: buildHeaders(config),
  });
  // If migration 0002 has not been applied yet, PostgREST returns 404; skip gracefully.
  if (delRes.status === 404) return;
  if (!delRes.ok) {
    throw new Error(`Supabase sync DELETE on ${table} failed (HTTP ${delRes.status}).`);
  }

  if (rows.length === 0) return;

  const insertUrl = new URL(`${config.url}/rest/v1/${table}`);
  insertUrl.searchParams.set("on_conflict", "owner_key,id");
  const insRes = await fetchImpl(insertUrl.toString(), {
    method: "POST",
    headers: buildHeaders(config, {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    }),
    body: JSON.stringify(rows),
  });
  if (insRes.status === 404) return;
  if (!insRes.ok) {
    throw new Error(`Supabase sync UPSERT on ${table} failed (HTTP ${insRes.status}).`);
  }
}

async function syncNormalizedTables(
  ownerKey: string,
  state: WorkspaceState,
  nowIso: string,
  config: SupabaseServerConfig,
  fetchImpl: typeof fetch
): Promise<void> {
  const mapped = mapWorkspaceToNormalizedRows(ownerKey, state, nowIso);

  // Upsert profile row first; if migration 0002 is not applied yet (404), exit cleanly.
  const profUrl = new URL(`${config.url}/rest/v1/${SUPABASE_PROFILES_TABLE}`);
  profUrl.searchParams.set("on_conflict", "owner_key");
  const profRes = await fetchImpl(profUrl.toString(), {
    method: "POST",
    headers: buildHeaders(config, {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    }),
    body: JSON.stringify(mapped.profileRow),
  });
  if (profRes.status === 404) return;
  if (!profRes.ok) {
    throw new Error(`Supabase sync UPSERT on ${SUPABASE_PROFILES_TABLE} failed (HTTP ${profRes.status}).`);
  }

  await Promise.all([
    replaceOwnerTableRows(SUPABASE_EVIDENCE_TABLE, ownerKey, mapped.evidenceRows, config, fetchImpl),
    replaceOwnerTableRows(SUPABASE_JOBS_TABLE, ownerKey, mapped.jobRows, config, fetchImpl),
    replaceOwnerTableRows(SUPABASE_APP_EVENTS_TABLE, ownerKey, mapped.appEventRows, config, fetchImpl),
    replaceOwnerTableRows(SUPABASE_TIME_LOGS_TABLE, ownerKey, mapped.timeLogRows, config, fetchImpl),
    replaceOwnerTableRows(SUPABASE_TRIAL_BATCHES_TABLE, ownerKey, mapped.trialBatchRows, config, fetchImpl),
  ]);
}

/**
 * Fetches an owner-scoped workspace from Supabase Postgres via PostgREST.
 * Runs server-side only using SUPABASE_SERVICE_ROLE_KEY.
 */
export async function getSupabaseWorkspace(
  ownerKey: string | null | undefined,
  config: SupabaseServerConfig = getSupabaseServerConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<SupabaseWorkspaceRecord> {
  if (!config.configured) {
    throw new Error(
      config.configError ||
        "Supabase server configuration (SUPABASE_URL, SUPABASE_SECRET_KEY) is missing."
    );
  }

  const key = normalizeOwnerKey(ownerKey);
  const endpoint = new URL(`${config.url}/rest/v1/${SUPABASE_WORKSPACES_TABLE}`);
  endpoint.searchParams.set("owner_key", `eq.${key}`);
  endpoint.searchParams.set("select", "owner_key,schema_version,payload,updated_at");
  endpoint.searchParams.set("limit", "1");

  const response = await fetchImpl(endpoint.toString(), {
    method: "GET",
    headers: buildHeaders(config),
    cache: "no-store",
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Supabase GET failed (HTTP ${response.status}): ${errText.slice(0, 200)}`);
  }

  const rows = (await response.json()) as SupabaseWorkspaceRow[];
  const row = Array.isArray(rows) ? rows[0] : undefined;
  if (!row || !row.payload || typeof row.payload !== "object") {
    return {
      exists: false,
      ownerKey: key,
      state: null,
      updatedAt: null,
    };
  }

  return {
    exists: true,
    ownerKey: key,
    state: normalizeWorkspaceState(row.payload),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

/**
 * Atomically upserts an owner-scoped workspace into Supabase Postgres and syncs
 * all 6 normalized tables (profiles, evidence, jobs, events, time logs, trial batches).
 */
export async function saveSupabaseWorkspace(
  ownerKey: string | null | undefined,
  rawState: Partial<WorkspaceState>,
  config: SupabaseServerConfig = getSupabaseServerConfig(),
  fetchImpl: typeof fetch = fetch,
  nowIso: string = new Date().toISOString()
): Promise<{ ownerKey: string; state: WorkspaceState; updatedAt: string }> {
  if (!config.configured) {
    throw new Error(
      config.configError ||
        "Supabase server configuration (SUPABASE_URL, SUPABASE_SECRET_KEY) is missing."
    );
  }

  const key = normalizeOwnerKey(ownerKey);
  const normalized = normalizeWorkspaceState(rawState);
  const endpoint = new URL(`${config.url}/rest/v1/${SUPABASE_WORKSPACES_TABLE}`);
  endpoint.searchParams.set("on_conflict", "owner_key");

  const response = await fetchImpl(endpoint.toString(), {
    method: "POST",
    headers: buildHeaders(config, {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation",
    }),
    body: JSON.stringify({
      owner_key: key,
      schema_version: 1,
      payload: normalized,
      updated_at: nowIso,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Supabase UPSERT failed (HTTP ${response.status}): ${errText.slice(0, 200)}`);
  }

  const rows = (await response.json().catch(() => [])) as SupabaseWorkspaceRow[];
  const returnedUpdatedAt =
    Array.isArray(rows) && typeof rows[0]?.updated_at === "string"
      ? rows[0].updated_at
      : nowIso;

  await syncNormalizedTables(key, normalized, returnedUpdatedAt, config, fetchImpl);

  return {
    ownerKey: key,
    state: normalized,
    updatedAt: returnedUpdatedAt,
  };
}

/**
 * Deletes an owner-scoped workspace row from Supabase Postgres (cascades to all normalized tables).
 */
export async function deleteSupabaseWorkspace(
  ownerKey: string | null | undefined,
  config: SupabaseServerConfig = getSupabaseServerConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  if (!config.configured) {
    throw new Error(
      config.configError ||
        "Supabase server configuration (SUPABASE_URL, SUPABASE_SECRET_KEY) is missing."
    );
  }

  const key = normalizeOwnerKey(ownerKey);
  const endpoint = new URL(`${config.url}/rest/v1/${SUPABASE_WORKSPACES_TABLE}`);
  endpoint.searchParams.set("owner_key", `eq.${key}`);

  const response = await fetchImpl(endpoint.toString(), {
    method: "DELETE",
    headers: buildHeaders(config),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Supabase DELETE failed (HTTP ${response.status}): ${errText.slice(0, 200)}`);
  }
}
