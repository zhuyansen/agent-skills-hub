-- 049: security_checks, the security grader's record of when it last looked at a skill whose inputs
-- moved, and what it saw: input_key, a hash of what the rules read of the row apart from its README
-- text (backend/app/services/grade_refresh.py, input_key). One row per skill.
--
-- Why (2026-12-08, issue #139): every sync re-graded every README'd row whose last_synced moved, and
-- last_synced moves whenever the sync rewrites any field (stars, forks, the last push). That day 11,422
-- of the 11,848 rows waiting were there for that alone, re-scanning 1,000 of them changed no grade, and
-- each was still written back to skills, which re-inserts its README into the 1.1 GB full-text index.
-- One such write stalled past the 2-minute statement timeout and the pass graded nothing. Now a look
-- whose input_key did not change is recorded here, and skills is written only when a grade, its flags
-- or its rules stamp change.
--
-- Callers: the sync's grading step (sync.yml, SUPABASE_DB_URL as postgres) writes it. The site build
-- reads checked_at with the anon key (frontend/scripts/shared-utils.mjs, fetchAllSkills): an audit
-- page's "Audited:" date is the later of skills.security_scanned_at and checked_at, so it moves as it did
-- when every look rewrote security_scanned_at.
--
-- SECURITY IMPACT
-- - One new table, readable through the API and not writable. A table created in public starts with
--   RLS off and every privilege granted to anon and authenticated (the schema's default privileges,
--   see 029), so this file turns RLS on, revokes those privileges, grants SELECT back, and adds one
--   SELECT policy, as skills has ("skills_public_read").
-- - The rows are a skill id, a 32-character hash of public catalog fields, and a time: nothing that
--   skills does not already serve through the same key.
-- - postgres (owner; BYPASSRLS) and service_role (BYPASSRLS, keeps its grants) are unaffected.
-- - Nothing else changes: no existing table, policy, function, grant or key is touched.
--
-- Apply before deploying the code that uses it: the grader writes this table and the build reads it.
-- A skills row the sync deletes (case dedup) takes its look with it (ON DELETE CASCADE).
--
-- Rollback (after reverting the code that uses it): remove the table public.security_checks, then
-- NOTIFY pgrst, 'reload schema'. Nothing else refers to it.
CREATE TABLE IF NOT EXISTS public.security_checks (
    skill_id   integer     PRIMARY KEY REFERENCES public.skills (id) ON DELETE CASCADE,  -- skills.id is integer (001 says BIGSERIAL)
    input_key  text        NOT NULL,
    checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.security_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.security_checks FROM anon, authenticated;
GRANT SELECT ON TABLE public.security_checks TO anon, authenticated;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'security_checks' AND policyname = 'security_checks_public_read') THEN
    CREATE POLICY "security_checks_public_read" ON public.security_checks FOR SELECT USING (true);
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
