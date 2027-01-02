#!/usr/bin/env python3
"""Page views that came from another site without saying which: the edge Worker's `nav` points.

The edge Worker (ops/edge-proxy/worker.js, navTelemetryPoint) writes one point per page view by a
person, with the browser's Sec-Fetch-Site value and whether a Referer came with it. GA4 files a
visit with no Referer and no UTM tag under Direct. `cross-site` + `no_referer` is the part of that
Direct that started on another website: AI assistants are among them, but the header never says
which site. `none` is a typed address, a bookmark or, usually, a link opened from a desktop or
phone app, so app clicks from AI assistants stay hidden there.

Usage:
  python3 ops/geo/edge_nav_report.py --days 7
  python3 ops/geo/edge_nav_report.py --selftest
Needs CLOUDFLARE_API_TOKEN with Account Analytics:Read, or a wrangler login (as ai_crawl_audit.py).
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ai_crawl_audit import ACCOUNT_ID, AE_DATASET, UA, get_cf_token  # noqa: E402

SECTIONS = ("/audit/", "/best/", "/skill/", "/blog/")
TOP_HOSTS = 10
HIDDEN = ("cross-site", "no_referer")


def query_nav_rows(token: str, days: int) -> list[dict[str, Any]]:
    sql = (
        "SELECT toDate(timestamp) AS day, blob2 AS site, blob5 AS referer, blob3 AS path, "
        "blob4 AS ref_host, SUM(_sample_interval) AS views "
        f"FROM {AE_DATASET} WHERE blob1 = 'nav' AND timestamp >= NOW() - INTERVAL '{int(days)}' DAY "
        "GROUP BY day, site, referer, path, ref_host FORMAT JSON"
    )
    url = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/analytics_engine/sql"
    req = urllib.request.Request(url, data=sql.encode("utf-8"), method="POST",
                                 headers={"Authorization": f"Bearer {token}", "User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8", "ignore")).get("data", [])


def section(path: str) -> str:
    if path in ("", "/"):
        return "/"
    return next((s for s in SECTIONS if path.startswith(s) or path == s.rstrip("/")), "other")


def summarize(rows: list[dict[str, Any]]) -> dict[str, Any]:
    by_day: dict[str, Counter[str]] = defaultdict(Counter)
    hidden_by_section: Counter[str] = Counter()
    referer_hosts: Counter[str] = Counter()
    for row in rows:
        views = int(round(float(row.get("views") or 0)))
        site, referer = str(row.get("site") or ""), str(row.get("referer") or "")
        by_day[str(row.get("day") or "")][f"{site}/{referer}"] += views
        if (site, referer) == HIDDEN:
            hidden_by_section[section(str(row.get("path") or ""))] += views
        elif site == "cross-site":
            referer_hosts[str(row.get("ref_host") or "")] += views
    return {"by_day": {d: dict(c) for d, c in sorted(by_day.items())},
            "cross_site_no_referer_by_section": dict(hidden_by_section.most_common()),
            "cross_site_referer_hosts": dict(referer_hosts.most_common(TOP_HOSTS))}


def print_report(summary: dict[str, Any], days: int) -> None:
    print(f"nav points, last {days} days (page views by a person, browsers that send Sec-Fetch-Site)")
    for day, counts in summary["by_day"].items():
        print(f"  {day}  " + "  ".join(f"{k}={v}" for k, v in sorted(counts.items())))
    print("cross-site with no Referer (would be Direct in GA4), by section:")
    for name, views in summary["cross_site_no_referer_by_section"].items():
        print(f"  {name:8} {views}")
    print("cross-site with a Referer, top hosts:")
    for host, views in summary["cross_site_referer_hosts"].items():
        print(f"  {host or '(blank)':32} {views}")


def selftest() -> int:
    rows = [
        {"day": "2027-01-03", "site": "cross-site", "referer": "no_referer", "path": "/audit/a/b/", "views": 3},
        {"day": "2027-01-03", "site": "cross-site", "referer": "no_referer", "path": "/best", "views": 1},
        {"day": "2027-01-03", "site": "cross-site", "referer": "with_referer", "path": "/", "ref_host": "www.google.com", "views": 5},
        {"day": "2027-01-04", "site": "none", "referer": "no_referer", "path": "/skill/a/b/", "views": 2},
    ]
    got = summarize(rows)
    assert got["cross_site_no_referer_by_section"] == {"/audit/": 3, "/best/": 1}, got
    assert got["cross_site_referer_hosts"] == {"www.google.com": 5}, got
    assert got["by_day"]["2027-01-04"] == {"none/no_referer": 2}, got
    print("selftest ok")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--json", action="store_true", help="print the summary as JSON")
    ap.add_argument("--selftest", action="store_true")
    args = ap.parse_args()
    if args.selftest:
        return selftest()
    summary = summarize(query_nav_rows(get_cf_token(), args.days))
    if args.json:
        print(json.dumps(summary, ensure_ascii=False, indent=1))
    else:
        print_report(summary, args.days)
    return 0


if __name__ == "__main__":
    sys.exit(main())
