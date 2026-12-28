# OS Career v0.6.0 Implementation Report

**Version:** `0.6.0`  
**Branch:** `feat/gmail-job-alerts` (branched from `origin/main` `d3c9665`)  
**Date:** 2026-12-28  
**Architecture:** Local-first Next.js 15 App Router (zero external database, zero background sync, zero automated applications)

---

## 1. Executive Summary

OS Career v0.6.0 delivers all three planned work packages from `OS-Career-Gmail-Plan.md` (**PR A: Identity & Workspace Protection**, **PR B: Gmail Connection & Manual Scan**, and **PR C: Vacancy Extraction, Import & Measurement**) while preserving 100% of v0.5.1 local-first functionality, all 5 application routes, backward-compatible `schemaVersion: 1` imports, and local guest mode.

When Google OAuth environment variables are unset (the default), Google sign-in stays cleanly disabled (`configured: false`) and the application operates identically to v0.5.1 in local guest mode with zero broken buttons or runtime errors.

---

## 2. Implemented Capabilities

### PR A: Identity & Workspace Protection
- **Server-side Google OIDC (`openid-client` v6.9.1):**
  - `GET /api/auth/google/start`: Generates PKCE code verifier/challenge, `state`, and `nonce`, sealing the transaction in an AES-256-GCM encrypted `HttpOnly`, `SameSite=Lax` cookie (`os_career_oidc_tx`). Requests strictly `openid email profile` (never Gmail scopes during sign-in).
  - `GET /api/auth/google/callback`: Verifies `state`, `nonce`, PKCE verifier, ID token signature/claims (`iss`, `aud`, `exp`, `email_verified === true`), derives an opaque SHA-256 `ownerKey` from `issuer + subject` (never mutable email alone), and sets an AES-256-GCM encrypted `HttpOnly` session cookie (`os_career_session`).
  - `GET /api/auth/session`: Returns `{ configured, authenticated, user, googleClientIdConfigured }` without ever returning provider tokens or secrets.
  - `POST /api/auth/signout`: Clears both session and OIDC transaction cookies.
- **Owner-Scoped Browser Storage (`src/lib/storage.ts`):**
  - Guest workspace uses `os-career-workspace-v2`.
  - Signed-in accounts use `os-career-workspace-v2::acct::<ownerKey>`.
  - Signed-in accounts never auto-migrate legacy keys or auto-seed sample jobs over empty account storage.
  - First sign-in with an existing guest workspace prompts the user to download a guest backup and explicitly choose **Link existing guest workspace** or **Start empty account workspace**.
  - Cross-tab `storage` listener only reloads the active owner's key.
  - Signing out aborts any running Gmail scan, revokes/clears the in-memory Gmail token, clears previews, and switches cleanly back to guest storage.

### PR B: Gmail Connection & Manual Scan
- **On-Demand Read-Only Gmail Consent (`src/lib/gmailClient.ts`):**
  - Loads Google Identity Services (GIS) in the browser only when the user clicks **Connect Gmail (Read-Only)**.
  - Requests strictly `https://www.googleapis.com/auth/gmail.readonly`.
  - Stores the short-lived access token in React memory only (never in `localStorage`, `sessionStorage`, or cookies; no refresh token; no client secret in browser JS).
  - Verifies the connected mailbox via `users/me/profile` against the signed-in user's verified email before listing any messages.
- **Bounded Manual Scan:**
  - `buildGmailSearchQuery` enforces Unix epoch `after:<timestamp>`, excludes `-in:spam -in:trash`, and restricts searches to selected job-alert senders (LinkedIn, JobStreet/SEEK, Indeed, Glassdoor), optional Gmail label, and optional explicit recruiter sender.
  - Fetches `format=metadata` first to verify the `From` header before fetching `format=full`.
  - Enforces message cap (1 to 50, default 25) with pagination truncation reporting, concurrency limit of 3, `AbortSignal` cancellation, and explicit handling for 401 (expired/revoked), 403 (permission denied), 429 (retry/backoff), and 5xx errors.
  - **Disconnect Gmail** calls Google's OAuth revocation endpoint, reports revocation failures clearly, links to `https://myaccount.google.com/permissions`, warns about related grants under the same OAuth client, and preserves already imported jobs.

