#!/usr/bin/env python3
"""Supabase usage for the daily digest: the disk from the metrics endpoint, egress estimated per UTC day.

Writes ops/supabase_usage/out/usage.json. This repository is public and so is the workflow's
artifact, so the file holds totals only: never a query string, a user agent or an address.

  python ops/supabase_usage/fetch_usage.py [--previous <usage.json from earlier runs' artifacts, newest first>]

Supabase keeps the gateway log for seven days. Each run measures the days the last run had not
seen whole (normally yesterday and today so far) and carries the earlier days of the billing cycle
from --previous. A past day nobody measured is filled with the average and named in the digest.
How the estimate is made, and what it was checked against, is in usage_model.py.

Env:
  SUPABASE_USAGE_TOKEN    access token scoped to this project, Logs: Read only (metrics and logs)
  VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
                          the public URL and key: one catalog page and one README page are fetched
                          the way our own build asks for them, to measure a row on the wire
  GH_TOKEN                this repository's sync runs
  SUPABASE_USAGE_TOKEN_EXPIRES
                          when that token expires, an ISO time (repository variable; a token lasts a year at
                          most). The digest reminds 30 days ahead. Renewing: new token, then both `gh secret set`
                          and `gh variable set`.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import time
from datetime import datetime, timedelta

import requests

import usage_model as model

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "usage.json")
API = "https://api.supabase.com/v1/projects"
DEFAULT_REF = "vknzzecmzsfmohglpfgm"
REPO = os.environ.get("GITHUB_REPOSITORY") or "zhuyansen/agent-skills-hub"
LOG_KEEPS = timedelta(days=6, hours=22)  # the log keeps seven days: a day that began before this is partly gone
LOG_PAUSE_S = 9                  # the logs endpoint answers 429 after about nine quick requests
RETRY_PAUSE_S = 40
LOG_TRIES = 3
SPREAD = 5                       # pages fetched per kind, evenly spaced over the ids: one page can be 20% off the average
NO_TOKEN = "没有配置 SUPABASE_USAGE_TOKEN，流量和磁盘都没取"
TOKEN_REFUSED = "访问令牌被拒绝（{code}）：SUPABASE_USAGE_TOKEN 失效或权限不够"
DATA_VOLUME = r'(?m)^node_filesystem_{what}_bytes\{{[^}}]*mountpoint="/data"[^}}]*\}}\s+(\S+)'
# One row per window. `node` is the user agent of our own builds; rws is the rows a response carried
# (Content-Range "0-299/*"). The two samples are queries of our own build, replayed to measure a row.
LOGS_SQL = """SELECT
  count(timestamp) AS total_n,
  countIf(node AND get AND skills AND readme) AS build_readme_n,
  sumIf(rws, node AND get AND skills AND readme) AS build_readme_rows,
  countIf(node AND get AND skills AND NOT readme) AS build_catalog_n,
  sumIf(rws, node AND get AND skills AND NOT readme) AS build_catalog_rows,
  countIf(node AND get AND skills AND NOT readme AND position(q, 'id=gt.0&') > 0) AS build_starts,
  sumIf(rws, NOT node AND get AND rest) AS client_rows,
  anyIf(q, node AND get AND skills AND NOT readme AND rws >= 200) AS catalog_sample,
  anyIf(q, node AND get AND skills AND readme AND rws >= 100) AS readme_sample
