# AI job matching and Inbox rollout

## Plan and acceptance checks

1. Restore clarity in Applications. Compare Controls from Admin and the authorized Google session. Shared routing, saved permission, server configuration and current session are distinct. A missing quota must not appear full. Keep email analysis manual. Confirm a second Applied receipt cannot advance an already applied job. Similar unmatched messages within a day need human comparison. Keep both records.
2. Match jobs from the saved workspace in Opportunity Radar. Require explicit tab permission, separate from Inbox. Review the next input and choose a batch or automatic matching. Check that newly saved jobs and changed profile evidence trigger assessment in automatic mode. Verify scores, requirement evidence, gaps, recommendation, CV tip and previous results after reload. Use the existing Best evidence and fit ranking. No automatic job application or change of stage.
3. Validate access, failed replies, stale data, duplicate prevention and quota on isolated fixtures. Test a single invented job on a staging deployment before enabling production.

## Setup

- Follow [workspace setup](Supabase-Vercel-Setup.md). Back up existing rows and verify shared routing. Keep Admin auth enabled with a private salt. Set the verified WORKSPACE_GOOGLE_OWNER_KEY and owner-reviewed WORKSPACE_CANONICAL. Keep the existing Google OAuth settings. Set APP_BASE_URL to the exact deployment origin. If AI_PILOT_OWNER_EMAIL is set, the authenticated email must also match.
- After the three workspace migrations apply [fit budget](../supabase/migrations/20270103000001_fit_budget.sql) with the server feature disabled. This adds an RLS-protected usage ledger and service-role reservation function. The ledger stores owner key, SHA-256 input digest and timestamp. No prompt or response is stored there. Set a retention period with the owner. No automatic purge runs.
- Configure AI_ENABLED=true, AI_JOB_FIT_ENABLED=true and the existing OPENAI_BASE_URL (trusted HTTPS router), OPENAI_MODEL (approved DeepSeek model) and OPENAI_API_KEY on the server only. Never expose keys to the browser. Check provider retention and training terms before opting in. No change to Gmail permissions or AI_EMAIL_ANALYSIS_ENABLED is required.
- AI_FIT_DAILY_LIMIT defaults to 10 and is capped by AI_DAILY_REQUEST_LIMIT. Fit requests have a separate daily allowance from email analysis. Supabase reserves per workspace across instances, resets at midnight UTC and suppresses identical requests for 90 seconds. A reserved failed or cancelled call can consume budget. SQLite counts locally per process only. The Radar counter is the last successful response in the current tab.
- Roll back by stopping matching, setting AI_JOB_FIT_ENABLED=false and redeploying. Leave the additive migration in place. Review previous analyses in job details. Do not restore a whole workspace over newer edits.

## Matching boundaries

Matching runs sequentially in the open app after workspace sync. Automatic mode processes the existing backlog plus newly ready jobs until stop, reload, error, or quota exhaustion. Switching routes within the app keeps it running. Reload clears consent. Stopping cannot recall already transmitted data. If a response races an edit it is discarded. On failure check the saved workspace and retry manually after the cooldown.

Only Discovered and Shortlisted jobs with stale or absent scores qualify. Provide a confirmed profile, verified non-sample evidence, and a description of at least 120 characters. Title-only Gmail alerts need a description in job details. The app does not crawl employer pages. No raw Gmail messages, private notes, salary preferences or name field are included. Redaction cannot guarantee anonymity in free text. Review the fields first. The prompt includes up to 20 evidence items, 1200 characters per short field and the first 8000 description characters.

The model must quote requirements and reference evidence by index for matches. Each match earns one point and partial support earns half. Gaps and unknowns earn zero. Coverage is the share of non-unknown checks. Fewer than two checks or coverage below 50% yields insufficient data. Eligibility remains unchanged. Scores indicate evidence alignment, never hiring probability. Review the explanation and citations before acting.

## Regression

Run npm test, npm run lint, npm run typecheck, npm run build, then CHROMIUM_PATH=/path/to/chromium node scripts/workspace-e2e.mjs with Playwright available. The browser test uses synthetic sessions and intercepted fit responses. Route tests fake the upstream provider. No production data or provider credentials required.
