"""Refresh the B2 /skill/ search allowlist locally, never during a site build.

Run monthly from the repo root with backend/venv/bin/python3 ops/gsc/skill_search.py
--end YYYY-MM-DD, then review the diff before committing. The initial window was
2026-09-14..2026-12-16 (94 days). Only repo names go into the build.
"""
import argparse
import json
import re
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

OUTPUT = Path(__file__).resolve().parents[2] / "frontend/scripts/skill-search.json"
PAGE_SIZE = 25_000
WINDOW_DAYS = 94
# A page stays on one click, or on more than this many impressions, in the window. It was 5 in
# the first round (2026-12-23). Second round, backtested 2026-12-25 and shipped 2026-12-29: on
# the weeks before the drop, the pages this floor removes on top of the old one went on to earn
# 9 to 12% of the clicks of the pages this rule decides, 3 to 4% of all /skill/ clicks
# (ops/geo/experiments.json, 2026-12-29). The pages a live guide tested or recommends, pinned
# pages and pages first seen in the last 28 days do not depend on this file
# (frontend/scripts/skill-index.mjs).
MIN_IMPRESSIONS = 50


def qualified_repos(rows):
    totals = defaultdict(lambda: [0, 0])
    for row in rows:
        url = urlsplit(row["page"])
        if url.hostname != "agentskillshub.top":
            continue
        match = re.fullmatch(r"/skill/([\w.-]+/[\w.-]+)/?", url.path.lower())
        if match:
            counts = totals[match[1]]
            counts[0] += row["clicks"]
            counts[1] += row["impressions"]
    return sorted(repo for repo, (clicks, impressions) in totals.items()
                  if clicks >= 1 or impressions > MIN_IMPRESSIONS)


def fetch_pages(start, end):
    import fetch_gsc as gsc

    service = gsc.get_service()
    site = gsc.pick_site(service)
    offset = 0
    while True:
        rows = gsc.query(service, site, start, end, ["page"], limit=PAGE_SIZE,
                         data_state="all", start_row=offset)
        yield from rows
        if len(rows) < PAGE_SIZE:
            break
        offset += len(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--end", required=True, type=date.fromisoformat)
    parser.add_argument("--inventory", type=Path, help="Replay the original raw_inventory.json")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    start = args.end - timedelta(days=WINDOW_DAYS - 1)
    if args.inventory:
        if args.end != date(2026, 12, 16):
            parser.error("The original inventory ends on 2026-12-16")
        rows = json.loads(args.inventory.read_text())["gsc_94d"]
    else:
        rows = fetch_pages(start, args.end)
    repos = qualified_repos(rows)
    if not repos:
        parser.error("No qualifying skills. Leaving the existing snapshot intact.")
    snapshot = {"start": str(start), "end": str(args.end), "repos": repos}
    args.output.write_text(json.dumps(snapshot, indent=1) + "\n")
    print(f"{start}..{args.end}: {len(repos)} qualifying repositories → {args.output}")


if __name__ == "__main__":
    main()
