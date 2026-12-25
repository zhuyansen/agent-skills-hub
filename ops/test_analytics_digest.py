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
