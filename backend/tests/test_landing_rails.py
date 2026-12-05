"""The homepage's Trending rails leave out game cheats, bought-looking popularity, deleted repos and
batch launches: in the cached payload (landing_rails.py) and in the weekly history the sync writes."""
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker

from app.models.skill import Skill, WeeklyTrendingSnapshot
from app.scheduler import jobs
from app.services import landing_rails

sqlite3.register_adapter(list, json.dumps)  # Skill.tags is a Postgres ARRAY

NOW = datetime(2026, 12, 5, 5, 0)


@compiles(ARRAY, "sqlite")
def _array_as_text(_type, _compiler, **_kw):
    return "TEXT"


def _row(id_, name, stars=300, forks=20, created=NOW - timedelta(days=3), pushed=None, **extra):
    fields = dict(id=id_, repo_full_name=name, repo_name=name.split("/")[1], description="An agent skill",
                  topics="[]", stars=stars, forks=forks, created_at=created,
                  pushed_at=pushed or created + timedelta(days=3), last_commit_at=None,
                  author_followers=0, repo_status="live")
    return SimpleNamespace(**{**fields, **extra})


# The 2026-12-05 rising list, reduced to what the checks read.
EXECUTOR = _row(1, "rickhayashi296/codex-executor-luau", stars=617, forks=0, pushed=NOW - timedelta(days=5),
                created=NOW - timedelta(days=5, seconds=22), description="Codex Executor — Luau script hub, ESP",
                topics='["roblox-executor"]')
REAL = _row(2, "mocasus/unprompted", stars=649, forks=19)
LURE = _row(3, "SaiFuller/windsurf-editor-session-manager-win64", stars=239, forks=0,
            created=NOW - timedelta(days=5), pushed=NOW - timedelta(days=5))
GONE = _row(4, "someone/deleted-repo", repo_status="gone")
LAUNCH = NOW - timedelta(days=1)
BATCH = [_row(10 + i, f"owner{i}/community-fork-{i}", stars=210 - i, forks=150, created=LAUNCH + timedelta(seconds=7 * i))
         for i in range(4)]


def test_pick_keeps_real_repos_in_order_and_drops_the_rest():
    rows = [REAL, EXECUTOR, LURE, GONE, *BATCH, _row(5, "a/b", stars=200)]
    assert landing_rails.pick(rows) == [2, 5]


def test_pick_stops_at_the_list_size():
    rows = [_row(i, f"o{i}/r{i}", stars=1000 - i, created=NOW - timedelta(days=i % 7, hours=i)) for i in range(1, 30)]
    assert len(landing_rails.pick(rows)) == landing_rails.LIST_SIZE


def test_a_batch_launch_needs_three_accounts_close_in_time_and_stars():
    assert landing_rails.batch_launches(BATCH) == {10, 11, 12, 13}
    assert landing_rails.batch_launches(BATCH[:2]) == set()  # two accounts are not a batch
    spread = [_row(20 + i, f"o{i}/r", stars=210 * (2 ** i), created=LAUNCH) for i in range(3)]
    assert landing_rails.batch_launches(spread) == set()  # stars far apart
    hours = [_row(30 + i, f"p{i}/r", stars=210, created=LAUNCH + timedelta(hours=i)) for i in range(3)]
    assert landing_rails.batch_launches(hours) == set()  # an hour apart
    one_owner = [_row(40 + i, f"acme/r{i}", stars=210, created=LAUNCH) for i in range(3)]
    assert landing_rails.batch_launches(one_owner) == set()  # an org shipping three repos


def test_the_write_keeps_the_views_own_columns_minus_the_readme():
    assert "jsonb_set(payload::jsonb" in landing_rails._WRITE_LIST
    assert "to_jsonb(x) - 'readme_content'" in landing_rails._WRITE_LIST
    assert set(landing_rails.LISTS) == {"rising", "trending"}


@pytest.fixture
def catalog():
    engine = create_engine("sqlite://")
    Skill.__table__.create(engine)
    WeeklyTrendingSnapshot.__table__.create(engine)
    db = sessionmaker(bind=engine)()
    yield db
    db.close()
    engine.dispose()


def test_the_weekly_history_leaves_out_what_the_rails_do(catalog):
    created = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=2)
    rows = [
        ("rickhayashi296/codex-executor-luau", "Codex Executor — Luau script hub, ESP", 617, 0, created),
        ("mocasus/unprompted", "Anti-slop web design engine", 649, 19, created + timedelta(days=1)),
        ("someone/lure", "Standalone Windows 10/11 runner", 239, 0, created),
    ]
    for i, (name, desc, stars, forks, pushed) in enumerate(rows, start=1):
        catalog.add(Skill(id=i, repo_full_name=name, repo_name=name.split("/")[1], repo_url=f"https://github.com/{name}",
                          author_name=name.split("/")[0], description=desc, stars=stars, forks=forks,
                          created_at=created, pushed_at=pushed, topics="[]"))
    catalog.commit()
    jobs.maybe_take_weekly_snapshot(catalog)
    names = [s.repo_full_name for s in catalog.query(WeeklyTrendingSnapshot).order_by(WeeklyTrendingSnapshot.rank)]
    assert names == ["mocasus/unprompted"]
