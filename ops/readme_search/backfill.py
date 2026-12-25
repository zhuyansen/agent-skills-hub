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

Run it when no sync, deploy or README job is running: the instance is small (2 GB class,
shared_buffers 512 MB since 2026-12-25). Before each batch it checks pg_stat_activity and, when `gh` is on the
PATH, the repository's running workflows; if anything else is writing skills it stops and
prints the --from-id to go on with. Every batch is its own transaction with SET LOCAL only:
SUPABASE_DB_URL is the Supavisor pooler in transaction mode, where a plain SET would stay on
the shared connection for the next client.

--build-index takes a SHARE lock on skill_readme_search while it builds, so a README write in
that window (its trigger) waits for the build. It refuses to start while skills is busy.

Disk: the copy and the index are new data next to the old column and its index, about 3.3 GB by
this script's own estimate on 2026-12-25 (1.9 GB of vectors, 1.4 GB of index). The volume was
grown from 8 GB to 12 GB that day for it (5.9 GB free before the copy). --apply and
--build-index first work out what they will add and read the volume's free space from the
project's metrics endpoint; they refuse to start unless RESERVE_FREE stays free afterwards, and
the copy checks again every SPACE_CHECK_EVERY batches. Past 95% full the instance turns
read-only, so grow the disk before running this, do not count on autoscaling to keep up.

Env: SUPABASE_DB_URL and SUPABASE_SERVICE_ROLE_KEY (for the free-space reading), or backend/.env.
"""
from __future__ import annotations

import argparse
import base64
import calendar
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import psycopg2

REPO_ROOT = Path(__file__).resolve().parents[2]
GB = 1e9
BATCH_IDS = 2000                 # ids per batch: ~2,000 vectors, a few seconds each
BATCH_TIMEOUT = "90s"            # per batch; the role default is 2 min
RETRY_PAUSE_S = 30               # a batch that failed (a timeout, a row deleted meanwhile) waits, then runs once more
BUILD_TIMEOUT = "45min"
BUILD_LOCK_TIMEOUT = "10s"
BUILD_MEMORY = "128MB"           # maintenance_work_mem for the build; the default is 64 MB
ANALYZE_TIMEOUT = "10min"
RESERVE_FREE = 1024 ** 3         # bytes to keep free on the volume once the new data is in
SPACE_CHECK_EVERY = 10           # batches between two free-space readings during the copy
COPY_OVERHEAD = 1.25             # row headers, TOAST chunks and the primary key, over the vectors' own bytes
INDEX_OVERHEAD = 1.2             # the new index, over the size of the one on skills today
SIZE_TIMEOUT = "60s"
WRITER_WORKFLOWS = {             # workflows that write skills or read it heavily
    "sync.yml", "deploy.yml", "readme-backfill.yml", "refresh-stale.yml", "renamed-repos.yml",
    "sub-skills.yml", "submissions.yml", "admission-commands.yml",
}
ACTIVE_STATUSES = {"in_progress", "queued", "requested", "waiting", "pending"}
RUN_MAX_AGE_S = 24 * 3600        # a run "queued" for longer never started (one has sat there since 2026-10-07)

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
VECTORS_LEFT_SQL = """
SELECT count(*) FROM skills s
WHERE s.id > %(lo)s AND s.readme_search_vector IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM skill_readme_search r WHERE r.skill_id = s.id)
"""
VECTOR_BYTES_SQL = """
SELECT coalesce(avg(pg_column_size(readme_search_vector)), 0)
FROM skills TABLESAMPLE SYSTEM (2) WHERE readme_search_vector IS NOT NULL
"""
OLD_INDEX_BYTES_SQL = "SELECT coalesce(pg_relation_size(to_regclass('public.idx_skills_readme_search_vector')), 0)"
FREE_BYTES_METRIC = re.compile(r'(?m)^node_filesystem_avail_bytes\{[^}]*mountpoint="/data"[^}]*\}\s+(\S+)')
BUILD_SQL = """
CREATE INDEX IF NOT EXISTS idx_skill_readme_search_vector
ON public.skill_readme_search USING gin (readme_search_vector) WITH (fastupdate = off)
"""


def setting(name: str) -> str:
    """A setting from the environment, else from backend/.env; '' when neither has it."""
    if os.environ.get(name):
        return os.environ[name]
    env_file = REPO_ROOT / "backend" / ".env"
    for line in env_file.read_text().splitlines() if env_file.exists() else []:
        match = re.match(rf'\s*{name}\s*=\s*["\']?([^"\'\n]+)', line)
        if match:
            return match.group(1).strip()
    return ""


def db_url() -> str:
    return setting("SUPABASE_DB_URL") or sys.exit("SUPABASE_DB_URL is not set and backend/.env has none")


def project_ref(url: str) -> str:
    """The project's ref, from the pooler user (postgres.<ref>) or the direct host (db.<ref>.supabase.co)."""
    match = re.search(r"postgres\.([a-z0-9]{20})[:@]|db\.([a-z0-9]{20})\.supabase\.co", url)
    return (match.group(1) or match.group(2)) if match else ""


def free_bytes() -> int | None:
    """Bytes free on the database volume, from the project's metrics endpoint; None when it cannot be read."""
    ref, key = project_ref(db_url()), setting("SUPABASE_SERVICE_ROLE_KEY")
    if not ref or not key:
        return None
    request = urllib.request.Request(f"https://{ref}.supabase.co/customer/v1/privileged/metrics")
    request.add_header("Authorization", "Basic " + base64.b64encode(f"service_role:{key}".encode()).decode())
    try:
        with urllib.request.urlopen(request, timeout=40) as response:
            match = FREE_BYTES_METRIC.search(response.read().decode("utf-8", "replace"))
    except OSError:
        return None
    return int(float(match.group(1))) if match else None


