"""Unit tests for ops/supabase_usage/fetch_usage.py: parsing, and the day-by-day collection with a fake source.

Run from ops/supabase_usage/: python -m pytest
"""
import json
from datetime import datetime, timezone

import fetch_usage

METRICS = "\n".join([
    "# HELP node_filesystem_size_bytes Filesystem size in bytes.",
    'node_filesystem_size_bytes{device="/dev/nvme0n1p2",fstype="ext4",mountpoint="/"} 1.0e+10',
    'node_filesystem_size_bytes{device="/dev/nvme1n1",fstype="ext4",mountpoint="/data",service_type="db"} 1.2569247744e+10',
    'node_filesystem_avail_bytes{device="/dev/nvme0n1p2",fstype="ext4",mountpoint="/"} 4.0e+09',
    'node_filesystem_avail_bytes{device="/dev/nvme1n1",fstype="ext4",mountpoint="/data",service_type="db"} 5.857e+09',
])
COUNTS = {"total_n": 1_000, "build_readme_n": 100, "build_readme_rows": 20_000, "build_catalog_n": 1_070,
          "build_catalog_rows": 320_000, "build_starts": 1, "client_rows": 7_000}
SIZES = {"catalog": 230.0, "readme": 6_000.0}


def at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def day(name: str, hours: float = 24.0) -> dict:
    return {"day": name, "hours": hours, "source": "logs", "rest_gb": 1.0, "pooler_gb": 1.0}


class FakeSource:
    """Stands in for Supabase and GitHub: every day has the same counts unless it is listed in `fail`."""

    def __init__(self, fail=(), sizes=SIZES):
        self.errors, self.asked, self.fail, self.sizes = [], [], set(fail), sizes

    def counts(self, lo, hi):
        name = lo.strftime("%Y-%m-%d")
        self.asked.append(name)
        if name in self.fail:
            self.errors.append(f"{name} 的访问日志没取到")
            return None
        return dict(COUNTS), {"catalog": "?select=id&id=gt.0&limit=300", "readme": "?select=id,readme_content"}

    def row_sizes(self, samples):
        return dict(self.sizes) if samples else {}

    def runs(self, workflow, since):
        return [{"run_started_at": "2026-12-26T06:00:00Z", "updated_at": "2026-12-26T08:00:00Z",
                 "status": "completed", "conclusion": "success"}]

    def disk(self):
        return {"size_gb": 12.57, "used_gb": 6.9}


# ── parsing ──

def test_disk_is_read_from_the_data_volume():
    assert fetch_usage.disk_from_metrics(METRICS) == {"size_gb": 12.57, "used_gb": 6.71}


def test_no_disk_when_the_data_volume_is_not_in_the_metrics():
    assert fetch_usage.disk_from_metrics("node_load1 0.5\n") is None


def test_rows_of_a_page_come_from_its_content_range():
    assert fetch_usage.rows_in("0-299/*") == 300
    assert fetch_usage.rows_in("300-357/*") == 58
    assert fetch_usage.rows_in("*/*") == 0 and fetch_usage.rows_in("") == 0 and fetch_usage.rows_in(None) == 0


def test_counts_are_numbers_and_the_sample_queries_are_kept_apart():
    row = {"total_n": "2779", "build_catalog_rows": 322936, "build_starts": 1,
           "catalog_sample": "?select=id&id=gt.0&limit=300", "readme_sample": ""}
    counts, samples = fetch_usage.split_row(row)
    assert counts == {"total_n": 2779, "build_catalog_rows": 322936, "build_starts": 1}
    assert samples == {"catalog": "?select=id&id=gt.0&limit=300"}


# ── which days get measured ──

def test_the_first_run_measures_every_day_since_the_count_restarted():
    source = FakeSource()
    usage = fetch_usage.collect(at("2026-12-27T02:00:00"), {}, source)
    assert source.asked == ["2026-12-25", "2026-12-26", "2026-12-27"]
    assert [d["day"] for d in usage["egress"]["days"]] == ["2026-12-25", "2026-12-26", "2026-12-27"]
    assert usage["cycle"] == {"start": "2026-12-25T11:43:39Z", "end": "2027-01-09T00:00:00Z", "quota_gb": 250.0}


def test_a_measured_day_records_what_the_digest_shows():
    usage = fetch_usage.collect(at("2026-12-27T02:00:00"), {}, FakeSource())
    second = usage["egress"]["days"][1]
    assert (second["hours"], second["source"], second["builds"], second["syncs"], second["client_rows"]) == (24.0, "logs", 1, 1.0, 7_000)
    assert second["rest_gb"] > 0 and second["pooler_gb"] > 1.5
    assert usage["disk"] == {"size_gb": 12.57, "used_gb": 6.9} and usage["errors"] == []


