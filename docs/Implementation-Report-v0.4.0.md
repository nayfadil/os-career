# OS Career: Implementation Report (v0.4.0)

**Date:** 28 December 2026  
**Version:** 0.4.0 (Personal MVP engineering gate)  
**Owner:** Ibnu Fadyla  
**Workspace:** `/home/antigravity/os-career` (local directory, not a git repository; no commit hash recorded)  
**Source specifications:** `OS-Career-v0.4.0-Implementation.md`, `OS-Career-v0.4.0-QA.json`, `PRD.md` (v0.2), `Brand-Identity.md` (v0.2), `Implementation-Report.md` (v0.3.0)

---

## 1. Executive Summary & Engineering Gate Status

- **Engineering Gate:** **PASS (Ready for controlled personal pilot).** All three P0 work packages (PR 1, PR 2, PR 3), automated regression tests (`R01` through `R11`), TypeScript strict check, production build, and live browser QA (`R12` + E2E) passed with zero console errors and zero horizontal overflow.
- **Real-World Pilot Status:** **Not started (Awaiting real data).** No real job alerts have been evaluated yet. All pilot decision metrics remain `Awaiting data`. Synthetic fixtures (`OS-Career-v0.4.0-QA.json` and starter sample jobs) were used strictly for engineering regression testing and are excluded from trial metrics.
- **Preserved Constraints:** Existing five routes (`/`, `/opportunities`, `/applications`, `/profile`, `/sources`), `Plus Jakarta Sans` text-first design, WCAG AA + 1.4.11 contrast tokens, backward compatibility with `schemaVersion: 1` job imports and v0.3.0 workspace exports, and strict Phase A/B scope (no Phase C backend, no Phase D SaaS/billing, no automated applying).

---

## 2. Implemented Features (P0 Work Packages)

### WP1: Workspace Protection and Recovery
- **Versioned backup & restore (`src/lib/storage.ts`, `src/app/sources/page.tsx`):**
  - Added `WorkspaceBackupEnvelope` (`backupVersion: 2`, `kind: "os-career-workspace-backup"`) capturing profile, profile revision, timezone, verified evidence, all jobs, stage history, notes, follow-ups, feedback, feedback reasons, analysis history, and trial records.
  - Backward-compatible restore accepts both `backupVersion: 2` envelopes and v0.3.0 exports (`{ schemaVersion: 1, profile, jobs }`), while explicitly rejecting job-only batches so a job import can never replace a workspace.
  - Restore UI displays a complete preview (candidate name, profile revision, timestamp, real vs sample job counts, evidence count, stage event count, trial counts), offers an inline `Export current workspace first` action, and requires `Confirm restore` (or `Cancel`).
- **Safe failure & recovery (`src/lib/storage.ts`, `src/context/WorkspaceContext.tsx`, `src/components/AppShell.tsx`):**
  - On `localStorage` parse failure at startup, preserves the raw stored payload without overwriting storage or silently loading sample data over it, and surfaces recovery actions (`Download raw stored data`, `Export current backup`, `Open Restore in Sources`).
  - On `localStorage` quota/write failure, keeps the last good persisted workspace intact and alerts the user to export a backup.
- **Start personal trial (`src/app/sources/page.tsx`):**
  - Previews exact sample jobs to be removed while preserving all real jobs, separately inspects sample profile facts and sample evidence items (allowing the candidate to confirm or clear them), and requires explicit confirmation.
- **Individual removal & Clear workspace vs Reset demo (`src/components/JobDetailModal.tsx`, `src/app/sources/page.tsx`):**
  - Added `Remove job` inside `JobDetailModal` with an inline impact preview (stage, stage event count, notes, follow-up date, frozen cohort membership) and explicit confirmation.
  - Separated `Clear workspace` (sets `cleared: true` and removes legacy keys `os-career-prototype-v1` and `nukta-career-prototype-v1` so refreshing stays empty) from `Reset demo` (restores starter sample data).

### WP2: Reliable Heca Imports and Profile Versioning
- **Non-mutating import preview (`src/lib/jobService.ts`, `src/app/sources/page.tsx`):**
  - `previewFlexibleImport` validates JSON (`schemaVersion: 1`, `jobs[]`, cap 1,000) and Google Sheets TSV rows before commit, displaying `New`, `Changed`, `Unchanged`, `Rejected`, and `Conflict` counts with 1-based row numbers and specific reasons.
  - Blocks commit whenever rejected or conflicting rows exist, while keeping the raw input in memory for immediate correction.
