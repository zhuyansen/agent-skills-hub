"""Unit tests for the free-space check in ops/readme_search/backfill.py.

Run from ops/readme_search/: python -m pytest test_backfill.py
"""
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
