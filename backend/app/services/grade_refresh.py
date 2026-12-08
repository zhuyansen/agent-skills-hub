"""Writing security grades to the catalog: which rows, and when.

The rules live in security_scanner.py; this module decides which rows to grade
and stores the result. The split is what makes RULES_FINGERPRINT honest: it
hashes security_scanner.py and project_signals.py, so any change to how a project
is graded — a pattern, a helper, the trust tiers, a project check — changes it and
forces a full re-grade, while edits here do not.

Every sync looks at the rows whose inputs moved since they were last looked at:
never graded, a README fetched after the last look, or last_synced moved. A look
reads what the rules see of the row apart from the README text and hashes it
(input_key: the trust tier and the project checks, as the rules compute them,
stand for the stars, license, forks and pushes behind them). Only a row whose key
differs from its last look's (security_checks), that was never graded, or that
carries other rules gets its README read and scanned; only a grade that changed,
or a stamp the row lacks, is written to skills; every look is recorded in
security_checks, whose checked_at the audit page shows with security_scanned_at.

Until 2026-12-08 every look was a full re-grade written back to skills, and
last_synced moves whenever the sync rewrites any field (stars, forks, the last
push, prev_stars catching up). That day 11,422 of the 11,848 rows waiting were
there for last_synced alone, re-scanning 1,000 of them changed none, and each
rewrite re-inserts the row's README into the 1.1 GB full-text index: one stalled
past the 2-minute statement timeout and the pass graded nothing. Before 2026-10,
every sync re-read ~31K READMEs (~1.5 GB) and re-graded all of them.

When a README'd row carries a different, non-null scanner_version (the rules
changed), the sync then works through the re-grade backlog: rows graded under
other rules, newest first (highest ids; in id order until 2026-12-05), until the
deadline the sync hands in. A row written carries RULES_FINGERPRINT and leaves the
backlog, so the next sync goes on where this one stopped. Stamps EQUIVALENT_RULES lists for the current
rules count as current: a change that provably leaves most grades alone re-grades only the rows it can
change (2026-12-05). The full pass this replaced started over at id 0: from
2026-10-22 it needed longer than a sync had left, was cut six times in a row,
and never graded the newest repos (the highest ids). SCAN_FULL=1 re-grades every
README'd row, to the end. Never-stamped rows are incremental work, not a reason
for a re-grade.

Chunked with a commit per batch and keyset pagination by id: one 106K-row
transaction once hit statement_timeout (57014) and wrote nothing. A database step
that fails with an operational error (a statement timeout) is rolled back and run
once more; a second failure ends the pass.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import time
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable, Sequence, TypeVar

from sqlalchemy import ColumnElement, Row, bindparam, case, func, or_, select, true, update
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.security_check import SecurityCheck
from app.models.skill import Skill
from app.services import project_signals, security_scanner

logger = logging.getLogger(__name__)
T = TypeVar("T")

BATCH_SIZE = 500
FINGERPRINT_CHARS = 16
INPUT_KEY_CHARS = 32
FORCED = "SCAN_FULL=1"
# Ids one query may look through. A filter few rows match still reads every row in its
# range: when a re-grade resumes, the rows an earlier pass already did (ids 0 to ~135K on
# 2026-10-24) would otherwise all sit in its first query. The incremental pass's queries
# already span about this many ids (~7,500 matches over ~250K ids, 500 a query).
ID_WINDOW = 20_000
# Rows the scanner could not read that the sync log and the alert name; the count covers all.
FAILED_NAMED = 20
FAILED_REASON_CHARS = 120


def fingerprint(*paths: Path) -> str:
    digest = hashlib.sha256()
    for path in paths:
        digest.update(Path(path).read_bytes())
    return digest.hexdigest()[:FINGERPRINT_CHARS]


# The README rules and the project checks they apply (project_signals.py, since 2026-12-05):
# a change to either changes a grade.
RULES_FINGERPRINT = fingerprint(Path(security_scanner.__file__), Path(project_signals.__file__))

# Earlier rules whose grades the current rules keep on every row they cannot grade differently, keyed
# by the current fingerprint: the next change to the rules ends the equivalence by itself, and the
# backlog then re-grades every row as before. Rows stamped with an equivalent fingerprint are current.
# 55852f1f45cf21f3 (#123, 2026-12-05) added the project checks after the README rules and left those as
# they were, so under 458b29711635d6fe (the rules from 2026-11-21) only a row a project check matches
# grades differently; regrade_project_signals.py grades those. Re-stamping the other ~141,700 rows
# rewrote each one (a non-HOT update re-inserts every README word into the 987 MB full-text index),
# and the sync of 2026-12-05 08:00 UTC hit the 120 s statement timeout on the first batch.
EQUIVALENT_RULES: dict[str, tuple[str, ...]] = {"55852f1f45cf21f3": ("458b29711635d6fe",)}


def current_rules() -> tuple[str, ...]:
    """The stamps that count as graded under the current rules."""
    return (RULES_FINGERPRINT, *EQUIVALENT_RULES.get(RULES_FINGERPRINT, ()))

_TABLE = Skill.__table__
_CHECKS = SecurityCheck.__table__
# Grading is not a sync. Writing last_synced explicitly stops the ORM's
# onupdate=now() from firing: a bumped last_synced hides the row from the
# stale-row probe (refresh-stale.yml orders by it) and freezes its stars.
# One row per statement; regrade_project_signals.py writes with it. The sync writes a batch at once.
_WRITE_GRADE = (
    update(_TABLE)
    .where(_TABLE.c.id == bindparam("_id"))
    .values(
        security_grade=bindparam("_grade"),
        security_flags=bindparam("_flags"),
        security_scanned_at=func.now(),
        scanner_version=RULES_FINGERPRINT,
        last_synced=_TABLE.c.last_synced,
    )
)


# Every field the rules read besides the README text (test_grade_inputs pins this list against the rules'
# source), then the row's grade and stamps. The README's fetch stamp stands for its text.
RULE_INPUTS = ("repo_full_name", "repo_name", "homepage_url", "author_name", "license", "stars", "forks",
               "created_at", "pushed_at", "last_commit_at", "author_followers", "description", "topics")
_LOOK_COLUMNS = ("id", *RULE_INPUTS, "readme_fetched_at", "security_grade", "security_flags",
                 "security_scanned_at", "scanner_version")


def input_key(row: Any) -> str:
    """What the rules see of a row apart from its README text, which the README's fetch stamp stands for.

    The trust tier and the project checks come from the rules' own functions, so stars, forks and pushes
    move the key only where they can move a grade (790 -> 810 stars does not; 99 -> 100 with a license
    does). _get_trust_tier is private to the rules file: exporting it would change RULES_FINGERPRINT and
    re-grade every row.
    """
    seen = [str(row.readme_fetched_at or ""), row.repo_full_name or "", row.homepage_url or "",
            security_scanner._get_trust_tier(row), sorted(project_signals.project_flags(row))]
    return hashlib.sha256(json.dumps(seen).encode()).hexdigest()[:INPUT_KEY_CHARS]


def _has_readme():
    return (Skill.readme_content.isnot(None), Skill.readme_content != "")


def full_scan_reason(db: Session | None) -> str | None:
    if os.environ.get("SCAN_FULL") == "1":
        return FORCED
    # Only a row graded under DIFFERENT rules starts a re-grade. Rows never
    # stamped (every sync inserts some, with READMEs) take the incremental path,
    # which already selects security_scanned_at IS NULL — treating them as a
    # reason for a full pass made every sync full (2026-09-24, three runs).
    stale = (
        db.query(Skill.id)
        .filter(*_has_readme())
        .filter(Skill.scanner_version.isnot(None), Skill.scanner_version.notin_(current_rules()))
        .limit(1)
        .first()
    )
    return "rules fingerprint changed" if stale else None


def _inputs_changed_since_checked():
    # greatest() skips NULLs: a row never fetched through the marker is still looked at when last_synced
    # moves, and a row with no recorded look is compared with when it was graded.
    return or_(
        Skill.security_scanned_at.is_(None),
        func.greatest(Skill.security_scanned_at, _CHECKS.c.checked_at)
        < func.greatest(Skill.readme_fetched_at, Skill.last_synced),
    )


def _graded_under_other_rules():
    # NULL too: a row graded before stamps existed was graded under rules we no longer have.
    return or_(Skill.scanner_version.is_(None), Skill.scanner_version.notin_(current_rules()))


def _past(deadline: float | None) -> bool:
    return deadline is not None and time.monotonic() >= deadline


def _graded(scanner: security_scanner.SecurityScanner, skill: Skill, stats: dict) -> dict | None:
    """The row to write, or None when the scanner raised on this README.

    From 2026-11-19 one README (crbnos/carbon, id 70894) raised ValueError in urlparse, which
    ended the whole pass, so every repo with a higher id stayed ungraded for two days. Now the
    row is skipped and named in stats["failed_rows"]; it keeps its changed inputs, so the next
    sync tries it again. A database error still ends the pass: no later row would fare better.
    """
    try:
        grade, flags = scanner.scan_single(skill)
    except SQLAlchemyError:
        raise
    except Exception as exc:  # noqa: BLE001 - any rule bug in one README must not stop the rest
        _note_failed(stats, skill, exc)
        return None
    stats["scanned"] += 1
    stats[grade] = stats.get(grade, 0) + 1
    return {"_id": skill.id, "_grade": grade, "_flags": json.dumps(flags)}


def _note_failed(stats: dict, skill: Skill, exc: Exception) -> None:
    # A row the changed-rows pass skipped is not stamped, so the re-grade backlog meets it again.
    if skill.id in stats["failed_ids"]:
        return
    stats["failed_ids"].add(skill.id)
    stats["failed"] += 1
    if len(stats["failed_rows"]) < FAILED_NAMED:
        reason = str(exc)[:FAILED_REASON_CHARS]
        stats["failed_rows"].append(f"{skill.id} {skill.repo_full_name}: {type(exc).__name__}: {reason}")
        logger.warning("Scanner raised on id %d (%s), skipped: %r", skill.id, skill.repo_full_name, exc)


def _window(cursor: int, newest_first: bool):
    """The ids past `cursor` in walking order, ID_WINDOW of them at most: the bounds, where the
    window ends, and the order to read it in."""
    if newest_first:
        end = cursor - ID_WINDOW
        return (Skill.id < cursor, Skill.id >= end), end, Skill.id.desc()
    end = cursor + ID_WINDOW
    return (Skill.id > cursor, Skill.id <= end), end, Skill.id.asc()


def _grade_readme_rows(
    db: Session, where: ColumnElement[bool], stats: dict, batch_size: int, deadline: float | None,
    newest_first: bool = False, scan_all: bool = False,
) -> int | None:
    """Look at the README'd rows matching `where`, in id order (or newest first), ID_WINDOW ids per
    query at most; `scan_all` scans every one of them whatever its key.

    Returns None once every id was looked at, or the id it stopped at when the deadline came.
    A row looked at leaves the changed-inputs filter and a row written the other-rules filter, so
    a pass the deadline stopped loses nothing: the next sync selects what is left.
    """
    scanner = security_scanner.SecurityScanner()
    top = db.query(func.max(Skill.id)).scalar() or 0
    cursor = top + 1 if newest_first else 0
    while (cursor > 0) if newest_first else (cursor < top):
        if _past(deadline):
            return cursor
        bounds, window_end, order = _window(cursor, newest_first)
        rows = _retrying(db, partial(_rows_to_look_at, db, where, bounds, order, batch_size))
        cursor = rows[-1].id if len(rows) == batch_size else window_end  # a short batch ends the window
        if rows:
            _grade_batch(db, scanner, rows, stats, scan_all)
    return None


def _rows_to_look_at(db: Session, where, bounds, order, batch_size: int) -> Sequence[Row]:
    """What the rules read of a batch of rows, without the README, and the key of each row's last look."""
    query = (
        select(*(_TABLE.c[name] for name in _LOOK_COLUMNS), _CHECKS.c.input_key.label("checked_key"))
        .select_from(_TABLE.outerjoin(_CHECKS, _CHECKS.c.skill_id == _TABLE.c.id))
        .where(*_has_readme(), where, *bounds).order_by(order).limit(batch_size)
    )
    return db.execute(query).all()


