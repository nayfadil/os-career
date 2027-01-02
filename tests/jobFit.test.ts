import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { cleanRole, extractRoleAndCompany } from "../src/lib/applicationEvents.ts";
import { fitInput, fitKey, parseFit, withFit } from "../src/lib/jobFit.ts";
import { createEmptyWorkspace, INITIAL_WORKSPACE } from "../src/lib/seedData.ts";
import { normalizeWorkspaceState } from "../src/lib/storage.ts";
import { handleFit } from "../src/lib/server/fitRoute.ts";
import { saveSqliteWorkspace } from "../src/lib/server/sqliteStore.ts";
import { computeAccountOwnerKey, sealEncryptedPayload, SESSION_COOKIE_NAME } from "../src/lib/authSession.ts";

const state = createEmptyWorkspace();
const profile = state.profile;
profile.notes = "private_note";
profile.name = "private_name";
profile.evidenceItems = [{ ...INITIAL_WORKSPACE.profile.evidenceItems[0], mock:false, detail:"Built Java services. test@example.invalid" }];
const job = { ...INITIAL_WORKSPACE.jobs[0], mock:false, score:null, summary:
  "Build distributed Java services with Kafka and reliable data pipelines. Maintain production applications and collaborate with product managers." };
state.jobs = [job];
const checks = [{label:"Java",status:"match",ref:0},{label:"Kafka",status:"gap",ref:null}];
const answer = JSON.stringify({checks,reason:"Java supported",cvTip:"Show the project"});
const input = fitInput(profile,job)!;

test("Inbox discards noisy greeting roles and strips application prefixes", () => {
  assert.equal(cleanRole("more success"), "");
  assert.equal(cleanRole("your interest in a role"), "");
  assert.equal(cleanRole("submitting your application for the position of Software Engineer"), "Software Engineer");
  assert.equal(extractRoleAndCompany("Your application was sent to Demo", "for more success\nBackend Engineer").roleLabel,"Backend Engineer");
});

test("match input excludes private fields, samples and title-only alerts", () => {
  assert.ok(input);
  assert.doesNotMatch(JSON.stringify(input), /private_|example.invalid/);
  assert.equal(fitInput({...profile, sampleConfirmed:false},job),null);
  assert.equal(fitInput(profile,{...job,summary:"Extracted from LinkedIn alert email " + job.summary}),null);
  assert.equal(fitInput(profile,{...job,summary:"Java"}),null);
});

test("compute score, validate citations, keep history and stages after reload", async () => {
  assert.throws(() => parseFit(answer.replace('"ref":0','"ref":19'),input));
  assert.throws(() => parseFit(answer.replace("Kafka","Rust"),input));
  assert.equal(parseFit('{"checks":[]}',input),null);
  const result = parseFit(answer,input)!;
  assert.equal(result.score,50);
  const key = await fitKey(input);
  const updated = withFit({...job,score:77},result,key,3,new Date().toISOString());
  const saved = normalizeWorkspaceState({...state,jobs:[updated]}).jobs[0];
  assert.equal(saved.fitKey,key);
  assert.equal(saved.analysisHistory?.at(-1)?.score,77);
  assert.equal(saved.stage,job.stage);
  assert.equal(saved.profileRevision,3);
});

test("fit API uses authenticated saved input, explicit consent, revision and budget", async () => {
  const owner = computeAccountOwnerKey("https://accounts.google.com","test");
  const secret = "fixture-only-key-for-job-matching-tests";
  const env = { STATIC_AUTH_ENABLED:"false", WORKSPACE_GOOGLE_OWNER_KEY:owner,
    NEXT_PUBLIC_ENABLE_GOOGLE_AUTH:"true", GOOGLE_CLIENT_ID:"fixture", GOOGLE_CLIENT_SECRET:"fixture",
    AUTH_SESSION_SECRET:secret, AI_ENABLED:"true", AI_JOB_FIT_ENABLED:"true", OPENAI_BASE_URL:"https://example.invalid",
    OPENAI_MODEL:"fixture", OPENAI_API_KEY:"fixture", OS_CAREER_DB_PATH:join(mkdtempSync(join(tmpdir(),"fit-")),"test.sqlite"), AI_FIT_DAILY_LIMIT:"1" };
  const db = saveSqliteWorkspace(owner,state,env.OS_CAREER_DB_PATH);
  const cookie = SESSION_COOKIE_NAME + "=" + sealEncryptedPayload({ user:{ownerKey:owner,email:"test@example.invalid"},
    expiresAt:Math.floor(Date.now()/1000)+100 },secret);
  const key = await fitKey(input);
  let calls = 0;
  const run = (headers:Record<string,string> = {}) => handleFit(new Request("http://localhost:3000/api/ai/job-fit",{
    method:"POST",headers:{cookie,origin:"http://localhost:3000","X-Fit-Consent":"profile-v1",
      "X-Fit-Identity":owner,"If-Match":db.updatedAt,...headers},body:JSON.stringify({id:job.id,key,override:"do not forward"}),
  }),env,async (_url,opts) => {
    calls++;
    assert.doesNotMatch(String(opts?.body), /private_|do not forward|example.invalid/);
    return Response.json({choices:[{message:{content:answer}}]});
  });
  for (const field of ["cookie","origin","X-Fit-Consent","X-Fit-Identity"]) assert.equal((await run({[field]:""})).status,403);
  assert.equal((await run({"If-Match":"old"})).status,409);
  assert.equal(calls,0);
  assert.equal((await run()).status,200);
  assert.equal((await run()).status,429);
  assert.equal(calls,1);
});
