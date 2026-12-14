"""Unit tests for the roll-up in ops/checkout_dropoffs.py.

Run from ops/: python -m pytest test_checkout_dropoffs.py
"""
from datetime import datetime, timezone

import checkout_dropoffs as dropoffs
from send_digest_email import DROPOFFS_FLAG

START = datetime(2026, 12, 13, 8, 44, tzinfo=timezone.utc)
AT = datetime(2026, 12, 14, 5, 17, tzinfo=timezone.utc)


def row(sku="sponsor", target="KilledByAPixel/LittleJS-AI", lead=None, kind="checkout.session.expired"):
    cents = {"sponsor": 6900, "pro": 2900}.get(sku)
    return (AT, kind, sku, target, cents, "usd", None, None, None, None, True, "cs_live_x", lead)


def test_removed_card_links_fold_into_one_line_after_the_real_checkouts():
    text = dropoffs.render([row(), row(target="cloudflare/security-audit-skill"), row(sku="pro", target="web")], START)
    assert text.startswith("## 🛒 结账没完成 1 条(12-13 08:44 UTC 以来)\n")
    assert text.count("\n### ") == 1 and "LittleJS-AI" not in text
    assert text.endswith("\n另有旧卡付款链接被机器打开 2 次(不用管:那张卡 12-13 已拿掉,是爬虫早先记下的链接,不再单独发提醒)\n")
    assert DROPOFFS_FLAG.match(text).group(1) == "🛒 结账没完成 1 条"


def test_only_removed_card_links_give_one_line_and_no_subject_flag():
    text = dropoffs.render([row(), row(target="claude-skill")], START)
    assert text.count("\n") == 1 and "## 🤖 旧卡付款链接被机器打开 2 次(12-13 08:44 UTC 以来," in text
    assert not DROPOFFS_FLAG.match(text)


def test_the_sponsor_button_a_bare_link_and_a_matched_lead_stay_listed():
    rows = [row(target="homepage-rail"), row(target="(self-serve)"), row(target="https///thecognitive/io", lead=27)]
    text = dropoffs.render(rows, START)
    assert text.startswith("## 🛒 结账没完成 3 条") and "机器" not in text


def test_a_declined_card_is_never_folded():
    assert not dropoffs.from_removed_card(row(kind="payment_intent.payment_failed", target=None))


def test_no_rows_no_text():
    assert dropoffs.render([], START) == ""
