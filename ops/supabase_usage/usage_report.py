"""The digest's Supabase usage block, from ops/supabase_usage/out/usage.json: alerts first, then the section.

Pure formatting. The alert heading is what ops/send_digest_email.py looks for to flag the subject.
Disk thresholds are Supabase's own (database-size guide, read 2026-12-25): at 90% of the disk a paid
project without a spend cap grows it by 50%, at most once every four hours; at 95% with no resize
left the database turns read-only.
"""
from __future__ import annotations

from datetime import datetime, timezone

ALERT_HEADING = "## ⚠️ Supabase 用量预警"
SECTION_HEADING = "## 💾 Supabase 用量（估算）"
MISSING = "- ⚠️ **今天没取到 Supabase 用量**：取数脚本没有产出文件，流量和磁盘的预警今天不生效，见 Actions 日志。"
TOKEN_RENEW = ("在 Supabase 后台 Account → Access Tokens 新建一把（只选这个项目，Logs: Read only，最长一年），"
               "然后 `gh secret set SUPABASE_USAGE_TOKEN` 和 `gh variable set SUPABASE_USAGE_TOKEN_EXPIRES`。")
TOKEN_WARN_DAYS = 30             # Supabase lets an access token live a year at most; say so a month ahead
DISK_RULE = "到 90% 会自动扩容 50% 并按量计费，扩不动时到 95% 数据库只读。"
ESTIMATE_NOTE = "- 流量是估算：按访问日志里的请求量和同步次数算，2026-12-25 对后台分项标定过；准数看 Supabase 后台的 Usage 页。"
OVERAGE_USD_PER_GB = 0.09
NEAR_QUOTA = 0.8                 # of the quota, for the projection
SPIKE_FACTOR = 2.0               # a day against the average of the days before it
SPIKE_MIN_GB = 3.0
CLIENT_ROWS_FACTOR = 5.0         # rows read by clients other than our builds, against the usual day
CLIENT_ROWS_MIN = 500_000
DISK_WARN = 0.85                 # five points before the disk grows by itself; at ~20 MB a day that is a month's notice
COMPARE_DAYS = 7


def _md(text: str) -> str:
    return text[5:10]


def _total(day: dict) -> float:
    return day["rest_gb"] + day["pooler_gb"]


def _count(value: float) -> str:
    return f"{value:.0f}" if abs(value - round(value)) < 0.05 else f"{value:.1f}"


def _full_days(egress: dict) -> list[dict]:
    """Measured days of 24 hours: the ones that can be compared with each other."""
    return [day for day in egress["days"] if day["source"] != "filled" and day["hours"] >= 23.99]


def egress_line(usage: dict) -> str:
    egress, cycle = usage["egress"], usage["cycle"]
    used, quota = egress["used_gb"], cycle["quota_gb"]
    line = (f"- **流量**：本周期（{_md(cycle['start'])} → {_md(cycle['end'])}）约 **{used:.1f} GB** / {quota:.0f} GB"
            f"（{used / quota * 100:.0f}%）。")
    if egress.get("daily_avg_gb") is None:
        return line
    return line + f"日均 {egress['daily_avg_gb']:.1f} GB，照这个速度到周期结束约 {egress['projected_gb']:.0f} GB。"


def day_line(day: dict) -> str:
    return (f"- {_md(day['day'])} 全天 {_total(day):.1f} GB：API {day['rest_gb']:.1f} GB（构建 {day.get('builds', 0)} 次），"
            f"连接池 {day['pooler_gb']:.1f} GB（同步 {_count(day.get('syncs', 0))} 轮）。")


def egress_lines(usage: dict) -> list[str]:
    egress = usage.get("egress")
    if not egress:
        return []
    lines, full, filled = [egress_line(usage)], _full_days(egress), egress.get("filled_days") or []
    if full:
        lines.append(day_line(full[-1]))
    if filled:
        lines.append(f"- 有 {len(filled)} 天没量到（{'、'.join(_md(name) for name in filled)}），按日均补的。")
    return lines + [ESTIMATE_NOTE]


def disk_line(disk: dict | None) -> list[str]:
    if not disk or not disk.get("size_gb"):
        return []
    used, size = disk["used_gb"], disk["size_gb"]
    return [f"- **磁盘**：{used:.1f} / {size:.1f} GB（{used / size * 100:.0f}%）。{DISK_RULE}"]