def _grade_batch(db: Session, scanner: security_scanner.SecurityScanner, rows: Sequence[Row], stats: dict,
                 scan_all: bool) -> None:
    """Scan the rows that need it, write the grades that changed, and record every look."""
    keys = {row.id: input_key(row) for row in rows}
    to_scan = [row for row in rows if scan_all or _needs_scan(row, keys[row.id])]
    readmes = _retrying(db, partial(_readmes, db, [row.id for row in to_scan])) if to_scan else {}
    graded = [g for g in (_graded(scanner, _with_readme(row, readmes), stats) for row in to_scan) if g]
    by_id = {row.id: row for row in rows}
    changed = [g for g in graded if _changes_row(by_id[g["_id"]], g)]
    looked_at = {i: key for i, key in keys.items() if i not in stats["failed_ids"]}  # a skipped row comes back
    _retrying(db, partial(_write_batch, db, changed, looked_at))
    stats["looked_at"] += len(rows)
    stats["written"] += len(changed)


def _needs_scan(row: Row, key: str) -> bool:
    """Never graded, graded under rules that are not current, or inputs that moved the key."""
    return row.security_scanned_at is None or row.scanner_version not in current_rules() or row.checked_key != key


def _changes_row(row: Row, graded: dict) -> bool:
    """A grade to write: the row was never graded, carries other rules, or its grade or flags changed."""
    if row.security_scanned_at is None or row.scanner_version not in current_rules():
        return True
    return graded["_grade"] != row.security_grade or not _same_flags(row.security_flags, graded["_flags"])


