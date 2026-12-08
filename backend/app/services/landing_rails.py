"""The homepage's Trending rails without game cheats, bought-looking popularity or deleted repos.

refresh_landing_data() (supabase/migrations/014) caches the homepage payload. Its `rising` list is
the first 10 rows of v_rising (the most-starred repos created in the last 7 days) and `trending`
the first 10 of v_trending (the most stars per day of age among those). Neither asks what a repo
is: on 2026-12-05 half of `rising` was Roblox "executor" repos and Windows-installer lures with
bought-looking stars (project_signals.py), most of them already deleted by GitHub.

curate() runs after it in the same sync. It reads a wider pool with each view's own filter and
order, drops the rows project_signals.excluded_from_rails names and any batch launch (below), and
writes the first LIST_SIZE back into the cached payload. Postgres renders them with the view's
own columns, as the refresh does, so the homepage gets the same fields in the same formats. The
homepage filters again in the browser (frontend/src/lib/projectSignals.mjs), for a cache written
before this ran.
"""
from __future__ import annotations

import re

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.project_signals import excluded_from_rails

LIST_SIZE = 10  # what compute_landing_data() keeps of each view
POOL = 60  # 2026-12-05: of the 20 newest most-starred repos, the checks dropped 12
# A batch launch: repos from at least BATCH_OWNERS accounts, created within BATCH_MINUTES of each
# other, that drew nearly the same stars (within BATCH_STAR_SPREAD). 2026-12-04 00:15 UTC: four
# "Community fork of <popular project>" repos, 207-210 stars each, four accounts made the same
# October minute, 20 seconds apart; each README sends you to a Windows .exe in its Releases.
# Bought forks (54-155) keep them clear of the popularity check, and once the repos above them
# were dropped they would have filled four of the ten places. Rails only: no flag, no grade.
BATCH_OWNERS = 3
BATCH_MINUTES = 10
BATCH_STAR_SPREAD = 1.1

_FACTS = ("id, repo_name, repo_full_name, description, topics, stars, forks, created_at, pushed_at, "
          "last_commit_at, author_followers, repo_status")
# Each view's WHERE and ORDER BY as pg_views showed them on 2026-12-05, with a wider LIMIT.
LISTS = {
    "rising": ("v_rising", f"SELECT {_FACTS} FROM skills WHERE created_at >= now() - interval '7 days' "
                           "ORDER BY stars DESC LIMIT :pool"),
    "trending": ("v_trending", f"SELECT {_FACTS} FROM skills WHERE stars >= 50 AND created_at IS NOT NULL "
                               "AND created_at >= now() - interval '7 days' ORDER BY stars::float8 / "
                               "GREATEST(EXTRACT(EPOCH FROM (now() - created_at)) / 86400.0, 1) DESC LIMIT :pool"),
}
_VIEW_COLUMNS = text(
    "SELECT column_name FROM information_schema.columns "
    "WHERE table_schema = 'public' AND table_name = :view ORDER BY ordinal_position"
)
_IDENTIFIER = re.compile(r"^[a-z_][a-z0-9_]*$")
# One list of the cached payload, replaced by the rows `ids` names, in that order.
_WRITE_LIST = """
UPDATE landing_data_cache SET payload = jsonb_set(payload::jsonb, ARRAY[CAST(:key AS text)],
  (SELECT coalesce(jsonb_agg(to_jsonb(x) - 'readme_content' ORDER BY o.ord), '[]'::jsonb)
   FROM unnest(CAST(:ids AS int[])) WITH ORDINALITY AS o(id, ord)
   JOIN LATERAL (SELECT {columns} FROM skills s WHERE s.id = o.id) x ON true))::json
WHERE id = 1
"""


def _owner(row) -> str:
    return (row.repo_full_name or "").partition("/")[0].lower()


def _launched_with(row, other) -> bool:
    if not row.created_at or not other.created_at:
        return False
    close = abs((row.created_at - other.created_at).total_seconds()) <= BATCH_MINUTES * 60
    low, high = sorted((row.stars or 0, other.stars or 0))
    return close and high <= BATCH_STAR_SPREAD * max(low, 1)


def batch_launches(rows) -> set[int]:
    """Ids of the rows in `rows` launched as a batch (see BATCH_OWNERS)."""
    return {row.id for row in rows
            if len({_owner(other) for other in rows if _launched_with(row, other)}) >= BATCH_OWNERS}


def pick(rows, size: int = LIST_SIZE) -> list[int]:
    """Ids of the first `size` rows that may stand on a rail, in the order given."""
    batch = batch_launches(rows)
    return [row.id for row in rows if row.id not in batch and not excluded_from_rails(row)][:size]


def _columns(db: Session, view: str) -> str:
    names = [r[0] for r in db.execute(_VIEW_COLUMNS, {"view": view})]
    if not names or not all(_IDENTIFIER.match(n) for n in names):
        raise ValueError(f"unexpected columns for {view}: {names[:5]}")
    return ", ".join(f's."{n}"' for n in names)


def curate(db: Session) -> dict:
    """Rewrite `rising` and `trending` in the cached homepage payload. The caller commits."""
    stats = {}
    for key, (view, candidates) in LISTS.items():
        rows = db.execute(text(candidates), {"pool": POOL}).all()
        ids = pick(rows)
        db.execute(text(_WRITE_LIST.format(columns=_columns(db, view))), {"key": key, "ids": ids})
        stats[key] = f"{len(ids)} kept of {len(rows)} read"
    return stats
