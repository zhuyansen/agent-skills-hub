#!/usr/bin/env python3
"""Fill skill_readme_search (050) from skills.readme_search_vector, then index and analyze it.

Step 1 of the move in supabase/migrations/050_skill_readme_search.sql. Apply 050 first: from
then on its triggers write every new or changed vector, so this only copies the vectors that
were already there, in id batches. A row the trigger wrote first is kept (ON CONFLICT DO
NOTHING): it is the newer one.

  python3 ops/readme_search/backfill.py                  # dry run: counts, nothing written
  python3 ops/readme_search/backfill.py --apply          # copy, from the lowest id
  python3 ops/readme_search/backfill.py --apply --from-id 120000   # go on after a stop
  python3 ops/readme_search/backfill.py --build-index    # once every skill has a row

Run it when no sync, deploy or README job is running: the instance is small (1 GB class,
shared_buffers 256 MB). Before each batch it checks pg_stat_activity and, when `gh` is on the
PATH, the repository's running workflows; if anything else is writing skills it stops and
prints the --from-id to go on with. Every batch is its own transaction with SET LOCAL only:
SUPABASE_DB_URL is the Supavisor pooler in transaction mode, where a plain SET would stay on
the shared connection for the next client.

--build-index takes a SHARE lock on skill_readme_search while it builds, so a README write in
that window (its trigger) waits for the build. It refuses to start while skills is busy.

Env: SUPABASE_DB_URL, or backend/.env.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import psycopg2

REPO_ROOT = Path(__file__).resolve().parents[2]
BATCH_IDS = 2000                 # ids per batch: ~2,000 vectors, a few seconds each
BATCH_TIMEOUT = "90s"            # per batch; the role default is 2 min
RETRY_PAUSE_S = 30               # a batch that failed (a timeout, a row deleted meanwhile) waits, then runs once more
BUILD_TIMEOUT = "45min"
BUILD_LOCK_TIMEOUT = "10s"
BUILD_MEMORY = "128MB"           # maintenance_work_mem for the build; the default is 64 MB
ANALYZE_TIMEOUT = "10min"
WRITER_WORKFLOWS = {             # workflows that write skills or read it heavily
    "sync.yml", "deploy.yml", "readme-backfill.yml", "refresh-stale.yml", "renamed-repos.yml",
    "sub-skills.yml", "submissions.yml", "admission-commands.yml",
}

COPY_SQL = """
INSERT INTO skill_readme_search (skill_id, readme_search_vector)
SELECT s.id, s.readme_search_vector FROM skills s
WHERE s.id > %(lo)s AND s.id <= %(hi)s AND s.readme_search_vector IS NOT NULL
ON CONFLICT (skill_id) DO NOTHING
"""
OTHER_WRITERS_SQL = r"""
SELECT count(*) FROM pg_stat_activity
WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'
  AND state <> 'idle' AND query ~* '^\s*(insert|update|delete)\M' AND query ~* '\mskills\M'
