# OS Career v0.7.0 End-to-End Test Report

**Executed:** 2026-12-29  
**Branch:** `feat/application-inbox-deepseek`  
**Target:** `http://localhost:3000` (Next.js 15.5.31 production build)  
**Data Policy:** 100% synthetic dummy data (`Alex Rivera`, `ApexPay Synthetic`, `CloudGrid Labs (Dummy)`, `Northstar Fintech`). Zero real mailbox access, zero live router calls, zero real personal data.

## 1. Automated Command Results

- `pnpm lint`: **PASS** (0 errors, 0 warnings)
- `pnpm typecheck`: **PASS** (0 errors)
- `pnpm test`: **PASS** (**56/56** unit tests passed, 0 failed)
- `pnpm build`: **PASS** (all routes compiled cleanly; `.next/static` bundle scan clean)
- `python3 scripts/run_e2e_v07_playwright.py`: **PASS** (**10/10** browser scenarios passed, 0 console errors, 0 uncaught page errors, 0 px horizontal overflow on `1280x800` and `390x844`)

## 2. Baseline E2E Regression Suite (E2E-01 through E2E-07)

| ID | Scenario | Viewport | Status | Verified Result |
| --- | --- | --- | --- | --- |
| E2E-01 | Overview initial load & local guest mode | `1280x800` | PASS | Footer `OS Career v0.7.0`, `Local guest`, `/api/auth/session` returned `configured: false`, `1280/1280` |
| E2E-02 | Dummy career profile, verified evidence & Heca privacy | `1280x800` | PASS | Saved `Alex Rivera` + verified evidence; Copy for Heca excluded `PRIVATE_SYNTHETIC_NOTE_DO_NOT_EXPORT_999` |
| E2E-03 | Sources local Gmail fallback, discovery prompt, JSON import & replay dedupe | `1280x800` | PASS | `Google Auth Off (Local Mode)` visible, discovery prompt expanded, 4 dummy jobs committed, replay showed 4 unchanged / 0 duplicates |
| E2E-04 | Occupation-aware radar filtering, cohort freeze, shortlist & modal feedback | `1280x800` | PASS | Recommended excluded `Hotel Duty Engineer`, All jobs retained it; froze cohort, shortlisted, marked Relevant |
| E2E-05 | Application lifecycle transitions, follow-up date & reload persistence | `1280x800` | PASS | Moved to `interview`, set follow-up `2027-01-05`, verified intact after full reload |
| E2E-06 | Pilot time-savings (70% fixture math), frozen cohort & backup export | `1280x800` | PASS | Logged manual (`40m/8`) and assisted (`12m/8`) fixtures -> `70%` displayed on Overview (synthetic fixture calculation, not a live personal outcome), downloaded `os-career-backup-2026-12-29.json` |
| E2E-07 | Mobile responsive layout & navigation drawer | `390x844` | PASS | Zero overflow (`390/390`) on Overview, Applications Inbox, and Sources |

## 3. v0.7 Acceptance Matrix (A01 through A18)

