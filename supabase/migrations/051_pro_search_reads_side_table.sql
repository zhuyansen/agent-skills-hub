-- 051: the Pro search reads README vectors from skill_readme_search (050) instead of
-- skills.readme_search_vector. Step 2 of 3 (see 050 for why). Apply only after
-- ops/readme_search/backfill.py has filled skill_readme_search, built its GIN index and analyzed
-- it, and after ops/readme_search/compare.py has shown that these functions return what the
-- current ones do.
--
-- Same search, same results; only where the vector is read changes:
-- - _pro_search_match_estimate plans its count against skill_readme_search.
-- - _pro_search_core, index walk (037): skills is still walked in stars order, and each row's
--   vector is now tested through a lookup by skill_id. That subquery cannot be turned into a
--   join, so the plan keeps its shape: it tests rows until the LIMIT is reached.
-- - _pro_search_tier_ids (037, 038): the GIN index can no longer be ANDed with a stars index of
--   the same table, so the ids that match are read from skill_readme_search once per search
--   (exact: no vector is decompressed) and each star tier filters skills by them
--   (s.id = ANY(...)). For a query with a quoted phrase, those ids come from its indexable
--   words: phrases relaxed to their words ANDed, as in 038, and negated parts dropped
--   (querytree()), which matches every row the query matches. Word order and negations are then
--   checked row by row on the best-starred candidates, within the 038 budget. 038 kept a
--   negated phrase ('-"open source"') on the 037 path; it now takes the same candidate path.
-- - _pro_search_phrase_tier: a new overload takes those ids instead of a tsquery. The old one
--   (tsquery, tsquery, ...) is no longer called and is dropped in 052.
-- Ties in stars may come back in another order, as they could before: ORDER BY s.stars DESC
-- has no tie-breaker.
--
-- SECURITY IMPACT
-- - CREATE OR REPLACE keeps the owner and ACL of _pro_search_core, _pro_search_tier_ids and
--   _pro_search_match_estimate (EXECUTE for postgres and service_role only; revoked from
--   PUBLIC, anon and authenticated in 035/037/042). Their SET clauses are restated unchanged.
-- - The new _pro_search_phrase_tier(tsquery, integer[], ...) takes no key and applies no caps,
--   like the overload it replaces, so EXECUTE is revoked from PUBLIC, anon and authenticated
--   and granted to service_role, as on the old one. It runs only inside _pro_search_tier_ids.
-- - pro_search and pro_search_trial are not touched: key check, trial caps, row caps, time
--   limits and returned columns are unchanged. No table, index, policy or RLS change.
--
-- Rollback (only before 052): run ops/readme_search/rollback-051.sql, the three functions as
-- they were live on 2026-12-09. The old overload of _pro_search_phrase_tier is still there
-- until 052, and the new one is harmless when nothing calls it.

CREATE OR REPLACE FUNCTION public._pro_search_match_estimate(p_tsq tsquery)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_plan json;
BEGIN
  EXECUTE format(
    'EXPLAIN (FORMAT JSON) SELECT 1 FROM skill_readme_search r WHERE r.readme_search_vector @@ %L::tsquery',
    p_tsq::text)
  INTO v_plan;
  RETURN (v_plan -> 0 -> 'Plan' ->> 'Plan Rows')::numeric;
END;
$function$;

CREATE OR REPLACE FUNCTION public._pro_search_core(p_query text, p_category text, p_min_security text, p_limit integer, p_offset integer)
 RETURNS TABLE(id integer, repo_full_name text, repo_name text, stars integer, category text, security_grade text, quality_score double precision, repo_url text, description text, incomplete_results boolean)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  c_walk_rows CONSTANT numeric := 1000;  -- rows a walk may expect to test; see 037
  v_tsq        tsquery;
  v_need       int := p_limit + p_offset;
  v_walk       boolean := true;
  v_ids        int[];
  v_incomplete boolean;
