"""Unit tests for the copy-surface line in ops/analytics_digest.py.

Run from ops/: python -m pytest test_analytics_digest.py
"""
from datetime import date

import analytics_digest as digest

ROWS = [
    {"surface": "skill_detail", "events_7d": 426, "users_7d": 258},
    {"surface": "best", "events_7d": 223, "users_7d": 72},
    {"surface": "home_cli", "events_7d": 0, "users_7d": 0},
]
CAVEAT = "不能和这天之前比"


def test_names_each_surface_with_people_and_clicks():
    line = digest.copy_surface_line(ROWS, date(2027, 2, 1))
    assert line == "  ↳ 7 天按位置: 技能页 258 人 (426 次) · 专题页 72 人 (223 次) · 首页 CLI 卡片 0 人 (0 次)"


def test_caveat_lasts_while_the_window_reaches_before_skill_pages_reported():
    # 28 days after 2026-12-06 is 2027-01-03: from then on every day in the window has both.
    assert CAVEAT in digest.copy_surface_line(ROWS, date(2026, 12, 6))
    assert CAVEAT in digest.copy_surface_line(ROWS, date(2027, 1, 2))
    assert CAVEAT not in digest.copy_surface_line(ROWS, date(2027, 1, 3))


def test_an_unnamed_surface_keeps_its_key():
    line = digest.copy_surface_line([{"surface": "sub_skill", "events_7d": 3, "users_7d": 2}], date(2027, 2, 1))
    assert line == "  ↳ 7 天按位置: sub_skill 2 人 (3 次)"


def test_no_line_without_data():
    assert digest.copy_surface_line(None, date(2026, 12, 6)) is None
    assert digest.copy_surface_line([], date(2026, 12, 6)) is None


# ── Supabase usage (ops/supabase_usage) ──

USAGE = {
    "fetched_at": "2026-12-28T02:10:00Z",
    "cycle": {"start": "2026-12-25T11:43:39Z", "end": "2027-01-09T00:00:00Z", "quota_gb": 250.0},
    "egress": {"used_gb": 12.34, "daily_avg_gb": 5.1, "projected_gb": 86.2, "filled_days": [], "days": []},
    "disk": {"size_gb": 12.57, "used_gb": 6.9},
    "errors": [],
}


def digest_with(tmp_path, monkeypatch, capsys, usage):
    import json
    if usage is not None:
        (tmp_path / "supabase_usage" / "out").mkdir(parents=True)
        (tmp_path / "supabase_usage" / "out" / "usage.json").write_text(json.dumps(usage), encoding="utf-8")
    monkeypatch.setattr(digest, "ROOT", str(tmp_path))
    digest.main()
    return capsys.readouterr().out


def test_the_digest_carries_the_usage_section(tmp_path, monkeypatch, capsys):
    out = digest_with(tmp_path, monkeypatch, capsys, USAGE)
    assert "## 💾 Supabase 用量（估算）" in out and "约 **12.3 GB** / 250 GB" in out
    assert "## ⚠️ Supabase 用量预警" not in out


def test_a_usage_alert_is_printed_above_the_usage_section(tmp_path, monkeypatch, capsys):
    out = digest_with(tmp_path, monkeypatch, capsys, {**USAGE, "disk": {"size_gb": 12.57, "used_gb": 11.0}})
    assert out.index("## ⚠️ Supabase 用量预警") < out.index("## 💾 Supabase 用量（估算）")
    assert "磁盘已用 88%" in out


def test_a_digest_without_the_usage_file_says_the_check_did_not_run(tmp_path, monkeypatch, capsys):
    out = digest_with(tmp_path, monkeypatch, capsys, None)
    assert "## ⚠️ Supabase 用量预警" in out and "今天没取到 Supabase 用量" in out


# ── Google, day by day (gsc/out/daily.json, gsc/out/google-status.json) ──

def gsc_days(clicks, impressions, start="2026-12-08"):
    from datetime import date as day, timedelta as delta
    first = day.fromisoformat(start)
    return [{"date": str(first + delta(days=i)), "clicks": c, "impressions": im, "ctr": 0.0, "position": 7.0}
            for i, (c, im) in enumerate(zip(clicks, impressions))]


FLAT = gsc_days([7] * 21, [150] * 21)
STATUS = [
    {"name": "January 2027 core update", "state": "preannounced", "announced": "2026-12-16",
     "released": None, "released_posted": None, "end": None, "latest": "Preannounced …"},
    {"name": "December 2026 spam update", "state": "complete", "announced": "2026-12-08",
     "released": "2026-12-08", "released_posted": "2026-12-08", "end": "2026-12-09", "latest": "…"},
    {"name": "December 2026 core update", "state": "complete", "announced": "2026-11-24",
     "released": "2026-12-02", "released_posted": "2026-12-16", "end": "2026-12-18", "latest": "…"},
]


