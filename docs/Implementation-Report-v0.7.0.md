# OS Career v0.7.0 Implementation Report

**Date:** 2026-12-29  
**Repository:** `nayfadil/os-career`  
**Branch:** `feat/application-inbox-deepseek`  
**Base Commit SHA:** `c0c416947876a6911e0349d01533e39f782dba7b` (`origin/main`, tree identical to `feat/gmail-job-alerts` `21316dd`)

## 1. Executive Summary

OS Career v0.7.0 adds a local-first, read-only **Application Inbox** inside Applications, reversible stage history with compensating undo events, an independent 7-day Gmail Application Updates scan with single-tab foreground polling controls, and a server-only OpenAI-compatible router adapter targeting `https://router.ariaseta.com/v1` (`deepseek-v4.1-flash-1017`).

All automation (AI analysis, automatic `Applied` transitions, and foreground polling) is **disabled by default**. Existing v0.6.0 local guest workflows, Google OIDC sign-in, Gmail job alert discovery, Heca prompts, Opportunity Radar, and backup/restore flows remain fully functional when Gmail or AI credentials are absent.

## 2. Independent Reviewable PR Breakdown

| PR | Commit | Scope |
| --- | --- | --- |
| **PR A** | `d66bea4` | Local application event rules (`en`/`id`), `Authentication-Results` sender verification, carousel/quote stripping, exact-ID matcher, pure `stageReducer` with undo and cross-tab lock, independent `scanGmailApplicationUpdates`, backup normalization, and 11 unit tests. |
| **PR B** | `d99dced` | Server-only `aiClient.ts` + `aiRouteHandler.ts`, `POST /api/ai/application-event`, `GET /api/ai/status`, shared `aiSanitizer.ts` and strict `aiEventSchema.ts`, blank-secret `.env.example`, opt-in `scripts/smoke-ai-router.mjs`, and 6 unit tests. |
| **PR C** | `2097992` | `WorkspaceContext.tsx` pure reducer + ephemeral in-memory excerpts, `ApplicationInboxPanel.tsx` (Pending/Applied/Archive/Controls tabs, Choose job, Create minimal job, Outbound Privacy Preview, Rollback), `JobDetailModal.tsx` dual-timestamp timeline, `GmailIntegrationPanel.tsx` Application Updates sync + `pollingGuard.ts`, and 2 unit tests. |

## 3. Key Architecture & Security Decisions

- **Data minimization in storage:** `ApplicationEvent` stores only owner-scoped message digests, canonical event kinds, short role/company labels, timestamps, disposition, and stage references. Raw email bodies, full subjects, sender addresses, OAuth tokens, and AI transcripts are never persisted in `localStorage` or backups.
- **Separate discovery vs. event ledgers:** `applicationEventMessageDigests` is isolated from `trial.scannedMessageIds`, so application correspondence never inflates job discovery alert counts.
- **Sender authentication & forwarding guards:** A `From` header alone never authenticates a sender. `verifySenderAuthentication` requires passing Gmail `Authentication-Results` / `ARC-Authentication-Results` DKIM or SPF+DMARC alignment with an allowed sender domain. Forwarded or quoted messages stay in review mode.
- **No fallback model or key:** `src/lib/server/aiClient.ts` reads `OPENAI_BASE_URL`, `OPENAI_MODEL`, and `OPENAI_API_KEY` only on the server, disables redirects (`redirect: "error"`), performs zero silent retries, enforces per-owner and global daily caps plus replay caching, and rejects caller-supplied URLs, models, prompts, or headers.
- **Bundle secret verification:** Static scan of `.next/static` confirmed zero references to `OPENAI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `AUTH_SESSION_SECRET`, `router.ariaseta.com`, or `deepseek-v4.1-flash-1017`.

## 4. Verification Summary

| Check | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | PASS (0 errors, 0 warnings) |
| Typecheck | `pnpm typecheck` | PASS (0 errors) |
| Unit Tests | `pnpm test` | PASS (56/56 passed, 0 failed) |
| Production Build | `pnpm build` | PASS (9 static pages + 6 dynamic API routes) |
| Bundle Secret Scan | `rg -n "OPENAI_API_KEY\|..." .next/static` | PASS (0 matches) |
| Playwright E2E + v0.7 UI | `python3 scripts/run_e2e_v07_playwright.py` | PASS (10/10 scenarios, 0 console errors, 0 page errors) |

## 5. Known Limits

- Daily AI quota and replay deduplication use an in-memory server store suitable for a single-instance local pilot. Multi-instance deployment requires replacing it with a durable shared store.
- Live Gmail OAuth, live router smoke testing, router/provider privacy terms review, and real-receipt template precision testing were not executed in this offline sandbox and remain owner-gated before activation.

## 6. Activation Gate Verdicts

| Gate | Verdict | Evidence / Next Action |
| --- | --- | --- |
| **1. Offline implementation & QA (PR A, B, C + A01-A18)** | **PASS** | 56/56 unit tests, 10/10 Playwright E2E scenarios, 0 lint/type errors, clean production build, 0 bundle secret leaks. Safe to ship in review-only local mode. |
| **2. Live Gmail connection & real mailbox scan** | **BLOCKED** | No live Google OAuth credentials or real mailbox access in sandbox. Owner must verify in a disposable profile using `docs/Google-Cloud-Setup-Guide.md`. |
| **3. Live synthetic DeepSeek router compatibility** | **BLOCKED** | No live `OPENAI_API_KEY` or paid upstream call permitted in sandbox. Owner must run `pnpm smoke:ai-router -- --confirm-synthetic-send` locally. |
| **4. Real-email AI data transfer & policy approval** | **BLOCKED** | Router and downstream provider retention/training terms and Google Workspace compliance must be verified and recorded by the owner before enabling `AI_EMAIL_ANALYSIS_ENABLED=true`. |
| **5. Automatic `Applied` template activation** | **BLOCKED** | Requires owner precision check against real receipts and negative examples before enabling individual templates in `Applications -> Application Inbox -> Controls`. |