def _same_flags(stored: str | None, scanned: str) -> bool:
    if (stored or "[]") == scanned:
        return True
    try:
        return json.loads(stored or "[]") == json.loads(scanned)
    except ValueError:  # unreadable stored flags: write the scanned ones
        return False


def _readmes(db: Session, ids: list[int]) -> dict[int, str]:
    """README text for the rows a batch scans, read for those rows only."""
    found = db.execute(select(_TABLE.c.id, _TABLE.c.readme_content).where(_TABLE.c.id.in_(ids)))
    return {row.id: row.readme_content or "" for row in found}


def _with_readme(row: Row, readmes: dict[int, str]) -> SimpleNamespace:
    return SimpleNamespace(**row._mapping, readme_content=readmes.get(row.id, ""))


def _write_batch(db: Session, changed: list[dict], looked_at: dict[int, str]) -> None:
    if changed:
        db.execute(_grades_update(changed))
    if looked_at:
        db.execute(_checks_upsert(db, looked_at))
    db.commit()


def _grades_update(changed: list[dict]):
    """One UPDATE for a batch's changed grades: every statement is a round trip to the database."""
    row_id = _TABLE.c.id
    return update(_TABLE).where(row_id.in_([g["_id"] for g in changed])).values(
        security_grade=case({g["_id"]: g["_grade"] for g in changed}, value=row_id),
        security_flags=case({g["_id"]: g["_flags"] for g in changed}, value=row_id),
        security_scanned_at=func.now(),
        scanner_version=RULES_FINGERPRINT,
        last_synced=_TABLE.c.last_synced,  # not a sync: see _WRITE_GRADE
    )