def test_days_measured_whole_by_the_last_run_are_carried_not_asked_again():
    previous = {"egress": {"days": [day("2026-12-25", hours=12.27), day("2026-12-26")]}}
    source = FakeSource()
    usage = fetch_usage.collect(at("2026-12-27T02:00:00"), previous, source)
    assert source.asked == ["2026-12-27"]
    assert [d["day"] for d in usage["egress"]["days"]] == ["2026-12-25", "2026-12-26", "2026-12-27"]


def test_a_day_the_last_run_saw_only_part_of_is_measured_again():
    previous = {"egress": {"days": [day("2026-12-25", hours=12.27), day("2026-12-26", hours=20.3)]}}
    source = FakeSource()
    fetch_usage.collect(at("2026-12-27T02:00:00"), previous, source)
    assert source.asked == ["2026-12-26", "2026-12-27"]


def test_days_the_log_no_longer_keeps_are_not_asked_and_get_filled():
    source = FakeSource()
    usage = fetch_usage.collect(at("2027-01-08T02:00:00"), {}, source)
    assert source.asked == [f"2027-01-{n:02d}" for n in range(2, 9)]
    assert usage["egress"]["filled_days"] == [f"2026-12-{n}" for n in range(25, 32)] + ["2027-01-01"]


def test_a_day_whose_log_could_not_be_read_is_filled_and_the_error_is_reported():
    usage = fetch_usage.collect(at("2026-12-27T02:00:00"), {}, FakeSource(fail=["2026-12-26"]))
    assert [(d["day"], d["source"]) for d in usage["egress"]["days"]] == [
        ("2026-12-25", "logs"), ("2026-12-26", "filled"), ("2026-12-27", "logs")]
    assert usage["errors"] == ["2026-12-26 的访问日志没取到"]


# ── row sizes ──

def test_row_sizes_measured_now_are_kept_for_the_next_run():
    assert fetch_usage.collect(at("2026-12-27T02:00:00"), {}, FakeSource())["bytes_per_row"] == SIZES


def test_without_a_fresh_measurement_the_last_runs_row_sizes_are_used():
    previous = {"bytes_per_row": {"catalog": 240.0, "readme": 6_300.0}}
    usage = fetch_usage.collect(at("2026-12-27T02:00:00"), previous, FakeSource(sizes={}))
    assert usage["bytes_per_row"] == {"catalog": 240.0, "readme": 6_300.0}


# ── what is written ──

def test_the_file_holds_totals_only_never_a_query_string():
    text = json.dumps(fetch_usage.collect(at("2026-12-27T02:00:00"), {}, FakeSource()))
    assert "select" not in text and "?" not in text


def test_without_a_token_the_file_says_so_and_estimates_nothing():
    usage = fetch_usage.without_token(at("2026-12-27T02:00:00"))
    assert usage["egress"] is None and usage["disk"] is None
    assert usage["errors"] == ["没有配置 SUPABASE_USAGE_TOKEN，流量和磁盘都没取"]


# ── the last run's file ──

def test_the_newest_earlier_file_that_has_days_is_the_one_carried(tmp_path):
    newest, older = tmp_path / "newest.json", tmp_path / "older.json"
    newest.write_text(json.dumps({"egress": None, "errors": ["x"]}), encoding="utf-8")
    older.write_text(json.dumps({"egress": {"days": [day("2026-12-26")]}}), encoding="utf-8")
    assert fetch_usage.load_previous([str(newest), str(older)]) == {"egress": {"days": [day("2026-12-26")]}}


def test_no_earlier_file_or_an_unreadable_one_carries_nothing(tmp_path):
    broken = tmp_path / "broken.json"
    broken.write_text("{not json", encoding="utf-8")
    assert fetch_usage.load_previous([]) == {}
    assert fetch_usage.load_previous([str(broken), str(tmp_path / "missing.json")]) == {}


def test_a_day_that_was_only_filled_in_is_measured_once_the_log_can_answer():
    filled = {**day("2026-12-26"), "source": "filled"}
    previous = {"egress": {"days": [day("2026-12-25", hours=12.27), filled]}}
    source = FakeSource()
    usage = fetch_usage.collect(at("2026-12-27T02:00:00"), previous, source)
    assert source.asked == ["2026-12-26", "2026-12-27"]
    assert usage["egress"]["days"][1]["source"] == "logs" and usage["egress"]["filled_days"] == []


# ── what the real source notes when something fails ──

class Reply:
    def __init__(self, status_code, text="", payload=None):
        self.status_code, self.text, self._payload = status_code, text, payload or {}

    def json(self):
        return self._payload


