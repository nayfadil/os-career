-- OS Career: Normalized relational tables for Profile, Evidence, Jobs,
-- Application Inbox Events, Review Time Logs, and Trial Batches.
-- Run AFTER 20261231000001_create_os_career_workspaces.sql via Supabase CLI
-- (`supabase db push`) or Supabase SQL Editor.

-- 1. Career Profile (Profile form)
CREATE TABLE IF NOT EXISTS public.os_career_profiles (
  owner_key TEXT PRIMARY KEY REFERENCES public.os_career_workspaces(owner_key) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  roles TEXT NOT NULL DEFAULT '',
  markets TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '',
  pay TEXT NOT NULL DEFAULT 'Not specified',
  notes TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kuala_Lumpur',
  sample_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Verified Profile Evidence (Career Profile -> Evidence form)
CREATE TABLE IF NOT EXISTS public.os_career_evidence_items (
  owner_key TEXT NOT NULL REFERENCES public.os_career_workspaces(owner_key) ON DELETE CASCADE,
  id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other',
  title TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  verified_at TEXT NOT NULL DEFAULT '',
  is_mock BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_key, id)
);

-- 3. Job Opportunities & Applications (Add Opportunity, Import, Radar, Applications forms)
CREATE TABLE IF NOT EXISTS public.os_career_jobs (
  owner_key TEXT NOT NULL REFERENCES public.os_career_workspaces(owner_key) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT 'Unknown',
  source TEXT NOT NULL DEFAULT 'Manual',
  url TEXT,
  work_mode TEXT NOT NULL DEFAULT '',
  salary TEXT NOT NULL DEFAULT '',
  experience_level TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL DEFAULT '',
  imported_at TEXT,
  quality TEXT NOT NULL DEFAULT 'partial',
  eligibility TEXT NOT NULL DEFAULT 'unknown',
  score NUMERIC,
  coverage NUMERIC,
  profile_revision INTEGER,
  summary TEXT NOT NULL DEFAULT '',
  recommendation TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'discovered',
  follow_up TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  feedback TEXT NOT NULL DEFAULT '',
  feedback_reason TEXT NOT NULL DEFAULT '',
  stale BOOLEAN NOT NULL DEFAULT FALSE,
  is_mock BOOLEAN NOT NULL DEFAULT FALSE,
  requirements JSONB NOT NULL DEFAULT '[]'::jsonb,
  stage_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  analysis_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_key, id)
);

CREATE INDEX IF NOT EXISTS idx_os_career_jobs_owner_stage
  ON public.os_career_jobs (owner_key, stage);

-- 4. Application Inbox Events (Email status tracking & review)
CREATE TABLE IF NOT EXISTS public.os_career_application_events (
  owner_key TEXT NOT NULL REFERENCES public.os_career_workspaces(owner_key) ON DELETE CASCADE,
  id TEXT NOT NULL,
  message_digest TEXT NOT NULL,
  dedup_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'Email',
  source_timestamp TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  job_id TEXT,
  primary_source_id TEXT,
  role_label TEXT NOT NULL DEFAULT '',
  company_label TEXT NOT NULL DEFAULT '',
  proposed_stage TEXT,
  method TEXT NOT NULL DEFAULT 'rule',
  reason_code TEXT NOT NULL DEFAULT 'MANUAL_REVIEW',
  reason_detail TEXT NOT NULL DEFAULT '',
  sender_authenticated BOOLEAN NOT NULL DEFAULT FALSE,
  disposition TEXT NOT NULL DEFAULT 'pending',
  prior_stage TEXT,
  new_stage TEXT,
  stage_event_id TEXT,
  undone_by_event_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (owner_key, id)
);

CREATE INDEX IF NOT EXISTS idx_os_career_app_events_owner_disp
  ON public.os_career_application_events (owner_key, disposition);

-- 5. Pilot Review Time Logs (Manual vs Assisted time-savings form)
CREATE TABLE IF NOT EXISTS public.os_career_review_time_logs (
  owner_key TEXT NOT NULL REFERENCES public.os_career_workspaces(owner_key) ON DELETE CASCADE,
  id TEXT NOT NULL,
  mode TEXT NOT NULL,
  minutes NUMERIC NOT NULL,
  unique_jobs_reviewed INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (owner_key, id)
);

-- 6. Trial Discovery Batches (Discovery quality form)
CREATE TABLE IF NOT EXISTS public.os_career_trial_batches (
  owner_key TEXT NOT NULL REFERENCES public.os_career_workspaces(owner_key) ON DELETE CASCADE,
  id TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'email_alerts',
  alert_emails_examined INTEGER NOT NULL DEFAULT 0,
  extracted_links INTEGER NOT NULL DEFAULT 0,
  confirmed_correct_links INTEGER NOT NULL DEFAULT 0,
  rejected_links INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  unique_role_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  quality_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (owner_key, id)
);

-- Enable Row Level Security (server-only service_role access) on all normalized tables
ALTER TABLE public.os_career_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.os_career_evidence_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.os_career_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.os_career_application_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.os_career_review_time_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.os_career_trial_batches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.os_career_profiles FROM anon, authenticated;
REVOKE ALL ON TABLE public.os_career_evidence_items FROM anon, authenticated;
REVOKE ALL ON TABLE public.os_career_jobs FROM anon, authenticated;
REVOKE ALL ON TABLE public.os_career_application_events FROM anon, authenticated;
REVOKE ALL ON TABLE public.os_career_review_time_logs FROM anon, authenticated;
REVOKE ALL ON TABLE public.os_career_trial_batches FROM anon, authenticated;

GRANT ALL ON TABLE public.os_career_profiles TO service_role;
GRANT ALL ON TABLE public.os_career_evidence_items TO service_role;
GRANT ALL ON TABLE public.os_career_jobs TO service_role;
GRANT ALL ON TABLE public.os_career_application_events TO service_role;
GRANT ALL ON TABLE public.os_career_review_time_logs TO service_role;
GRANT ALL ON TABLE public.os_career_trial_batches TO service_role;
