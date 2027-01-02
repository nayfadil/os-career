import { adminEnv, adminRequest } from "./workspaceFixture.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  SESSION_COOKIE_NAME,
  computeAccountOwnerKey,
  sealEncryptedPayload,
} from "../src/lib/authSession.ts";
import { createEmptyWorkspace, INITIAL_WORKSPACE } from "../src/lib/seedData.ts";
import {
  closeSqliteDbForTests,
  deleteSqliteWorkspace,
  getSqliteWorkspace,
  saveSqliteWorkspace,
} from "../src/lib/server/sqliteStore.ts";
import {
  handleWorkspaceDelete,
  handleWorkspaceGet,
  handleWorkspacePut,
} from "../src/lib/server/workspaceRouteHandler.ts";

function makeTempDbPath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "os-career-sqlite-test-"));
  return path.join(dir, `${name}.sqlite`);
}

test("sqliteStore: persists workspace across independent reads and isolates owners", () => {
  const dbPath = makeTempDbPath("owners");
  try {
    assert.equal(getSqliteWorkspace(null, dbPath).exists, false);

    const guestWs = structuredClone(INITIAL_WORKSPACE);
    guestWs.profile.name = "Agent Filled Guest";
    saveSqliteWorkspace(null, guestWs, dbPath, "2026-12-31T03:00:00Z");

    const acctWs = createEmptyWorkspace();
    acctWs.profile.name = "Signed-In Owner";
    saveSqliteWorkspace("acct-owner-123", acctWs, dbPath, "2026-12-31T03:05:00Z");

    const readGuest = getSqliteWorkspace(null, dbPath);
    const readAcct = getSqliteWorkspace("acct-owner-123", dbPath);
    const readOther = getSqliteWorkspace("acct-owner-999", dbPath);

    assert.equal(readGuest.exists, true);
    assert.equal(readGuest.state?.profile.name, "Agent Filled Guest");
    assert.equal(readAcct.exists, true);
    assert.equal(readAcct.state?.profile.name, "Signed-In Owner");
    assert.equal(readOther.exists, false);

    deleteSqliteWorkspace("acct-owner-123", dbPath);
    assert.equal(getSqliteWorkspace("acct-owner-123", dbPath).exists, false);
    assert.equal(getSqliteWorkspace(null, dbPath).exists, true);
  } finally {
    closeSqliteDbForTests(dbPath);
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("workspaceRouteHandler: agent PUT is immediately readable by user browser GET and rejects invalid payloads", async () => {
  const dbPath = makeTempDbPath("api-sync");
  try {
    // 1. Initial GET returns exists: false
    const get0 = await handleWorkspaceGet(await adminRequest(), {
      dbPath, env: adminEnv,
    });
    assert.equal(get0.status, 200);
    const body0 = (await get0.json()) as { exists: boolean; workspace: unknown };
    assert.equal(body0.exists, false);
    assert.equal(body0.workspace, null);

    // 2. Reject invalid payload
    const badPut = await handleWorkspacePut(
      await adminRequest({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace: { invalid: true } }),
      }),
      { dbPath, env: adminEnv }
    );
    assert.equal(badPut.status, 400);

    // 3. Agent browser writes a job via PUT
    const ws = createEmptyWorkspace();
    ws.cleared = false;
    ws.profile.name = "Alex Rivera";
    ws.jobs = [
      {
        ...INITIAL_WORKSPACE.jobs[0],
        id: "linkedin:agent-999111",
        title: "Staff Backend Engineer (Agent Imported)",
        company: "Shared SQLite Corp",
        mock: false,
      },
    ];

    const putRes = await handleWorkspacePut(
      await adminRequest({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace: ws }),
      }),
      { dbPath, env: adminEnv }
    );
    assert.equal(putRes.status, 200);

    // 4. Separate user browser reads via GET and immediately sees the agent-imported job
    const get1 = await handleWorkspaceGet(await adminRequest(), {
      dbPath, env: adminEnv,
    });
    assert.equal(get1.status, 200);
    const body1 = (await get1.json()) as {
      updatedAt: string;
      exists: boolean;
      workspace: { jobs: Array<{ id: string; title: string }> };
    };
    assert.equal(body1.exists, true);
    assert.equal(body1.workspace.jobs.length, 1);
    assert.equal(body1.workspace.jobs[0].id, "linkedin:agent-999111");

    // 5. DELETE resets workspace cleanly
    const delRes = await handleWorkspaceDelete(
      await adminRequest({ method: "DELETE" }, body1.updatedAt),
      { dbPath, env: adminEnv }
    );
    assert.equal(delRes.status, 200);
    const get2 = await handleWorkspaceGet(await adminRequest(), {
      dbPath, env: adminEnv,
    });
    const body2 = (await get2.json()) as { workspace: { jobs: unknown[]; cleared: boolean } };
    assert.equal(body2.workspace.jobs.length, 0);
    assert.equal(body2.workspace.cleared, true);
  } finally {
    closeSqliteDbForTests(dbPath);
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});