FROM (SELECT timestamp, log_attributes['request.headers.user_agent'] = 'node' AS node,
             log_attributes['request.method'] = 'GET' AS get, log_attributes['request.search'] AS q,
             position(log_attributes['request.path'], '/rest/v1/') = 1 AS rest,
             log_attributes['request.path'] = '/rest/v1/skills' AS skills,
             position(log_attributes['request.search'], 'readme_content') > 0 AS readme,
             if(position(log_attributes['response.headers.content_range'], '-') > 0,
                toInt64OrZero(splitByChar('/', splitByChar('-', log_attributes['response.headers.content_range'])[2])[1])
                - toInt64OrZero(splitByChar('-', log_attributes['response.headers.content_range'])[1]) + 1, 0) AS rws
      FROM logs WHERE source = 'edge_logs')"""


def stamp(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def disk_from_metrics(text: str) -> dict | None:
    """Size and use of the database volume, in GB, from the Prometheus text of the metrics endpoint."""
    size = re.search(DATA_VOLUME.format(what="size"), text)
    free = re.search(DATA_VOLUME.format(what="avail"), text)
    if not size or not free:
        return None
    return {"size_gb": round(float(size.group(1)) / model.GB, 2),
            "used_gb": round((float(size.group(1)) - float(free.group(1))) / model.GB, 2)}


def rows_in(content_range: str | None) -> int:
    """Rows in a response, from its Content-Range ("0-299/*" is 300)."""
    match = re.match(r"(\d+)-(\d+)/", content_range or "")
    return int(match.group(2)) - int(match.group(1)) + 1 if match else 0


def spread(query: str, max_id: int, pages: int = SPREAD) -> list[str]:
    """The sample query at `pages` cursors evenly spaced over the ids, so that one heavy page does not set the size."""
    if "id=gt." not in query or max_id <= 0:
        return [query]
    return [re.sub(r"id=gt\.\d+", f"id=gt.{max_id * step // pages}", query) for step in range(pages)]


def bytes_per_row(pages: list[tuple[int, int] | None]) -> float | None:
    """All the bytes over all the rows of the pages that were read: (bytes on the wire, rows) each."""
    read = [page for page in pages if page and page[1]]
    return round(sum(wire for wire, _ in read) / sum(rows for _, rows in read), 1) if read else None


def split_row(row: dict) -> tuple[dict, dict]:
    """The log row as (counts, sample queries by kind); the samples never go into the output."""
    counts = {key: int(value) for key, value in row.items() if not key.endswith("_sample")}
    samples = {key[:-len("_sample")]: value for key, value in row.items() if key.endswith("_sample") and value}
    return counts, samples


class Source:
    """Supabase's Management API, the public REST API and GitHub. Whatever fails is noted in `errors`."""

    def __init__(self, token: str, env: dict):
        self.token, self.errors, self._last_log = token, [], 0.0
        self.site = (env.get("VITE_SUPABASE_URL") or f"https://{DEFAULT_REF}.supabase.co").rstrip("/")
        self.anon_key, self.gh_token = env.get("VITE_SUPABASE_ANON_KEY", ""), env.get("GH_TOKEN", "")
        ref = re.match(r"https://([a-z0-9]{20})\.supabase\.co", self.site)
        self.base = f"{API}/{ref.group(1) if ref else DEFAULT_REF}/analytics"

    def _note(self, message: str) -> None:
        """Keep one line per failure; once the token is refused nothing else needs saying."""
        refused = any("SUPABASE_USAGE_TOKEN" in error for error in self.errors)
        if message not in self.errors and not refused:
            self.errors.append(message)

    def _get(self, path: str, params: dict | None = None) -> requests.Response | None:
        try:
            response = requests.get(f"{self.base}/{path}", params=params, timeout=120,
                                    headers={"Authorization": f"Bearer {self.token}"})
        except requests.RequestException:
            return None
        if response.status_code in (401, 403):
            self._note(TOKEN_REFUSED.format(code=response.status_code))
        return response

    def disk(self) -> dict | None:
        response = self._get("metrics")
        disk = disk_from_metrics(response.text) if response is not None and response.status_code == 200 else None
        if disk is None:
            self._note("磁盘指标没取到")
        return disk

    def _logs(self, lo: datetime, hi: datetime) -> list[dict] | None:
        params = {"sql": LOGS_SQL, "iso_timestamp_start": stamp(lo), "iso_timestamp_end": stamp(hi)}
        for _ in range(LOG_TRIES):
            time.sleep(max(0.0, self._last_log + LOG_PAUSE_S - time.monotonic()))
            response = self._get("endpoints/logs", params)
            self._last_log = time.monotonic()
            if response is None or response.status_code != 429:
                break
            time.sleep(RETRY_PAUSE_S)
        if response is None or response.status_code != 200:
            return None
        try:
            return response.json().get("result") or None
        except ValueError:
            return None

    def counts(self, lo: datetime, hi: datetime) -> tuple[dict, dict] | None:
        rows = self._logs(lo, hi)
        if not rows:
            self._note(f"{lo:%Y-%m-%d} 的访问日志没取到")
            return None
        return split_row(rows[0])

    def _page(self, query: str) -> tuple[int, int] | None:
        """(bytes on the wire, rows) of one page of skills, fetched the way the build fetches it (gzip)."""
        headers = {"apikey": self.anon_key, "Authorization": f"Bearer {self.anon_key}", "Accept-Encoding": "gzip"}
        try:
            response = requests.get(f"{self.site}/rest/v1/skills{query}", headers=headers, stream=True, timeout=60)
            wire = len(response.raw.read(decode_content=False))
        except (requests.RequestException, OSError):
            return None
        return (wire, rows_in(response.headers.get("Content-Range"))) if response.status_code in (200, 206) else None

    def _last_id(self) -> int:
        try:
            rows = requests.get(f"{self.site}/rest/v1/skills?select=id&order=id.desc&limit=1", timeout=30,
                                headers={"apikey": self.anon_key, "Authorization": f"Bearer {self.anon_key}"}).json()
            return int(rows[0]["id"])
        except (requests.RequestException, ValueError, LookupError, TypeError):
            return 0

    def row_sizes(self, samples: dict) -> dict:
        """Bytes on the wire per row, by kind, from a few pages of each kind spread over the catalog."""
        if not self.anon_key or not samples:
            return {}
        last_id = self._last_id()
        sizes = {kind: bytes_per_row([self._page(query) for query in spread(sample, last_id)])
                 for kind, sample in samples.items()}
        return {kind: size for kind, size in sizes.items() if size}

    def runs(self, workflow: str, since: datetime) -> list[dict]:
        headers = {"Accept": "application/vnd.github+json"} | ({"Authorization": f"Bearer {self.gh_token}"} if self.gh_token else {})
        params = {"per_page": 100, "created": f">={since - timedelta(days=1):%Y-%m-%d}"}
        try:
            response = requests.get(f"https://api.github.com/repos/{REPO}/actions/workflows/{workflow}/runs",
                                    params=params, headers=headers, timeout=30)
            response.raise_for_status()
            return [run for run in response.json().get("workflow_runs") or [] if run.get("run_started_at")]
        except (requests.RequestException, ValueError):
            self._note("同步任务的运行记录没取到，连接池流量只按底数估")
            return []


