-- 050: skill_readme_search, a side table for the Pro search's README full-text vector, kept up
-- to date by two triggers on skills. Step 1 of 3 in moving that vector and its index off skills:
-- 050 (this file) adds the table, ops/readme_search/backfill.py fills it and builds its index,
-- 051 points the Pro search functions at it, and 052 drops skills.readme_search_vector, its
-- trigger and its index.
--
-- Why (2026-12-09; issues #125 and #139): skills carries idx_skills_readme_search_vector, a GIN
-- index of every README (1,139 MB on 2026-12-09, for a 448 MB table). Only 26% of updates on
-- skills are HOT, so nearly every write (a score, a star count, last_synced, a grade) re-inserts
-- the row's whole README vector into that index's pending list, and whichever write fills the
-- list merges it into the index. Since stats were reset on 2026-10-06, 143 write statements on
-- skills have taken more than 30 s at worst, up to 118 s; the 81 write statements on every
-- other table (206,552 calls) never took more than 1.4 s. On 2026-12-08 those stalls stopped
-- the grader (05:09 sync, #139), all three writes of renamed-repos (13:43), and a 200-row batch
-- of the sync's upsert (21:12), each at its statement timeout. In the side table the vector is
-- written only when the text it is made of changes (repo_name, description, readme_content):
-- about a thousand rows a day instead of every row the sync, scorer or grader touches.
--
-- What changes now: nothing reads the new table until 051. Every insert into skills, and every
-- update that changes repo_name, description or readme_content, also writes the row's vector
-- here, computed exactly as update_skills_readme_search_vector() (017) computes it for skills.
-- An update that names those columns but leaves their values as they were writes nothing. The
-- 017 trigger keeps filling skills.readme_search_vector until 052, so for a while a README
-- change computes its vector twice (a few ms each).
--
-- Callers: every writer of skills (the sync, renamed_repos.py, readme_backfill.py and the other
-- jobs that connect as postgres) fires the triggers. The trigger function is SECURITY DEFINER,
-- so a writer of skills that holds no privilege on skill_readme_search still succeeds.
--
-- SECURITY IMPACT
-- - One new table that the API cannot read or write. A table created in public starts with RLS
--   off and every privilege granted to anon and authenticated (the schema's default
--   privileges, see 029), so this file turns RLS on and revokes those privileges, and adds no
--   policy. Only postgres (owner) and service_role (BYPASSRLS, keeps its grants) can read it:
--   the Pro search functions run as postgres (pro_search and pro_search_trial are SECURITY
--   DEFINER). The same vectors are readable today by anyone with the anon key as
--   skills.readme_search_vector; 052 removes that column.
-- - One new function, sync_skill_readme_search(), SECURITY DEFINER with search_path pinned to
--   public. It returns trigger, so it can only run as a trigger: PostgREST cannot call it.
--   EXECUTE is revoked from PUBLIC, anon and authenticated anyway.
-- - Two new triggers on skills. No column, policy, grant or existing function of skills changes.
--
-- Apply this file, then run ops/readme_search/backfill.py (copies the existing vectors in
-- batches, then builds the index and analyzes the table; it says when a sync or another writer
-- of skills is running), then 051. A skills row that is deleted (case dedup, renamed_repos
-- merges) takes its vector with it (ON DELETE CASCADE).
--
-- Rollback (only before 051, or after reverting 051): remove the two triggers
-- trg_skill_readme_search_insert and trg_skill_readme_search_update from skills, the function
-- sync_skill_readme_search(), then the table public.skill_readme_search. skills is untouched.
CREATE TABLE IF NOT EXISTS public.skill_readme_search (
    skill_id             integer  PRIMARY KEY REFERENCES public.skills (id) ON DELETE CASCADE,  -- skills.id is integer
    readme_search_vector tsvector NOT NULL
);
ALTER TABLE public.skill_readme_search ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.skill_readme_search FROM anon, authenticated;

-- The vector exactly as update_skills_readme_search_vector() (017) builds it on skills.
CREATE OR REPLACE FUNCTION public.sync_skill_readme_search()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO skill_readme_search AS r (skill_id, readme_search_vector)
  VALUES (NEW.id,
          setweight(to_tsvector('english', COALESCE(NEW.repo_name, '')), 'A') ||
          setweight(to_tsvector('english', COALESCE(NEW.description, '')), 'B') ||
          setweight(to_tsvector('english', COALESCE(NEW.readme_content, '')), 'C'))
  ON CONFLICT (skill_id) DO UPDATE SET readme_search_vector = EXCLUDED.readme_search_vector
    WHERE r.readme_search_vector IS DISTINCT FROM EXCLUDED.readme_search_vector;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_skill_readme_search() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_skill_readme_search_insert ON public.skills;
CREATE TRIGGER trg_skill_readme_search_insert
  AFTER INSERT ON public.skills
  FOR EACH ROW EXECUTE FUNCTION public.sync_skill_readme_search();

-- The cheap comparisons first: readme_content is compared only when the other two are equal.
DROP TRIGGER IF EXISTS trg_skill_readme_search_update ON public.skills;
CREATE TRIGGER trg_skill_readme_search_update
  AFTER UPDATE OF repo_name, description, readme_content ON public.skills
  FOR EACH ROW
  WHEN (OLD.repo_name IS DISTINCT FROM NEW.repo_name
        OR OLD.description IS DISTINCT FROM NEW.description
        OR OLD.readme_content IS DISTINCT FROM NEW.readme_content)
  EXECUTE FUNCTION public.sync_skill_readme_search();
