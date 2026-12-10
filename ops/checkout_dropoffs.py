"""Write the checkouts that ended unpaid since the last digest to a private file (email only).

stripe-fulfill keeps Stripe's checkout.session.expired (a checkout page nobody paid within 24 hours) and
payment_intent.payment_failed (a declined card) events in checkout_dropoffs (migration 054) and mails
each one as it arrives. This is the daily roll-up, with the enterprise lead each one belongs to when it
can be matched: the same email, or the PostHog id the lead's attribution carries. Added 2026-12-10 after
sponsor lead #27 reached Stripe and left without anyone knowing.

Customer emails are PII and this repo is public, so, as ops/new_leads.py does, the list goes to a file
the workflow keeps in RUNNER_TEMP for the email only, and the log gets a count.

No rows: the file is left empty. Query failed: the file says so (a silent miss would read as "none").

Env: SUPABASE_DB_URL (required).
Usage: python ops/checkout_dropoffs.py <out.md> [--since ISO-8601] [--days N]
"""
import argparse
import os

import psycopg2

from new_leads import CONNECT_TIMEOUT, STATEMENT_TIMEOUT, window

# send_digest_email.py puts the text after "## " into the subject.
FAILED = "## ⚠️ 结账没完成没查成(见 Actions 日志)\n"
KIND = {"checkout.session.expired": "🛒 付款页 24 小时没付", "payment_intent.payment_failed": "❌ 付款被拒"}
QUERY = """
select d.received_at, d.event_type, d.sku, d.target, d.amount_cents, d.currency, d.email, d.decline_code,
       d.failure_message, d.card_country, d.livemode, d.object_id,
       (select min(l.id) from enterprise_leads l
         where (d.email is not null and lower(l.email) = lower(d.email))
            or (d.posthog_distinct_id is not null and l.message like '%%ph=' || d.posthog_distinct_id || '%%')) as lead_id
from checkout_dropoffs d
where d.received_at >= %s and d.received_at < %s
order by d.received_at
"""


def fetch(start, end):
    with psycopg2.connect(os.environ["SUPABASE_DB_URL"], connect_timeout=CONNECT_TIMEOUT) as conn, \
            conn.cursor() as cur:
        # SET LOCAL only: the pooler hands this connection to the next client afterwards.
        cur.execute(f"SET LOCAL statement_timeout = '{STATEMENT_TIMEOUT}'")
        cur.execute("SET LOCAL transaction_read_only = on")
        cur.execute(QUERY, (start, end))
        return cur.fetchall()


def entry(row):
    at, kind, sku, target, cents, currency, email, code, message, country, live, obj, lead = row
    money = "?" if cents is None else f"{cents / 100:.2f} {(currency or 'usd').upper()}"
    head = f"\n### {KIND.get(kind, kind)} · {at:%m-%d %H:%M} UTC · {sku or '未知产品'} {money}{'' if live else ' · 测试'}"
    fields = (("邮箱", email), ("被拒原因", code and f"{code}: {message or ''}"), ("卡的发行国", country),
              ("对应留资", lead and f"#{lead}"), ("目标", target), ("Stripe", obj))
    return "\n".join([head] + [f"{label}: {value}" for label, value in fields if value]) + "\n"


def render(rows, start):
    if not rows:
        return ""
    return f"## 🛒 结账没完成 {len(rows)} 条({start:%m-%d %H:%M} UTC 以来)\n" + "".join(entry(r) for r in rows)


def main():
    ap = argparse.ArgumentParser(description="Unpaid checkouts since the last digest, for the email only.")
    ap.add_argument("out")
    ap.add_argument("--since", default="")
    ap.add_argument("--days", type=int, default=1)
    args = ap.parse_args()
    start, end = window(args.since, args.days)
    try:
        text = render(fetch(start, end), start)
        print(f"unpaid checkouts since {start:%Y-%m-%d %H:%M} UTC: {text.count(chr(10) + '### ')}")
    except psycopg2.Error as exc:
        print(f"::warning::checkout_dropoffs query failed: {type(exc).__name__}")
        text = FAILED
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(text)


if __name__ == "__main__":
    main()
