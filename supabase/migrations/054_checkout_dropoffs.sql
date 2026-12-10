-- 054_checkout_dropoffs.sql
-- (050–052 are the README side-table PR #142, not yet merged; 053 is the subscribe fix.)
--
-- WHY (2026-12-10): the Stripe webhook (supabase/functions/stripe-fulfill) heard only completed
-- checkouts. Sponsor lead #27 reached the Stripe page on 12-09 (PostHog sponsor_checkout_click)
-- and left without paying, and nothing told us. Stripe reports the two unpaid endings as events:
--   checkout.session.expired       the session reached its expiry (24 h for a Payment Link) unpaid;
--   payment_intent.payment_failed  a card was tried and declined, with the reason.
-- Both webhook endpoints (BRICKAI LIMITED, GoSailGlobal LLC) now subscribe to them; the function
-- keeps one row per event here (event_id makes Stripe's retries harmless) and mails the operator.
-- The daily digest lists the rows in its email-only section (ops/checkout_dropoffs.py).
--
-- SECURITY IMPACT (new table, per CLAUDE.md):
--   | change                                             | effect                                         |
--   |----------------------------------------------------|------------------------------------------------|
--   | new table checkout_dropoffs, RLS on, no policy     | holds customer emails (PII): deny-all by default |
--   | REVOKE ALL FROM anon, authenticated                | the public keys can't read or write it at all  |
--   | service_role keeps access                          | only stripe-fulfill (service key) writes it;   |
--   |                                                    | the digest reads it with SUPABASE_DB_URL       |
--   No existing table, policy or function changes.
--
-- ROLLBACK: removing the table deletes the records, so only with Jason's explicit OK (CLAUDE.md hard stop).
-- Unsubscribing the two events in Stripe is enough to stop new rows.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.checkout_dropoffs (
  event_id            text PRIMARY KEY,
  event_type          text NOT NULL CHECK (event_type IN ('checkout.session.expired', 'payment_intent.payment_failed')),
  object_id           text NOT NULL,
  livemode            boolean NOT NULL DEFAULT false,
  sku                 text,
  target              text,
  payment_link        text,
  posthog_distinct_id text,
  email               text,
  amount_cents        integer,
  currency            text,
  decline_code        text,
  failure_message     text,
  card_country        text,
  stripe_created      timestamptz,
  received_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS checkout_dropoffs_received_at ON public.checkout_dropoffs (received_at);

ALTER TABLE public.checkout_dropoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.checkout_dropoffs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.checkout_dropoffs TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