def _checks_upsert(db: Session, looked_at: dict[int, str]):
    insert = postgresql.insert if db.get_bind().dialect.name == "postgresql" else sqlite.insert
    stmt = insert(_CHECKS).values([{"skill_id": i, "input_key": key} for i, key in looked_at.items()])
    return stmt.on_conflict_do_update(
        index_elements=[_CHECKS.c.skill_id],
        set_={"input_key": stmt.excluded.input_key, "checked_at": func.now()},
    )


def _retrying(db: Session, step: Callable[[], T]) -> T:
    """Run a database step; after an operational error (a statement timeout) roll back and run it once more.

    2026-12-08: one write stalled past the 2-minute statement timeout (every writer of skills stalls for
    a minute or two now and then) and the pass it ended graded none of 11,709 rows. A second failure
    ends the pass, as before.
    """
    try:
        return step()
    except OperationalError as exc:
        reason = str(exc.orig or exc).strip()[:FAILED_REASON_CHARS]
        logger.warning("Security scan: %s; rolled back, trying once more", reason)
        db.rollback()
        return step()


def _grade_changed(db: Session, stats: dict, batch_size: int, deadline: float | None) -> None:
    # Newest first (2026-12-08): new repos are the daily report's candidates and the Trending rails'.
    # In id order, a deadline left them for the next sync.
    stopped_below = _grade_readme_rows(db, _inputs_changed_since_checked(), stats, batch_size, deadline,
                                       newest_first=True)
    if stopped_below is not None:
        logger.warning(
            "Changed rows: stopped at the deadline below id %d; the next sync grades the rest", stopped_below,
        )


