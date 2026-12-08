"""The one-off re-grade after #123 reads metadata only to find its rows (on a real, in-memory catalog)."""
import json
import sqlite3
from datetime import datetime, timedelta

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker

import regrade_project_signals as rps
from app.models.skill import Skill

sqlite3.register_adapter(list, json.dumps)  # Skill.tags is a Postgres ARRAY


@compiles(ARRAY, "sqlite")
def _array_as_text(_type, _compiler, **_kw):
    return "TEXT"


@pytest.fixture
def catalog():
    engine = create_engine("sqlite://")
    Skill.__table__.create(engine)
    statements = []
    event.listen(engine, "before_cursor_execute",
                 lambda _c, _cur, statement, *_a: statements.append(statement))
    db = sessionmaker(bind=engine)()
    yield db, statements
    db.close()
    engine.dispose()


def _add(db, i, description="A plain skill.", version=rps.OLD_RULES):
    db.add(Skill(id=i, repo_full_name=f"o/r{i}", repo_name=f"r{i}", repo_url=f"https://github.com/o/r{i}",
                 author_name="o", description=description, readme_content="# r\nA plain readme.",
                 security_grade="safe", security_flags="[]", scanner_version=version,
                 created_at=datetime(2026, 11, 1), pushed_at=datetime(2026, 11, 1) + timedelta(days=30)))


def test_matches_are_found_from_metadata_without_reading_a_readme(catalog, monkeypatch):
    db, statements = catalog
    monkeypatch.setattr(rps, "PAGE", 5)
    for i in range(1, 21):
        _add(db, i, description="Roblox executor and script hub" if i in (3, 17) else "A plain skill.")
    _add(db, 21, description="Roblox executor", version="0" * 16)  # other rules: not this script's rows
    db.commit()
    statements.clear()
    assert rps.matching_ids(db) == [3, 17]
    selects = [s for s in statements if s.lstrip().upper().startswith("SELECT")]
    assert len(selects) == 5  # four pages and the empty one that ends the walk: no per-row reads
    assert all("readme_content AS" not in s and "readme_content," not in s.split("FROM")[0] for s in selects)


def test_a_match_is_regraded_with_its_project_flag(catalog):
    db, _ = catalog
    _add(db, 1, description="Roblox executor and script hub")
    db.commit()
    rows, changes = rps.regrade(db, [1])
    assert rows[0]["_grade"] == "caution" and "game_cheat_tool" in json.loads(rows[0]["_flags"])
    assert changes == ["1 o/r1: safe -> caution +['game_cheat_tool']"]
