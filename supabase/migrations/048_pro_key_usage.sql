-- 048_pro_key_usage.sql
-- Count Pro searches per member key per day, so we can see whether a paying member
-- actually uses Pro (2026-12-02: the first order, 11-26, gave no way to tell).
--
-- What is stored: the key's sha256 hash (the same value member_keys.key_hash holds),
-- the UTC day, how many searches that key ran that day, and when the last one ran.
-- Not stored: the search words, the email, the IP. The email stays in member_keys only.
--
-- Counting rule, as for the trial in 040: a search is counted after it has run.
-- A search that raises (invalid key, the 8 s statement timeout, PT422 search_incomplete
-- from the core) rolls the whole call back, so it is not counted.
--
-- pro_search keeps its signature, return type, SECURITY DEFINER, search_path and
-- statement_timeout from 042, so CREATE OR REPLACE is enough and its ACL
-- (EXECUTE for anon and authenticated) is kept. Callers (frontend ProPage.tsx and the
-- agentskillshub-mcp package) both call it with POST, which runs in a read-write
-- transaction, so the INSERT is allowed.
--
-- Read it (service role / SQL editor only):
--   SELECT k.email, k.tier, k.created_at, k.expires_at,
--          coalesce(sum(u.searches), 0) AS searches, max(u.last_at) AS last_search,
--          count(u.day) AS active_days
--   FROM member_keys k LEFT JOIN pro_key_usage u USING (key_hash)
--   WHERE NOT k.revoked
--   GROUP BY 1, 2, 3, 4 ORDER BY k.created_at DESC;

CREATE TABLE IF NOT EXISTS pro_key_usage (
  key_hash  text        NOT NULL,
  day       date        NOT NULL,
  searches  integer     NOT NULL DEFAULT 0,
  last_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key_hash, day)
);

-- Deny-all, as member_keys: only service_role (bypasses RLS) and the
-- SECURITY DEFINER function below touch it.
ALTER TABLE pro_key_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pro_key_usage FROM anon, authenticated;

CREATE OR REPLACE FUNCTION pro_search(
  p_key          text,
  p_query        text    DEFAULT NULL,
  p_category     text    DEFAULT NULL,
  p_min_security text    DEFAULT NULL,
  p_limit        int     DEFAULT 200,
  p_offset       int     DEFAULT 0
)
RETURNS TABLE (
  id                 integer,
  repo_full_name     text,
  repo_name          text,
  stars              integer,
  category           text,
  security_grade     text,
  quality_score      double precision,
  repo_url           text,
  description        text,
  incomplete_results boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '8s'   -- from 036
AS $$
DECLARE
  v_hash text := encode(sha256(p_key::bytea), 'hex');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM member_keys
    WHERE key_hash = v_hash
      AND revoked = false
      AND (expires_at IS NULL OR expires_at > now())
  ) THEN
    RAISE EXCEPTION 'invalid_or_expired_key' USING errcode = '42501';
  END IF;

  RETURN QUERY SELECT * FROM _pro_search_core(
    p_query, p_category, p_min_security,
    LEAST(GREATEST(p_limit, 1), 500),   -- hard cap 500 even for Pro
    GREATEST(p_offset, 0));

  -- 048: count after the search has run (a raise above rolls this back too).
  INSERT INTO pro_key_usage AS u (key_hash, day, searches, last_at)
  VALUES (v_hash, (now() AT TIME ZONE 'utc')::date, 1, now())
  ON CONFLICT (key_hash, day)
  DO UPDATE SET searches = u.searches + 1, last_at = now();
END;
$$;