def source_answering(monkeypatch, reply):
    monkeypatch.setattr(fetch_usage.requests, "get", lambda *args, **kwargs: reply)
    monkeypatch.setattr(fetch_usage.time, "sleep", lambda seconds: None)
    return fetch_usage.Source("token", {})


def test_a_refused_token_is_reported_once_whatever_was_asked(monkeypatch):
    source = source_answering(monkeypatch, Reply(401))
    assert source.disk() is None
    assert source.counts(at("2026-12-26T00:00:00"), at("2026-12-27T00:00:00")) is None
    assert source.errors == ["访问令牌被拒绝（401）：SUPABASE_USAGE_TOKEN 失效或权限不够"]


def test_a_metrics_failure_is_reported_next_to_a_log_failure(monkeypatch):
    source = source_answering(monkeypatch, Reply(500))
    assert source.counts(at("2026-12-26T00:00:00"), at("2026-12-27T00:00:00")) is None
    assert source.disk() is None
    assert source.errors == ["2026-12-26 的访问日志没取到", "磁盘指标没取到"]


def test_a_log_that_keeps_answering_too_many_requests_gives_up_after_three_tries(monkeypatch):
    calls = []
    monkeypatch.setattr(fetch_usage.requests, "get", lambda *args, **kwargs: calls.append(1) or Reply(429))
    monkeypatch.setattr(fetch_usage.time, "sleep", lambda seconds: None)
    source = fetch_usage.Source("token", {})
    assert source.counts(at("2026-12-26T00:00:00"), at("2026-12-27T00:00:00")) is None
    assert len(calls) == 3 and source.errors == ["2026-12-26 的访问日志没取到"]


def test_a_log_answer_becomes_counts(monkeypatch):
    row = {"total_n": 10, "build_starts": 1, "catalog_sample": "?select=id&id=gt.0&limit=300", "readme_sample": ""}
    source = source_answering(monkeypatch, Reply(200, payload={"result": [row]}))
    assert source.counts(at("2026-12-26T00:00:00"), at("2026-12-27T00:00:00")) == (
        {"total_n": 10, "build_starts": 1}, {"catalog": "?select=id&id=gt.0&limit=300"})
    assert source.errors == []


def test_a_log_answer_that_is_not_json_counts_as_not_read(monkeypatch):
    class Garbled(Reply):
        def json(self):
            raise ValueError("no json")

    source = source_answering(monkeypatch, Garbled(200, text="<html>"))
    assert source.counts(at("2026-12-26T00:00:00"), at("2026-12-27T00:00:00")) is None
    assert source.errors == ["2026-12-26 的访问日志没取到"]


# ── measuring a row on the wire ──

def test_the_sample_page_is_replayed_at_cursors_spread_over_the_ids():
    query = "?select=id,readme_content&order=id.asc&id=gt.123456&limit=200"
    assert fetch_usage.spread(query, max_id=1_000, pages=4) == [
        "?select=id,readme_content&order=id.asc&id=gt.0&limit=200",
        "?select=id,readme_content&order=id.asc&id=gt.250&limit=200",
        "?select=id,readme_content&order=id.asc&id=gt.500&limit=200",
        "?select=id,readme_content&order=id.asc&id=gt.750&limit=200",
    ]


def test_a_query_without_a_cursor_or_an_unknown_last_id_is_replayed_as_it_is():
    assert fetch_usage.spread("?select=id&limit=300", max_id=1_000) == ["?select=id&limit=300"]
    assert fetch_usage.spread("?select=id&id=gt.5&limit=300", max_id=0) == ["?select=id&id=gt.5&limit=300"]


def test_a_rows_size_is_all_the_bytes_over_all_the_rows():
    assert fetch_usage.bytes_per_row([(69_000, 300), (81_000, 300), None, (20_000, 100)]) == 242.9


def test_no_page_read_no_row_size():
    assert fetch_usage.bytes_per_row([None, None]) is None and fetch_usage.bytes_per_row([]) is None


# ── the token's expiry ──

def test_the_tokens_expiry_from_the_environment_goes_into_the_file():
    usage = fetch_usage.with_expiry({"errors": []}, {"SUPABASE_USAGE_TOKEN_EXPIRES": " 2027-12-16T04:59:59Z\n"})
    assert usage == {"errors": [], "token_expires": "2027-12-16T04:59:59Z"}


def test_without_an_expiry_in_the_environment_the_file_says_none():
    assert fetch_usage.with_expiry({"errors": []}, {})["token_expires"] is None
    assert fetch_usage.with_expiry({"errors": []}, {"SUPABASE_USAGE_TOKEN_EXPIRES": "  "})["token_expires"] is None
