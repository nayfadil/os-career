# OS Career: End-to-End Test Report (v0.5.1)

**Date:** 28 December 2026  
**Branch:** `feat/role-aware-radar`  
**Build & Test Commands Executed:**
- `pnpm lint` (`eslint src tests`): **PASS** (0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (0 errors)
- `pnpm test` (`node --test tests/*.test.ts`): **PASS** (**24 / 24 passed, 0 failed, 0 warnings**)
- `pnpm build` (`next build`): **PASS** (Next.js 15.5.31 production build succeeded with 0 errors, 0 warnings)

---

## 1. End-to-End Scenario Matrix (E01 to E25)

| ID | Scenario | Verification Method | Status | Observed Evidence |
|---|---|---|---|---|
| **E01** | Configure a new professional profile | Automated (`v0.5.1.e2e.test.ts`) + Browser (`/profile`) | **PASS** | Incomplete profile banner listed missing fields; adding confirmed evidence bumped Rev 1 -> Rev 2 and cleared banner. |
| **E02** | Export a profile for Heca | Automated + Browser (`/profile`) | **PASS** | `Copy for Heca` preview included role, targets, skills, confirmed evidence, revision, and optional compensation; clipboard copy succeeded. |
| **E03** | Generate a Job Discovery Prompt | Automated + Browser (`/profile`, `/sources`) | **PASS** | Preview included 7-day Gmail alerts, LinkedIn/JobStreet/Indeed/Glassdoor/recruiters, PRD weights, `schemaVersion: 1`, no-apply and no-inbox-edit guardrails. |
| **E04** | Import a valid job discovery JSON | Automated + Browser (`/sources`) | **PASS** | Preview showed `New: 2`; commit saved 2 real jobs and updated counts cleanly. |
| **E05** | Reimport identical vacancies | Automated (`R02`, `v0.5.0`) + Browser (v0.4/v0.5 QA) | **PASS** | Replay showed `Unchanged` with 0 duplicate jobs and 0 duplicate stage history events. |
| **E06** | Reject malformed imports safely | Automated (`R06`) | **PASS** | Invalid JSON, ID/URL conflicts, and bad TSV rows blocked commit (`canCommit: false`) without mutating state. |
| **E07** | Review recommended and excluded vacancies | Automated (`v0.5.0`) + Browser (`/opportunities`) | **PASS** | `Recommended (1)` showed `Lead Java Engineer`; `Excluded from Recommended: Outside target role (1)` explained `Finance Analyst` exclusion; `All jobs` showed both. |
| **E08** | Shortlist an opportunity | Automated + Browser | **PASS** | Shortlist toggled stage and updated pipeline counts and stage history. |
| **E09** | Mark an opportunity as applied | Automated (`E08-E11`) | **PASS** | Stage transitioned to `applied`, logged history event, and incremented `Manual applications (real)`. |
| **E10** | Schedule an interview and follow-up | Automated (`E08-E11`, `R10`) + Browser | **PASS** | Follow-up date persisted (`2026-12-30`), timezone overdue rollover verified in `Asia/Kuala_Lumpur`. |
| **E11** | Update an opportunity to offer stage | Automated + Browser (`/opportunities`, `/applications`) | **PASS** | Stage moved to `Offer`, card appeared in `Offer (1)` on `/applications`, and Pilot Dashboard showed `Offers received (real): 1`. |
| **E12** | Record relevance feedback | Automated + Browser | **PASS** | Marked `Relevant` in modal; persisted across reload; optional `FeedbackReason` supported for `Not relevant`. |
| **E13** | Verify frozen recommendation integrity | Automated (`R11`, `v0.5.0` Case 5) + Browser | **PASS** | `Freeze eligible top roles` froze only qualified real roles; existing cohort of 8 (including legacy off-target role) remained untouched when appending 2 new qualifying roles. |
| **E14** | Validate time-saving calculations | Automated (`E14`) + Browser (`/sources`, `/`) | **PASS** | Zero baseline -> `Awaiting data`; 20m/10j manual vs 12m/12j assisted -> `50% time saved` (`Target achieved`); 10m/10j manual vs 15m/10j assisted -> `-50%` (`Below target`). |
| **E15** | Validate job discovery metrics | Automated (`E15`) + Browser (`/sources`, `/`) | **PASS** | Logged `5` alert emails, `8` extracted, `7` confirmed (`87.5%`), `1` duplicate; `public_discovery` batches verified excluded from email count. |
| **E16** | Update profile and verify stale analysis | Automated (`R05`, `E16`) | **PASS** | Profile revision bump marked all scored jobs `stale: true` and kept them out of `Strong fit`. |
| **E17** | Reassess an opportunity | Automated (`R05`, `E17`) + Browser (`JobDetailModal`) | **PASS** | `Re-analyze with Heca` prompt generated for provisional/stale role; importing updated Rev 2 JSON cleared stale on that job only and preserved prior score in `analysisHistory`. |
| **E18** | Export a workspace backup | Automated (`R07`, `E18`) + Browser (`/sources`) | **PASS** | Downloaded `os-career-backup-2026-12-28.json` (6,098 bytes) and updated `Last backup:` timestamp. |
| **E19** | Restore a workspace backup | Automated (`R07`, `E19`) | **PASS** | Restored `backupVersion: 2` into fresh isolated storage with full fidelity (`lastBackupAt`, stage, notes, history, trial data, 0 samples reintroduced). Browser `<input type="file">` picker blocked by remote sandbox (see note below). |
| **E20** | Refresh browser and verify persistence | Automated (`E20`) + Browser (v0.5 QA) | **PASS** | Reloading persisted feedback, stage changes, frozen cohort, and cleared workspace state. |
| **E21** | Validate mobile responsiveness | Browser (`390x844` on `/` and `/sources`) | **PASS** | 0 console errors, 0 horizontal overflow (`375px <= 390px`), Pilot Dashboard stacked cleanly in 1 column, mobile `Menu`/`Close` drawer worked. |
| **E22** | Verify removal of sample records | Automated (`R01`) + Browser (`/sources`) | **PASS** | `Start personal trial` removed 6 sample jobs while preserving real records and profile. |
| **E23** | Verify recovery from invalid backup | Automated (`R08`) | **PASS** | Malformed JSON and job-only batch rejected in restore; simulated write failure preserved last good persisted state; corrupt read preserved raw payload without loading sample data. |
| **E24** | Verify privacy of exported Heca prompts | Automated (`E01/E02/E03/E24`, `R09`) + Browser | **PASS** | Private profile notes, job notes, and unconfirmed sample evidence items excluded from both `Copy for Heca` and `Copy Job Discovery Prompt`. |
| **E25** | Complete a simulated daily workflow | Automated (`E25`) + Browser (`/profile` -> `/sources` -> `/opportunities` -> `/applications` -> `/`) | **PASS** | Completed full 8/8 pilot checklist flow end-to-end with 0 console errors and restored clean demo state afterward. |

---

## 2. Reference 13-Job Pilot Dataset Validation (Isolated `/tmp`, Deleted After Check)

- **13 unique vacancies imported**, **0 duplicates on replay** (`13 unchanged`).
- **4 target roles** (`Engineering Manager, Unified API`, `Lead Java Engineer`, `Lead Software Engineer, Customer Data Platform`, `Engineering Manager, Consumer Experience`).
- **3 adjacent recommended roles** (`Senior Full Stack Engineer` x2, `Senior Backend Developer`).
- **7 total recommendations** (`7/10 collected`, not forced to 10).
- **6 excluded opportunities** (`3` outside target: Finance Analyst, Waste Data Coordinator, Duty Engineer; `1` uncertain: Head of Security & Compliance; `1` low-priority adjacent Staff SWE; `1` ineligible).

---

## 3. Sandbox / Untested Notes

- **Browser file-picker `<input type="file">` upload (E19 UI trigger):** Blocked by the remote browser sandbox (`browser_sandbox/uploads` unavailable). The underlying `parseAndPreviewBackup` and `restoreWorkspaceBackup` logic passed 100% in automated unit tests (`R07`, `R08`, `E19`). Manual file-picker restore in the owner's local browser is recommended as a 30-second smoke test.
- **Real-world Phase 5 pilot metrics:** Not executed; requires 2 to 4 weeks of real owner usage.
