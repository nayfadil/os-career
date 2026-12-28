# OS Career v0.6.0: Google Cloud OAuth & Gmail API Setup Guide

This guide walks you through creating your own private Google Cloud OAuth client for local OS Career development and personal use.

> **Important:** OS Career works completely offline in **Local guest mode** without any Google Cloud configuration. Complete this setup only when you want optional Google sign-in and manual read-only Gmail job-alert scanning.

---

## 1. Exact Local URLs to Register

When configuring your OAuth 2.0 Client ID in Google Cloud Console, use these exact local values:

| Setting | Exact Value |
| --- | --- |
| Authorized JavaScript origins | `http://localhost:3000` |
| Authorized redirect URIs (OIDC callback) | `http://localhost:3000/api/auth/google/callback` |

Do not add wildcard URIs or public production domains until you have completed a separate deployment security review.

---

## 2. Step-by-Step Google Cloud Console Configuration

1. **Create or select a Google Cloud project**
   - Go to [Google Cloud Console](https://console.cloud.google.com/).
   - Create a dedicated personal project (for example, `os-career-personal`).

2. **Enable the Gmail API**
   - Open **APIs & Services -> Library**.
   - Search for **Gmail API** and click **Enable**.

3. **Configure the OAuth Consent Screen (Google Auth Platform)**
   - Open **Google Auth Platform -> Audience / Branding** (or **APIs & Services -> OAuth consent screen**).
   - Choose **External** user type (unless you are inside a Google Workspace org and intentionally want Internal).
   - Keep **Publishing status** set to **Testing** (do NOT publish to production for personal use; Testing mode avoids public verification while allowing up to 100 explicit test users).
   - Under **Test users**, add your own Gmail address (and any secondary test Gmail address you plan to use).
   - Under **Data Access / Scopes**, add:
     - `openid`
     - `email`
     - `profile`
     - `https://www.googleapis.com/auth/gmail.readonly`

4. **Create an OAuth 2.0 Client ID**
   - Open **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID**.
   - Application type: **Web application**.
   - Name: `OS Career Local Web`.
   - Add **Authorized JavaScript origins**: `http://localhost:3000`.
   - Add **Authorized redirect URIs**: `http://localhost:3000/api/auth/google/callback`.
   - Click **Create** and copy the generated **Client ID** and **Client Secret**.

---

## 3. Configure Local Environment Variables

Copy `.env.example` to `.env.local` in the repository root (`/home/antigravity/os-career/.env.local` or your local clone). `.env.local` is already gitignored and must never be committed.

```env
# Feature flag: must be "true" to show Sign in with Google
NEXT_PUBLIC_ENABLE_GOOGLE_AUTH=true

# Public Google OAuth Client ID (used by Google Identity Services in the browser)
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com

# Server-side Google OIDC credentials (never exposed to browser JavaScript)
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret

# Exact local origin (no trailing slash)
APP_BASE_URL=http://localhost:3000

# 32+ character random secret used to encrypt the HttpOnly session cookie (AES-256-GCM)
AUTH_SESSION_SECRET=replace-with-a-random-32-plus-character-secret-string
```

Generate a strong `AUTH_SESSION_SECRET` locally with Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 4. Restart and Verify Locally

1. Start or restart the local server:
   ```bash
   pnpm dev
   ```
2. Open `http://localhost:3000/api/auth/session` and confirm:
   ```json
   {
     "configured": true,
     "authenticated": false,
     "user": null,
     "googleClientIdConfigured": true
   }
   ```
3. Open `http://localhost:3000/sources`:
   - Click **Sign in with Google** to test OIDC sign-in (`openid email profile`).
   - On first sign-in with an existing guest workspace, back up your guest workspace first, then choose **Link existing guest workspace** or **Start empty account workspace**.
   - Click **Connect Gmail (Read-Only)** to grant `gmail.readonly` on demand.
   - Verify the connected mailbox matches your signed-in Google email.
   - Run a bounded 7-day **Scan Gmail alerts**, review the preview table, and test **Cancel (discard preview)** before **Confirm & import**.
   - Click **Disconnect Gmail** and confirm revocation. You can also audit or revoke permissions anytime at [https://myaccount.google.com/permissions](https://myaccount.google.com/permissions).

---

## 5. Troubleshooting

- **`redirect_uri_mismatch`**: Confirm `APP_BASE_URL=http://localhost:3000` (no trailing slash) and that `http://localhost:3000/api/auth/google/callback` is listed verbatim in Google Cloud Console.
- **`Access blocked: app has not completed the Google verification process` (403)**: Ensure your Google email is listed under **Test users** on the OAuth consent screen in **Testing** mode.
- **403 Forbidden during Gmail scan**: Verify that **Gmail API** is enabled in the same Google Cloud project as your OAuth Client ID and that you checked the Gmail read-only permission box during consent.
- **Token expired after reload**: By design, Gmail access tokens live in browser memory only and are never persisted to `localStorage` or cookies. Click **Connect Gmail (Read-Only)** again when you want to run another manual scan.
