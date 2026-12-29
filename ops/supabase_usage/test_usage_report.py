"""Unit tests for ops/supabase_usage/usage_report.py: the digest's usage section and its alerts.

Run from ops/supabase_usage/: python -m pytest
"""
import usage_report as report


def day(name: str, rest: float, pooler: float, **more) -> dict:
    return {"day": name, "hours": 24.0, "source": "logs", "rest_gb": rest, "pooler_gb": pooler,
            "builds": 5, "syncs": 3.0, "client_rows": 150_000, **more}


def usage(days=None, **egress) -> dict:
    days = days if days is not None else [day("2026-12-26", 1.4, 3.8), day("2026-12-27", 1.2, 3.8)]
    return {
        "fetched_at": "2026-12-28T02:10:00Z",
        "cycle": {"start": "2026-12-25T11:43:39Z", "end": "2027-01-09T00:00:00Z", "quota_gb": 250.0},
        "egress": {"used_gb": 12.34, "daily_avg_gb": 5.1, "projected_gb": 86.2, "filled_days": [], "days": days, **egress},
        "disk": {"size_gb": 12.57, "used_gb": 6.9},
        "errors": [],
    }


# ── the section ──

def test_the_section_states_what_is_used_the_rate_and_where_the_cycle_would_end():
    lines = report.section_lines(usage())
    assert lines[0] == "## 💾 Supabase 用量（估算）"
    assert "- **流量**：本周期（12-25 → 01-09）约 **12.3 GB** / 250 GB（5%）。日均 5.1 GB，照这个速度到周期结束约 86 GB。" in lines


def test_the_last_whole_day_is_split_into_api_and_pooler():
    assert "- 12-27 全天 5.0 GB：API 1.2 GB（构建 5 次），连接池 3.8 GB（同步 3 轮）。" in report.section_lines(usage())


def test_a_sync_that_crossed_midnight_shows_as_a_fraction():
    lines = report.section_lines(usage(days=[day("2026-12-27", 1.2, 3.6, syncs=2.82)]))
    assert any("（同步 2.8 轮）" in line for line in lines)


def test_before_any_whole_day_the_section_has_no_day_line():
    lines = report.section_lines(usage(days=[day("2026-12-25", 0.3, 0.4, hours=3.0)], daily_avg_gb=5.6))
    assert not any("全天" in line for line in lines)


def test_the_disk_line_gives_used_size_and_share():
    assert "- **磁盘**：6.9 / 12.6 GB（55%）。到 90% 会自动扩容 50% 并按量计费，扩不动时到 95% 数据库只读。" in report.section_lines(usage())


def test_the_section_says_the_figure_is_an_estimate_and_where_the_real_one_is():
    assert any("估算" in line and "Usage 页" in line for line in report.section_lines(usage())[1:])


def test_days_that_were_filled_in_are_named():
    lines = report.section_lines(usage(filled_days=["2027-01-10", "2027-01-11"]))
    assert "- 有 2 天没量到（01-10、01-11），按日均补的。" in lines


def test_without_an_egress_estimate_the_disk_is_still_shown():
    data = usage()
    data["egress"] = None
    lines = report.section_lines(data)
    assert any(line.startswith("- **磁盘**") for line in lines) and not any(line.startswith("- **流量**") for line in lines)


# ── alerts ──

def test_no_alert_when_everything_is_within_bounds():
    assert report.alert_lines(usage()) == []


def test_a_projection_past_four_fifths_of_the_quota_warns():
    alerts = report.alert_lines(usage(projected_gb=215.0))
    assert alerts == ["- ⚠️ **流量接近配额**：照现在的速度本周期约 215 GB，是 250 GB 配额的 86%。"]


def test_a_projection_past_the_quota_names_the_overage_and_its_cost():
    alerts = report.alert_lines(usage(projected_gb=310.0))
    assert alerts == ["- 🚨 **流量预计超出配额**：照现在的速度本周期约 310 GB，超出 60 GB，约多付 $5.40（每 GB $0.09）。"]


def test_usage_already_past_the_quota_says_what_it_has_cost_so_far():
    alerts = report.alert_lines(usage(used_gb=260.0, projected_gb=300.0))
    assert alerts[0] == "- 🚨 **流量已超出配额**：已用约 260 GB，超出 10 GB，约 $0.90，之后每 GB $0.09。"
    assert len(alerts) == 1


def test_a_day_at_twice_the_usual_rate_is_flagged():
    days = [day("2026-12-26", 1.5, 3.5), day("2026-12-27", 1.5, 3.5), day("2026-12-28", 9.0, 3.4)]
    alerts = report.alert_lines(usage(days=days))
    assert alerts == ["- ⚠️ **流量突增**：12-28 用了 12.4 GB，是之前日均 5.0 GB 的 2.5 倍（API 9.0 GB，连接池 3.4 GB）。"]


def test_a_small_day_is_not_a_spike_even_when_it_doubles():
    days = [day("2026-12-26", 0.5, 0.5), day("2026-12-27", 1.5, 1.0)]
    assert report.alert_lines(usage(days=days)) == []


