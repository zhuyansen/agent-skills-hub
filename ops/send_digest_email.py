"""Email the analytics digest via Resend.

The daily sweep's output used to live only in the Actions Step Summary —
a dashboard nobody opens. This step pushes it to the inbox instead:
data that doesn't reach a human isn't a feedback loop.

The optional second file is the private lead list from ops/new_leads.py, the
optional third the unpaid checkouts from ops/checkout_dropoffs.py (2026-12-10).
They go first in the body and into the subject, and nowhere else: unlike the
digest they never reach the public Step Summary.

Env: RESEND_API_KEY (required), EMAIL_FROM (required),
     DIGEST_TO (optional, defaults to the operator's address).
Usage: python ops/send_digest_email.py digest.md [leads.md [dropoffs.md]]
"""
import html
import os
import re
import sys
from datetime import datetime, timedelta, timezone

import requests

TO_DEFAULT = "m17551076169@gmail.com"
# The heading ops/new_leads.py opens its file with: new leads, or a failed check.
LEADS_FLAG = re.compile(r"## (🔔 新留资 \d+ 条|⚠️ 新留资没查成)")
# new_leads.py always writes its file (empty when there are no leads), so a
# missing one means it died before writing, e.g. on an import error.
LEADS_MISSING = "## ⚠️ 新留资没查成(见 Actions 日志)\n"
# The same for ops/checkout_dropoffs.py.
DROPOFFS_FLAG = re.compile(r"## (🛒 结账没完成 \d+ 条|⚠️ 结账没完成没查成)")
DROPOFFS_MISSING = "## ⚠️ 结账没完成没查成(见 Actions 日志)\n"
# The heading ops/supabase_usage/usage_report.py opens its alerts with: egress or disk needs a look.
USAGE_FLAG = "⚠️ Supabase 用量预警"
# The headings analytics_digest.print_google_daily() prints (same strings as GOOGLE_FLAG and
# ROLLING_FLAG there): Google clicks or impressions turned sharply, or a core update is rolling out.
GOOGLE_FLAGS = ("⚠️ Google 搜索流量明显变了", "🔄 Google 核心更新在跑")
DIGEST_FOOTER = """<p style="font-size:12px;color:#888">AgentSkillsHub · Analytics Daily Sweep ·
原始 JSON 在 GitHub Actions artifact(留 30 天)</p>"""


def read_private(path, missing):
    """A private list; "" when its check found nothing, a warning when it never ran."""
    if not path:
        return ""
    if not os.path.exists(path):
        return missing
    return open(path, encoding="utf-8").read()


def subject_for(md, leads, today, dropoffs=""):
    # Surface the conversion-event count in the subject so a glance tells you
    # whether the funnel moved without even opening the mail. If a source fetch
    # failed (banner present), a "0" would be a lie — flag the outage instead
    # of reporting a false all-clear (07-12 GA-token-expiry scar).
    if "## ⚠️ 任务或渠道异常" in md:
        subject = f"📊 数据日报 {today} · ⚠️ 任务或余额异常(见正文)"
    elif "⚠️ **数据源未出数" in md:
        subject = f"📊 数据日报 {today} · ⚠️ 数据源故障(见正文)"
    elif "## ⚠️ 学术索引有问题" in md:
        subject = f"📊 数据日报 {today} · ⚠️ 论文/数据集收录有问题(见正文)"
    elif "## ⚠️ 品牌事实不一致" in md:
        subject = f"📊 数据日报 {today} · ⚠️ 品牌事实不一致(见正文)"
    else:
        conv = md.count("🎯 **")
        subject = f"📊 数据日报 {today} · {conv} 个转化事件在动"
    # A lead waiting for a reply, then a buyer who didn't finish paying, outrank everything else.
    flags = [m.group(1) for m in (LEADS_FLAG.match(leads), DROPOFFS_FLAG.match(dropoffs)) if m]
    if f"## {USAGE_FLAG}" in md:
        flags.append(USAGE_FLAG)
    flags += [flag for flag in GOOGLE_FLAGS if f"## {flag}" in md]
    return " · ".join(flags + [subject])


def main():
    if len(sys.argv) < 2 or not os.path.exists(sys.argv[1]):
        sys.exit("usage: send_digest_email.py <digest.md> [leads.md [dropoffs.md]]")
    md = open(sys.argv[1], encoding="utf-8").read()
    leads = read_private(sys.argv[2] if len(sys.argv) > 2 else "", LEADS_MISSING)
    dropoffs = read_private(sys.argv[3] if len(sys.argv) > 3 else "", DROPOFFS_MISSING)

    api_key = os.environ.get("RESEND_API_KEY")
    sender = os.environ.get("EMAIL_FROM")
    if not api_key or not sender:
        sys.exit("RESEND_API_KEY / EMAIL_FROM not set")
    to = os.environ.get("DIGEST_TO", TO_DEFAULT)

    # Beijing date for the subject (runner is UTC; 01:00 UTC = 09:00 CST)
    today = datetime.now(timezone(timedelta(hours=8))).strftime("%Y-%m-%d")
    subject = subject_for(md, leads, today, dropoffs)
    text = "\n".join(part for part in (leads, dropoffs, md) if part)

    rid = send_email(api_key, sender, to, subject, text)
    print(f"✓ digest emailed to {to} ({subject}) resend_id={rid}")


def send_email(api_key, sender, to, subject, text, footer=DIGEST_FOOTER):
    """Mail `text` as preformatted HTML through Resend and return its email id.
    Also used by send_weekly_retro.py; exits on a Resend error."""
    # lang="zh" stops Gmail's "this email appears to be in English" banner
    body = f"""<div lang="zh" style="font-family:system-ui,-apple-system,sans-serif;max-width:720px">
<pre style="font-family:ui-monospace,Menlo,monospace;font-size:13px;line-height:1.55;white-space:pre-wrap">{html.escape(text)}</pre>
{footer}
</div>"""
    r = requests.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {api_key}"},
        json={"from": sender, "to": [to], "subject": subject, "html": body},
        timeout=30,
    )
    if r.status_code >= 300:
        sys.exit(f"Resend {r.status_code}: {r.text[:300]}")
    # Return Resend's email id so a lost message can be traced in their dashboard
    try:
        return r.json().get("id", "")
    except ValueError:
        return ""


if __name__ == "__main__":
    main()
