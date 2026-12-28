# OS Career: Phase 5 Personal Pilot Readiness

**Release:** v0.5.1  
**Date:** 28 December 2026  
**Overall Engineering Verdict:** **READY FOR PERSONAL PILOT**  
**Real-World Product Validation Verdict:** **AWAITING REAL USER DATA**

---

## 1. Readiness Scorecard

| Category | Status | Evidence & Notes |
|---|---|---|
| **1. Functional MVP** | **PASS** | All 5 routes, Career Profile + completeness guidance, 8-step onboarding checklist, Heca `Copy for Heca` + `Copy Job Discovery Prompt`, JSON/TSV preview & commit, occupation-aware Radar (`Recommended` / `All jobs`), full 10-stage Application tracker, and `Re-analyze with Heca` work end-to-end. |
| **2. Technical readiness** | **PASS** | `pnpm lint` (0 errors, 0 warnings), `pnpm typecheck` (0 errors), `pnpm test` (24/24 PASS, 0 module warnings), `pnpm build` (clean Next.js 15.5.31 static/production build), Desktop & Mobile browser QA (0 console errors, 0 overflow). |
| **3. Personal usage readiness** | **PASS** | Clear daily triage workflow, dismissible onboarding checklist, explicit `Sample data active` badge, safe `Start personal trial` flow removing samples without touching real jobs, and `Asia/Kuala_Lumpur` local follow-up dates. |
| **4. Data safety readiness** | **PASS** | Versioned `backupVersion: 2` export/restore with preview, `lastBackupAt` indicator + 7-day backup reminder, job-only rejection in restore, safe parse/write failure recovery, HTTPS URL token stripping, and strict exclusion of private notes and unconfirmed sample evidence from Heca prompts. |
| **5. Phase 5 measurement readiness** | **PASS** | Immutable frozen top-10 cohort (`Collected / Rated / Relevant`), manual vs assisted time-saving calculator (handling zero baselines and negative time savings), email-alert vs public-discovery separation, duplicate tracking, and full Pilot Dashboard on `/`. |
| **6. Real-world product validation** | **AWAITING REAL USER DATA** | 0 real authorized job alert emails evaluated in a live pilot so far. Synthetic tests verify software behavior only and never substitute for real pilot results. |

---

## 2. Real-World Pilot Exit Criteria (Owner Execution)

To evaluate **Go / Iterate / Hold / Stop** after 2 to 4 weeks of real use:
- **Sample volume:** 20 to 50 real authorized job alert emails (counted separately from public job discoveries).
- **Recommendation relevance:** At least **8/10** rated `Relevant` among the frozen top-10 cohort, with **all 10 rated** (`Awaiting data` / `In progress` until 10/10 rated).
- **Time savings:** At least **50%** time saved per reviewed job (`(1 - assisted min/job / manual min/job) * 100`), including Heca preparation, corrections, and import time, compared against a positive manual baseline.
- **Safety:** **Zero** verified privacy leaks, data loss incidents, or unintended external actions.

---

## 3. Pilot Safety Rules

1. Run the pilot on a trusted single-user device in a dedicated browser profile.
2. Never paste passwords, session cookies, raw email bodies, or full private CV files into OS Career.
3. Download a workspace backup on `/sources` at least once per week (local browser storage is device-specific).
4. Never automate job applications; always review evidence and apply manually on the employer's official site.
