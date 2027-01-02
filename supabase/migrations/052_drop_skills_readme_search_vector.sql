-- 052: drop skills.readme_search_vector, its GIN index, its trigger and the Pro search helper
-- nothing calls any more. Step 3 of 3 (see 050 for why). This is the step that stops the stalls:
-- until it runs, every non-HOT write to skills still feeds idx_skills_readme_search_vector.
--
-- Apply only after 051 has served Pro searches without errors for a few days, and only with
-- Jason's explicit go-ahead: it cannot be undone quickly. Putting the vector back on skills
-- means re-adding the column, refilling ~300K rows in batches and rebuilding a ~1 GB GIN index,
-- with the trigger from 017.
--
-- Before applying, check that nothing reads the column: no function body names it except
-- update_skills_readme_search_vector() (dropped here) and the old _pro_search_phrase_tier
-- overload (dropped here):
--   SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE n.nspname = 'public' AND p.prosrc ILIKE '%readme_search_vector%';
-- should list _pro_search_match_estimate, _pro_search_core, _pro_search_tier_ids, the new
-- _pro_search_phrase_tier and sync_skill_readme_search, which read skill_readme_search, plus
-- the two this file drops. The site and the backend never read the column (2026-12-09: only a
-- comment in frontend/src/api/supabaseClient.ts names it).
--
-- Run it when no sync, deploy or README job is running: dropping the index and the column takes
-- an ACCESS EXCLUSIVE lock on skills. It is held only for the catalog change, but it waits for
-- every running query on skills, and every query that arrives meanwhile waits behind it. So the
-- transaction gives up after 5 s of waiting instead of queueing the site behind it; run it
-- again later if it does.
--
-- Space: the index file (1.1 GB) is freed at once. The column's values stay in each row until
-- the row is next written, and in TOAST until vacuum, so the table shrinks over the next syncs.
--
-- SECURITY IMPACT
-- - anon and authenticated can no longer read README vectors through the API
--   (skills.readme_search_vector was readable with the anon key). Nothing else changes: no
--   policy, grant or RLS setting, and no function that the API can call.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DROP TRIGGER IF EXISTS trg_skills_readme_search_vector ON public.skills;
DROP FUNCTION IF EXISTS public.update_skills_readme_search_vector();
DROP FUNCTION IF EXISTS public._pro_search_phrase_tier(tsquery, tsquery, text, text, integer, integer, integer, timestamp with time zone);
DROP INDEX IF EXISTS public.idx_skills_readme_search_vector;
ALTER TABLE public.skills DROP COLUMN IF EXISTS readme_search_vector;
COMMIT;
NOTIFY pgrst, 'reload schema';