- **Deterministic identity, conflict detection, and URL fallback (`src/lib/jobService.ts`):**
  - Resolves identity by `source + stable id` (or exact `id`) first, then canonical sanitized HTTPS `url`. Flags a blocking `conflict` if one row points to two distinct existing jobs or duplicates an ID/URL within the same batch. Never merges by job title alone.
  - Preserves job-identifying URL query parameters (`jobId`, `jobid`, `job_id`, `gh_jid`, `id`, `jk`, `vjk`, `currentJobId`, `reqId`, `postingId`), strips tracking/auth parameters, rejects non-HTTPS or credentialed links, and flags `urlFallbackWarning` when stripping leaves only a generic listing path.
- **Profile versioning, enrichment, and analysis history (`src/types/career.ts`, `src/lib/jobService.ts`, `src/components/JobDetailModal.tsx`, `src/app/profile/page.tsx`):**
  - Added `profile.revision` (increments on meaningful profile or verified evidence edits, marking scored jobs `stale`).
  - Preserves user `stage`, `stageHistory`, `notes`, `followUp`, `feedback`, and `feedbackReason` on every enrichment; appends replaced scores into `analysisHistory`; keeps unchanged replays from clearing `stale` or duplicating history.
  - For legacy/unversioned stale analyses, `JobDetailModal` provides `Confirm analysis for Profile Rev N` so the user explicitly confirms which profile revision was used before clearing stale status.
  - Enforces strict PRD decision band boundaries (`ineligible` always wins; `Strong fit` requires `full` quality, `eligible`, `!stale`, `coverage >= 70`, and `score >= 80`).
- **Redacted "Copy for Heca" (`src/lib/jobService.ts`, `src/components/JobDetailModal.tsx`, `src/app/profile/page.tsx`):**
  - Previews only candidate-approved profile facts, verified evidence, current profile revision, selected job requirements, and the PRD rubric; excludes private profile notes, job working notes, raw email text, and contact details.

### WP3: Personal MVP Validation and Performance Measurement
- **Trial metrics engine (`src/lib/trialMetrics.ts`):**
  - **Batch tracking (`/sources`):** Optional batch metadata on commit records alert emails examined, extracted links, manually confirmed correct links, deduplicated real role IDs, and first-seen description quality per role.
  - **Frozen top-10 cohort (`/opportunities`):** `collectFrozenTopTen` freezes up to the first 10 distinct ranked real recommendations before feedback (excluding samples, duplicates, previously rated roles, and ineligible roles). Frozen entries are immutable and never silently replaced when rankings change or roles are rated irrelevant.
  - **Relevance feedback with optional reason (`JobDetailModal.tsx`, `/`):** Added optional `FeedbackReason` (`Wrong role`, `Location or work mode`, `Missing evidence`, `Expired or closed`, `Compensation`, `Other`) kept separate from model score. Overview links directly to unrated frozen roles.
  - **Review time logging (`/sources`):** Logs manual baseline and assisted review sessions (minutes + unique jobs reviewed) to compute `1 - (assisted min/job) / (manual min/job)` with a strict zero-baseline guard (returns `Awaiting data` instead of a percentage when baseline is missing).
  - **Local timezone follow-ups (`src/lib/jobService.ts`, `src/app/profile/page.tsx`):** Defaults to `Asia/Kuala_Lumpur` (configurable in Career Profile). Stores event timestamps in UTC ISO while evaluating `Due today` vs `Overdue` on local calendar days.
  - **Redacted trial summary export (`/sources`):** Exports metrics and frozen cohort ratings without private notes or raw job descriptions.

---

## 3. Verified Tests & Commands Executed

### Automated Verification
- **Command:** `pnpm test` (`node --test tests/*.test.ts`)
  - **Result:** **11 / 11 PASS** (`R01` through `R11`, `0` failed, `319.8ms`), executed directly against `docs/OS-Career-v0.4.0-QA.json` and isolated in-memory storage.
- **Command:** `pnpm typecheck` (`tsc --noEmit`)
  - **Result:** **PASS** (0 TypeScript errors).
- **Command:** `pnpm build` (`next build`)
  - **Result:** **PASS** (Next.js 15.5.31 production build succeeded for `/`, `/opportunities`, `/applications`, `/profile`, `/sources`, `/icon.svg`).
- **Command:** `rg "—" src/`
  - **Result:** **PASS** (0 em dashes in source).

### Release Test Matrix (`R01` to `R12`)