def test_other_clients_reading_far_more_rows_than_usual_is_flagged():
    days = [day("2026-12-26", 1.4, 3.8), day("2026-12-27", 1.4, 3.8), day("2026-12-28", 1.4, 3.8, client_rows=1_200_000)]
    alerts = report.alert_lines(usage(days=days))
    assert alerts == ["- ⚠️ **其他客户端读取量异常**：12-28 读了 1,200,000 行（平时约 150,000 行），可能有人在批量抓数据。"]


def test_a_disk_within_five_points_of_autoscaling_warns_about_it_and_read_only():
    data = usage()
    data["disk"] = {"size_gb": 12.57, "used_gb": 10.8}
    assert report.alert_lines(data) == ["- ⚠️ **磁盘已用 86%**（10.8 / 12.6 GB）：到 90% 会自动扩容 50% 并按量计费，扩不动时到 95% 数据库只读。"]


def test_a_disk_at_four_fifths_is_not_yet_an_alert():
    data = usage()
    data["disk"] = {"size_gb": 12.57, "used_gb": 10.3}
    assert report.alert_lines(data) == []


def test_whatever_could_not_be_read_is_an_alert():
    data = usage()
    data["errors"] = ["访问令牌被拒绝（401）：SUPABASE_USAGE_TOKEN 失效或权限不够"]
    assert report.alert_lines(data) == ["- ⚠️ **Supabase 用量没取全**：访问令牌被拒绝（401）：SUPABASE_USAGE_TOKEN 失效或权限不够"]


def test_a_missing_file_is_an_alert_not_silence():
    lines = report.lines(None)
    assert lines[0] == "## ⚠️ Supabase 用量预警"
    assert "今天没取到 Supabase 用量" in lines[2]
    assert not any(line.startswith("## 💾") for line in lines)


# ── the whole block ──

def test_alerts_come_first_under_their_own_heading_then_the_section():
    lines = report.lines(usage(projected_gb=215.0))
    assert lines[0] == "## ⚠️ Supabase 用量预警" and lines[1] == ""
    assert lines.index("## 💾 Supabase 用量（估算）") > lines.index("- ⚠️ **流量接近配额**：照现在的速度本周期约 215 GB，是 250 GB 配额的 86%。")


def test_without_alerts_there_is_no_alert_heading():
    assert report.lines(usage())[0] == "## 💾 Supabase 用量（估算）"


# ── the access token's expiry (a year at most; the date comes from a repository variable) ──

RENEW = ("在 Supabase 后台 Account → Access Tokens 新建一把（只选这个项目，Logs: Read only，最长一年），"
         "然后 `gh secret set SUPABASE_USAGE_TOKEN` 和 `gh variable set SUPABASE_USAGE_TOKEN_EXPIRES`。")


def with_token(fetched_at: str, expires) -> dict:
    return {**usage(), "fetched_at": fetched_at, "token_expires": expires}


def test_no_word_about_the_token_while_it_has_more_than_thirty_days_left():
    assert report.alert_lines(with_token("2026-12-28T02:10:00Z", "2027-12-16T04:59:59Z")) == []
    assert report.alert_lines(with_token("2027-11-15T02:10:00Z", "2027-12-16T04:59:59Z")) == []


def test_a_token_within_thirty_days_of_expiry_says_when_and_what_to_do():
    alerts = report.alert_lines(with_token("2027-11-20T02:10:00Z", "2027-12-16T04:59:59Z"))
    assert alerts == ["- ⚠️ **Supabase 只读令牌 26 天内到期（2027-12-16）**：" + RENEW]


def test_the_last_day_still_counts_as_one_day():
    alerts = report.alert_lines(with_token("2027-12-15T20:00:00Z", "2027-12-16T04:59:59Z"))
    assert alerts == ["- ⚠️ **Supabase 只读令牌 1 天内到期（2027-12-16）**：" + RENEW]


def test_an_expired_token_says_so():
    alerts = report.alert_lines(with_token("2027-12-17T02:10:00Z", "2027-12-16T04:59:59Z"))
    assert alerts == ["- ⚠️ **Supabase 只读令牌已到期（2027-12-16）**：" + RENEW]


def test_a_date_without_a_time_is_read_as_utc_midnight():
    alerts = report.alert_lines(with_token("2027-12-01T00:00:00Z", "2027-12-16"))
    assert alerts == ["- ⚠️ **Supabase 只读令牌 15 天内到期（2027-12-16）**：" + RENEW]


def test_a_missing_or_unreadable_expiry_is_no_alert():
    for value in (None, "", "next year"):
        assert report.alert_lines(with_token("2027-12-01T00:00:00Z", value)) == []
    assert report.alert_lines(usage()) == []


def test_the_expiry_reminder_shows_even_when_nothing_else_could_be_read():
    data = {"fetched_at": "2027-12-01T00:00:00Z", "cycle": usage()["cycle"], "egress": None, "disk": None,
            "errors": [], "token_expires": "2027-12-16T04:59:59Z"}
    assert report.alert_lines(data) == ["- ⚠️ **Supabase 只读令牌 15 天内到期（2027-12-16）**：" + RENEW]
