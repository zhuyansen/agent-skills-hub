"""Unpaid checkouts in the daily digest (2026-12-10): the public PostHog section carries no PII, the
private Stripe list renders each drop-off with its lead, and the email subject flags both lists."""

import importlib.util
import sys
from datetime import datetime, timezone
from pathlib import Path

OPS = Path(__file__).resolve().parents[2] / "ops"
sys.path.insert(0, str(OPS))  # checkout_dropoffs imports new_leads, as it does when the workflow runs it


def load(name):
    spec = importlib.util.spec_from_file_location(name, OPS / f"{name}.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


digest = load("analytics_digest")
dropoffs = load("checkout_dropoffs")
mailer = load("send_digest_email")

AT = datetime(2026, 12, 10, 18, 22, tzinfo=timezone.utc)


def test_public_section_lists_unpaid_clicks_without_pii():
    rows = [
        {"event": "sponsor_checkout_click", "visitor": "01a25c0b", "clicked_at": "2026-12-09T18:22:40Z", "country": "IN", "paid": False},
        {"event": "pro_checkout_click", "visitor": "9f00aa11", "clicked_at": "2026-12-08T10:00:00Z", "country": "US", "paid": True},
    ]
    text = "\n".join(digest.checkout_click_lines(rows))
    assert "点了结账 **2** 人次 · 付了款 1 · **没付 1**" in text
    assert "| 2026-12-09 18:22 | 首页赞助位 | IN | `01a25c0b` |" in text
    assert "9f00aa11" not in text and "@" not in text


def test_public_section_with_everyone_paid_has_no_table():
    text = "\n".join(digest.checkout_click_lines([{"event": "pro_checkout_click", "paid": True}]))
    assert "没付 0" in text and "| 点结账的时间" not in text


def row(kind="checkout.session.expired", email="contact@thecognitive.io", code=None, live=True, lead=27):
    return (AT, kind, "sponsor", "homepage-rail", 6900, "usd", email, code, "Your card was declined." if code else None,
            "IN" if code else None, live, "cs_live_1", lead)


def test_private_list_shows_each_dropoff_with_its_lead():
    text = dropoffs.render([row(), row("payment_intent.payment_failed", code="do_not_honor", lead=None)], AT)
    assert text.startswith("## 🛒 结账没完成 2 条(12-10 18:22 UTC 以来)")
    assert "🛒 付款页 24 小时没付 · 12-10 18:22 UTC · sponsor 69.00 USD" in text
    assert "邮箱: contact@thecognitive.io" in text and "对应留资: #27" in text
    assert "被拒原因: do_not_honor: Your card was declined." in text and "卡的发行国: IN" in text


def test_private_list_marks_test_mode_and_is_empty_without_rows():
    assert " · 测试" in dropoffs.render([row(live=False)], AT)
    assert dropoffs.render([], AT) == ""


def test_subject_flags_leads_then_dropoffs():
    md = "# digest\n🎯 **a**"
    leads = "## 🔔 新留资 1 条(12-09 04:53 UTC 以来)\n"
    drops = "## 🛒 结账没完成 2 条(12-10 18:22 UTC 以来)\n"
    assert mailer.subject_for(md, leads, "2026-12-11", drops) == "🔔 新留资 1 条 · 🛒 结账没完成 2 条 · 📊 数据日报 2026-12-11 · 1 个转化事件在动"
    assert mailer.subject_for(md, "", "2026-12-11", drops).startswith("🛒 结账没完成 2 条 · ")
    assert mailer.subject_for(md, "", "2026-12-11", mailer.DROPOFFS_MISSING).startswith("⚠️ 结账没完成没查成 · ")
    assert mailer.subject_for(md, "", "2026-12-11") == "📊 数据日报 2026-12-11 · 1 个转化事件在动"


def test_missing_private_file_becomes_a_warning(tmp_path):
    assert mailer.read_private("", mailer.DROPOFFS_MISSING) == ""
    assert mailer.read_private(str(tmp_path / "none.md"), mailer.DROPOFFS_MISSING) == mailer.DROPOFFS_MISSING
