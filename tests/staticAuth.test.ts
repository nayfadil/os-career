import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import {
  addDaysToIsoDate,
  createStaticSessionToken,
  generateDailyPassword,
  getStaticAuthConfig,
  verifyStaticLoginCredentials,
  verifyStaticSessionToken,
} from "../src/lib/staticAuth.ts";

test("staticAuth: addDaysToIsoDate handles month and year boundaries accurately", () => {
  assert.equal(addDaysToIsoDate("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysToIsoDate("2026-02-28", 1), "2026-03-01");
  assert.equal(addDaysToIsoDate("2028-02-28", 1), "2028-02-29");
});

test("staticAuth: daily date+1 password changes day by day and matches CLI generator script", async () => {
  const env = {
    STATIC_AUTH_ENABLED: "true",
    STATIC_AUTH_USERNAME: "owner",
    STATIC_AUTH_SALT: "test-private-salt-for-daily-pw",
    STATIC_AUTH_TZ: "Asia/Kuala_Lumpur",
  };
  const cfg = getStaticAuthConfig(env);

  const day1 = await generateDailyPassword(cfg, new Date("2026-12-30T04:00:00Z"), "2026-12-30");
  const day2 = await generateDailyPassword(cfg, new Date("2026-12-31T04:00:00Z"), "2026-12-31");

  assert.equal(day1.targetDatePlusOne, "2026-12-31");
  assert.equal(day2.targetDatePlusOne, "2027-01-01");
  assert.ok(day1.password.startsWith("OSC-20261231-"));
  assert.ok(day2.password.startsWith("OSC-20270101-"));
  assert.notEqual(day1.password, day2.password);

  // CLI script must produce the exact same password for the same date and salt
  const cliOut = execFileSync(
    "node",
    ["scripts/generate-daily-password.mjs", "--date", "2026-12-31", "--raw"],
    {
      env: { ...process.env, ...env },
      encoding: "utf8",
    }
  ).trim();
  assert.equal(cliOut, day2.password);
});

test("staticAuth: credential check accepts today's date+1 password and rejects wrong day or username", async () => {
  const cfg = getStaticAuthConfig({
    STATIC_AUTH_USERNAME: "admin",
    STATIC_AUTH_SALT: "unit-test-salt-12345",
    STATIC_AUTH_TZ: "Asia/Kuala_Lumpur",
  });

  const now = new Date("2026-12-31T02:00:00Z"); // 2026-12-31 10:00 MYT
  const today = await generateDailyPassword(cfg, now);
  const yesterday = await generateDailyPassword(cfg, new Date("2026-12-30T02:00:00Z"));

  const ok = await verifyStaticLoginCredentials("admin", today.password, cfg, now);
  assert.equal(ok.valid, true);

  const wrongDay = await verifyStaticLoginCredentials("admin", yesterday.password, cfg, now);
  assert.equal(wrongDay.valid, false);

  const wrongUser = await verifyStaticLoginCredentials("guest", today.password, cfg, now);
  assert.equal(wrongUser.valid, false);
});

test("staticAuth: signed session cookie verifies on same day and expires on next day or tampering", async () => {
  const cfg = getStaticAuthConfig({
    STATIC_AUTH_USERNAME: "admin",
    STATIC_AUTH_SALT: "unit-test-salt-session-999",
    STATIC_AUTH_TZ: "Asia/Kuala_Lumpur",
  });

  const day1 = new Date("2026-12-31T02:00:00Z");
  const day2 = new Date("2027-01-01T02:00:00Z");
  const daily = await generateDailyPassword(cfg, day1);
  const token = await createStaticSessionToken(
    cfg.username,
    daily.targetDatePlusOne,
    cfg,
    Math.floor(day1.getTime() / 1000)
  );

  const valid = await verifyStaticSessionToken(token, cfg, day1);
  assert.ok(valid);
  assert.equal(valid?.u, "admin");

  // Tampered token fails
  const tampered = await verifyStaticSessionToken(`${token}x`, cfg, day1);
  assert.equal(tampered, null);

  // Next day automatically invalidates previous day's session
  const nextDay = await verifyStaticSessionToken(token, cfg, day2);
  assert.equal(nextDay, null);
});
