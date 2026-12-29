"""Unit tests for ops/supabase_usage/usage_model.py.

Run from ops/supabase_usage/: python -m pytest
"""
from datetime import datetime, timezone

import pytest

import usage_model as model


def at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def sync(started: str, ended: str, conclusion: str | None = "success") -> dict:
    status = "completed" if conclusion else "in_progress"
    return {"run_started_at": started + "Z", "updated_at": ended + "Z", "status": status, "conclusion": conclusion}


def day(name: str, rest: float, pooler: float, hours: float = 24.0, source: str = "logs") -> dict:
    return {"day": name, "hours": hours, "rest_gb": rest, "pooler_gb": pooler, "source": source}


# ── the billing cycle ──

def test_the_cycle_turns_on_the_ninth_at_midnight_utc():
    now = at("2027-02-20T10:00:00")
    assert model.cycle_start(now) == at("2027-02-09T00:00:00")
    assert model.cycle_end(now) == at("2027-03-09T00:00:00")


def test_the_eighth_still_belongs_to_the_cycle_that_began_last_month():
    now = at("2027-03-08T23:59:59")
    assert model.cycle_start(now) == at("2027-02-09T00:00:00")
    assert model.cycle_end(now) == at("2027-03-09T00:00:00")


def test_the_ninth_at_midnight_opens_a_new_cycle():
    now = at("2027-01-09T00:00:00")
    assert model.cycle_start(now) == now
    assert model.cycle_end(now) == at("2027-02-09T00:00:00")


def test_december_rolls_into_january():
    assert model.cycle_end(at("2027-12-20T00:00:00")) == at("2028-01-09T00:00:00")
    assert model.cycle_start(at("2028-01-03T00:00:00")) == at("2027-12-09T00:00:00")


def test_the_count_restarted_when_the_spend_cap_was_switched_off():
    now = at("2026-12-28T00:00:00")
    assert model.cycle_start(now) == at("2026-12-25T11:43:39")
    assert model.cycle_end(now) == at("2027-01-09T00:00:00")


# ── day windows ──

def test_windows_are_utc_days_cut_at_the_cycle_start_and_at_now():
    windows = model.day_windows(at("2026-12-25T11:43:39"), at("2026-12-27T02:10:00"))
    assert windows == [
        ("2026-12-25", at("2026-12-25T11:43:39"), at("2026-12-26T00:00:00")),
        ("2026-12-26", at("2026-12-26T00:00:00"), at("2026-12-27T00:00:00")),
        ("2026-12-27", at("2026-12-27T00:00:00"), at("2026-12-27T02:10:00")),
    ]


def test_no_window_when_nothing_has_elapsed():
    assert model.day_windows(at("2027-01-09T00:00:00"), at("2027-01-09T00:00:00")) == []


# ── API egress from request counts ──

COUNTS = {"total_n": 40_000, "build_readme_n": 490, "build_readme_rows": 96_895,
          "build_catalog_n": 5_345, "build_catalog_rows": 1_602_290}


def test_api_egress_is_rows_times_row_size_plus_a_flat_size_for_every_other_request():
    # README 96,895 rows x 6,000 B; catalog 1,602,290 rows x 230 B; 34,165 other requests x 6,000 B; then x 1.065.
    expected = (96_895 * 6_000 + 1_602_290 * 230 + 34_165 * 6_000) * 1.065 / 1e9
    assert model.rest_gb(COUNTS, {"readme": 6_000.0, "catalog": 230.0}) == pytest.approx(expected)


def test_a_row_size_that_could_not_be_measured_falls_back_to_the_default():
    assert model.rest_gb(COUNTS, {}) == model.rest_gb(COUNTS, model.FALLBACK_BYTES_PER_ROW)
    assert model.rest_gb(COUNTS, {"readme": None, "catalog": 0}) == model.rest_gb(COUNTS, {})


def test_no_requests_no_egress():
    assert model.rest_gb({}, {}) == 0


# ── pooler egress from sync runs ──

DAY = (at("2026-12-26T00:00:00"), at("2026-12-27T00:00:00"))
NOW = at("2026-12-27T03:00:00")


def test_a_sync_inside_the_window_counts_once():
    assert model.sync_share([sync("2026-12-26T06:24:33", "2026-12-26T08:22:48")], *DAY, NOW) == pytest.approx(1.0)


def test_a_sync_across_midnight_is_split_by_time():
    runs = [sync("2026-12-26T22:00:00", "2026-12-27T00:30:00")]
    assert model.sync_share(runs, *DAY, NOW) == pytest.approx(120 / 150)
    assert model.sync_share(runs, at("2026-12-27T00:00:00"), NOW, NOW) == pytest.approx(30 / 150)


def test_a_sync_outside_the_window_counts_nothing():
    assert model.sync_share([sync("2026-12-25T06:00:00", "2026-12-25T08:00:00")], *DAY, NOW) == 0


def test_a_failed_sync_counts_for_the_part_of_a_typical_run_it_lasted():
    runs = [sync("2026-12-26T10:00:00", "2026-12-26T10:50:00", "failure")]
    assert model.sync_share(runs, *DAY, NOW) == pytest.approx(50 / model.TYPICAL_SYNC_MIN)


