# OS Career v0.6.0 Test Report

**Version:** `0.6.0`  
**Branch:** `feat/gmail-job-alerts`  
**Date:** 2026-12-28

---

## 1. Engineering Gates (Verified)

| Check | Command | Result | Notes |
| --- | --- | --- | --- |
| ESLint | `pnpm lint` | **PASS** | 0 errors, 0 warnings across `src/` and `tests/` |
| TypeScript | `pnpm typecheck` | **PASS** | 0 errors (`tsc --noEmit`) |
| Automated Tests | `pnpm test` | **PASS** | **35/35 passed**, 0 failed (`node --test tests/*.test.ts`) |
| Production Build | `pnpm build` | **PASS** | All 5 static routes and 4 dynamic auth API routes compiled |
| Antislop Typography Check | `rg "—" src/` | **PASS** | 0 em dashes in `src/` |

---

## 2. Automated Test Coverage (`tests/v0.6.0.gmailAuth.test.ts` + Regression Suites)

### Regression Suites (v0.4.0, v0.5.0, v0.5.1): 24/24 PASS
- All 12 v0.4.0 acceptance tests (`R01` through `R12` unit/storage/import/timezone/trial checks) passed.
- All 7 v0.5.0 occupation-aware recommendation and frozen cohort tests passed.
- All 5 v0.5.1 Phase 5 E2E logic tests passed.

### New v0.6.0 Test Suite (`tests/v0.6.0.gmailAuth.test.ts`): 11/11 PASS
| Test | Area | Status | Verified Behavior |
| --- | --- | --- | --- |
| 25 | PR A: Session crypto | **PASS** | AES-256-GCM seal/unseal round-trip; tampered ciphertext and wrong secret rejected |
| 26 | PR A: Owner key | **PASS** | Derived from `issuer + subject` SHA-256 hash; never raw subject or mutable email |
| 27 | PR A: ID token claims | **PASS** | Enforces `iss`, `aud`, `exp`, `nonce`, and `email_verified === true` |
| 28 | PR A: Feature flag | **PASS** | Defaults OFF (`enabled: false`, `publicClientIdConfigured: false`) when env vars absent |
| 29 | PR A: Owner storage isolation | **PASS** | Guest, Account A, and Account B isolated; quota failure preserves guest; account clear preserves guest |
| 30 | PR B: Search query builder | **PASS** | Unix epoch `after:`, `-in:spam -in:trash`, sender allowlist, optional label, recruiter sender |
| 31 | PR B: Sender verification | **PASS** | Allows official alert senders and explicit recruiter sender; rejects unrelated mail |
| 32 | PR B: Mailbox mismatch | **PASS** | `verifyGmailMailbox` rejects token whose `users/me/profile` email differs from signed-in user |
| 33 | PR B: Mocked Gmail scan | **PASS** | Cap truncation, metadata-first filter (0 `format=full` on unrelated mail), 2 unique roles + 1 duplicate + rejected links, replay dedupe (`0` new emails), 401/403/`AbortSignal` errors, and token revocation success/failure |
| 34 | PR C: Weaker-reimport guard | **PASS** | Title-only Gmail alert preserves existing richer summary, `full` quality, and verified score |
| 35 | PR C: Trial & Heca privacy | **PASS** | Counts `rejectedLinks`, dedupes `scannedMessageIds`, and keeps digests + private notes out of Heca exports |

---

## 3. Live Browser QA (Verified on Synthetic Data)

Executed against the production `pnpm start` build at `http://localhost:3000`:

| Surface | Viewport | Checks Verified | Status |
| --- | --- | --- | --- |
| `/` (Overview) | `1280x800` | Footer shows `OS Career v0.6.0`, sidebar shows `Local guest`, 0 console errors, 0 overflow | **PASS** |
| `/sources` | `1280x800` | `Google Sign-In & Manual Gmail Job Alert Scan` panel renders `Local guest mode` & `Google Auth Off (Local Mode)`, no broken OAuth buttons, Job Discovery Prompt expands cleanly, 0 console errors, 0 overflow | **PASS** |
| `/opportunities`, `/applications`, `/profile` | `1280x800` | HTTP 200, 0 console errors, 0 horizontal overflow | **PASS** |
| `/api/auth/session` | `1280x800` | HTTP 200 returning `{"configured":false,"authenticated":false,"user":null,"googleClientIdConfigured":false}` | **PASS** |
| `/sources` & `/` | `390x844` | Mobile drawer opens/closes cleanly (`aria-expanded`), 0 console errors, 0 horizontal overflow | **PASS** |

---

## 4. Owner-Required Live Checks (BLOCKED in Offline Sandbox)

The following checks require the owner's live Google Cloud OAuth credentials in `.env.local` and a real test Gmail account, and were intentionally **not** executed in this sandbox:

| Check | Status | Owner Verification Steps |
| --- | --- | --- |
| Live Google OIDC sign-in & callback | **BLOCKED (requires live Google credentials)** | Set `.env.local` per `docs/Google-Cloud-Setup-Guide.md`, click **Sign in with Google**, verify session persists on reload |
| Live GIS `gmail.readonly` consent & mailbox check | **BLOCKED (requires live Google credentials)** | Click **Connect Gmail (Read-Only)**, verify connected email matches signed-in account |
| Live 7-day Gmail alert scan & replay dedupe | **BLOCKED (requires real test mailbox)** | Run **Scan Gmail alerts**, inspect preview & rejected links, test **Cancel (discard)** vs **Confirm & import**, then re-scan to confirm 0 duplicates |
| Live Google token revocation | **BLOCKED (requires live Google credentials)** | Click **Disconnect Gmail** and confirm token invalidation and permissions status at `myaccount.google.com/permissions` |