def windows_to_measure(start: datetime, now: datetime, carried: set[str]) -> list[tuple]:
    """The cycle's day windows nobody has measured whole and the log still keeps."""
    return [window for window in model.day_windows(start, now) if window[0] not in carried and window[1] >= now - LOG_KEEPS]


def day_entry(window: tuple, counts: dict, sizes: dict, sync_runs: list[dict], now: datetime) -> dict:
    name, lo, hi = window
    share = model.sync_share(sync_runs, lo, hi, now)
    return {"day": name, "hours": round((hi - lo).total_seconds() / 3600, 2), "source": "logs",
            "rest_gb": round(model.rest_gb(counts, sizes), 3), "pooler_gb": round(model.pooler_gb(share, lo, hi), 3),
            "builds": counts.get("build_starts", 0), "syncs": round(share, 2),
            "requests": counts.get("total_n", 0), "client_rows": counts.get("client_rows", 0)}


def cycle(now: datetime) -> dict:
    return {"start": stamp(model.cycle_start(now)), "end": stamp(model.cycle_end(now)), "quota_gb": model.QUOTA_GB}


def rounded(values: dict) -> dict:
    return {key: round(value, 3) if isinstance(value, float) else value for key, value in values.items()}


def collect(now: datetime, previous: dict, source) -> dict:
    """Measure what is new, carry what the last run measured, and total the cycle."""
    start = model.cycle_start(now)
    earlier = [day for day in (previous.get("egress") or {}).get("days") or [] if day["source"] != "filled"]
    carried = model.merge_days(earlier, [], start)
    todo = windows_to_measure(start, now, {day["day"] for day in carried})
    measured = [(window, result) for window in todo if (result := source.counts(window[1], window[2]))]
    samples = next((result[1] for _, result in reversed(measured) if result[1]), {})
    sizes = {**(previous.get("bytes_per_row") or {}), **source.row_sizes(samples)}
    sync_runs = source.runs("sync.yml", todo[0][1]) if todo else []
    fresh = [day_entry(window, result[0], sizes, sync_runs, now) for window, result in measured]
    days = model.fill_gaps(model.merge_days(carried, fresh, start), start, now)
    return {"fetched_at": stamp(now), "cycle": cycle(now), "egress": {**rounded(model.totals(days, now)), "days": days},
            "bytes_per_row": sizes, "disk": source.disk(), "errors": list(source.errors)}


def without_token(now: datetime) -> dict:
    return {"fetched_at": stamp(now), "cycle": cycle(now), "egress": None, "disk": None, "errors": [NO_TOKEN]}


def with_expiry(usage: dict, env: dict) -> dict:
    """The usage plus when the access token expires, for the digest's reminder; None when nobody set it."""
    return {**usage, "token_expires": (env.get("SUPABASE_USAGE_TOKEN_EXPIRES") or "").strip() or None}


def load_previous(paths: list[str]) -> dict:
    """The newest earlier usage.json that carries days; a run that could not read the log wrote none."""
    for path in paths:
        try:
            with open(path, encoding="utf-8") as handle:
                usage = json.load(handle)
        except (OSError, ValueError):
            continue
        if (usage.get("egress") or {}).get("days"):
            return usage
    return {}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--previous", nargs="*", default=[], help="usage.json files from earlier runs' artifacts, newest first")
    args = parser.parse_args()
    now, token = datetime.now(model.UTC), os.environ.get("SUPABASE_USAGE_TOKEN", "")
    usage = collect(now, load_previous(args.previous), Source(token, dict(os.environ))) if token else without_token(now)
    usage = with_expiry(usage, dict(os.environ))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(usage, handle, ensure_ascii=False, indent=2)
    egress, disk = usage["egress"] or {}, usage["disk"] or {}
    print(f"✓ usage written to {OUT} (egress ~{egress.get('used_gb')} GB over {len(egress.get('days') or [])} days, "
          f"disk {disk.get('used_gb')}/{disk.get('size_gb')} GB, errors={len(usage['errors'])})")


if __name__ == "__main__":
    main()
