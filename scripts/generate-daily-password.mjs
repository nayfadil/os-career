#!/usr/bin/env node
/**
 * OS Career Daily Dynamic Password Generator (date + 1)
 *
 * Automatically reads .env.local (and .env) if present in the project root so
 * it matches the exact STATIC_AUTH_USERNAME, STATIC_AUTH_SALT, and STATIC_AUTH_TZ
 * used by the Next.js server.
 *
 * Usage:
 *   pnpm gen:password
 *   pnpm gen:password -- --raw
 *   pnpm gen:password -- --date 2026-12-31
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

function loadDotEnvFile(filePath, targetEnv) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && !(key in targetEnv)) {
      targetEnv[key] = val;
    }
  }
}

// Respect shell environment first, then .env.local, then .env
const mergedEnv = { ...process.env };
loadDotEnvFile(path.join(projectRoot, ".env.local"), mergedEnv);
loadDotEnvFile(path.join(projectRoot, ".env"), mergedEnv);

const argv = process.argv.slice(2);
const rawOnly = argv.includes("--raw");
const dateFlagIdx = argv.indexOf("--date");
const overrideDate = dateFlagIdx !== -1 ? argv[dateFlagIdx + 1] : undefined;

const username = (mergedEnv.STATIC_AUTH_USERNAME || "").trim() || "admin";
const rawSalt = (mergedEnv.STATIC_AUTH_SALT || "").trim();
const usingDefaultSalt =
  !rawSalt || rawSalt === "change-this-to-your-private-static-auth-salt";
const salt = usingDefaultSalt ? "os-career-local-default-salt-change-me" : rawSalt;
const timeZone = (mergedEnv.STATIC_AUTH_TZ || "").trim() || "Asia/Kuala_Lumpur";

function formatDateInTimeZone(date, tz) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuala_Lumpur",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  }
}

function addDays(isoDate, days) {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    console.error(`Invalid --date value '${isoDate}'. Expected YYYY-MM-DD.`);
    process.exit(2);
  }
  const utc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  const y = String(utc.getUTCFullYear()).padStart(4, "0");
  const mo = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

const todayDate = overrideDate || formatDateInTimeZone(new Date(), timeZone);
const targetDatePlusOne = addDays(todayDate, 1);
const compactDate = targetDatePlusOne.replace(/-/g, "");

const enc = new TextEncoder();
const key = await globalThis.crypto.subtle.importKey(
  "raw",
  enc.encode(salt),
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign"]
);
const sigBuf = await globalThis.crypto.subtle.sign(
  "HMAC",
  key,
  enc.encode(`os-career-daily:${targetDatePlusOne}`)
);
const token = Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, "0"))
  .join("")
  .toUpperCase()
  .slice(0, 6);

const password = `OSC-${compactDate}-${token}`;

if (rawOnly) {
  console.log(password);
} else {
  console.log("OS Career Daily Static Login");
  console.log("----------------------------");
  console.log(`Timezone        : ${timeZone}`);
  console.log(`Today's Date    : ${todayDate}`);
  console.log(`Formula Date +1 : ${targetDatePlusOne}`);
  console.log(`Username        : ${username}`);
  console.log(`Today's Password: ${password}`);
  if (usingDefaultSalt) {
    console.log(
      "\nNote: Using default local dev salt. Set STATIC_AUTH_SALT in .env.local for your own private salt."
    );
  }
}
