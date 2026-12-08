"""Which looks need a scan and which need a write (2026-12-08), on a real in-memory catalog.

That day 11,422 of the 11,848 rows waiting for a grade were there only because the sync had rewritten
some field (last_synced moved), and re-scanning 1,000 of them changed no grade. Each was still
rewritten, which re-inserts its README into the 1.1 GB full-text index; one such write stalled past
the 2-minute statement timeout and the pass graded nothing.
"""
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy.exc import OperationalError

from app.models.security_check import SecurityCheck
from app.models.skill import Skill
from app.services import grade_refresh, project_signals, security_scanner

from tests.test_regrade_backlog import BATCH, LAST_WEEK, _TIMEOUT, _add, in_memory_catalog

SOON = datetime.now(timezone.utc) + timedelta(hours=1)  # a sync after the last look
CHEAT = "Roblox executor and script hub"  # the project check names this a game cheat


@pytest.fixture
def catalog(monkeypatch):
    monkeypatch.delenv("SCAN_FULL", raising=False)
    with in_memory_catalog() as db:
        yield db


def _graded(db, **fields):
    """Rows 1-10, graded and looked at under the current rules; row 7 carries `fields`."""
    _add(db, range(1, 11), graded=False)
    _set(db, **fields)
    grade_refresh.refresh_grades(db, batch_size=BATCH)


def _set(db, **fields):
    row = db.get(Skill, 7)
    for name, value in fields.items():
        setattr(row, name, value)
    db.commit()


def _counts(stats):
    return stats["looked_at"], stats["scanned"], stats["written"]


def test_stars_the_rules_cannot_see_move_no_grade(catalog):
    _graded(catalog, stars=790, license="MIT")
    graded_at = catalog.get(Skill, 7).security_scanned_at
    _set(catalog, stars=810, last_synced=SOON)
    assert _counts(grade_refresh.refresh_grades(catalog, batch_size=BATCH)) == (1, 0, 0)
    assert catalog.get(Skill, 7).security_scanned_at == graded_at


def test_a_trust_tier_the_stars_cross_is_scanned_and_an_unchanged_grade_kept(catalog):
    _graded(catalog, stars=99, license="MIT")
    _set(catalog, stars=100, last_synced=SOON)  # trust tier 5 -> 4
    assert _counts(grade_refresh.refresh_grades(catalog, batch_size=BATCH)) == (1, 1, 0)


def test_a_project_check_that_starts_to_match_is_written(catalog):
    _graded(catalog)
    _set(catalog, description=CHEAT, last_synced=SOON)
    assert _counts(grade_refresh.refresh_grades(catalog, batch_size=BATCH)) == (1, 1, 1)
    assert project_signals.GAME_CHEAT_FLAG in catalog.get(Skill, 7).security_flags


def test_a_look_moves_the_audit_date_without_rewriting_the_row(catalog):
    # The audit page's "Audited:" date is the later of security_scanned_at and checked_at.
    _graded(catalog, stars=790, license="MIT")
    catalog.get(SecurityCheck, 7).checked_at = LAST_WEEK
    _set(catalog, security_scanned_at=LAST_WEEK, last_synced=LAST_WEEK + timedelta(days=1))
    grade_refresh.refresh_grades(catalog, batch_size=BATCH)
    assert catalog.get(SecurityCheck, 7).checked_at > catalog.get(Skill, 7).security_scanned_at


def test_the_input_key_reads_every_field_the_rules_read():
    # A field a rule starts to read must reach input_key, or a change to it never re-grades a row.
    rules = Path(security_scanner.__file__).read_text() + Path(project_signals.__file__).read_text()
    read = set(re.findall(r"\bskill\.([a-z_]+)", rules)) | set(re.findall(r'getattr\(skill, "([a-z_]+)"', rules))
    # The README's fetch stamp stands for its text; repo_status keeps a row off the rails, not its grade.
    assert read - {"readme_content", "repo_status"} == set(grade_refresh.RULE_INPUTS)


def test_the_input_key_moves_only_where_a_grade_can():
    row = {"readme_fetched_at": LAST_WEEK, "repo_full_name": "o/r", "repo_name": "r", "homepage_url": "",
           "author_name": "o", "license": "MIT", "stars": 790, "forks": 3, "created_at": None, "pushed_at": None,
           "last_commit_at": None, "author_followers": None, "description": "A plain skill.", "topics": "[]"}
    key = grade_refresh.input_key(SimpleNamespace(**row))
    assert grade_refresh.input_key(SimpleNamespace(**{**row, "stars": 810, "forks": 4})) == key
    for change in ({"stars": 1000}, {"license": None}, {"homepage_url": "https://r.dev"},
                   {"readme_fetched_at": SOON}, {"description": CHEAT}):
        assert grade_refresh.input_key(SimpleNamespace(**{**row, **change})) != key, change


def test_a_write_that_times_out_is_rolled_back_and_run_once_more(catalog, monkeypatch):
    _add(catalog, range(1, 11), graded=False)
    real, calls = grade_refresh._write_batch, []

    def flaky(db, changed, looked_at):
        calls.append(len(changed))
        if len(calls) == 1:
            raise _TIMEOUT
        real(db, changed, looked_at)

    monkeypatch.setattr(grade_refresh, "_write_batch", flaky)
    assert grade_refresh.refresh_grades(catalog, batch_size=BATCH)["written"] == 10
    assert catalog.query(Skill).filter(Skill.scanner_version == grade_refresh.RULES_FINGERPRINT).count() == 10


def test_a_second_timeout_still_ends_the_pass(catalog, monkeypatch):
    _add(catalog, range(1, 11), graded=False)
    monkeypatch.setattr(grade_refresh, "_write_batch", lambda *_args: (_ for _ in ()).throw(_TIMEOUT))
    with pytest.raises(OperationalError):
        grade_refresh.refresh_grades(catalog, batch_size=BATCH)


def test_the_newest_changed_rows_go_first_when_time_runs_short(catalog, monkeypatch):
    # New repos are the daily report's candidates; in id order a deadline left them for the next sync.
    _add(catalog, range(1, 1001), graded=False)
    checks = iter(range(100))
    monkeypatch.setattr(grade_refresh, "_past", lambda deadline: next(checks) >= 1)  # one batch, then out of time
    grade_refresh.refresh_grades(catalog, batch_size=BATCH, deadline=1.0)
    graded = {s.id for s in catalog.query(Skill).filter(Skill.security_scanned_at.isnot(None))}
    assert graded == set(range(501, 1001))
