#!/usr/bin/env python3
"""Run the same Pro searches through the live functions and through 051's, side by side.

051 (supabase/migrations/051_pro_search_reads_side_table.sql) moves the Pro search onto
skill_readme_search. Before it replaces the live functions, this installs 051's exact text into
a scratch schema, pro_search_next (search_path pro_search_next, public, so its helpers call each
other and read the public tables), and compares both on a fixed set of searches:

  python3 ops/readme_search/compare.py --install-next   # create pro_search_next from 051
  python3 ops/readme_search/compare.py                  # compare (read-only)
  python3 ops/readme_search/compare.py --drop-next      # remove the scratch schema

Each search returns ids most-starred first; ties in stars have no defined order, so two lists
that differ only inside a group of equal stars count as the same ("same, ties"). Times are
server time from EXPLAIN ANALYZE, taken after both versions have run the search once (warm).
pro_search_next is not exposed by PostgREST (only public is), and EXECUTE on it is revoked from
PUBLIC, anon and authenticated. Writing the schema needs Jason's go-ahead on prod; comparing
writes nothing.

Env: SUPABASE_DB_URL (any Postgres that has skills, skill_readme_search and the live functions).
"""
from __future__ import annotations

import argparse
import os
import sys
from itertools import groupby
from pathlib import Path

import psycopg2

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATION = REPO_ROOT / "supabase" / "migrations" / "051_pro_search_reads_side_table.sql"
NEXT = "pro_search_next"
INSTALL_TIMEOUT = "60s"
CASE_TIMEOUT = "60s"
FAST_ENOUGH_MS = 2500            # 038's budget: a search past it returns short or raises PT422

# (query, category, grade, limit, offset): the searches 037, 038 and 042 were measured with,
# plus negations, OR, filters, offsets and the edges (stop words, empty query).
CASES = [
    ("mcp", None, None, 20, 0), ("mcp", None, None, 200, 0), ("agent", None, None, 50, 0),
    ("workflow", None, None, 50, 0), ("telegram", None, None, 200, 0), ("rust", "mcp-server", None, 200, 0),
    ("prompt injection", None, None, 200, 0), ("resume", None, None, 200, 0),
    ("browser automation", None, None, 200, 0), ("homework", None, None, 200, 0), ("zotero", None, None, 200, 0),
    ('"best practices"', None, None, 20, 0), ('"best practices"', None, None, 200, 0),
    ('"security audit"', None, None, 200, 0), ('"skill marketplace"', None, None, 200, 0),
    ('"agent skill"', None, None, 200, 0), ('"claude code"', None, None, 200, 0),
    ('"open source"', None, None, 200, 0), ('"model context protocol"', None, None, 200, 0),
    ('"code review agent"', None, None, 20, 0), ('claude -"open source"', None, None, 50, 0),
    ("scraper -python", None, None, 100, 0), ("pdf or docx", None, None, 100, 0),
    ("kubernetes", None, "safe", 100, 0), ("video editing", "claude-skill", None, 100, 0),
    ("telegram", None, None, 50, 100), ("the and of", None, None, 20, 0), ("", "codex-skill", None, 50, 0),
]


def db_url() -> str:
    url = os.environ.get("SUPABASE_DB_URL")
    if not url:
        sys.exit("set SUPABASE_DB_URL")
    return url


def next_schema_sql() -> str:
    body = MIGRATION.read_text()
    body = body.replace("public._pro_search_", f"{NEXT}._pro_search_")
    body = body.replace("SET search_path TO 'public'", f"SET search_path TO '{NEXT}', 'public'")
    return (f"CREATE SCHEMA IF NOT EXISTS {NEXT};\n"
            f"REVOKE ALL ON SCHEMA {NEXT} FROM PUBLIC, anon, authenticated;\n{body}\n"
            f"REVOKE ALL ON ALL FUNCTIONS IN SCHEMA {NEXT} FROM PUBLIC, anon, authenticated;\n")