| Test | Verification Method | Result | Evidence |
|---|---|---|---|
| **R01** | Automated (`pnpm test`) | **PASS** | Mixed demo + real workspace removes sample jobs while preserving real job `real-1`; trial cohort excludes fixtures. |
| **R02** | Automated + Live Browser (`/sources`) | **PASS** | Importing `OS-Career-v0.4.0-QA.json` twice yielded `6 added`, then `0 added, 0 updated, 6 unchanged` with 0 duplicate stage events. |
| **R03** | Automated + Live Browser (`/opportunities`) | **PASS** | Only `qa-01` (`full`, `eligible`, `80`, `70`) entered `Ready to prioritize (1)` (`Strong fit`); `qa-02`..`qa-06` stayed out of Strong fit. |
| **R04** | Automated (`pnpm test`) | **PASS** | Shortlisting `qa-01`, adding notes, follow-up, and feedback, then enriching preserved all user fields, event order, and appended prior score (`80`) to `analysisHistory`. |
| **R05** | Automated (`pnpm test`) | **PASS** | Incrementing to Profile Rev 2 marked scored jobs stale; replaying old batch kept stale; importing Rev 2 analysis for `qa-01` cleared only `qa-01`. |
| **R06** | Automated (`pnpm test`) | **PASS** | Malformed JSON, ID/URL conflict (`qa-01` ID + `qa-02` URL), and bad TSV row all blocked commit (`canCommit: false`) without mutating state. |
| **R07** | Automated (`pnpm test`) | **PASS** | Exported `backupVersion: 2` envelope restored into fresh storage and reloaded with equivalent records and 0 samples reintroduced. |
| **R08** | Automated + Live Browser (`/sources`) | **PASS** | Malformed backup and job-only file rejected in restore; simulated quota write failure preserved last good workspace; corrupt read preserved raw payload without loading sample data; `Clear workspace` removed legacy keys and stayed empty after browser reload. |
| **R09** | Automated + Live Browser (`/opportunities`, `/profile`) | **PASS** | Tracking/auth params stripped (`token`, `auth`, `utm_source`), generic path fallback flagged, `javascript:`/`http:`/credentialed URLs rejected, and `Copy for Heca` excluded private notes. |
| **R10** | Automated (`pnpm test`) | **PASS** | Crossing local midnight in `Asia/Kuala_Lumpur` (`15:59Z` -> `16:01Z`) flipped `2026-12-28` from not overdue to overdue; closed (`rejected`) job excluded from active overdue count. |
| **R11** | Automated + Live Browser (`/sources`) | **PASS** | 8 relevant + 2 unrated = pending; 8 relevant + 2 irrelevant = `8/10 relevant` with immutable cohort after score changes; 20m/10j manual + 12m/12j assisted = `50% time saved` verified in both unit test and live UI. |
| **R12** | Live Browser (`http://localhost:3000`) | **PASS** | Exercised all 5 routes at `1280x800`, `820x900`, and `390x844`: **0 console errors**, **0 document or sidebar horizontal overflow**, mobile `Menu`/`Close` drawer worked cleanly, and `Escape` closed modal and returned focus to `Review fit`. |

---

## 4. Remaining Defects & Known Limitations

1. **Browser file-input upload path in sandbox:** During automated browser QA, `<input type="file">` upload was cancelled by the remote browser sandbox (`browser_sandbox/uploads` unavailable). The exact same underlying `previewFlexibleImport` and `parseAndPreviewBackup` code paths were verified via direct JSON paste in the live browser and via automated unit tests (`R02`, `R07`, `R08`). Manual file-picker smoke testing on the candidate's local browser is still recommended on Day 1 of the pilot.
2. **Node test runner warning:** `pnpm test` (`node --test tests/*.test.ts`) passes 11/11 tests cleanly but prints a benign `MODULE_TYPELESS_PACKAGE_JSON` warning because `package.json` does not set `"type": "module"`.
3. **Field performance metrics:** Core Web Vitals (LCP, INP, CLS at p75) are field metrics and were not measured.
4. **No git repository attached:** `/home/antigravity/os-career` is currently a local workspace directory without `.git` history; initialize a repository or connect one in project settings before starting Phase C.

---

## 5. Real-World Personal MVP Validation Results

**Status: Not started (0 real alert emails evaluated).** Do not treat synthetic `R01` through `R12` regression passes as pilot validation.

| Measure | Target (Proposed) | Current Real-World Result | Status |
|---|---|---|---|
| **Relevance (frozen top 10)** | `>= 8/10` with all 10 rated | Awaiting data | Not started |
| **Time saved** | `>= 50%` with positive manual baseline | Awaiting data | Not started |
| **Extraction precision** | Report confirmed / extracted links | Awaiting data | Not started |
| **Detail coverage** | Full / partial / unavailable by source | Awaiting data | Not started |
| **Safety incidents** | `0` privacy, data loss, or unintended actions | Awaiting data (0 observed in engineering QA) | Not started |

---

## 6. Deferred Scope (Intentionally Not Built)

- **Phase C (Standalone Backend):** Spring Boot modular monolith, PostgreSQL, server-side authentication, and automated job-source connectors remain deferred until the 2 to 4 week personal pilot produces real Go/Iterate/Stop evidence.
- **Phase D (Commercial SaaS):** Multi-tenant accounts, billing, recruiter portals, and automated job submissions remain out of scope.
