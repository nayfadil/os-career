# OS Career: Supabase & Vercel Persistence Setup

Vercel serverless functions use an ephemeral filesystem, so local SQLite cannot persist across deployments or function invocations. OS Career automatically uses **Supabase Postgres** whenever `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`sb_secret_...`) are configured, while keeping local SQLite as a zero-config fallback for local development.

## 1. Run the Supabase Database Migrations

Apply both SQL migrations in order using either option:
1. [20261231000001_create_os_career_workspaces.sql](../supabase/migrations/20261231000001_create_os_career_workspaces.sql) (root workspace table)
2. [20261231000002_create_normalized_career_tables.sql](../supabase/migrations/20261231000002_create_normalized_career_tables.sql) (normalized tables for every form)

### Option A: Supabase Dashboard SQL Editor
1. Open your Supabase project -> **SQL Editor** -> **New query**.
2. Paste and run `20261231000001_create_os_career_workspaces.sql`, then paste and run `20261231000002_create_normalized_career_tables.sql`.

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

## 3. Redeploy and Verify

1. Redeploy your project on Vercel.
2. Generate today's dynamic password locally:
   ```bash
   pnpm gen:password
   ```
3. Sign in at `https://<your-vercel-domain>/login`.
4. Confirm `/api/workspace` returns `"backend": "supabase"`.
5. Any job or profile update made by an agent browser or another device now persists in Supabase and syncs automatically when your browser tab regains focus.
