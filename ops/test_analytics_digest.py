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
