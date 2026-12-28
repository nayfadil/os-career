# OS Career: Implementation Report (v0.5.0)

**Date:** 28 December 2026  
**Branch:** `feat/role-aware-radar` (branched from `main` at `1fd4a8c`, which includes merged PR #1)  
**Status:** Local implementation and Phase 1 to 4 verification complete (not pushed, merged, or deployed)  
**Dependency note:** PR #1 (`1fd4a8c`: *Preserve Glassdoor job links and flag future profile revisions*) was already merged on `origin/main` before branching. All v0.5 changes sit cleanly on top without altering PR #1's URL sanitization or profile-revision mismatch behavior, and PR #1's tests (`tests/listingIdentity.test.ts`) continue to pass.

---

## 1. Features Implemented

1. **Occupation-aware job classification (`src/lib/roleClassifier.ts`):**
   - Pure, deterministic classifier (`classifyJobRole`) reading `CandidateProfile.roles` and normalizing case, punctuation, hyphens, and common title variants.
   - Classifies jobs into four explainable levels: `target`, `adjacent`, `uncertain`, and `outside`, using word-boundary and phrase checks across job title, summary, and requirement labels.
   - Distinguishes software leadership and backend/platform/data engineering from non-software occupations (finance/business analysts, hotel/facilities maintenance engineers, waste/environmental/admin coordinators) without keying on company names, pilot IDs, or exact test listings.
   - Respects non-software profiles (e.g., an explicit Finance Analyst profile aligns with analyst roles and excludes backend roles) and falls back cleanly to legacy ranking when `profile.roles` is blank or unsupported.
2. **Shared profile-based recommendation selector (`selectRecommendations` in `src/lib/roleClassifier.ts`):**
   - Single shared selector used identically by Opportunity Radar and `collectFrozenTopTen`.
   - Leaves imported `score`, `coverage`, `eligibility`, and `getDecisionBand` completely untouched; treats role alignment as a separate dimension.
   - For configured profiles, recommends only `target` (first) and `adjacent` (second) jobs in `strong` or `review` bands, preserving the existing `compareJobsByRank` comparator within each group with stable `job.id` as the final tie-breaker.
   - Reuses all existing exclusions (`sample_record`, `closed_stage`, `ineligible`, `already_rated`, `low_priority`, `unassessed_or_stale`, `outside_target`, `uncertain_role`) and computes excluded counts by reason.
3. **Recommended and All jobs views (`src/app/opportunities/page.tsx`):**
   - Added accessible `Recommended (N)` and `All jobs (M)` tabs (`role="tablist"` / `role="tab"`, `>= 44px` height), excluded counts summary by reason, `"Inspect in All jobs"` shortcut, and an unconfigured-profile banner pointing to `/profile`.
   - Preserved search, fit-band/stage/quality filters, sort, detail modal, follow-ups, application tracking, and deep-linking from Overview (`/opportunities?cohort=unrated`) so existing frozen items are never hidden.
4. **Explainable matching decisions (`src/app/opportunities/page.tsx`, `src/components/JobDetailModal.tsx`):**
   - Displays role alignment badges (`Target role`, `Adjacent role`, `Uncertain role`, `Outside target`) and a concise one-line fit or exclusion reason on every Radar card and in `JobDetailModal`.
   - Labels unversioned or partial scores as `Provisional score (unversioned)` without inventing a profile revision, and points users to `Career Profile -> Copy for Heca` for verified reassessment.
5. **Trial measurement integrity (`src/lib/trialMetrics.ts`, `src/context/WorkspaceContext.tsx`):**
   - Updated `collectFrozenTopTen` to use the active `CandidateProfile` and `selectRecommendations` at capture time while preserving backward compatibility for legacy numeric-revision callers.
   - Preserves all existing frozen snapshot fields (`rank`, `decisionBand`, `score`, `quality`, `profileRevision`, `frozenAt`) across reloads, profile edits, feedback, enrichment, and restore. Appends only distinct qualified jobs up to 10 without forcing 10 when fewer qualify.
   - Keeps `Collected`, `Rated`, and `Relevant` counts distinct in the UI and leaves time-saving math untouched.
6. **Backward-compatible JSON imports:**
   - `schemaVersion: 1` JSON imports, TSV paste, and `backupVersion: 2` / v0.3.0 workspace backups continue working unchanged with no storage migration required. Role labels are derived locally on read.

---

## 2. Files Changed

- `src/lib/roleClassifier.ts` (new): Pure occupation classifier and shared `selectRecommendations` selector.
- `src/lib/trialMetrics.ts` (modified): Wired `collectFrozenTopTen` to `selectRecommendations` while preserving existing frozen cohorts and backward-compatible signature.
- `src/context/WorkspaceContext.tsx` (modified): Passed `prev.profile` into `collectFrozenTopTen`.
- `src/app/opportunities/page.tsx` (modified): Added `Recommended` and `All jobs` views, excluded-by-reason summary, role alignment badges, provisional score badges, unconfigured-profile guidance, and `?cohort=unrated` deep-link handling.
- `src/components/JobDetailModal.tsx` (modified): Added role alignment badge/reason, `Provisional score (unversioned)` badge, and `Career Profile -> Copy for Heca` link.
- `src/app/globals.css` (modified): Added accessible `.view-tabs`, `.view-tab`, `.view-tab-active`, and `.excluded-summary` styles.
- `src/components/AppShell.tsx` (modified): Updated footer version string to `v0.5.0`.
- `package.json` (modified): Bumped version to `0.5.0`.
- `tests/v0.5.0.roleAware.test.ts` (new): Automated regression tests covering all 7 Phase 4 synthetic and metrics cases.
- `docs/Implementation-Report-v0.5.0.md` (new): This implementation and QA report.

---

## 3. Architecture Decisions

- **Separate dimension from `getDecisionBand`:** Keeping `getDecisionBand` untouched guarantees that eligibility, coverage (`>= 70`), quality (`full`), and score (`>= 80`) invariants remain identical to v0.4.0 while occupation alignment layers cleanly on top.
- **No storage schema migration:** Role alignment (`target`, `adjacent`, `uncertain`, `outside`) and provisional status are derived deterministically at runtime from `CandidateProfile.roles` and job fields, preserving 100% compatibility with existing localStorage workspaces and backups.
- **Single source of truth for recommendations:** Routing both Opportunity Radar's `Recommended` tab and `collectFrozenTopTen` through `selectRecommendations` eliminates drift between what the user sees as recommended and what enters the frozen trial cohort.
- **General word-boundary rules:** Occupation matching uses normalized word boundaries and domain-agnostic families rather than hardcoded company names or Java-only global rules, so switching `CandidateProfile.roles` to `Finance Analyst` flips alignment cleanly.

---

## 4. Before and After Matching Results

### A. Synthetic 8-Job Group (3 target, 2 adjacent, 1 uncertain, 2 outside; all fresh review-band)
- **Before (v0.4 legacy ranking):** All 8 jobs qualified and filled 8/10 frozen slots, including `Finance Analyst` (score 96) and `Waste Data Coordinator` (score 89).
- **After (v0.5 occupation-aware selector):** **5 recommended and frozen** (`Lead Java Engineer`, `Engineering Manager`, `Backend Technical Lead`, `Senior Backend Developer`, `Staff Software Engineer`), **8 visible in All jobs**. Excluded: `Outside target role (2)` (`Finance Analyst`, `Waste Data Coordinator`) and `Uncertain role (1)` (`Team Lead`).

### B. Disposable 13-Job Pilot Validation (run in `/tmp`, removed after check, never committed)
Tested against the stated profile (`Technical Lead, Lead Backend Engineer, Engineering Manager`, Revision 1):
- **Import & Replay:** First import: `13 new, 0 changed, 0 rejected, 0 conflict`. Replay: `0 new, 0 changed, 13 unchanged`.
- **Before (v0.4 legacy numeric capture):** Froze **10/10** roles, including low-priority off-target roles at ranks 9 and 10 (`Analyst, Finance Solutions Excellence` at 59.74 and `Waste Data Digitalization and Interoperability Coordinator` at 37.89) plus a low-priority Staff role at rank 8 (63.67).
- **After (v0.5 occupation-aware selector):** **7 recommended and 7/10 collected** (does not force 10):
  - 4 `target` software leadership roles (`Engineering Manager, Unified API`, `Lead Java Engineer`, `Lead Software Engineer, Customer Data Platform`, `Engineering Manager, Consumer Experience`)
  - 3 `adjacent` senior engineering roles (`Senior Full Stack Engineer` x2, `Senior Backend Developer`)
  - All 7 labeled `Provisional score` because the pilot file carries no confirmed `profileRevision`.
- **Excluded (6 roles, all accessible in All jobs with reasons):**
  - `Outside target role (3)` + `Low priority score`: `Analyst, Finance Solutions Excellence`, `Waste Data Digitalization and Interoperability Coordinator`, `Duty Engineer`.
  - `Uncertain role (1)` + `Low priority score`: `Head of Security & Compliance`.
  - `Low priority score (1)` (adjacent): `Staff Software Engineer - New Markets Singapore/SEA` (63.67).
  - `Ineligible (1)` (adjacent): `Senior Software Engineer | AI Agents & Cloud Platform`.

---

## 5. Test Results

| Command / Check | Result | Details |
|---|---|---|
| `pnpm test` (`node --test tests/*.test.ts`) | **PASS (20/20)** | `listingIdentity.test.ts` (2/2), `v0.4.0.regression.test.ts` (11/11), `v0.5.0.roleAware.test.ts` (7/7), `0` failures (`380.4ms`). |
| `pnpm typecheck` (`tsc --noEmit`) | **PASS** | `0` TypeScript errors. |
| `pnpm build` (`next build`) | **PASS** | Next.js 15.5.31 production build succeeded across all 5 routes + `/icon.svg`. |
| `rg "—" src/` | **PASS** | `0` em dashes in source. |
| Browser Smoke QA (`1280x800` desktop) | **PASS** | Verified both unconfigured-profile legacy fallback (`Clear workspace` -> banner + 4 legacy recommendations) and configured-profile filtering (`Start personal trial` -> `Recommended (2)`, `Excluded: Outside target role (2)`, `2/10 collected`, `All jobs (4)` with `Outside target` badges, `Review fit` modal showing role alignment + `Provisional score (unversioned)` + `Escape` close, reload persistence). `0` app console errors. |
| Browser Smoke QA (`390x844` mobile) | **PASS** | Verified `/opportunities` and `/`: `0` console errors, `0` horizontal overflow (`375px` width), `Recommended` and `All jobs` tabs wrapped cleanly, `Menu`/`Close` drawer worked cleanly. |

---

## 6. Remaining Issues & Untested Behavior

- **Lint script (`pnpm lint`):** Not run because ESLint is not configured in this repository (`next lint` prompts interactively on first run when no `.eslintrc` exists). TypeScript strict checking (`pnpm typecheck`) and production compilation (`pnpm build`) both passed cleanly.
- **Browser `<input type="file">` backup restore:** The remote browser sandbox does not expose `browser_sandbox/uploads` for file-picker dialogs; backup/restore logic is verified via automated unit tests (`R07`, `R08`) and direct JSON paste in the browser.
- **Node test warning:** `node --test` prints a benign `MODULE_TYPELESS_PACKAGE_JSON` warning because `package.json` omits `"type": "module"`.
- **Real-world Phase 5 pilot:** Not started; all trial decision targets remain `Awaiting data`.

---

## 7. Instructions for Manual Validation (Owner Walkthrough) & Rollback

### Owner Walkthrough
1. Start the app locally (`pnpm dev` or `pnpm start`) in a disposable browser profile (keep any existing live trial workspace untouched).
2. Open **Career Profile** (`/profile`), verify your `Target roles` and `Verified evidence`, and click **Copy for Heca** to review the redacted snapshot and current `Profile revision`.
3. Open **Sources & Import** (`/sources`), click **Configure and start personal trial** -> **Confirm and start trial** to clear starter sample jobs while keeping your profile.
4. Import a real or synthetic `schemaVersion: 1` batch via **Preview import** -> **Commit import**.
5. Open **Opportunity Radar** (`/opportunities`):
   - Confirm **Recommended** shows only target and adjacent roles in `Strong` or `Review` bands.
   - Click **Freeze eligible top roles** to capture qualified recommendations into your top-10 cohort.
   - Switch to **All jobs** to inspect excluded roles and their one-line reasons, and open **Review fit** to confirm role alignment and provisional-score notices.
6. Test **Workspace backup and restore** on `/sources` by downloading a backup, clearing the workspace, and restoring from the downloaded file.

### Rollback Steps
Because all work is isolated on local branch `feat/role-aware-radar` and has not been pushed or merged:
```bash
git checkout main
git branch -D feat/role-aware-radar
```

---

## 8. Recommendations for the Next Release (v0.6)

1. **Add ESLint flat config (`eslint.config.mjs`)** so `pnpm lint` runs non-interactively in CI and local checks.
2. **Add an inline "Confirm / Re-score" workflow cue** in Radar for provisional scores once the owner completes their first revisioned Heca batch in Phase 5.
3. **Evaluate Phase 5 real-world pilot metrics** (20 to 50 authorized alert emails over 2 to 4 weeks) before deciding whether to invest in Phase C (Spring Boot + PostgreSQL backend) or keep the local-first architecture.