def install_next(conn) -> None:
    with conn, conn.cursor() as cur:
        cur.execute(f"SET LOCAL statement_timeout = '{INSTALL_TIMEOUT}'")
        cur.execute(next_schema_sql())
    print(f"installed 051 into {NEXT}")


def drop_next(conn) -> None:
    with conn, conn.cursor() as cur:
        cur.execute(f"SET LOCAL statement_timeout = '{INSTALL_TIMEOUT}'")
        cur.execute(f"DROP SCHEMA IF EXISTS {NEXT} CASCADE")
    print(f"dropped {NEXT}")


def search(conn, schema: str, case: tuple) -> list[tuple] | str:
    """(id, stars, incomplete) rows, or the SQLSTATE the search raised."""
    try:
        with conn, conn.cursor() as cur:
            cur.execute(f"SET LOCAL statement_timeout = '{CASE_TIMEOUT}'")
            cur.execute(f"SELECT id, stars, incomplete_results FROM {schema}._pro_search_core(%s, %s, %s, %s, %s)", case)
            return cur.fetchall()
    except psycopg2.Error as exc:
        return f"raised {exc.pgcode}"


def server_ms(conn, schema: str, case: tuple) -> float | None:
    try:
        with conn, conn.cursor() as cur:
            cur.execute(f"SET LOCAL statement_timeout = '{CASE_TIMEOUT}'")
            cur.execute("EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) "
                        f"SELECT * FROM {schema}._pro_search_core(%s, %s, %s, %s, %s)", case)
            return cur.fetchone()[0][0]["Execution Time"]
    except psycopg2.Error:
        return None


def star_groups(rows: list[tuple]) -> list[tuple]:
    return [(stars, frozenset(r[0] for r in group)) for stars, group in groupby(rows, key=lambda r: r[1])]


def verdict(old, new) -> str:
    if isinstance(old, str) or isinstance(new, str):
        return "same" if old == new else "DIFF"
    if old == new:
        return "same"
    same_flags = {r[2] for r in old} == {r[2] for r in new}
    old_groups, new_groups = star_groups(old), star_groups(new)
    if not same_flags or [g[0] for g in old_groups] != [g[0] for g in new_groups]:
        return "DIFF"
    inner_same = old_groups[:-1] == new_groups[:-1]  # the last group may be cut at the LIMIT
    return "same, ties" if inner_same and len(old) == len(new) else "DIFF"


def describe(rows) -> str:
    if isinstance(rows, str):
        return rows
    flag = " incomplete" if rows and rows[0][2] else ""
    return f"{len(rows)}{flag}"


def compare_case(conn, case: tuple, flip: bool) -> str:
    order = ("public", NEXT) if not flip else (NEXT, "public")
    results = {schema: search(conn, schema, case) for schema in order}
    times = {schema: server_ms(conn, schema, case) for schema in order}
    old, new = results["public"], results[NEXT]
    t_old, t_new = times["public"], times[NEXT]
    slow = " SLOW" if t_new is not None and t_new > FAST_ENOUGH_MS else ""
    label = f"{case[0]!r} cat={case[1]} grade={case[2]} L{case[3]} O{case[4]}"
    return (f"{verdict(old, new):10} {label:58} rows {describe(old):>14} / {describe(new):<14} "
            f"ms {t_old or 0:8.1f} / {t_new or 0:8.1f}{slow}")


def run_cases(conn) -> None:
    print(f"{'verdict':10} {'search':58} rows (live / 051)               ms (live / 051)")
    for i, case in enumerate(CASES):
        print(compare_case(conn, case, flip=bool(i % 2)), flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--install-next", action="store_true", help=f"create {NEXT} from 051 (writes)")
    parser.add_argument("--drop-next", action="store_true", help=f"remove {NEXT} (writes)")
    args = parser.parse_args()
    conn = psycopg2.connect(db_url(), connect_timeout=30)
    try:
        if args.install_next:
            install_next(conn)
        elif args.drop_next:
            drop_next(conn)
        else:
            run_cases(conn)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