def test_a_flat_series_is_no_turn():
    direction, cur, base, earlier = digest.google_daily_change(FLAT)
    assert direction is None and cur["clicks"] == 7 and base["clicks"] == 7 and earlier == 7


def test_three_strong_whole_days_are_a_turn_up():
    rows = gsc_days([7] * 17 + [40, 60, 80, 2], [150] * 17 + [2000, 3000, 4000, 30])
    direction, cur, _, _ = digest.google_daily_change(rows)
    assert direction == "up" and cur["clicks"] == 60


def test_the_newest_day_is_left_out_while_it_fills_in():
    # The newest day is always low (it is still filling in), so it must not read as a drop.
    rows = gsc_days([650] * 20 + [0], [32000] * 20 + [0])
    assert digest.google_daily_change(rows)[0] is None


def test_a_fall_from_normal_traffic_is_a_turn_down():
    rows = gsc_days([650] * 17 + [100, 90, 80, 10], [32000] * 17 + [4000, 3500, 3000, 100])
    assert digest.google_daily_change(rows)[0] == "down"


def test_small_numbers_do_not_count_as_a_turn():
    # 2 -> 7 clicks a day is three times as many but only 5 more: noise at today's level.
    rows = gsc_days([2] * 17 + [7, 7, 7, 1], [100] * 17 + [300, 300, 300, 10])
    assert digest.google_daily_change(rows)[0] is None


def test_too_few_days_give_no_reading():
    # Three recent and seven earlier whole days, plus the newest day that is still filling in.
    assert digest.google_daily_change(gsc_days([7] * 10, [150] * 10)) is None
    assert digest.google_daily_change(gsc_days([7] * 11, [150] * 11)) is not None
    assert digest.google_daily_change(None) is None


def test_status_page_updates_in_words():
    assert digest.google_status_line(STATUS[0]) == "January 2027 core update：12-16 预告，还没发布"
    assert digest.google_status_line(STATUS[2]) == "December 2026 core update：12-02 发布，12-18 跑完"
    rolling = {**STATUS[2], "state": "rolling", "end": None}
    assert digest.google_status_line(rolling) == "December 2026 core update：12-02 发布，还在跑（状态页 12-16 才写）"


def digest_with_google(tmp_path, monkeypatch, capsys, daily, status):
    import json
    out = tmp_path / "gsc" / "out"
    out.mkdir(parents=True)
    if daily is not None:
        (out / "daily.json").write_text(json.dumps(daily), encoding="utf-8")
    if status is not None:
        (out / "google-status.json").write_text(json.dumps(status), encoding="utf-8")
    return digest_with(tmp_path, monkeypatch, capsys, USAGE)


def test_the_digest_lists_fourteen_days_newest_first_with_no_alert_on_a_flat_series(tmp_path, monkeypatch, capsys):
    out = digest_with_google(tmp_path, monkeypatch, capsys, FLAT, STATUS)
    assert "## GSC · Google 每天的点击（最近 14 天，太平洋时间）" in out
    assert "| 12-28（还在补数） | 7 | 150 | 7.0 |" in out
    assert out.count("| 7 | 150 | 7.0 |") == 14
    assert "- January 2027 core update：12-16 预告，还没发布" in out
    assert "## ⚠️ Google 搜索流量明显变了" not in out and "## 🔄 Google 核心更新在跑" not in out


def test_a_turn_up_and_a_rolling_core_update_get_their_headings(tmp_path, monkeypatch, capsys):
    rows = gsc_days([7] * 17 + [40, 60, 80, 2], [150] * 17 + [2000, 3000, 4000, 30])
    rolling = [{**STATUS[0], "state": "rolling", "released": "2027-01-12", "released_posted": "2027-01-12"}]
    out = digest_with_google(tmp_path, monkeypatch, capsys, rows, rolling)
    assert "## ⚠️ Google 搜索流量明显变了" in out and "最近 3 个整天日均 **60 次点击、3,000 次展示**" in out
    assert "## 🔄 Google 核心更新在跑" in out and "- January 2027 core update：01-12 发布，还在跑" in out
    assert out.index("## ⚠️ Google 搜索流量明显变了") < out.index("## GSC · Google 每天的点击")


def test_missing_files_say_so_instead_of_showing_zero(tmp_path, monkeypatch, capsys):
    out = digest_with_google(tmp_path, monkeypatch, capsys, None, None)
    assert "今天没取到每天的点击" in out and "今天没读到 Google 状态页" in out


def test_days_before_the_base_week_do_not_count():
    # 12-29: the 21 days fetched still held 12-09..12-12 (500-670 clicks), before the second drop.
    # Read against all of them, the flat suppressed days looked like a fall.
    rows = gsc_days([668, 642, 551, 513] + [7] * 17, [30968, 28022, 22527, 21432] + [150] * 17, start="2026-12-09")
    assert digest.google_daily_change(rows)[0] is None
