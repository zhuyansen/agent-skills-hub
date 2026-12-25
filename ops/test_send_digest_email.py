"""Unit tests for the subject line in ops/send_digest_email.py.

Run from ops/: python -m pytest test_send_digest_email.py
"""
import send_digest_email as mail

TODAY = "2026-12-26"
QUIET = "# 数据四件套日报\n\n## 💾 Supabase 用量（估算）\n\n- **流量**：…\n"
USAGE_ALERT = "# 数据四件套日报\n\n## ⚠️ Supabase 用量预警\n\n- ⚠️ **流量接近配额**：…\n\n## 💾 Supabase 用量（估算）\n"


def test_a_usage_alert_leads_the_subject():
    assert mail.subject_for(USAGE_ALERT, "", TODAY) == "⚠️ Supabase 用量预警 · 📊 数据日报 2026-12-26 · 0 个转化事件在动"


def test_the_usage_section_alone_does_not_flag_the_subject():
    assert mail.subject_for(QUIET, "", TODAY) == "📊 数据日报 2026-12-26 · 0 个转化事件在动"


def test_a_new_lead_still_comes_before_a_usage_alert():
    subject = mail.subject_for(USAGE_ALERT, "## 🔔 新留资 1 条\n", TODAY)
    assert subject.startswith("🔔 新留资 1 条 · ⚠️ Supabase 用量预警 · 📊 数据日报")


def test_a_usage_alert_and_a_failed_job_both_show():
    md = USAGE_ALERT + "\n## ⚠️ 任务或渠道异常（需处理）\n"
    assert mail.subject_for(md, "", TODAY) == "⚠️ Supabase 用量预警 · 📊 数据日报 2026-12-26 · ⚠️ 任务或余额异常(见正文)"