BEGIN
  IF coalesce(p_query, '') <> '' THEN
    v_tsq := websearch_to_tsquery('english', p_query);
    IF numnode(v_tsq) = 0 THEN
      RETURN;  -- only stop words: nothing can match
    END IF;
    -- A quoted phrase ("<->", "<2>") is checked row by row, so it never walks.
    v_walk := v_tsq::text !~ '<[0-9-]+>'
      AND v_need * (SELECT c.reltuples FROM pg_class c WHERE c.oid = 'skills'::regclass)
          <= c_walk_rows * _pro_search_match_estimate(v_tsq);
  END IF;

  IF v_walk THEN
    -- One query that runs to its LIMIT, so never incomplete. The vector is tested per row,
    -- in stars order (051): a correlated subquery, never a join.
    RETURN QUERY EXECUTE
      'SELECT s.id, s.repo_full_name::text, s.repo_name::text, s.stars, s.category::text,
              s.security_grade, s.quality_score, s.repo_url::text, s.description, false
       FROM skills s WHERE true'
      || CASE WHEN v_tsq IS NOT NULL THEN
           ' AND (SELECT r.readme_search_vector @@ $1 FROM skill_readme_search r WHERE r.skill_id = s.id)'
         ELSE '' END
      || CASE WHEN p_category IS NOT NULL THEN ' AND s.category = $2' ELSE '' END
      || CASE WHEN p_min_security IS NOT NULL THEN ' AND s.security_grade = $3' ELSE '' END
      || ' ORDER BY s.stars DESC LIMIT $4 OFFSET $5'
    USING v_tsq, p_category, p_min_security, p_limit, p_offset;
    RETURN;
  END IF;

  SELECT t.ids, NOT t.complete INTO v_ids, v_incomplete
  FROM _pro_search_tier_ids(v_tsq, p_category, p_min_security, v_need) t;
  -- Stopped before this page had a single row: an empty page would read as
  -- "no matches", so say what happened instead.
  IF v_incomplete AND cardinality(v_ids) <= p_offset THEN
    RAISE EXCEPTION 'search_incomplete' USING errcode = 'PT422',
      DETAIL = 'The search reached its time limit before it found a match for this page.',
      HINT = 'Pick a category or grade, or remove the quotes, so the search can finish.';
  END IF;
  RETURN QUERY
    SELECT s.id, s.repo_full_name::text, s.repo_name::text, s.stars, s.category::text,
           s.security_grade, s.quality_score, s.repo_url::text, s.description, v_incomplete
    FROM unnest(v_ids[p_offset + 1 : v_need]) WITH ORDINALITY AS r(id, ord)
    JOIN skills s ON s.id = r.id
    ORDER BY r.ord;
END;
$function$;