"""
MISSING_SQL = """
SELECT count(*) FROM skills s
WHERE NOT EXISTS (SELECT 1 FROM skill_readme_search r WHERE r.skill_id = s.id)
"""
BUILD_SQL = """
CREATE INDEX IF NOT EXISTS idx_skill_readme_search_vector
ON public.skill_readme_search USING gin (readme_search_vector) WITH (fastupdate = off)
"""


def db_url() -> str:
    if os.environ.get("SUPABASE_DB_URL"):
        return os.environ["SUPABASE_DB_URL"]
    for line in (REPO_ROOT / "backend" / ".env").read_text().splitlines():
        match = re.match(r'\s*SUPABASE_DB_URL\s*=\s*["\']?([^"\'\n]+)', line)
        if match:
            return match.group(1).strip()
    sys.exit("SUPABASE_DB_URL is not set and backend/.env has none")


def one_value(conn, sql: str, params: dict | None = None):
    with conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchone()[0]


def running_workflows() -> list[str]:
    """Writer workflows queued or running, by file name. Empty when `gh` is not installed."""
    if not shutil.which("gh"):
        return []
    names: set[str] = set()
    for status in ("in_progress", "queued"):
        out = subprocess.run(["gh", "api", f"repos/{{owner}}/{{repo}}/actions/runs?status={status}&per_page=100"],
                             capture_output=True, text=True, cwd=REPO_ROOT, check=True).stdout
        names |= {Path(run["path"]).name for run in json.loads(out)["workflow_runs"]}
    return sorted(names & WRITER_WORKFLOWS)


def busy_reason(conn) -> str:
    """Why this is not a good moment to write, or '' when it is."""
    workflows = running_workflows()
    if workflows:
        return "running: " + ", ".join(workflows)
    writers = one_value(conn, OTHER_WRITERS_SQL)
    return f"{writers} other statement(s) writing skills" if writers else ""


def copy_batch(conn, lo: int, hi: int) -> int:
    with conn, conn.cursor() as cur:
        cur.execute(f"SET LOCAL statement_timeout = '{BATCH_TIMEOUT}'")
        cur.execute(COPY_SQL, {"lo": lo, "hi": hi})
        return cur.rowcount


def copy_with_retry(conn, lo: int, hi: int) -> int:
    try:
        return copy_batch(conn, lo, hi)
    except psycopg2.Error as exc:
        print(f"  ids {lo + 1}-{hi} failed ({exc.pgcode}: {str(exc).strip()[:120]}); once more in {RETRY_PAUSE_S} s",
              flush=True)
        time.sleep(RETRY_PAUSE_S)
        return copy_batch(conn, lo, hi)


def copy_all(conn, from_id: int) -> None:
    last_id = one_value(conn, "SELECT max(id) FROM skills")
    lo, copied, started = from_id, 0, time.monotonic()
    while lo < last_id:
        reason = busy_reason(conn)
        if reason:
            sys.exit(f"stopped before ids above {lo} ({reason}). Go on later with --apply --from-id {lo}")
        copied += copy_with_retry(conn, lo, lo + BATCH_IDS)
        lo += BATCH_IDS
        print(f"  up to id {min(lo, last_id)} of {last_id}: {copied} rows copied, "
              f"{time.monotonic() - started:.0f} s", flush=True)
    print(f"copied {copied} rows; missing now: {one_value(conn, MISSING_SQL)}")


def build_index(conn) -> None:
    missing = one_value(conn, MISSING_SQL)
    if missing:
        sys.exit(f"{missing} skills have no row in skill_readme_search yet: finish --apply first")
    reason = busy_reason(conn)
    if reason:
        sys.exit(f"not building now ({reason})")
    started = time.monotonic()
    with conn, conn.cursor() as cur:
        cur.execute(f"SET LOCAL lock_timeout = '{BUILD_LOCK_TIMEOUT}'")
        cur.execute(f"SET LOCAL statement_timeout = '{BUILD_TIMEOUT}'")
        cur.execute(f"SET LOCAL maintenance_work_mem = '{BUILD_MEMORY}'")
        cur.execute(BUILD_SQL)
    print(f"index built in {time.monotonic() - started:.0f} s", flush=True)
    analyze(conn)


def analyze(conn) -> None:
    with conn, conn.cursor() as cur:
        cur.execute(f"SET LOCAL statement_timeout = '{ANALYZE_TIMEOUT}'")
        cur.execute("ANALYZE public.skill_readme_search")
    size = one_value(conn, "SELECT pg_size_pretty(pg_relation_size('idx_skill_readme_search_vector'))")
    print(f"analyzed; index size {size}")


def report(conn) -> None:
    skills = one_value(conn, "SELECT count(*) FROM skills")
    side = one_value(conn, "SELECT count(*) FROM skill_readme_search")
    print(f"skills: {skills} rows; skill_readme_search: {side} rows; missing: {one_value(conn, MISSING_SQL)}")
    print(f"busy now: {busy_reason(conn) or 'no'}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="copy the vectors (default: dry run)")
    parser.add_argument("--from-id", type=int, default=0, help="copy ids above this one")
    parser.add_argument("--build-index", action="store_true", help="build the GIN index, then analyze")
    args = parser.parse_args()
    conn = psycopg2.connect(db_url(), connect_timeout=30)
    try:
        report(conn)
        if args.apply:
            copy_all(conn, args.from_id)
        if args.build_index:
            build_index(conn)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