test("workspaceRouteHandler: scopes SQLite row to authenticated Google OIDC owner cookie", async () => {
  const dbPath = makeTempDbPath("oidc-scope");
  const secret = "test-secret-for-sqlite-oidc-scope-32-chars-minimum";
  const env = {
    STATIC_AUTH_ENABLED: "false",
    WORKSPACE_GOOGLE_OWNER_KEY: computeAccountOwnerKey("https://accounts.google.com", "sub-sqlite-1"),
    NEXT_PUBLIC_ENABLE_GOOGLE_AUTH: "true",
    NEXT_PUBLIC_GOOGLE_CLIENT_ID: "12345.apps.googleusercontent.com",
    GOOGLE_CLIENT_ID: "12345.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "client-secret",
    AUTH_SESSION_SECRET: secret,
    APP_BASE_URL: "http://localhost:3000",
  };

  try {
    const ownerKey = computeAccountOwnerKey("https://accounts.google.com", "sub-sqlite-1");
    const nowSec = Math.floor(Date.now() / 1000);
    const cookieVal = sealEncryptedPayload(
      {
        user: {
          ownerKey,
          issuer: "https://accounts.google.com",
          subject: "sub-sqlite-1",
          email: "owner@example.com",
          name: "Owner",
        },
        issuedAt: nowSec - 60,
        expiresAt: nowSec + 3600,
      },
      secret
    );

    const ws = createEmptyWorkspace();
    ws.profile.name = "Google Scoped Profile";

    const putRes = await handleWorkspacePut(
      new Request("http://localhost:3000/api/workspace", {
        method: "PUT",
        headers: {
          "X-Workspace": ownerKey + "/" + ownerKey, "If-Match": "new",
          "Content-Type": "application/json",
          Cookie: `${SESSION_COOKIE_NAME}=${cookieVal}`,
        },
        body: JSON.stringify({ workspace: ws }),
      }),
      { dbPath, env, nowSec }
    );
    assert.equal(putRes.status, 200);

    // Guest GET must NOT see the Google-authenticated owner's data
    const guestGet = await handleWorkspaceGet(new Request("http://localhost:3000/api/workspace"), {
      dbPath,
      env,
      nowSec,
    });
    assert.equal(guestGet.status, 401);

    // Authenticated GET sees its own data
    const authGet = await handleWorkspaceGet(
      new Request("http://localhost:3000/api/workspace", {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${cookieVal}` },
      }),
      { dbPath, env, nowSec }
    );
    const authBody = (await authGet.json()) as {
      exists: boolean;
      ownerKey: string;
      workspace: { profile: { name: string } };
    };
    assert.equal(authBody.exists, true);
    assert.equal(authBody.ownerKey, ownerKey);
    assert.equal(authBody.workspace.profile.name, "Google Scoped Profile");
  } finally {
    closeSqliteDbForTests(dbPath);
    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  }
});