-- Candidates of one star tier, best-starred first, taken from p_match (ids of rows that hold
-- the query's indexable words); word order and negations of p_tsq are checked row by row.
-- complete is false when the tier was not fully checked (deadline, or more than
-- c_max_candidates). Same as 038's overload apart from where the candidates and vectors come from.
CREATE OR REPLACE FUNCTION public._pro_search_phrase_tier(p_tsq tsquery, p_match integer[], p_category text, p_min_security text, p_floor integer, p_hi integer, p_need integer, p_deadline timestamp with time zone, OUT ids integer[], OUT complete boolean)
 RETURNS record
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET enable_indexscan TO 'off'
 SET enable_seqscan TO 'off'
AS $function$
DECLARE
  c_max_candidates CONSTANT int := 5000;  -- per tier
  c_chunk          CONSTANT int := 50;    -- candidates checked between deadline checks
  v_cand int[];
  v_hit  int[];
  v_next int := 1;
BEGIN
  EXECUTE
    'SELECT array_agg(t.id ORDER BY t.stars DESC) FROM (
       SELECT s.id, s.stars FROM skills s
       WHERE s.id = ANY($1)'
    || CASE WHEN p_category IS NOT NULL THEN ' AND s.category = $2' ELSE '' END
    || CASE WHEN p_min_security IS NOT NULL THEN ' AND s.security_grade = $3' ELSE '' END
    || ' AND s.stars >= $4'
    || CASE WHEN p_hi IS NULL THEN '' ELSE ' AND s.stars < $5' END
    || CASE WHEN p_hi - p_floor = 1 THEN '' ELSE ' ORDER BY s.stars DESC' END
    || ' LIMIT $6) t'
  INTO v_cand
  USING p_match, p_category, p_min_security, p_floor, p_hi, c_max_candidates + 1;
  v_cand := coalesce(v_cand, '{}');
  ids := '{}';

  WHILE v_next <= least(cardinality(v_cand), c_max_candidates) LOOP
    -- ts_match_vq is the function behind @@. Calling it directly keeps the GIN
    -- index out of this lookup, so only these candidates are decompressed.
    SELECT array_agg(u.id ORDER BY u.ord) INTO v_hit
    FROM unnest(v_cand[v_next : v_next + c_chunk - 1]) WITH ORDINALITY AS u(id, ord)
    JOIN skill_readme_search r ON r.skill_id = u.id
    WHERE ts_match_vq(r.readme_search_vector, p_tsq);
    ids := ids || coalesce(v_hit, '{}');
    v_next := v_next + c_chunk;
    EXIT WHEN cardinality(ids) >= p_need OR clock_timestamp() > p_deadline;
  END LOOP;
  complete := v_next > cardinality(v_cand) AND cardinality(v_cand) <= c_max_candidates;
END;
$function$;
REVOKE ALL ON FUNCTION public._pro_search_phrase_tier(tsquery, integer[], text, text, integer, integer, integer, timestamp with time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._pro_search_phrase_tier(tsquery, integer[], text, text, integer, integer, integer, timestamp with time zone) TO service_role;

CREATE OR REPLACE FUNCTION public._pro_search_tier_ids(p_tsq tsquery, p_category text, p_min_security text, p_need integer, OUT ids integer[], OUT complete boolean)
 RETURNS record
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
 SET enable_indexscan TO 'off'
 SET enable_seqscan TO 'off'
AS $function$
DECLARE
  c_floors   CONSTANT int[] := ARRAY[10000, 1000, 100, 10, 3, 2, 1, 0];  -- see 037
  c_budget   CONSTANT interval := '2.5 seconds';  -- per search; see 038
  v_deadline timestamptz := clock_timestamp() + c_budget;
  v_filter   text := '';
  v_check    boolean := false;  -- a phrase: candidates are checked row by row
  v_index_q  text;              -- what the GIN index answers exactly; NULL: every row
  v_match    int[];
  v_ids      int[] := '{}';
  v_tier     int[];
  v_complete boolean;
  v_floor    int;
  v_hi       int;   -- exclusive upper bound of the current tier; NULL = none
BEGIN
  IF p_category IS NOT NULL THEN
    v_filter := v_filter || ' AND s.category = $2';
  END IF;
  IF p_min_security IS NOT NULL THEN
    v_filter := v_filter || ' AND s.security_grade = $3';
  END IF;
  v_index_q := p_tsq::text;
  -- GIN keeps no word positions. For a phrase, ask it for the rows holding the query's
  -- indexable words (negated parts dropped, phrases relaxed to their words ANDed): a superset.
  IF p_tsq::text ~ '<[0-9-]+>' THEN
    v_check := true;
    v_index_q := regexp_replace(nullif(querytree(p_tsq), 'T'), '<[0-9-]+>', '&', 'g');
  END IF;
  IF v_index_q IS NULL THEN
    SELECT array_agg(r.skill_id) INTO v_match FROM skill_readme_search r;
  ELSE
    SELECT array_agg(r.skill_id) INTO v_match
    FROM skill_readme_search r WHERE r.readme_search_vector @@ v_index_q::tsquery;
  END IF;
  v_match := coalesce(v_match, '{}');

  FOREACH v_floor IN ARRAY c_floors LOOP
    IF clock_timestamp() > v_deadline THEN
      ids := v_ids;  -- out of time: the best-starred matches found so far
      complete := false;
      RETURN;
    END IF;
    IF NOT v_check THEN
      EXECUTE
        'SELECT array_agg(t.id ORDER BY t.stars DESC) FROM (
           SELECT s.id, s.stars FROM skills s
           WHERE s.id = ANY($1)' || v_filter || ' AND s.stars >= $4'
        || CASE WHEN v_hi IS NULL THEN '' ELSE ' AND s.stars < $5' END
        -- a one-value tier needs no sort, so its scan stops at the limit
        || CASE WHEN v_hi - v_floor = 1 THEN '' ELSE ' ORDER BY s.stars DESC' END
        || ' LIMIT $6) t'
      INTO v_tier
      USING v_match, p_category, p_min_security, v_floor, v_hi, p_need - cardinality(v_ids);
      v_complete := true;
    ELSE
      SELECT r.ids, r.complete INTO v_tier, v_complete
      FROM _pro_search_phrase_tier(p_tsq, v_match, p_category, p_min_security, v_floor, v_hi,
                                   p_need - cardinality(v_ids), v_deadline) r;
    END IF;
    v_ids := v_ids || coalesce(v_tier, '{}');
    IF cardinality(v_ids) >= p_need THEN
      ids := v_ids[1 : p_need];
      complete := true;
      RETURN;
    END IF;
    IF NOT v_complete THEN
      ids := v_ids;  -- a tier left unfinished: lower tiers would break the order
      complete := false;
      RETURN;
    END IF;
    v_hi := v_floor;
  END LOOP;

  -- The old ORDER BY put NULL stars last; there are none today.
  EXECUTE
    'SELECT array_agg(t.id) FROM (
       SELECT s.id FROM skills s
       WHERE s.id = ANY($1)' || v_filter || ' AND s.stars IS NULL'
    || CASE WHEN v_check THEN
         ' AND (SELECT ts_match_vq(r.readme_search_vector, $5) FROM skill_readme_search r WHERE r.skill_id = s.id)'
       ELSE '' END
    || ' LIMIT $4) t'
  INTO v_tier
  USING v_match, p_category, p_min_security, p_need - cardinality(v_ids), p_tsq;
  ids := v_ids || coalesce(v_tier, '{}');
  complete := true;
END;
$function$;