def section_lines(usage: dict) -> list[str]:
    egress = egress_lines(usage)
    return [SECTION_HEADING, "", *egress[:-1], *disk_line(usage.get("disk")), *egress[-1:]]


def quota_alert(usage: dict) -> list[str]:
    egress = usage.get("egress")
    if not egress:
        return []
    quota, used, ahead = usage["cycle"]["quota_gb"], egress["used_gb"], egress.get("projected_gb") or 0
    price = OVERAGE_USD_PER_GB
    if used > quota:
        return [f"- 🚨 **流量已超出配额**：已用约 {used:.0f} GB，超出 {used - quota:.0f} GB，"
                f"约 ${(used - quota) * price:.2f}，之后每 GB ${price}。"]
    if ahead > quota:
        return [f"- 🚨 **流量预计超出配额**：照现在的速度本周期约 {ahead:.0f} GB，超出 {ahead - quota:.0f} GB，"
                f"约多付 ${(ahead - quota) * price:.2f}（每 GB ${price}）。"]
    if ahead >= NEAR_QUOTA * quota:
        return [f"- ⚠️ **流量接近配额**：照现在的速度本周期约 {ahead:.0f} GB，是 {quota:.0f} GB 配额的 {ahead / quota * 100:.0f}%。"]
    return []


def spike_alert(days: list[dict]) -> list[str]:
    if len(days) < 2:
        return []
    last, before = days[-1], days[:-1][-COMPARE_DAYS:]
    usual = sum(_total(day) for day in before) / len(before)
    if _total(last) < SPIKE_MIN_GB or _total(last) < SPIKE_FACTOR * usual:
        return []
    return [f"- ⚠️ **流量突增**：{_md(last['day'])} 用了 {_total(last):.1f} GB，是之前日均 {usual:.1f} GB 的 "
            f"{_total(last) / usual:.1f} 倍（API {last['rest_gb']:.1f} GB，连接池 {last['pooler_gb']:.1f} GB）。"]


def client_alert(days: list[dict]) -> list[str]:
    days = [day for day in days if day.get("client_rows") is not None]
    if len(days) < 2:
        return []
    last, before = days[-1]["client_rows"], sorted(day["client_rows"] for day in days[:-1][-COMPARE_DAYS:])
    usual = before[len(before) // 2]
    if last < CLIENT_ROWS_MIN or last < CLIENT_ROWS_FACTOR * usual:
        return []
    return [f"- ⚠️ **其他客户端读取量异常**：{_md(days[-1]['day'])} 读了 {last:,} 行（平时约 {usual:,} 行），可能有人在批量抓数据。"]


def disk_alert(disk: dict | None) -> list[str]:
    if not disk or not disk.get("size_gb") or disk["used_gb"] / disk["size_gb"] < DISK_WARN:
        return []
    used, size = disk["used_gb"], disk["size_gb"]
    return [f"- ⚠️ **磁盘已用 {used / size * 100:.0f}%**（{used:.1f} / {size:.1f} GB）：{DISK_RULE}"]


def _moment(text: str | None) -> datetime | None:
    try:
        moment = datetime.fromisoformat((text or "").strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def token_alert(usage: dict) -> list[str]:
    """A reminder from TOKEN_WARN_DAYS before the access token expires, and after."""
    expires, now = _moment(usage.get("token_expires")), _moment(usage.get("fetched_at"))
    if not expires or not now or (expires - now).days >= TOKEN_WARN_DAYS:
        return []
    when = "已到期" if expires <= now else f" {max((expires - now).days, 1)} 天内到期"
    return [f"- ⚠️ **Supabase 只读令牌{when}（{expires:%Y-%m-%d}）**：{TOKEN_RENEW}"]


def alert_lines(usage: dict) -> list[str]:
    full = _full_days(usage["egress"]) if usage.get("egress") else []
    errors = [f"- ⚠️ **Supabase 用量没取全**：{error}" for error in usage.get("errors") or []]
    measured = quota_alert(usage) + spike_alert(full) + client_alert(full) + disk_alert(usage.get("disk"))
    return measured + token_alert(usage) + errors


def lines(usage: dict | None) -> list[str]:
    """Everything the digest prints about Supabase usage; a missing file is itself an alert."""
    if not usage:
        return [ALERT_HEADING, "", MISSING]
    alerts = alert_lines(usage)
    return ([ALERT_HEADING, "", *alerts, ""] if alerts else []) + section_lines(usage)