| ID | Requirement | Verification Layer | Status | Evidence |
| --- | --- | --- | --- | --- |
| A01 | Validated receipt in review-only mode | Unit (`v0.7.0.applicationInbox.test.ts`) + Browser (`E2E-09`) | PASS | Pending event created; stage stayed `shortlisted` until manual Confirm |
| A02 | Auto mode, exact primary ID, footer carousel ignored, zero AI calls | Unit (`v0.7.0.applicationInbox.test.ts`) | PASS | Only `linkedin:880011001` moved to `applied`; footer link `linkedin:880011002` ignored; frozen cohort & feedback unchanged |
| A03 | Replay + independent second receipt; isolated discovery counts | Unit (`v0.7.0.applicationInbox.test.ts`) | PASS | Replay skipped; second receipt blocked duplicate `applied` transition; `trial.batches` & `scannedMessageIds` remained 0 |
| A04 | Older receipt after interview/rejection | Unit (`v0.7.0.applicationInbox.test.ts`) | PASS | Marked `conflict`; stage remained `interview` |
| A05 | Same employer, missing/ambiguous ID; minimal record creation | Unit + Browser (`E2E-09`) | PASS | Stayed in review mode with 2 narrowed candidates; no automatic creation; user-confirmed minimal record has empty salary, `url: null`, `score: null` |
| A06 | Viewed, CV download, reminder, job alert | Unit (`v0.7.0.applicationInbox.test.ts`) | PASS | Viewed attached activity-only history without stage change; reminder ignored |
| A07 | English & Indonesian rejection/interview/offer; negated submission | Unit (`v0.7.0.applicationInbox.test.ts`) | PASS | Negated phrase (`Your application was not submitted`) marked `INCOMPLETE`/`ignored`; ID/EN invitations & rejections stayed `pending` |
| A08 | Unverified sender, forwarded confirmation, quoted text | Unit (`v0.7.0.applicationInbox.test.ts`) | PASS | Blocked auto-apply even with valid job ID when `Authentication-Results` missing or message forwarded |
| A09 | Undo, intervening manual change, repeated undo | Unit + Browser (`E2E-09`) | PASS | Clean undo appended compensating event, restored `shortlisted`, preserved follow-up & notes; repeated undo and undo after intervening `screening` move rejected |
| A10 | Guest, invalid origin, expired session, unauthorized account | Unit (`v0.7.0.aiAdapter.test.ts`) + Live HTTP (`E2E-08`) | PASS | Denied with 401/403 before any upstream fetch (`upstreamCalls === 0`) |
| A11 | Embedded commands, tracking links, phone, email, signature, access token | Unit (`v0.7.0.aiAdapter.test.ts`) + Bundle scan | PASS | Sanitizer stripped all sensitive patterns; server blocked residual tokens/overrides; `.next/static` clean |
| A12 | Malformed JSON, out-of-range confidence, invented jobId, tool call, unknown stage, empty | Unit (`v0.7.0.aiAdapter.test.ts`) | PASS | All invalid payloads rejected cleanly with zero workspace mutation |
| A13 | Missing key, 401/403, 429, timeout, 5xx, daily cap, replay dedupe | Unit (`v0.7.0.aiAdapter.test.ts`) | PASS | Bounded single call (no silent retries), no fallback provider, replay served from cache, daily cap enforced |
| A14 | Two tabs, account switch, disconnect during request, revoked consent | Unit (`v0.7.0.pollingAndConcurrency.test.ts`) + `WorkspaceContext` | PASS | Single-tab lease blocks concurrent second tab; session generation aborts in-flight scans and clears ephemeral excerpts |
| A15 | Restore legacy & current backup, quota failure during save | Unit (`v0.7.0.applicationInbox.test.ts`) | PASS | Legacy backup defaulted to empty ledger; current backup preserved events/digests; quota failure preserved prior persisted data |
| A16 | Browser hidden, offline, resumed, token expired | Unit (`v0.7.0.pollingAndConcurrency.test.ts`) | PASS | Polling pauses when hidden/offline/in-flight; disables cleanly on token expiry with no popup loop; exponential backoff capped at 4x |
| A17 | Desktop `1280x800` and mobile `390x844` | Browser (`E2E-01`, `E2E-07`, `E2E-10`) | PASS | Keyboard-accessible tabs/buttons, 0 px horizontal overflow, 0 console errors |
| A18 | All existing discovery, feedback & pilot flows | Browser (`E2E-01`..`E2E-07`) + Unit (37 prior tests) | PASS | All baseline tests pass unchanged |

## 4. Blocked Live Checks (Owner Action Required)

| Live Check | Status | Reason |
| --- | --- | --- |
| Live Google OAuth & real Gmail mailbox scan | **BLOCKED / NOT RUN** | No live credentials or real mailbox access in offline QA environment |
| Live synthetic router call (`pnpm smoke:ai-router -- --confirm-synthetic-send`) | **BLOCKED / NOT RUN** | No live `OPENAI_API_KEY`; paid network calls prohibited during offline QA |
| Router/provider data-transfer & Google policy sign-off | **BLOCKED / NOT RUN** | Requires owner legal/policy verification before enabling real-email AI |
| Real-receipt template precision validation | **BLOCKED / NOT RUN** | Requires owner evaluation on real receipts before enabling any auto-apply template |

## 5. Re-Running Offline QA Locally

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm start
python3 scripts/run_e2e_v07_playwright.py
```