def test_a_long_failed_sync_never_counts_more_than_once():
    runs = [sync("2026-12-26T10:00:00", "2026-12-26T15:00:00", "cancelled")]
    assert model.sync_share(runs, *DAY, NOW) == pytest.approx(1.0)


def test_a_running_sync_counts_for_what_has_elapsed():
    now = at("2026-12-26T16:45:00")
    runs = [sync("2026-12-26T15:45:00", "2026-12-26T15:45:20", None)]
    assert model.sync_share(runs, DAY[0], now, now) == pytest.approx(60 / model.TYPICAL_SYNC_MIN)


def test_pooler_egress_is_a_daily_base_plus_a_share_per_sync():
    assert model.pooler_gb(3.0, *DAY) == pytest.approx(model.POOLER_BASE_GB + 3 * model.POOLER_PER_SYNC_GB)


def test_the_base_is_prorated_for_a_partial_day():
    assert model.pooler_gb(0.0, at("2026-12-25T12:00:00"), at("2026-12-26T00:00:00")) == pytest.approx(model.POOLER_BASE_GB / 2)


# ── days carried from the previous run ──

def test_fresh_days_replace_carried_ones():
    merged = model.merge_days([day("2027-01-10", 1, 1), day("2027-01-11", 2, 2)], [day("2027-01-11", 5, 5)],
                              at("2027-01-09T00:00:00"))
    assert [(d["day"], d["rest_gb"]) for d in merged] == [("2027-01-10", 1), ("2027-01-11", 5)]


def test_days_before_the_cycle_started_are_dropped():
    merged = model.merge_days([day("2027-01-08", 9, 9), day("2027-01-09", 1, 1)], [], at("2027-01-09T00:00:00"))
    assert [d["day"] for d in merged] == ["2027-01-09"]


def test_an_unfinished_day_from_the_last_run_is_not_carried():
    merged = model.merge_days([day("2027-01-10", 1, 1), day("2027-01-11", 2, 2, hours=3.5)], [], at("2027-01-09T00:00:00"))
    assert [d["day"] for d in merged] == ["2027-01-10"]


def test_the_first_day_of_the_restarted_count_is_whole_although_it_is_short():
    first = day("2026-12-25", 1, 1, hours=12.27)
    assert model.merge_days([first], [], at("2026-12-25T11:43:39")) == [first]


def test_a_day_nobody_measured_is_filled_with_the_average_of_the_measured_ones():
    days = [day("2027-01-09", 2, 1), day("2027-01-11", 4, 1)]
    filled = model.fill_gaps(days, at("2027-01-09T00:00:00"), at("2027-01-12T01:00:00"))
    assert [(d["day"], d["source"]) for d in filled] == [("2027-01-09", "logs"), ("2027-01-10", "filled"), ("2027-01-11", "logs")]
    assert filled[1]["rest_gb"] + filled[1]["pooler_gb"] == pytest.approx(4.0)


def test_today_is_never_filled():
    filled = model.fill_gaps([day("2027-01-09", 2, 1)], at("2027-01-09T00:00:00"), at("2027-01-10T05:00:00"))
    assert [d["day"] for d in filled] == ["2027-01-09"]


# ── totals and projection ──

def test_the_total_adds_every_day_and_the_projection_uses_the_last_seven_whole_days():
    days = [day(f"2027-01-{n:02d}", 3, 2) for n in range(9, 19)] + [day("2027-01-19", 1.0, 0.5, hours=6.0)]
    now = at("2027-01-19T06:00:00")
    total = model.totals(days, now)
    assert total["used_gb"] == pytest.approx(51.5)
    assert total["daily_avg_gb"] == pytest.approx(5.0)
    days_left = (at("2027-02-09T00:00:00") - now).total_seconds() / 86400
    assert total["projected_gb"] == pytest.approx(51.5 + 5.0 * days_left)
    assert total["filled_days"] == []


def test_with_only_part_of_a_day_measured_the_rate_is_scaled_to_a_day():
    total = model.totals([day("2026-12-25", 1.5, 1.5, hours=12.0)], at("2026-12-25T23:43:39"))
    assert total["daily_avg_gb"] == pytest.approx(6.0)


def test_filled_days_are_named_and_left_out_of_the_average():
    days = [day("2027-01-09", 2, 1), day("2027-01-10", 2, 2, source="filled"), day("2027-01-11", 4, 1)]
    total = model.totals(days, at("2027-01-12T00:00:00"))
    assert total["filled_days"] == ["2027-01-10"]
    assert total["daily_avg_gb"] == pytest.approx(4.0)


def test_nothing_measured_gives_no_rate_and_no_projection():
    total = model.totals([], at("2027-01-09T00:00:00"))
    assert total["used_gb"] == 0 and total["daily_avg_gb"] is None and total["projected_gb"] is None


def test_a_few_hours_into_a_cycle_there_is_no_rate_and_no_projection_yet():
    # 02:00 on the 9th: two hours that happen to hold the tail of a sync would project past the quota.
    total = model.totals([day("2027-01-09", 0.05, 0.55, hours=2.0)], at("2027-01-09T02:00:00"))
    assert total["used_gb"] == pytest.approx(0.6)
    assert total["daily_avg_gb"] is None and total["projected_gb"] is None