def _regrade_backlog(db: Session, stats: dict, batch_size: int, deadline: float | None) -> None:
    # Newest first (2026-12-05): the newest repos are the ones on the homepage's Trending rails and
    # where abuse campaigns land. In id order a rules change reached them last, about a week of
    # syncs after the oldest rows, which a change almost never regrades differently.
    before = stats["scanned"]
    stopped_at = _grade_readme_rows(db, _graded_under_other_rules(), stats, batch_size, deadline,
                                    newest_first=True)
    graded = stats["scanned"] - before
    if stopped_at is None:
        logger.info("Re-grade backlog: %d rows this run, none left", graded)
    else:
        logger.info(
            "Re-grade backlog (newest first): %d rows this run, stopped at the deadline below id %d; "
            "the next sync goes on from there",
            graded, stopped_at,
        )


def _mark_readmeless_unknown(db: Session, stats: dict, batch_size: int) -> None:
    # Only rows not already 'unknown', so this stays a near no-op at steady state.
    last_id = 0
    while True:
        ids = [
            r.id for r in (
                db.query(Skill.id)
                .filter((Skill.readme_content.is_(None)) | (Skill.readme_content == ""))
                .filter(Skill.security_grade.isnot(None))
                .filter(Skill.security_grade != "unknown")
                .filter(Skill.id > last_id)
                .order_by(Skill.id.asc())
                .limit(batch_size)
                .all()
            )
        ]
        if not ids:
            return
        db.query(Skill).filter(Skill.id.in_(ids)).update(
            {"security_grade": "unknown", "security_flags": "[]", "last_synced": Skill.last_synced},
            synchronize_session=False,
        )
        stats["no_readme"] += len(ids)
        last_id = ids[-1]
        db.commit()


def _new_stats() -> dict:
    return {"looked_at": 0, "scanned": 0, "written": 0, "safe": 0, "caution": 0, "unsafe": 0, "reject": 0,
            "unknown": 0, "no_readme": 0, "failed": 0, "failed_rows": [], "failed_ids": set()}


def _log_summary(stats: dict) -> None:
    logger.info(
        "Security scan complete: %d looked at, %d scanned (%d safe, %d caution, %d unsafe, %d reject), "
        "%d grades written, %d newly-unknown, %d skipped (the scanner raised)",
        stats["looked_at"], stats["scanned"], stats["safe"], stats["caution"], stats["unsafe"], stats["reject"],
        stats["written"], stats["no_readme"], stats["failed"],
    )


def refresh_grades(db: Session, batch_size: int = BATCH_SIZE, deadline: float | None = None) -> dict:
    """Grade what changed, then the re-grade backlog until `deadline` (a time.monotonic() value)."""
    stats = _new_stats()
    reason = full_scan_reason(db)
    logger.info(
        "scan mode=%s%s fingerprint=%s",
        "full" if reason else "incremental", f" reason={reason}" if reason else "", RULES_FINGERPRINT,
    )
    if reason == FORCED:
        _grade_readme_rows(db, true(), stats, batch_size, deadline=None, scan_all=True)  # asked for all of it
    else:
        _grade_changed(db, stats, batch_size, deadline)
        if reason:
            _regrade_backlog(db, stats, batch_size, deadline)
    _mark_readmeless_unknown(db, stats, batch_size)
    stats.pop("failed_ids")
    _log_summary(stats)
    return stats
