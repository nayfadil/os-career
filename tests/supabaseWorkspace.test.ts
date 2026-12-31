import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createEmptyWorkspace, INITIAL_WORKSPACE } from "../src/lib/seedData.ts";
import {
  deleteSupabaseWorkspace,
  getSupabaseServerConfig,
  getSupabaseWorkspace,
  saveSupabaseWorkspace,
} from "../src/lib/server/supabaseStore.ts";
import {
  handleWorkspaceDelete,
  handleWorkspaceGet,
  handleWorkspacePut,
} from "../src/lib/server/workspaceRouteHandler.ts";
import { resolveStorageBackend } from "../src/lib/server/workspaceStore.ts";

const MOCK_SUPA_ENV = {
  SUPABASE_URL: "https://exampleproj.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key-not-real",
};

test("supabase migration file exists with strict service_role-only RLS", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20261231000001_create_os_career_workspaces.sql"
  );
  assert.equal(fs.existsSync(migrationPath), true);
  const sql = fs.readFileSync(migrationPath, "utf8");
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS public.os_career_workspaces"));
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("REVOKE ALL ON TABLE public.os_career_workspaces FROM anon, authenticated"));
});

test("resolveStorageBackend selects supabase when configured, blocks sqlite on Vercel, and falls back to sqlite locally", () => {
  assert.equal(resolveStorageBackend({}).backend, "sqlite");
  assert.equal(resolveStorageBackend(MOCK_SUPA_ENV).backend, "supabase");
  assert.equal(resolveStorageBackend({ ...MOCK_SUPA_ENV, VERCEL: "1" }).backend, "supabase");

  const vercelNoSupa = resolveStorageBackend({ VERCEL: "1" });
  assert.equal(vercelNoSupa.backend, null);
  assert.ok(vercelNoSupa.error?.includes("SUPABASE_URL"));

  const forcedMissing = resolveStorageBackend({ STORAGE_BACKEND: "supabase" });
  assert.equal(forcedMissing.backend, null);
});

test("supabaseStore: GET, UPSERT, and DELETE use PostgREST headers and normalize workspace state", async () => {
  const rows = new Map<string, { owner_key: string; schema_version: number; payload: unknown; updated_at: string }>();

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop() ?? "";
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = init?.headers as Record<string, string>;
    assert.equal(headers.apikey, MOCK_SUPA_ENV.SUPABASE_SERVICE_ROLE_KEY);
    assert.equal(headers.Authorization, `Bearer ${MOCK_SUPA_ENV.SUPABASE_SERVICE_ROLE_KEY}`);

    if (table !== "os_career_workspaces") {
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (method === "POST") return new Response(JSON.stringify([]), { status: 201 });
      return new Response("[]", { status: 200 });
    }

    if (method === "GET") {
      const eqOwner = (url.searchParams.get("owner_key") ?? "").replace(/^eq\./, "");
      const row = rows.get(eqOwner);
      return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
    }
    if (method === "POST") {
      assert.equal(url.searchParams.get("on_conflict"), "owner_key");
      const body = JSON.parse(String(init?.body)) as {
        owner_key: string;
        schema_version: number;
        payload: unknown;
        updated_at: string;
      };
      rows.set(body.owner_key, body);
      return new Response(JSON.stringify([body]), { status: 201 });
    }
    if (method === "DELETE") {
      const eqOwner = (url.searchParams.get("owner_key") ?? "").replace(/^eq\./, "");
      rows.delete(eqOwner);
      return new Response(null, { status: 204 });
    }
    return new Response("Not found", { status: 404 });
  }) as typeof fetch;

  const cfg = getSupabaseServerConfig(MOCK_SUPA_ENV);
  assert.equal(cfg.configured, true);

  const emptyGet = await getSupabaseWorkspace("guest", cfg, mockFetch);
  assert.equal(emptyGet.exists, false);

  const ws = createEmptyWorkspace();
  ws.cleared = false;
  ws.profile.name = "Supabase Agent Sync";
  ws.jobs = [{ ...INITIAL_WORKSPACE.jobs[0], id: "linkedin:supa-123", mock: false }];

  const saved = await saveSupabaseWorkspace("guest", ws, cfg, mockFetch, "2026-12-31T04:00:00Z");
  assert.equal(saved.updatedAt, "2026-12-31T04:00:00Z");

  const loaded = await getSupabaseWorkspace("guest", cfg, mockFetch);
  assert.equal(loaded.exists, true);
  assert.equal(loaded.state?.profile.name, "Supabase Agent Sync");
  assert.equal(loaded.state?.jobs[0]?.id, "linkedin:supa-123");

  await deleteSupabaseWorkspace("guest", cfg, mockFetch);
  const afterDel = await getSupabaseWorkspace("guest", cfg, mockFetch);
  assert.equal(afterDel.exists, false);
});

