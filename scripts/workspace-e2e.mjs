// Run after next build with Playwright and Chromium available. No external auth or DB.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { SESSION_COOKIE_NAME, computeAccountOwnerKey, sealEncryptedPayload } from "../src/lib/authSession.ts";
import { adminRequest, adminEnv } from "../tests/workspaceFixture.ts";
import { createEmptyWorkspace, INITIAL_WORKSPACE } from "../src/lib/seedData.ts";
import { saveSqliteWorkspace, closeSqliteDbForTests } from "../src/lib/server/sqliteStore.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = "http://127.0.0.1:3391";
const secret = randomUUID();
const issuer = "https://accounts.google.com";
const owner = computeAccountOwnerKey(issuer, "owner");
const db = join(mkdtempSync(join(tmpdir(), "career-")), "fixture.sqlite");
const fixture = createEmptyWorkspace();
fixture.jobs = [{ ...INITIAL_WORKSPACE.jobs[0], id: "stable-job" }];
fixture.jobs[0].stage = "applied";
fixture.applicationEvents = [{
  id: "receipt", messageDigest: "synthetic", jobId: "stable-job", kind: "SUBMITTED",
  proposedStage: "applied", disposition: "conflict", roleLabel: "more success", companyLabel: "Fixture",
}];
saveSqliteWorkspace("guest", fixture, db);
saveSqliteWorkspace(owner, { ...fixture, jobs: [] }, db);
closeSqliteDbForTests(db);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3391"], {
  stdio: "inherit",
  env: {
    PATH: process.env.PATH, ...adminEnv, STORAGE_BACKEND: "sqlite", OS_CAREER_DB_PATH: db,
    NEXT_PUBLIC_ENABLE_GOOGLE_AUTH: "true", GOOGLE_CLIENT_ID: "fixture", GOOGLE_CLIENT_SECRET: "fixture",
    AUTH_SESSION_SECRET: secret, WORKSPACE_GOOGLE_OWNER_KEY: owner, WORKSPACE_CANONICAL: "guest",
  },
});
const google = (subject) => ({
  url, name: SESSION_COOKIE_NAME, value: sealEncryptedPayload({
    user: { issuer, subject, ownerKey: computeAccountOwnerKey(issuer, subject), email: "fixture@example.invalid" },
    expiresAt: Math.floor(Date.now()/1000) + 3600,
  }, secret),
});
let browser;
try {
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw Error("Server failed");
    if (await fetch(url + "/login").catch(() => null)) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium" });
  const [name, value] = (await adminRequest()).headers.get("cookie").split("=");
  const makePage = async (subject) => {
    const context = await browser.newContext();
    await context.addCookies([{ name, value, url }, ...(subject ? [google(subject)] : [])]);
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    page.on("pageerror", error => console.log(error.message));
    await page.goto(url + "/profile");
    return page;
  };
  const status = (p, label = "Synced") => p.getByText("Workspace · " + label).first().waitFor();
  const add = async (p, text) => {
    await p.fill("#ev-title", text);
    await p.fill("#ev-detail", "Fixture detail");
    await p.getByText("Add verified evidence", { exact: true }).click();
  };
  const read = async p => (await (await p.request.get(url + "/api/workspace")).json()).workspace;
  assert.equal((await fetch(url + "/api/workspace")).status, 401);
  const other = await makePage("other");
  await status(other, "Unavailable");
  assert.equal((await other.request.get(url + "/api/workspace")).status(), 401);
  const a = await makePage(), b = await makePage("owner");
  await Promise.all([status(a), status(b)]);
  assert.equal((await read(b)).jobs[0].id, "stable-job");
  console.log("PASS access and alias");
  let delay = true, fail = false;
  await a.route("**/api/workspace", async route => {
    if (route.request().method() === "PUT") {
      if (fail) return route.abort();
      if (delay) {
        delay = false;
        await new Promise(resolve => setTimeout(resolve, 900));
      }
    }
    await route.continue();
  });
  for (const title of ["First", "Second", "Third"]) await add(a, title);
  await a.evaluate(() => window.dispatchEvent(new Event("focus")));
  await status(a);
  await b.reload();
  await status(b);
  assert.equal(await b.locator(".evidence-item").count(), 3);
  const ids = (await read(b)).profile.evidenceItems.map(e => e.id);
  assert.equal(new Set(ids).size, 3);
  await add(b, "Fourth");
  await status(b);
  await a.evaluate(() => window.dispatchEvent(new Event("online")));
  await a.getByText("Fourth", { exact: true }).waitFor();
  assert.deepEqual((await read(a)).profile.evidenceItems.slice(1).map(e => e.id), ids);
  console.log("PASS rapid writes, focus, reload, two-way reconnect and stable IDs");
  fail = true;
  await add(a, "Retry");
  await status(a, "Unsaved");
  await a.reload();
  await status(a, "Unsaved");
  fail = false;
  await a.getByText("Retry sync").click();
  await status(a);
  await add(b, "Stale");
  await status(b, "Conflict");
  assert.equal((await read(b)).profile.evidenceItems[0].title, "Retry");
  assert.equal((await read(b)).jobs[0].id, "stable-job");
  console.log("PASS retry after reload and concurrent edit conflict");
  const switched = await makePage();
  await status(switched);
  await switched.context().addCookies([google("owner")]);
  await add(switched, "Wrong identity");
  await status(switched, "Conflict");
  assert.equal((await read(a)).profile.evidenceItems.length, 5);
  console.log("PASS changed cookie rejects stale identity");

  const stale = await makePage();
  await status(stale);
  let release, captured;
  const pending = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { captured = resolve; });
  await stale.route("**/api/workspace", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    captured();
    await pending;
    await route.fulfill({ response });
  });
  await stale.evaluate(() => window.dispatchEvent(new Event("focus")));
  await ready;
  await add(stale, "After read");
  await status(stale);
  const done = stale.waitForResponse(r => r.url().endsWith("/api/workspace"));
  release();
  await done;
  await stale.getByText("After read", { exact: true }).waitFor();
  assert.equal((await read(a)).profile.evidenceItems.length, 6);
  console.log("PASS delayed focus snapshot");
  await a.context().addCookies([google("other")]);
  await a.reload();
  await status(a, "Unavailable");
  assert.equal(await a.locator(".evidence-item").count(), 0);
  console.log("PASS account switch");

  const radar = await makePage("owner");
  await radar.goto(url + "/applications");
  await status(radar);
  assert.equal(await radar.getByRole("button",{name:"Already applied"}).isEnabled(), false);
  assert.equal(await radar.getByText("more success",{exact:true}).count(),0);
  await radar.getByRole("tab",{name:"Controls"}).click();
  await radar.getByText("Shared Admin and Google owner workspace").waitFor();
  await radar.getByRole("checkbox",{name:/I have verified/}).check();
  await status(radar);
  await radar.getByRole("checkbox",{name:/Enable manual/}).check();
  await status(radar);
  const admin = await makePage();
  await admin.goto(url + "/applications");
  await admin.getByRole("tab",{name:"Controls"}).click();
  await admin.getByText(/Workspace permission · Enabled/).waitFor();
  await admin.getByText(/Current session · Sign in with Google/).waitFor();
  console.log("PASS receipt guard and permission readback in Admin");

  const seed = await (await radar.request.get(url+"/api/workspace")).json();
  seed.workspace.jobs.push({...fixture.jobs[0],id:"new",title:"Backend Developer",stage:"discovered",
    mock:false,score:null,quality:"full",analysisHistory:[],summary:"Build production systems in Java and Kafka. Own delivery, maintenance and support of high scale distributed data systems and cloud infrastructure."});
  const put = await radar.request.put(url+"/api/workspace",{
    headers:{"X-Workspace":owner+"/guest","If-Match":seed.updatedAt},data:{workspace:seed.workspace}});
  assert.equal(put.status(),200);
  let calls = 0;
  await radar.route("**/api/ai/status", route => route.fulfill({json:{fitEnabled:true}}));
  await radar.route("**/api/ai/job-fit", route => {
    const {key,id} = route.request().postDataJSON();
    assert.equal(id,"new");
    calls++;
    return route.fulfill({json:{key,used:calls,limit:10,result:{score:75,coverage:100,requirements:[],recommendation:"Synthetic"}}});
  });
  await radar.goto(url + "/opportunities?view=all");
  await status(radar);
  const batch = radar.getByRole("button",{name:"Analyze all ready jobs"});
  assert.equal(await batch.isEnabled(),false);
  await radar.getByLabel(/Allow this tab/).check();
  await batch.click();
  await radar.getByText(/1.requests today|1\/10 requests today/).first().waitFor();
  await status(radar);
  assert.equal((await read(admin)).jobs.find(j=>j.id==="new").score,75);
  await radar.getByRole("button",{name:/Auto-match existing/}).click();
  await radar.getByRole("link",{name:"Career Profile"}).click();
  await add(radar,"New skill");
  await radar.getByRole("link",{name:"Opportunity Radar"}).click();
  await radar.getByText(/2\/10 requests today/).first().waitFor();
  await status(radar);
  await radar.reload();
  await status(radar);
  const saved = (await read(radar)).jobs.find(j=>j.id==="new");
  assert.equal(saved.analysisHistory.at(-1).score,75);
  assert.equal(saved.stage,"discovered");
  assert.equal(calls,2);
  console.log("PASS consent, batch score, auto reassessment, history and reload with synthetic AI");
} finally {
  await browser?.close();
  server.kill();
}