### PR C: Vacancy Extraction, Import & Measurement
- **Safe Pure MIME & Link Extractor (`src/lib/gmailExtractor.ts`):**
  - Decodes base64url nested `multipart/*` parts in pure TypeScript without rendering untrusted HTML in the DOM and without downloading binary attachments.
  - Extracts canonical HTTPS links and stable job IDs (`linkedin:<id>`, `jobstreet:<id>`, `indeed:<jk>`, `glassdoor:<jl>`, or deterministic recruiter fallback).
  - Strips tracking parameters, deduplicates within a message and across scanned messages, and rejects non-HTTPS, `javascript:`, unsubscribe, and auth/login links with explicit reasons.
- **Weaker-Reimport Protection (`src/lib/jobService.ts`):**
  - Reimporting a title-only or partial Gmail alert for an existing scored role never overwrites a richer summary, verified score, or `analysisHistory`.
- **Confirmed-Commit-Only Trial Accounting (`src/lib/trialMetrics.ts` & `WorkspaceContext.tsx`):**
  - Account-scoped `scannedMessageIds` digests and batch metrics (`emailsInspected`, `extractedLinks`, `duplicateLinks`, `rejectedLinks`, `confirmedCorrectLinks`) are persisted only when the user clicks **Confirm & import**. Discarding a preview mutates zero workspace or trial fields.

---

## 3. Files Created and Modified

### Created
- `.env.example`
- `src/lib/authSession.ts`
- `src/app/api/auth/session/route.ts`
- `src/app/api/auth/google/start/route.ts`
- `src/app/api/auth/google/callback/route.ts`
- `src/app/api/auth/signout/route.ts`
- `src/lib/gmailExtractor.ts`
- `src/lib/gmailClient.ts`
- `src/components/GmailIntegrationPanel.tsx`
- `tests/v0.6.0.gmailAuth.test.ts`
- `docs/Google-Cloud-Setup-Guide.md`
- `docs/Implementation-Report-v0.6.0.md`
- `docs/Test-Report-v0.6.0.md`
- `docs/Security-Review-v0.6.0.md`

### Modified
- `package.json` & `pnpm-lock.yaml` (added `openid-client@6.9.1`, bumped version to `0.6.0`)
- `src/types/career.ts` (added Auth, Gmail scan, and `scannedMessageIds` / `rejectedLinks` types)
- `src/lib/storage.ts` (owner-scoped storage keys, guest-to-account linking, isolated clear)
- `src/lib/jobService.ts` (weaker-reimport protection in `applyImportPreview`)
- `src/lib/trialMetrics.ts` (`rejectedLinks` and deduplicated `scannedMessageIds` accounting)
- `src/context/WorkspaceContext.tsx` (OIDC session bootstrap, owner-scoped persistence, cross-tab guard, in-memory Gmail token lifecycle, `commitGmailCandidates`)
- `src/app/sources/page.tsx` (integrated `GmailIntegrationPanel`)
- `src/components/AppShell.tsx` (sidebar account indicator and `v0.6.0` footer)
- `docs/OS-Career-User-Guide.md` (added v0.6.0 Google sign-in and Gmail scanning sections)

---

## 4. Verification Summary

- `pnpm lint`: **PASS** (0 errors, 0 warnings)
- `pnpm typecheck`: **PASS** (0 errors)
- `pnpm test`: **PASS** (35/35 automated tests passed, 0 failed)
- `pnpm build`: **PASS** (Next.js 15.5.31 production build compiled cleanly)
- Desktop (`1280x800`) & Mobile (`390x844`) Browser QA: **PASS** (0 console errors, 0 page errors, 0 horizontal overflow across all 5 routes; `/api/auth/session` verified in local mode)
- Live Google OAuth & Real Gmail Mailbox Smoke Test: **BLOCKED (owner action required)** until local `.env.local` credentials are configured following `docs/Google-Cloud-Setup-Guide.md`.
