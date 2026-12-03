"""Read skills in batches, one query per batch.

The analyzers used to load every row in one query and commit every 500. A commit
expires the objects the session holds, so from row 501 on each row was read again
on first touch, one SELECT per row with its README, in each of three analyzers:
about 27,000 single-row reads for a 9,000-repo sync. Scoring took 10 minutes while
most rows had no README and an hour once they did, and the sync hit its two-hour
limit (2026-09-27 19:26 and 2026-09-28 03:03).

Here a batch is loaded, handled, committed, and not touched again.

A batch whose commit fails is rolled back and skipped (commit_batch), the way the
upsert treats its batches. One failed commit used to end the whole sync: on
2026-10-18 12:39 a statement timeout left on a pooled connection by another client
cancelled the first quality batch, and the run, its deploy and the cold-start
priors all stopped there.
"""
from __future__ import annotations

import logging
from collections.abc import Iterator, Sequence

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.skill import Skill

logger = logging.getLogger(__name__)


def skill_batches(db: Session, repo_names: list[str] | None, batch_size: int) -> Iterator[list[Skill]]:
    """The named skills, or all of them when repo_names is empty. Commit after each batch."""
    if repo_names:
        yield from _named(db, list(repo_names), batch_size)
    else:
        yield from _all(db, batch_size)


def _named(db: Session, names: list[str], batch_size: int) -> Iterator[list[Skill]]:
    for start in range(0, len(names), batch_size):
        batch = db.query(Skill).filter(Skill.repo_full_name.in_(names[start:start + batch_size])).all()
        if batch:
            yield batch


def _all(db: Session, batch_size: int) -> Iterator[list[Skill]]:
    last_id = 0
    while True:
        batch = db.query(Skill).filter(Skill.id > last_id).order_by(Skill.id.asc()).limit(batch_size).all()
        if not batch:
            return
        last_id = batch[-1].id  # read before the caller's commit expires the row
        yield batch


def bulk_update_skills(
    db: Session,
    columns: Sequence[tuple[str, str]],
    rows: Sequence[dict[str, object]],
) -> None:
    """Update a batch of skills in one SQL round-trip via WITH ... VALUES UPDATE ... FROM.

    `columns` lists (column_name, sql_type) pairs excluding `id` (always INTEGER).
    Runs identically on PostgreSQL (Supabase PgBouncer) and SQLite 3.33+, avoiding
    one WAN round-trip per row during scoring and quality analysis.
    """
    if not rows:
        return
    col_names = [name for name, _ in columns]
    col_list = ", ".join(["id", *col_names])
    set_clause = ", ".join(f"{name} = v.{name}" for name in col_names)
    value_tuples: list[str] = []
    params: dict[str, object] = {}
    for idx, row in enumerate(rows):
        id_key = f"id_{idx}"
        params[id_key] = row["id"]
        casts = [f"CAST(:{id_key} AS INTEGER)"]
        for col_idx, (name, sql_type) in enumerate(columns):
            key = f"c{col_idx}_{idx}"
            params[key] = row[name]
            casts.append(f"CAST(:{key} AS {sql_type})")
        value_tuples.append(f"({', '.join(casts)})")
    stmt = text(
        f"WITH v({col_list}) AS (VALUES {', '.join(value_tuples)}) "
        f"UPDATE skills SET {set_clause} FROM v WHERE skills.id = v.id"
    )
    db.execute(stmt, params)


def commit_batch(db: Session, what: str, done: int) -> bool:
    """Commit one batch. On a database error, log it, roll back and return False so the next batch still runs."""
    try:
        db.commit()
        return True
    except SQLAlchemyError as exc:
        logger.error("%s: batch commit failed at %d: %s", what, done, exc)
        db.rollback()
        return False
