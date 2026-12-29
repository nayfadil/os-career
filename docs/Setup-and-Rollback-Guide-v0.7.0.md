# OS Career v0.7.0 Setup and Rollback Guide

**Release:** v0.7.0 (Application Inbox + Optional DeepSeek Router Adapter)  
**Branch:** `feat/application-inbox-deepseek`  
**Default Posture:** Review-only Application Inbox; AI analysis, automatic stage transitions, and foreground polling are all OFF by default.

## 1. Local Environment Setup

Copy `.env.example` to `.env.local` and keep `.env.local` out of Git.

### Required for local-only mode (no Google or AI credentials)
No secrets are required. Run:

```bash
pnpm install
pnpm dev
```

OS Career runs in local guest mode with full manual JSON/TSV import, Heca prompt export, Opportunity Radar, Applications pipeline, and local Application Inbox review.

### Optional Server-Only DeepSeek Router Configuration
Keep all AI keys server-only. Never use a `NEXT_PUBLIC_` prefix for `OPENAI_API_KEY`.

```dotenv
OPENAI_BASE_URL=https://router.ariaseta.com/v1
OPENAI_MODEL=deepseek-v4.1-flash-1017
OPENAI_API_KEY=
AI_ENABLED=false
AI_EMAIL_ANALYSIS_ENABLED=false
AI_DAILY_REQUEST_LIMIT=50
AI_REQUEST_TIMEOUT_MS=30000
AI_PILOT_OWNER_EMAIL=
```

- `OPENAI_BASE_URL` and `OPENAI_MODEL` have no silent fallback provider or fallback model.
- `AI_PILOT_OWNER_EMAIL` optionally restricts `POST /api/ai/application-event` to a single verified Google account email.
- Both `AI_ENABLED=true` and `AI_EMAIL_ANALYSIS_ENABLED=true` are required on the server, in addition to authenticated Google sign-in and explicit in-app policy review + consent.

## 2. Opt-In Synthetic Router Smoke Check (Owner-Controlled)

Before enabling real-email AI, verify router compatibility using one fabricated confirmation excerpt (no real mailbox data):

```bash
OPENAI_BASE_URL=https://router.ariaseta.com/v1 \
OPENAI_MODEL=deepseek-v4.1-flash-1017 \
OPENAI_API_KEY="<your-local-key>" \
pnpm smoke:ai-router -- --confirm-synthetic-send
```

To probe JSON mode separately:

```bash
pnpm smoke:ai-router -- --confirm-synthetic-send --probe-json-mode
```

The script refuses to send network traffic without `--confirm-synthetic-send` and never prints credentials or raw payloads.

## 3. Safe Rollout Order

1. **Review-only local rules first:** Keep `AI_ENABLED=false`, `autoApplyVerifiedReceipts=false`, and `pollingEnabled=false`. Use `Sources -> Application Updates Scan -> Sync now` and confirm events manually in `Applications -> Application Inbox`.
2. **Template precision check:** Before enabling automatic `Applied` transitions for any template in `Applications -> Application Inbox -> Controls`, verify precision on real receipts and negative examples. Enable templates individually.
3. **Policy verification before AI:** Verify router and downstream model provider terms for retention, deletion, training, access, transfers, and Google Workspace user-data policy before enabling `AI_EMAIL_ANALYSIS_ENABLED=true` and granting in-app consent.
4. **Foreground polling last:** Enable 15-minute foreground polling only after manual sync is verified. Polling runs only while the tab is visible, online, signed in, and holding a valid Gmail token (single tab only, no background worker).

## 4. Rollback Procedure

### Fast in-app rollback (zero data loss)
1. Open **Applications -> Application Inbox -> Controls**.
2. Click **Rollback: disable polling, AI, and auto-apply**.
3. Optionally set `AI_ENABLED=false` and `AI_EMAIL_ANALYSIS_ENABLED=false` in `.env.local` and restart the server.
4. All existing jobs, stage histories, follow-up dates, notes, and inbox review records remain intact.

### Full workspace backup and downgrade safety
1. Open **Sources & Import** and click **Download workspace backup** before any downgrade.
2. Verify restore in a separate disposable browser profile before touching your active browser storage.
3. Manual JSON, TSV, and Heca prompt workflows remain 100% functional regardless of Gmail or AI status.
