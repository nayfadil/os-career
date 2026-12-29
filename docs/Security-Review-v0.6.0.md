# OS Career v0.6.0 Security & Privacy Review

**Version:** `0.6.0`  
**Scope:** Google OIDC authentication, AES-256-GCM session cookies, owner-scoped browser storage, on-demand read-only Gmail client, MIME/link parser, and Heca prompt privacy.

---

## 1. Threat Model & Trust Boundaries

OS Career v0.6.0 remains a **local-first single-user application** running on `http://localhost:3000`.

- **Trusted boundary:** Local browser and local Next.js server process on the owner's device.
- **Untrusted inputs:** Incoming Gmail alert HTML/text bodies, redirect links inside job alert emails, OAuth callback query parameters, and third-party JSON/TSV imports.
- **Sensitive assets:** `GOOGLE_CLIENT_SECRET`, `AUTH_SESSION_SECRET`, short-lived Gmail OAuth access token, verified user identity, and local career workspace data.

---

## 2. Security Controls Verified

| Control Area | Implementation | Status |
| --- | --- | --- |
| **OAuth Secret Isolation** | `GOOGLE_CLIENT_SECRET` and `AUTH_SESSION_SECRET` are read strictly in server-side Node routes (`src/lib/authSession.ts`, `src/app/api/auth/**`). Never prefixed with `NEXT_PUBLIC_` and never serialized to client bundles or `/api/auth/session`. | **Verified** |
| **OIDC Flow Integrity** | Uses `openid-client` v6 with PKCE (`S256`), random `state`, and random `nonce` stored in an AES-256-GCM encrypted `HttpOnly`, `SameSite=Lax` cookie (`os_career_oidc_tx`, 10-minute TTL). Callback validates `iss`, `aud`, `exp`, `nonce`, and `email_verified === true`. | **Verified** |
| **Session Cookie Protection** | `os_career_session` is AES-256-GCM encrypted (12-byte random IV + 16-byte auth tag), `HttpOnly`, `SameSite=Lax`, `Secure` when `APP_BASE_URL` uses HTTPS, 12-hour TTL. Tampered or wrong-secret cookies return `null`. | **Verified** |
| **Account Identity Isolation** | Accounts are keyed by `SHA-256(issuer + "::" + sub)` rather than mutable email address. Guest (`os-career-workspace-v2`) and account (`os-career-workspace-v2::acct::<ownerKey>`) workspaces are isolated. First sign-in never silently merges or overwrites guest data. | **Verified** |
| **Gmail Scope Minimization & Token Lifecycle** | Sign-in requests only `openid email profile`. Gmail read-only scope (`gmail.readonly`) is requested separately on explicit user click via Google Identity Services (GIS). Access token is held strictly in React memory (never persisted to `localStorage`, `sessionStorage`, or cookies; no refresh token). | **Verified** |
| **Mailbox Identity Binding** | Before listing any messages, `verifyGmailMailbox` calls `users/me/profile` and rejects the token if the mailbox email does not match the signed-in Google account email. | **Verified** |
| **No Background Access / No Mutations** | Zero cron jobs, zero background polling, zero `gmail.modify` or `gmail.send` scopes. Every scan requires a manual click and is bounded by date window (1 to 30 days), `-in:spam -in:trash`, sender/label filters, and message cap (max 50). | **Verified** |
| **Untrusted Email HTML & Link Safety** | `src/lib/gmailExtractor.ts` parses base64url MIME parts in pure TypeScript without `dangerouslySetInnerHTML`, DOM parsing, or iframe rendering. Binary attachments are ignored. `javascript:`, `data:`, non-HTTPS, unsubscribe, and login links are rejected. Tracking query parameters are stripped. | **Verified** |
| **Sign-Out & Stale-Response Protection** | Signing out increments a monotonic `sessionGeneration`, aborts any in-flight `AbortController` scan, revokes/clears the in-memory Gmail token, clears scan previews, and reloads guest storage. | **Verified** |
| **Heca Prompt Privacy** | `buildHecaPromptSnapshot` and `buildJobDiscoveryPrompt` exclude private notes, credentials, raw email bodies, and `scannedMessageIds`. | **Verified** |

---

## 3. Residual Risks & Explicit Limitations

1. **Google `gmail.readonly` scope breadth:** Google does not offer a sender-scoped Gmail API permission. `gmail.readonly` technically permits read access across the mailbox, so OS Career discloses this plainly before consent, limits queries to selected job-alert senders/labels, and never stores raw email bodies.
2. **Local browser storage on shared devices:** `localStorage` is readable by anyone with access to the same OS user profile and browser. OS Career is designed for a trusted single-user device.
3. **Token revocation granularity:** Revoking a Google OAuth token via `oauth2.googleapis.com/revoke` can revoke related grants under the same Google Cloud OAuth client. OS Career warns the user and links directly to `https://myaccount.google.com/permissions`.
4. **Live Google OAuth verification pending:** Full end-to-end OAuth consent and Gmail API responses must be verified locally by the owner after configuring `.env.local`.
