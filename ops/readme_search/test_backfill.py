"""Unit tests for the free-space check and the running-workflow check in ops/readme_search/backfill.py.

Run from ops/readme_search/: python -m pytest test_backfill.py
"""
import json
import time
from types import SimpleNamespace

import pytest

import backfill

GIB = 1024 ** 3


def test_room_when_the_reserve_stays_free():
    assert backfill.space_problem(free=5 * GIB, needed=3 * GIB, reserve=GIB) == ""


def test_no_room_when_the_new_data_would_eat_the_reserve():
    problem = backfill.space_problem(free=int(1.6e9), needed=int(1.5e9), reserve=GIB)
    assert "1.60 GB free" in problem and "about 1.50 GB to add" in problem
    assert "short by 0.97 GB" in problem and "Grow the disk first" in problem


def test_an_unreadable_volume_is_a_problem_not_a_pass():
    assert "cannot be read" in backfill.space_problem(free=None, needed=0)


def test_project_ref_from_the_pooler_user_and_from_the_direct_host():
    ref = "abcdefghij0123456789"
    assert backfill.project_ref(f"postgresql://postgres.{ref}:pw@aws-0-us-west-1.pooler.supabase.com:6543/postgres") == ref
    assert backfill.project_ref(f"postgresql://postgres:pw@db.{ref}.supabase.co:5432/postgres") == ref
    assert backfill.project_ref("postgresql://postgres:pw@localhost:5432/postgres") == ""


def test_require_space_exits_before_anything_is_written(monkeypatch):
    monkeypatch.setattr(backfill, "free_bytes", lambda: int(1.6e9))
    with pytest.raises(SystemExit) as stop:
        backfill.require_space(int(1.5e9), skip=False, what="the copy")
    assert "not starting the copy" in str(stop.value)


def test_require_space_can_be_skipped_on_purpose(monkeypatch, capsys):
    monkeypatch.setattr(backfill, "free_bytes", lambda: pytest.fail("the volume must not be read when skipped"))
    backfill.require_space(int(1.5e9), skip=True, what="the copy")
    assert "space check skipped" in capsys.readouterr().out


def test_the_copy_reads_free_space_every_tenth_batch_only(monkeypatch):
    reads = []
    monkeypatch.setattr(backfill, "busy_reason", lambda conn: "")
    monkeypatch.setattr(backfill, "free_bytes", lambda: reads.append(1) or 5 * GIB)
    for batch in range(25):
        assert backfill.stop_reason(None, batch, skip_space=False) == ""
    assert len(reads) == 3  # batches 0, 10 and 20


def test_the_copy_stops_when_the_volume_fills_up_midway(monkeypatch):
    monkeypatch.setattr(backfill, "busy_reason", lambda conn: "")
    monkeypatch.setattr(backfill, "free_bytes", lambda: GIB // 2)
    assert "must stay" in backfill.stop_reason(None, 10, skip_space=False)
    assert backfill.stop_reason(None, 10, skip_space=True) == ""


def test_a_busy_database_is_reported_before_space(monkeypatch):
    monkeypatch.setattr(backfill, "busy_reason", lambda conn: "running: sync.yml")
    monkeypatch.setattr(backfill, "free_bytes", lambda: pytest.fail("no need to read the volume"))
    assert backfill.stop_reason(None, 10, skip_space=False) == "running: sync.yml"


NOW = 1_798_199_600.0  # 2026-12-25 11:53:20 UTC


def run(name: str, status: str, age_s: float) -> dict:
    created = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(NOW - age_s))
    return {"path": f".github/workflows/{name}", "status": status, "created_at": created}


def test_a_run_in_progress_or_queued_today_is_active():
    assert backfill.is_active(run("refresh-stale.yml", "in_progress", 240), NOW)
    assert backfill.is_active(run("deploy.yml", "queued", 30), NOW)


def test_a_finished_run_is_not_active():
    assert not backfill.is_active(run("sync.yml", "completed", 240), NOW)


def test_a_run_queued_for_months_never_started_and_is_not_active():
    assert not backfill.is_active({"path": ".github/workflows/page-check.yml", "status": "queued",
                                   "created_at": "2026-10-07T15:08:51Z"}, NOW)


def test_running_workflows_reads_each_run_status_instead_of_a_status_filter(monkeypatch):
    calls = []
    runs = [run("refresh-stale.yml", "in_progress", 240), run("stripe-poll.yml", "in_progress", 60),
            run("sync.yml", "completed", 9000)]

    def fake_gh(command, **kwargs):
        calls.append(command)
        return SimpleNamespace(stdout=json.dumps({"workflow_runs": runs}))

    monkeypatch.setattr(backfill.shutil, "which", lambda name: "/usr/bin/gh")
    monkeypatch.setattr(backfill.subprocess, "run", fake_gh)
    monkeypatch.setattr(backfill.time, "time", lambda: NOW)
    assert backfill.running_workflows() == ["refresh-stale.yml"]
    assert len(calls) == 1 and "status=" not in " ".join(calls[0])
