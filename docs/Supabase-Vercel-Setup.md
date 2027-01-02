# OS Career: Supabase & Vercel Persistence Setup

Vercel serverless functions use an ephemeral filesystem, so local SQLite cannot persist across deployments or function invocations. OS Career automatically uses **Supabase Postgres** whenever `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`sb_secret_...`) are configured, while keeping local SQLite as a storage fallback for local development.

## 1. Run the Supabase Database Migrations

Apply all three SQL migrations in order using either option:
1. [20261231000001_create_os_career_workspaces.sql](../supabase/migrations/20261231000001_create_os_career_workspaces.sql) (root workspace table)
2. [20261231000002_create_normalized_career_tables.sql](../supabase/migrations/20261231000002_create_normalized_career_tables.sql) (normalized tables for every form)
3. [20261231000003_atomic_workspace.sql](../supabase/migrations/20261231000003_atomic_workspace.sql) (required service-role RPC)

### Option A: Supabase Dashboard SQL Editor
1. Open your Supabase project -> **SQL Editor** -> **New query**.
2. Paste and run `20261231000001_create_os_career_workspaces.sql`, then 0002 and 0003. Skip previously applied migrations.

### Option B: Supabase CLI
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

### Tables Created (All Protected by Strict Server-Only RLS)
- `public.os_career_workspaces`: Atomic workspace snapshot + settings per `owner_key`
- `public.os_career_profiles`: Career Profile form (name, title, target roles, markets, skills, compensation, notes, revision, timezone)
- `public.os_career_evidence_items`: Verified profile evidence items
- `public.os_career_jobs`: Add Opportunity / Import / Radar / Applications records (stage, follow-up, notes, feedback, history)
- `public.os_career_application_events`: Application Inbox events & dispositions
- `public.os_career_review_time_logs`: Pilot manual vs. assisted review time logs
- `public.os_career_trial_batches`: Job discovery quality batches

## 2. Configure Vercel Environment Variables

In **Supabase Dashboard -> Settings -> API Keys**, copy your **Project URL** and a **Secret key** (`sb_secret_...`).
Do **not** use a publishable key (`sb_publishable_...`) on the server, and avoid legacy `service_role` JWT keys (deprecated in early 2027). Per the Supabase API Keys spec, OS Career sends `sb_secret_...` on the `apikey` header only (not `Authorization: Bearer`).

In **Vercel -> Project Settings -> Environment Variables**, add:

| Variable | Value | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Server-only (from Supabase Settings -> API Keys / Connect) |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | Server-only secret key (never prefix with `NEXT_PUBLIC_`). Legacy `SUPABASE_SERVICE_ROLE_KEY` is still accepted as a migration fallback if unset. |
| `STORAGE_BACKEND` | `supabase` | Optional; auto-selected when Supabase vars are set |
| `STATIC_AUTH_ENABLED` | `true` | Keeps your deployed workspace behind daily `date + 1` login |
| `STATIC_AUTH_USERNAME` | `admin` (or your chosen username) | Static login username |
| `STATIC_AUTH_SALT` | `<strong-random-salt>` | Must match your local `.env.local` so `pnpm gen:password` generates the exact daily password |
| `STATIC_AUTH_TZ` | `Asia/Kuala_Lumpur` | Timezone for daily `date + 1` rollover |

## 3. Owner review before enabling shared access

Keep the Admin gate enabled with a private random salt, including locally. Default development salts cannot access the workspace. Preserve existing OAuth settings including the Google enable flag, client credentials and session secret. Google still requires passing the existing Admin gate when enabled. Only give Admin credentials to trusted operators with full workspace access.

1. Pause edits on every device. Back up the database and both workspace payloads privately, including timestamps. Preserve any browser-only edits by exporting from the old app first. Never put backups, cookies, email or keys in GitHub. Verify restore on an isolated project.
2. In the owner's own authenticated Google session, verify the account and read only `user.ownerKey` from `/api/auth/session`. Set server-only `WORKSPACE_GOOGLE_OWNER_KEY` to this exact 32-character lowercase hex identifier in Vercel. The callback derives it from validated issuer and subject. Never accept an identifier from an untrusted client. Other Google sessions are denied. With the alias unset the allowed account and Admin still use separate rows.
3. Confirm that the legacy `guest` row belongs to the same person. Compare just these two backups offline with `node scripts/review-workspaces.mjs guest.json google.json` (one raw payload or backup envelope per file). The report deduplicates identical IDs and flags conflicting IDs. Keep the report private. If ownership is uncertain, stop. If different, require explicit owner approval of the chosen base and every proposed change. Review unique entries for intentional deletions, same-ID conflicts, profile fields, job history, event references, digests and trial settings. Retain each ID once. Never concatenate arrays or use the highest profile revision to pick a winner.
4. Set server-only `WORKSPACE_CANONICAL` to `guest` for the Admin row or `google` for the verified owner's row. Choose the populated row if only one exists. The alias leaves both rows intact. No automatic import, merge or copy occurs. If reconciliation is necessary, prepare a separate reviewed backup offline, preview it in Sources on staging and verify IDs before any approved restore. Restoring replaces the selected snapshot. Recheck timestamps first.
5. Use an isolated Supabase project for previews. Keep RLS and grants unchanged. Migration 0003 installs a function only. Subsequent writes check the root updated_at and replace projections in the same transaction. Restrict older deployments that can still perform unconditional writes.

## 4. Redeploy and Verify

1. Redeploy your project on Vercel.
2. Generate today's dynamic password locally:
   ```bash
   pnpm gen:password
   ```
3. Sign in at `https://<your-vercel-domain>/login`.
4. Confirm `/api/workspace` returns `"backend": "supabase"`.
5. Any job or profile update made by an agent browser or another device now persists in Supabase and syncs automatically when your browser tab regains focus.

6. In separate Admin and owner sessions open `/profile`. Verify the same ownerKey and IDs, edit and wait for Synced, then refocus or reload the other browser. Repeat in reverse. Sync uses focus, visibility, pageshow and reconnect events. There is no continuous subscription. A failed save keeps a tab-scoped draft when sessionStorage is available. Retry before closing the tab. For conflict or uncertain acknowledgement export the draft, load the server version and reconcile manually.
7. For local regression use Node 24, Playwright available to Node and `CHROMIUM_PATH` pointing to Chromium. Run `pnpm build` then `node scripts/workspace-e2e.mjs` in a clean checkout without live environment files. It launches a loopback server with synthetic cookies and temporary SQLite.

## Rollback

Pause writes, export pending drafts and back up the latest canonical row. Remove only WORKSPACE_CANONICAL and redeploy this version to restore separate routing. The inactive row retains its pre-alias contents. Review changes made during the alias period before copying anything back. Leave the additive function installed. Avoid restoring an older unconditional writer against active data.