def space_problem(free: int | None, needed: int, reserve: int = RESERVE_FREE) -> str:
    """Why there is no room for `needed` more bytes, or '' when there is."""
    if free is None:
        return ("the volume's free space cannot be read (SUPABASE_SERVICE_ROLE_KEY missing, or the metrics "
                "endpoint did not answer)")
    if free - needed < reserve:
        return (f"{free / GB:.2f} GB free, about {needed / GB:.2f} GB to add, and {reserve / GB:.2f} GB must stay "
                f"free: short by {(needed + reserve - free) / GB:.2f} GB. Grow the disk first")
    return ""


def sized(conn, sql: str, params: dict | None = None) -> float:
    with conn, conn.cursor() as cur:
        cur.execute(f"SET LOCAL statement_timeout = '{SIZE_TIMEOUT}'")
        cur.execute(sql, params)
        return float(cur.fetchone()[0])


def copy_bytes(conn, from_id: int) -> int:
    """About how much the copy will add: vectors still to copy, at the sampled average size."""
    return int(sized(conn, VECTORS_LEFT_SQL, {"lo": from_id}) * sized(conn, VECTOR_BYTES_SQL) * COPY_OVERHEAD)


def index_bytes(conn) -> int:
    """About how big the new index will be: the one on skills holds the same vectors."""
    return int(sized(conn, OLD_INDEX_BYTES_SQL) * INDEX_OVERHEAD)


def require_space(needed: int, skip: bool, what: str) -> None:
    problem = "" if skip else space_problem(free_bytes(), needed)
    if problem:
        sys.exit(f"not starting {what}: {problem}")
    print(f"{what}: about {needed / GB:.2f} GB to add" + (" (space check skipped)" if skip else ""), flush=True)


def one_value(conn, sql: str, params: dict | None = None):
    with conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchone()[0]


def is_active(run: dict, now: float | None = None) -> bool:
    """A workflow run that is queued or running and was created within the last day."""
    created = calendar.timegm(time.strptime(run["created_at"], "%Y-%m-%dT%H:%M:%SZ"))
    return run["status"] in ACTIVE_STATUSES and (now or time.time()) - created < RUN_MAX_AGE_S


def running_workflows() -> list[str]:
    """Writer workflows queued or running, by file name. Empty when `gh` is not installed.

    Reads the newest runs and looks at each one's status. The list filtered with ?status=in_progress
    came back empty on 2026-12-25 while refresh-stale had been running for four minutes.
    """
    if not shutil.which("gh"):
        return []
    out = subprocess.run(["gh", "api", "repos/{owner}/{repo}/actions/runs?per_page=100"],
                         capture_output=True, text=True, cwd=REPO_ROOT, check=True).stdout
    active = {Path(run["path"]).name for run in json.loads(out)["workflow_runs"] if is_active(run)}
    return sorted(active & WRITER_WORKFLOWS)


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


def stop_reason(conn, batch: int, skip_space: bool) -> str:
    """Why the copy should stop before this batch, or '' to go on."""
    reason = busy_reason(conn)
    if reason or skip_space or batch % SPACE_CHECK_EVERY:
        return reason
    return space_problem(free_bytes(), 0)


def copy_all(conn, from_id: int, skip_space: bool = False) -> None:
    require_space(copy_bytes(conn, from_id), skip_space, "the copy")
    last_id = one_value(conn, "SELECT max(id) FROM skills")
    lo, copied, started = from_id, 0, time.monotonic()
    while lo < last_id:
        reason = stop_reason(conn, (lo - from_id) // BATCH_IDS, skip_space)
        if reason:
            sys.exit(f"stopped before ids above {lo} ({reason}). Go on later with --apply --from-id {lo}")
        copied += copy_with_retry(conn, lo, lo + BATCH_IDS)
        lo += BATCH_IDS
        print(f"  up to id {min(lo, last_id)} of {last_id}: {copied} rows copied, "
              f"{time.monotonic() - started:.0f} s", flush=True)
    print(f"copied {copied} rows; missing now: {one_value(conn, MISSING_SQL)}")


def build_index(conn, skip_space: bool = False) -> None:
    missing = one_value(conn, MISSING_SQL)
    if missing:
        sys.exit(f"{missing} skills have no row in skill_readme_search yet: finish --apply first")
    reason = busy_reason(conn)
    if reason:
        sys.exit(f"not building now ({reason})")
    require_space(index_bytes(conn), skip_space, "the index build")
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
    free = free_bytes()
    print("free on the volume: " + ("unknown" if free is None else f"{free / GB:.2f} GB")
          + f"; the copy would add about {copy_bytes(conn, 0) / GB:.2f} GB, the index about {index_bytes(conn) / GB:.2f} GB")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="copy the vectors (default: dry run)")
    parser.add_argument("--from-id", type=int, default=0, help="copy ids above this one")
    parser.add_argument("--build-index", action="store_true", help="build the GIN index, then analyze")
    parser.add_argument("--skip-space-check", action="store_true",
                        help="start without reading the volume's free space (only after checking it yourself)")
    args = parser.parse_args()
    conn = psycopg2.connect(db_url(), connect_timeout=30)
    try:
        report(conn)
        if args.apply:
            copy_all(conn, args.from_id, args.skip_space_check)
        if args.build_index:
            build_index(conn, args.skip_space_check)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
