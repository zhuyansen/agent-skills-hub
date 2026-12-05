"""Re-grade, once, the rows a project check matches that still carry the rules before the checks.

#123 (2026-12-05) added two project checks (app/services/project_signals.py) after the README rules
and left the README rules as they were. A row no project check matches grades exactly the same under
the new rules, so grade_refresh.EQUIVALENT_RULES keeps those rows' grades instead of rewriting all
~141,700 of them. This grades the rest: rows stamped with the old rules where a check matches now.

It reads metadata only to find them (no README), then each match's README to grade it.
Dry run by default: prints what would change. --apply writes the matches with the current stamp.

    cd backend && SUPABASE_DB_URL=... venv/bin/python regrade_project_signals.py [--apply]
"""
from __future__ import annotations

import argparse
import json
import os
import sys

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.models.skill import Skill
from app.services import grade_refresh, project_signals, security_scanner

OLD_RULES = "458b29711635d6fe"
PAGE = 5_000
STATEMENT_TIMEOUT = "60s"
META = (Skill.id, Skill.repo_name, Skill.repo_full_name, Skill.description, Skill.topics, Skill.stars,
        Skill.forks, Skill.created_at, Skill.pushed_at, Skill.last_commit_at, Skill.author_followers)


def session() -> Session:
    url = os.environ.get("SUPABASE_DB_URL")
    if not url:
        sys.exit("SUPABASE_DB_URL is not set")
    engine = create_engine(url, pool_pre_ping=True)
    event.listen(engine, "begin", lambda conn: conn.exec_driver_sql(
        f"SET LOCAL statement_timeout = '{STATEMENT_TIMEOUT}'"))
    return sessionmaker(bind=engine)()


def matching_ids(db: Session) -> list[int]:
    """Rows on the old rules where a project check matches, read a page of metadata at a time.

    Plain column rows, not ORM objects: the rollback that ends each page's read transaction would
    expire loaded objects, and touching one again re-reads the whole row, README included."""
    ids: list[int] = []
    cursor = 0
    while True:
        page = (
            db.query(*META)
            .filter(Skill.scanner_version == OLD_RULES, Skill.id > cursor, *grade_refresh._has_readme())
            .order_by(Skill.id).limit(PAGE).all()
        )
        if not page:
            db.rollback()
            return ids
        ids += [row.id for row in page if project_signals.project_flags(row)]
        cursor = page[-1].id
        db.rollback()  # one short read transaction per page


def regrade(db: Session, ids: list[int]) -> tuple[list[dict], list[str]]:
    """The rows to write, and a line for each whose grade or flags change."""
    scanner = security_scanner.SecurityScanner()
    rows, changes = [], []
    for skill in db.query(Skill).filter(Skill.id.in_(ids)).order_by(Skill.id):
        try:
            grade, flags = scanner.scan_single(skill)
        except Exception as exc:  # noqa: BLE001 - as grade_refresh._graded: one README must not stop the rest
            changes.append(f"{skill.id} {skill.repo_full_name}: skipped, the scanner raised {exc!r:.120}")
            continue
        before = json.loads(skill.security_flags or "[]")
        if grade != skill.security_grade or flags != before:
            added = [f for f in flags if f not in before]
            changes.append(f"{skill.id} {skill.repo_full_name}: {skill.security_grade} -> {grade} +{added}")
        rows.append({"_id": skill.id, "_grade": grade, "_flags": json.dumps(flags)})
    return rows, changes


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apply", action="store_true", help="write the matches (default: dry run)")
    args = parser.parse_args()
    if grade_refresh.RULES_FINGERPRINT == OLD_RULES:
        sys.exit("These are the old rules: nothing to re-grade")
    db = session()
    ids = matching_ids(db)
    rows, changes = regrade(db, ids)
    print(f"rules {OLD_RULES} -> {grade_refresh.RULES_FINGERPRINT}: {len(ids)} rows match a project check, "
          f"{len(changes)} change grade or flags")
    for line in changes:
        print("  " + line)
    if args.apply and rows:
        db.execute(grade_refresh._WRITE_GRADE, rows)
        db.commit()
        print(f"wrote {len(rows)} rows")
    db.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
