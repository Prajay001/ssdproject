-- VentureIQ AI PostgreSQL Database Schema for Supabase (security-hardened)
-- Run this whole file once in the Supabase SQL Editor of a new project.
--
-- Security model:
--   * Every table has Row Level Security (RLS) with owner-only policies.
--   * The anon (logged-out) role has no table access at all.
--   * Users cannot change their own credits or plan; only the
--     consume_ai_credits() function can lower the credit balance.
--   * No customer API keys are stored.

-- 1. Users Table
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT,
  avatar_url TEXT,
  theme TEXT DEFAULT 'dark',
  ai_credits INT NOT NULL DEFAULT 500 CHECK (ai_credits >= 0),
  notifications_enabled BOOLEAN DEFAULT true,
  plan_tier TEXT DEFAULT 'Pro',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Projects Table
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  one_sentence_idea TEXT NOT NULL,
  industry TEXT,
  stage TEXT DEFAULT 'Idea',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Startup Ideas Table
CREATE TABLE IF NOT EXISTS public.startup_ideas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  one_sentence_idea TEXT NOT NULL,
  problem TEXT NOT NULL,
  target_audience TEXT NOT NULL,
  country TEXT NOT NULL,
  stage TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Analysis Reports Table
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  startup_name TEXT NOT NULL,
  overall_score INT NOT NULL DEFAULT 75,
  status TEXT NOT NULL DEFAULT 'completed',
  report_json JSONB NOT NULL CHECK (octet_length(report_json::text) <= 500000),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Market Analysis Table
