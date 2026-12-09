-- Rollback for 051: the three Pro search functions exactly as they were live on 2026-12-09
-- (pg_get_functiondef, read before 051 was applied). Run this file to point the Pro search back
-- at skills.readme_search_vector; it works only while 052 has not run. Owners, ACLs and SET
-- clauses are kept or restated by CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public._pro_search_match_estimate(p_tsq tsquery)
 RETURNS numeric
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_plan json;
BEGIN
  EXECUTE format(
    'EXPLAIN (FORMAT JSON) SELECT 1 FROM skills s WHERE s.readme_search_vector @@ %L::tsquery',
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
    -- One query that runs to its LIMIT, so never incomplete.
    RETURN QUERY EXECUTE
      'SELECT s.id, s.repo_full_name::text, s.repo_name::text, s.stars, s.category::text,
              s.security_grade, s.quality_score, s.repo_url::text, s.description, false
       FROM skills s WHERE true'
      || CASE WHEN v_tsq IS NOT NULL THEN ' AND s.readme_search_vector @@ $1' ELSE '' END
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
  v_and      tsquery;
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
  -- A phrase not under a NOT: its words ANDed match at least the same rows.
  IF p_tsq::text ~ '<[0-9-]+>' AND p_tsq::text !~ '!\s*\(' THEN
    v_and := regexp_replace(p_tsq::text, '<[0-9-]+>', '&', 'g')::tsquery;
  END IF;

  FOREACH v_floor IN ARRAY c_floors LOOP
    IF clock_timestamp() > v_deadline THEN
      ids := v_ids;  -- out of time: the best-starred matches found so far
      complete := false;
      RETURN;
    END IF;
    IF v_and IS NULL THEN
      EXECUTE
        'SELECT array_agg(t.id ORDER BY t.stars DESC) FROM (
           SELECT s.id, s.stars FROM skills s
           WHERE s.readme_search_vector @@ $1' || v_filter || ' AND s.stars >= $4'
        || CASE WHEN v_hi IS NULL THEN '' ELSE ' AND s.stars < $5' END
        -- a one-value tier needs no sort, so its scan stops at the limit
        || CASE WHEN v_hi - v_floor = 1 THEN '' ELSE ' ORDER BY s.stars DESC' END
        || ' LIMIT $6) t'
      INTO v_tier
      USING p_tsq, p_category, p_min_security, v_floor, v_hi, p_need - cardinality(v_ids);
      v_complete := true;
    ELSE
      SELECT r.ids, r.complete INTO v_tier, v_complete
      FROM _pro_search_phrase_tier(p_tsq, v_and, p_category, p_min_security, v_floor, v_hi,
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
       WHERE s.readme_search_vector @@ $1' || v_filter || ' AND s.stars IS NULL LIMIT $4) t'
  INTO v_tier
  USING p_tsq, p_category, p_min_security, p_need - cardinality(v_ids);
  ids := v_ids || coalesce(v_tier, '{}');
  complete := true;
END;
$function$;

