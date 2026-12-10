-- 053_subscribe_sends_email.sql
-- (050–052 are taken by the README side-table PR #142, not yet merged; this is the next free number.)
--
-- WHY (2026-12-10): someone called send_verification_email('admin@…', 'aaa') straight through the
-- public REST API at 05:08 UTC, and our Resend account mailed a "Confirm your subscription" letter
-- with that link. Three holes, all reachable with the anon key that ships in the site's JS:
--   1. send_verification_email(p_email, p_token) was SECURITY DEFINER and executable by PUBLIC/anon:
--      anyone could make noreply@agentskillshub.top mail any address. p_token went into the link's
--      href unescaped, so the letter could carry any link or markup (phishing from our own domain,
--      with our SPF/DKIM). Abuse would also burn the Resend quota/account the digests share.
--   2. subscribe(p_email) returned the verification token to the caller, so anyone could subscribe
--      any address and verify it at once: double opt-in did nothing. An unsubscribed address was
--      re-activated by anyone, with no confirmation.
--   3. RLS policy subscribers_anon_insert_only let anon INSERT rows with a token of its choosing,
--      then verify_email(that token): the same bypass without subscribe().
--
-- FIX
--   · subscribe() makes the token, sends the letter itself and returns only a status. Re-subscribing
--     a pending or unsubscribed address mails a new confirmation; an unsubscribed one stays inactive
--     until it is confirmed. Limits: one letter per address per 10 minutes, 60 letters an hour in all.
--   · send_verification_email() is internal: EXECUTE revoked from PUBLIC/anon/authenticated, and it
--     only mails a 64-hex token that belongs to that address's pending row.
--   · verify_email() also sets is_active and verified_at (so a confirmed re-subscribe is active again).
--   · subscribers: the anon insert policy is dropped and table/sequence privileges are revoked from
--     anon/authenticated. Every legitimate path is a SECURITY DEFINER RPC (subscribe, verify_email,
--     unsubscribe) or the service role (newsletter_runner, weekly-scorecard).
--
-- SECURITY IMPACT (RLS / grants, per CLAUDE.md "Never modify RLS policies without documenting it"):
--   | change                                   | effect                                                   |
--   |------------------------------------------|----------------------------------------------------------|
--   | DROP POLICY subscribers_anon_insert_only | anon can no longer insert subscriber rows directly        |
--   | REVOKE ALL ON subscribers FROM anon/auth | no direct table access for the public keys at all         |
--   | REVOKE EXECUTE send_verification_email   | the mail-anyone RPC is gone from the public API           |
--   | subscribe() no longer returns the token  | a caller can't verify an address it doesn't read mail for |
--   The site's sign-up still works: the browser calls subscribe(), verify_email(), unsubscribe(),
--   all still granted to anon. No data is changed; one nullable column is added.
--
-- ORDER: apply this first, then deploy the frontend that stops calling send_verification_email.
-- In between, the old frontend's extra call gets 42501 and its try/catch ignores it (no double mail).
--
-- ROLLBACK (restores the old, unsafe behaviour; only if sign-ups break):
--   GRANT EXECUTE ON FUNCTION public.send_verification_email(text, text) TO anon, authenticated;
--   and re-create the previous subscribe()/verify_email() from migration 008 + the policy from 004.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.subscribers ADD COLUMN IF NOT EXISTS verification_sent_at timestamptz;

DROP POLICY IF EXISTS subscribers_anon_insert_only ON public.subscribers;
REVOKE ALL ON TABLE public.subscribers FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.subscribers_id_seq FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.send_verification_email(p_email TEXT, p_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $func$
DECLARE
  verify_url  TEXT;
  email_html  TEXT;
  site_url    TEXT := 'https://agentskillshub.top';
  resend_key  TEXT;
  request_id  BIGINT;
BEGIN
  -- Only our own tokens, and only for the address they were made for: nothing a caller chooses
  -- ends up in the letter.
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'send_verification_email: not a subscription token';
  END IF;
  PERFORM 1 FROM subscribers WHERE email = p_email AND verification_token = p_token AND verified = false;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'send_verification_email: no pending subscription for this token';
  END IF;

  SELECT decrypted_secret INTO resend_key
  FROM vault.decrypted_secrets
  WHERE name = 'resend_api_key';

  IF resend_key IS NULL OR resend_key = '' THEN
    RAISE EXCEPTION 'resend_api_key not found in Vault — run: select vault.create_secret(''<key>'', ''resend_api_key'')';
  END IF;

  verify_url := site_url || '/verify-email?token=' || p_token;

  email_html := '<!DOCTYPE html><html><head><meta charset="utf-8"></head>'
    || '<body style="margin:0;padding:0;background:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;">'
    || '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:40px 20px;"><tr><td align="center">'
    || '<table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.06);">'
    || '<tr><td style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:32px 40px;text-align:center;">'
    || '<h1 style="color:#fff;margin:0;font-size:24px;">Agent Skills Hub</h1>'
    || '<p style="color:rgba(255,255,255,0.85);margin:8px 0 0;font-size:14px;">Discover Agent Skills, Tools & MCP Servers</p>'
    || '</td></tr>'
    || '<tr><td style="padding:40px;">'
    || '<h2 style="color:#1a1a2e;margin:0 0 16px;font-size:20px;">Confirm your subscription</h2>'
    || '<p style="color:#4a5568;line-height:1.6;margin:0 0 24px;">Thanks for subscribing to the Agent Skills Hub weekly newsletter! Click the button below to verify your email address.</p>'
    || '<table cellpadding="0" cellspacing="0" style="margin:0 auto 24px;"><tr><td style="background:#4f46e5;border-radius:8px;">'
    || '<a href="' || verify_url || '" style="display:inline-block;padding:14px 32px;color:#fff;text-decoration:none;font-weight:600;font-size:16px;">Verify Email Address</a>'
    || '</td></tr></table>'
    || '<p style="color:#718096;font-size:13px;">If you didn''t subscribe, ignore this email.</p>'
    || '</td></tr>'
    || '<tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0;">'
    || '<p style="color:#a0aec0;font-size:12px;margin:0;"><a href="' || site_url || '" style="color:#4f46e5;">Agent Skills Hub</a></p>'
    || '</td></tr>'
    || '</table></td></tr></table></body></html>';

  SELECT net.http_post(
    url := 'https://api.resend.com/emails'::text,
    body := jsonb_build_object(
      'from', 'Agent Skills Hub <noreply@agentskillshub.top>',
      'to', jsonb_build_array(p_email),
      'subject', 'Confirm your Agent Skills Hub subscription',
      'html', email_html
    ),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || resend_key,
      'Content-Type', 'application/json'
    )
  ) INTO request_id;

  RAISE LOG 'Verification email queued (request_id: %)', request_id;
END;
$func$;

REVOKE ALL ON FUNCTION public.send_verification_email(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.subscribe(p_email TEXT)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $func$
DECLARE
  v_email    TEXT := lower(trim(coalesce(p_email, '')));
  v_existing RECORD;
  v_token    TEXT;
  v_status   TEXT;
BEGIN
  IF v_email !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' OR length(v_email) > 254 THEN
    RETURN json_build_object('error', 'invalid_email');
  END IF;

  SELECT id, verified, is_active, verification_token, verification_sent_at
    INTO v_existing
    FROM subscribers
    WHERE email = v_email
    FOR UPDATE;

  IF v_existing.id IS NOT NULL AND v_existing.verified AND v_existing.is_active THEN
    RETURN json_build_object('status', 'already_subscribed');
  END IF;

  -- One letter per address per 10 minutes: a second click doesn't mail again.
  IF v_existing.id IS NOT NULL AND v_existing.verification_sent_at > now() - interval '10 minutes' THEN
    RETURN json_build_object('status', 'pending_verification');
  END IF;

  -- 60 letters an hour across the site (sign-ups run at a few a day): a flood stops here.
  IF (SELECT count(*) FROM subscribers WHERE verification_sent_at > now() - interval '1 hour') >= 60 THEN
    RETURN json_build_object('status', 'rate_limited');
  END IF;

  IF v_existing.id IS NOT NULL THEN
    -- Pending, or unsubscribed and coming back: mail a confirmation. An unsubscribed address stays
    -- inactive until it is confirmed (verify_email turns it on). Old tokens that aren't ours get replaced.
    v_token := CASE WHEN v_existing.verification_token ~ '^[0-9a-f]{64}$' AND NOT v_existing.verified
                    THEN v_existing.verification_token
                    ELSE encode(gen_random_bytes(32), 'hex') END;
    UPDATE subscribers
      SET verification_token = v_token,
          verified = false,
          is_active = CASE WHEN v_existing.verified THEN false ELSE is_active END,
          verification_sent_at = now()
      WHERE id = v_existing.id;
    v_status := 'pending_verification';
  ELSE
    v_token := encode(gen_random_bytes(32), 'hex');
    INSERT INTO subscribers (email, verification_token, verified, is_active, verification_sent_at)
      VALUES (v_email, v_token, false, true, now());
    v_status := 'created';
  END IF;

  BEGIN
    PERFORM public.send_verification_email(v_email, v_token);
  EXCEPTION WHEN OTHERS THEN
    -- The subscription is kept; clear the send time so trying again sends right away.
    UPDATE subscribers SET verification_sent_at = NULL WHERE email = v_email;
    RAISE LOG 'subscribe: confirmation not sent: %', SQLERRM;
  END;

  RETURN json_build_object('status', v_status);       -- never the token
END;
$func$;

REVOKE ALL ON FUNCTION public.subscribe(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.subscribe(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.verify_email(p_token TEXT)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $func$
DECLARE
  v_sub RECORD;
BEGIN
  IF p_token IS NULL OR length(p_token) < 10 THEN
    RETURN json_build_object('error', 'invalid_token');
  END IF;

  SELECT id, email, verified INTO v_sub
    FROM subscribers
    WHERE verification_token = p_token;

  IF v_sub.id IS NULL THEN
    RETURN json_build_object('error', 'token_not_found');
  END IF;

  IF v_sub.verified THEN
    RETURN json_build_object('status', 'already_verified', 'email', v_sub.email);
  END IF;

  UPDATE subscribers
    SET verified = true, is_active = true, verified_at = now(), verification_token = NULL
    WHERE id = v_sub.id;

  RETURN json_build_object('status', 'verified', 'email', v_sub.email);
END;
$func$;

REVOKE ALL ON FUNCTION public.verify_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_email(text) TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
