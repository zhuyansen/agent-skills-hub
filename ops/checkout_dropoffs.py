"""Write the checkouts that ended unpaid since the last digest to a private file (email only).

stripe-fulfill keeps Stripe's checkout.session.expired (a checkout page nobody paid within 24 hours) and
payment_intent.payment_failed (a declined card) events in checkout_dropoffs (migration 054) and mails
each one as it arrives. This is the daily roll-up, with the enterprise lead each one belongs to when it
can be matched: the same email, or the PostHog id the lead's attribution carries. Added 2026-12-10 after
sponsor lead #27 reached Stripe and left without anyone knowing.

Customer emails are PII and this repo is public, so, as ops/new_leads.py does, the list goes to a file
the workflow keeps in RUNNER_TEMP for the email only, and the log gets a count.

No rows: the file is left empty. Query failed: the file says so (a silent miss would read as "none").

Since 2026-12-14 the links of the removed $149 category card (PR #156) fold into one line: crawlers that kept
those URLs still open them, stripe-fulfill no longer mails them, and listing each one read as buyers failing
to pay. The rows keep only the page, so they are told apart by what they are not (from_removed_card).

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
# Where a sponsor checkout on today's site comes from: the /submit/ button (ref sponsor--homepage-rail) or the
# bare Payment Link (no ref). Both stay listed, and so does any checkout a lead can be matched to.
LIVE_SPONSOR_TARGETS = {"homepage-rail", "(self-serve)"}
STALE_WHY = "不用管:那张卡 12-13 已拿掉,是爬虫早先记下的链接,不再单独发提醒"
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


def from_removed_card(row):
    """An expired sponsor checkout opened from the removed category card: no lead, and not today's site."""
    _, kind, sku, target, *_, lead = row
    return kind == "checkout.session.expired" and sku == "sponsor" and lead is None \
        and target not in LIVE_SPONSOR_TARGETS


def render(rows, start):
    live = [r for r in rows if not from_removed_card(r)]
    stale = len(rows) - len(live)
    since = f"{start:%m-%d %H:%M} UTC 以来"
    if not live:
        return f"## 🤖 旧卡付款链接被机器打开 {stale} 次({since},{STALE_WHY})\n" if stale else ""
    text = f"## 🛒 结账没完成 {len(live)} 条({since})\n" + "".join(entry(r) for r in live)
    return text + (f"\n另有旧卡付款链接被机器打开 {stale} 次({STALE_WHY})\n" if stale else "")


def main():
    ap = argparse.ArgumentParser(description="Unpaid checkouts since the last digest, for the email only.")
    ap.add_argument("out")
    ap.add_argument("--since", default="")
    ap.add_argument("--days", type=int, default=1)
    args = ap.parse_args()
    start, end = window(args.since, args.days)
    try:
        rows = fetch(start, end)
        text = render(rows, start)
        stale = sum(map(from_removed_card, rows))
        print(f"unpaid checkouts since {start:%Y-%m-%d %H:%M} UTC: {len(rows) - stale}, removed-card links: {stale}")
    except psycopg2.Error as exc:
        print(f"::warning::checkout_dropoffs query failed: {type(exc).__name__}")
        text = FAILED
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(text)


if __name__ == "__main__":
    main()