CREATE TABLE IF NOT EXISTS public.market_analysis (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID REFERENCES public.reports(id) ON DELETE CASCADE,
  tam_amount NUMERIC(15,2),
  sam_amount NUMERIC(15,2),
  som_amount NUMERIC(15,2),
  tam_label TEXT,
  sam_label TEXT,
  som_label TEXT,
  currency TEXT DEFAULT 'USD',
  industry TEXT,
  cagr_growth TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Competitors Table
CREATE TABLE IF NOT EXISTS public.competitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID REFERENCES public.reports(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT CHECK (type IN ('Direct', 'Indirect')),
  strengths TEXT[],
  weaknesses TEXT[],
  pricing TEXT,
  target_audience TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. SWOT Analysis Table
CREATE TABLE IF NOT EXISTS public.swot (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID REFERENCES public.reports(id) ON DELETE CASCADE,
  strengths TEXT[],
  weaknesses TEXT[],
  opportunities TEXT[],
  threats TEXT[],
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Revenue Models Table
CREATE TABLE IF NOT EXISTS public.revenue_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID REFERENCES public.reports(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  model_type TEXT NOT NULL,
  rank INT NOT NULL,
  description TEXT,
  pros TEXT[],
  cons TEXT[],
  estimated_arpu TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. Business Model Canvas Table
CREATE TABLE IF NOT EXISTS public.business_canvas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID REFERENCES public.reports(id) ON DELETE CASCADE,
  key_partners TEXT[],
  key_activities TEXT[],
  key_resources TEXT[],
  value_propositions TEXT[],
  customer_relationships TEXT[],
  channels TEXT[],
  customer_segments TEXT[],
  cost_structure TEXT[],
  revenue_streams TEXT[],
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. Investor Scores Table
CREATE TABLE IF NOT EXISTS public.investor_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID REFERENCES public.reports(id) ON DELETE CASCADE,
  score INT NOT NULL,
  tier TEXT NOT NULL,
  summary TEXT,
  deduction_breakdown JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 11. History Table
CREATE TABLE IF NOT EXISTS public.history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  report_id UUID REFERENCES public.reports(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL, -- 'Created', 'Renamed', 'Duplicated', 'Deleted', 'Exported'
  description TEXT NOT NULL CHECK (char_length(description) <= 500),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_projects_user_id ON public.projects(user_id);
CREATE INDEX IF NOT EXISTS idx_reports_user_id ON public.reports(user_id);
CREATE INDEX IF NOT EXISTS idx_reports_project_id ON public.reports(project_id);
CREATE INDEX IF NOT EXISTS idx_history_user_id ON public.history(user_id);
CREATE INDEX IF NOT EXISTS idx_users_auth_id ON public.users(auth_id);

-- ---------------------------------------------------------------------------
-- Helper: the public.users id of the signed-in Supabase user (or NULL)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_user_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT id FROM public.users WHERE auth_id = auth.uid()
$$;

-- New rows are owned by whoever creates them; RLS then checks the owner.
ALTER TABLE public.projects ALTER COLUMN user_id SET DEFAULT public.app_user_id();
ALTER TABLE public.reports  ALTER COLUMN user_id SET DEFAULT public.app_user_id();
ALTER TABLE public.history  ALTER COLUMN user_id SET DEFAULT public.app_user_id();

-- ---------------------------------------------------------------------------
-- Create a profile row automatically when someone signs up
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users (auth_id, email, full_name, ai_credits, plan_tier)
  VALUES (
    NEW.id,
    NEW.email,
    LEFT(COALESCE(NEW.raw_user_meta_data->>'full_name', ''), 80),
    500,
    'Pro'
  )
  ON CONFLICT (auth_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Spend AI credits: atomic, server-side, never below zero.
-- Returns the new balance, or -1 if the user does not have enough credits.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_ai_credits(amount INT)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  remaining INT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;
  IF amount IS NULL OR amount < 1 OR amount > 100 THEN
    RAISE EXCEPTION 'invalid amount' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users
     SET ai_credits = ai_credits - amount, updated_at = NOW()
   WHERE auth_id = auth.uid() AND ai_credits >= amount
  RETURNING ai_credits INTO remaining;
  RETURN COALESCE(remaining, -1);
END;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security on every table
-- ---------------------------------------------------------------------------
ALTER TABLE public.users           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.startup_ideas   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_analysis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitors     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.swot            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revenue_models  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_canvas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investor_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.history         ENABLE ROW LEVEL SECURITY;

-- users: see and edit only your own profile row
CREATE POLICY users_select_own ON public.users
  FOR SELECT TO authenticated USING (auth_id = auth.uid());
CREATE POLICY users_update_own ON public.users
  FOR UPDATE TO authenticated USING (auth_id = auth.uid()) WITH CHECK (auth_id = auth.uid());

-- projects and reports: owner only
CREATE POLICY projects_owner ON public.projects
  FOR ALL TO authenticated
  USING (user_id = public.app_user_id()) WITH CHECK (user_id = public.app_user_id());
CREATE POLICY reports_owner ON public.reports
  FOR ALL TO authenticated
  USING (user_id = public.app_user_id()) WITH CHECK (user_id = public.app_user_id());

-- startup_ideas: owner of the parent project
CREATE POLICY startup_ideas_owner ON public.startup_ideas
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = public.app_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = public.app_user_id()));

-- report detail tables: owner of the parent report
CREATE POLICY market_analysis_owner ON public.market_analysis FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()));
CREATE POLICY competitors_owner ON public.competitors FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()));
CREATE POLICY swot_owner ON public.swot FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()));
CREATE POLICY revenue_models_owner ON public.revenue_models FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()));
CREATE POLICY business_canvas_owner ON public.business_canvas FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()));
CREATE POLICY investor_scores_owner ON public.investor_scores FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()));

-- history: an append-only activity log per user
CREATE POLICY history_select_own ON public.history
  FOR SELECT TO authenticated USING (user_id = public.app_user_id());
CREATE POLICY history_insert_own ON public.history
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = public.app_user_id()
    AND (report_id IS NULL OR EXISTS (
      SELECT 1 FROM public.reports r WHERE r.id = report_id AND r.user_id = public.app_user_id()))
  );

-- ---------------------------------------------------------------------------
-- Table and function permissions (least privilege)
-- Supabase grants everything to anon/authenticated by default; take it back.
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

GRANT SELECT ON public.users TO authenticated;
GRANT UPDATE (full_name, avatar_url, theme, notifications_enabled, updated_at) ON public.users TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.projects, public.startup_ideas, public.market_analysis, public.competitors,
  public.swot, public.revenue_models, public.business_canvas, public.investor_scores
TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.reports TO authenticated;
GRANT SELECT, INSERT ON public.history TO authenticated;

REVOKE ALL ON FUNCTION public.app_user_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.consume_ai_credits(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_credits(INT) TO authenticated;
