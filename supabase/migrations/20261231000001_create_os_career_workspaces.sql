-- OS Career: Supabase Postgres migration for cross-browser & agent workspace persistence
-- Run via Supabase CLI (`supabase db push`) or paste into the Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.os_career_workspaces (
  owner_key TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL DEFAULT 1,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_os_career_workspaces_updated_at
  ON public.os_career_workspaces (updated_at DESC);

CREATE OR REPLACE FUNCTION public.set_os_career_workspaces_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_os_career_workspaces_updated_at
  ON public.os_career_workspaces;

CREATE TRIGGER trg_os_career_workspaces_updated_at
  BEFORE UPDATE ON public.os_career_workspaces
  FOR EACH ROW
  EXECUTE FUNCTION public.set_os_career_workspaces_updated_at();

-- Enable Row Level Security with no public anon/authenticated policies.
-- Access is restricted strictly to the Next.js server using SUPABASE_SECRET_KEY
-- (sb_secret_..., which resolves to the built-in Postgres service_role).
ALTER TABLE public.os_career_workspaces ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.os_career_workspaces FROM anon, authenticated;
GRANT ALL ON TABLE public.os_career_workspaces TO service_role;