test("workspaceRouteHandler routes through Supabase when configured and returns 503 on Vercel without Supabase", async () => {
  // Vercel without Supabase -> 503
  const missingResp = await handleWorkspaceGet(new Request("http://localhost:3000/api/workspace"), {
    env: { VERCEL: "1" },
  });
  assert.equal(missingResp.status, 503);

  // Supabase configured -> GET/PUT/DELETE all report backend: "supabase"
  const rows = new Map<string, unknown>();
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop() ?? "";
    const method = (init?.method ?? "GET").toUpperCase();
    if (table !== "os_career_workspaces") {
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (method === "POST") return new Response(JSON.stringify([]), { status: 201 });
      return new Response("[]", { status: 200 });
    }
    if (method === "GET") {
      const owner = (url.searchParams.get("owner_key") ?? "").replace(/^eq\./, "");
      const row = rows.get(owner);
      return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
    }
    if (method === "POST") {
      const body = JSON.parse(String(init?.body)) as { owner_key: string };
      rows.set(body.owner_key, body);
      return new Response(JSON.stringify([body]), { status: 201 });
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  const ws = createEmptyWorkspace();
  ws.profile.name = "Vercel User";

  const putRes = await handleWorkspacePut(
    new Request("http://localhost:3000/api/workspace", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspace: ws }),
    }),
    { env: { ...MOCK_SUPA_ENV, VERCEL: "1" }, fetchImpl: mockFetch }
  );
  assert.equal(putRes.status, 200);
  const putBody = (await putRes.json()) as { backend: string };
  assert.equal(putBody.backend, "supabase");

  const getRes = await handleWorkspaceGet(new Request("http://localhost:3000/api/workspace"), {
    env: { ...MOCK_SUPA_ENV, VERCEL: "1" },
    fetchImpl: mockFetch,
  });
  const getBody = (await getRes.json()) as {
    backend: string;
    exists: boolean;
    workspace: { profile: { name: string } };
  };
  assert.equal(getBody.backend, "supabase");
  assert.equal(getBody.exists, true);
  assert.equal(getBody.workspace.profile.name, "Vercel User");

  const delRes = await handleWorkspaceDelete(
    new Request("http://localhost:3000/api/workspace", { method: "DELETE" }),
    { env: { ...MOCK_SUPA_ENV, VERCEL: "1" }, fetchImpl: mockFetch }
  );
  assert.equal(delRes.status, 200);
});

test("normalized migration 0002 exists and saveSupabaseWorkspace syncs profiles, evidence, jobs, events, time logs, and batches", async () => {
  const migration2 = path.resolve(
    process.cwd(),
    "supabase/migrations/20261231000002_create_normalized_career_tables.sql"
  );
  assert.equal(fs.existsSync(migration2), true);
  const sql = fs.readFileSync(migration2, "utf8");
  for (const table of [
    "os_career_profiles",
    "os_career_evidence_items",
    "os_career_jobs",
    "os_career_application_events",
    "os_career_review_time_logs",
    "os_career_trial_batches",
  ]) {
    assert.ok(sql.includes(`public.${table}`), `Missing table ${table} in migration 0002`);
  }

  const touchedTables = new Set<string>();
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop() ?? "";
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "POST") {
      touchedTables.add(table);
      return new Response(JSON.stringify([{ updated_at: "2026-12-31T05:00:00Z" }]), { status: 201 });
    }
    if (method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response("[]", { status: 200 });
  }) as typeof fetch;

  const ws = structuredClone(INITIAL_WORKSPACE);
  ws.profile.name = "Normalized Profile Test";
  ws.trial.timeLogs.push({
    id: "tl-1",
    mode: "manual",
    minutes: 20,
    uniqueJobsReviewed: 4,
    recordedAt: "2026-12-31T05:00:00Z",
  });
  ws.trial.batches.push({
    id: "tb-1",
    recordedAt: "2026-12-31T05:00:00Z",
    alertEmailsExamined: 5,
    extractedLinks: 4,
    confirmedCorrectLinks: 4,
    uniqueRoleIds: ["demo-1"],
    qualityCounts: { full: 1, partial: 0, unavailable: 0 },
  });
  ws.applicationEvents = [
    {
      id: "ev-1",
      messageDigest: "msg_1",
      dedupKey: "guest::msg_1::SUBMITTED::demo-1",
      kind: "SUBMITTED",
      source: "LinkedIn",
      sourceTimestamp: "2026-12-31T04:00:00Z",
      capturedAt: "2026-12-31T05:00:00Z",
      jobId: "demo-1",
      roleLabel: "Senior Backend",
      companyLabel: "Test Co",
      proposedStage: "applied",
      method: "rule",
      reasonCode: "VERIFIED_SUBMISSION",
      reasonDetail: "Verified",
      senderAuthenticated: true,
      disposition: "pending",
    },
  ];

  const cfg = getSupabaseServerConfig(MOCK_SUPA_ENV);
  await saveSupabaseWorkspace("guest", ws, cfg, mockFetch, "2026-12-31T05:00:00Z");

  for (const expectedTable of [
    "os_career_workspaces",
    "os_career_profiles",
    "os_career_evidence_items",
    "os_career_jobs",
    "os_career_application_events",
    "os_career_review_time_logs",
    "os_career_trial_batches",
  ]) {
    assert.equal(touchedTables.has(expectedTable), true, `Expected sync to ${expectedTable}`);
  }
});

