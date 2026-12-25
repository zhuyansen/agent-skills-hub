"""Estimate Supabase egress for the billing cycle from request counts and job runs. No I/O here.

Supabase has no API for billed egress: only the dashboard's usage page shows it. With the spend
cap off (since 2026-12-25) nothing warns before the bill does, so the daily digest keeps its own
count. The dashboard's breakdown for 2026-12-09..12-25 was API 63.6 GB, pooler 45.7 GB and under
0.001 GB for everything else, so two parts are estimated:

- API: what the gateway sends for /rest/v1 requests. From the gateway log: rows returned to our
  own builds x the size of a row on the wire, plus a flat size for every other request. Against
  the dashboard for 12-19..12-24 that came out 5-8% low every day (response headers, framing),
  hence REST_CALIBRATION.
- Pooler: what jobs read over the database connection. It follows the number of syncs. Fit on 15
  days (12-10..12-24): 0.46 GB a day plus 1.11 GB per sync, mean error 0.19 GB a day.

To re-anchor: read the dashboard's usage page, compare a few days with the digest's days, and
adjust REST_CALIBRATION, POOLER_BASE_GB and POOLER_PER_SYNC_GB.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

UTC = timezone.utc
GB = 1e9
QUOTA_GB = 250.0                 # egress included in the Pro plan per cycle
OVERAGE_USD_PER_GB = 0.09
CYCLE_DAY = 9                    # the cycle turns on the 9th at 00:00 UTC
# Switching the spend cap off restarted the dashboard's count: "25 Dec 2026 - 09 Jan 2027, 0 / 250 GB".
CAP_OFF_AT = datetime(2026, 12, 25, 11, 43, 39, tzinfo=UTC)
REST_CALIBRATION = 1.065         # dashboard API egress / (requests x gzip body size), 1.052-1.082 over six days
CLIENT_BYTES_PER_REQUEST = 6_000  # browsers and other clients: ~0.2 GB over ~34,000 requests a day
FALLBACK_BYTES_PER_ROW = {"readme": 6_100.0, "catalog": 230.0}  # measured 2026-12-25: 1.2 MB / 200 rows, 69 KB / 300 rows
POOLER_BASE_GB = 0.46            # per day, every job but the sync
POOLER_PER_SYNC_GB = 1.11
TYPICAL_SYNC_MIN = 125
AVERAGE_OVER_DAYS = 7
MIN_HOURS_FOR_RATE = 12          # fewer hours than this in a new cycle say nothing about a day: no rate, no projection


def _ninth(year: int, month: int) -> datetime:
    return datetime(year, month, CYCLE_DAY, tzinfo=UTC)


def cycle_start(now: datetime) -> datetime:
    start = _ninth(now.year, now.month)
    if start > now:
        start = _ninth(now.year - (now.month == 1), 12 if now.month == 1 else now.month - 1)
    return CAP_OFF_AT if start < CAP_OFF_AT <= now else start


def cycle_end(now: datetime) -> datetime:
    this_month = _ninth(now.year, now.month)
    if this_month > now:
        return this_month
    return _ninth(now.year + (now.month == 12), 1 if now.month == 12 else now.month + 1)


def day_windows(start: datetime, now: datetime) -> list[tuple[str, datetime, datetime]]:
    """(day, from, to) for every UTC day from `start` to `now`; the first and last may be partial."""
    windows, lo = [], start
    while lo < now:
        midnight = datetime(lo.year, lo.month, lo.day, tzinfo=UTC) + timedelta(days=1)
        hi = min(midnight, now)
        windows.append((lo.strftime("%Y-%m-%d"), lo, hi))
        lo = hi
    return windows


def rest_gb(counts: dict, bytes_per_row: dict) -> float:
    """API egress in GB for one window of gateway-log counts."""
    size = {kind: bytes_per_row.get(kind) or default for kind, default in FALLBACK_BYTES_PER_ROW.items()}
    built = sum(counts.get(f"build_{kind}_rows", 0) * size[kind] for kind in size)
    other = counts.get("total_n", 0) - sum(counts.get(f"build_{kind}_n", 0) for kind in size)
    return (built + max(other, 0) * CLIENT_BYTES_PER_REQUEST) * REST_CALIBRATION / GB


def _when(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def sync_share(runs: list[dict], lo: datetime, hi: datetime, now: datetime) -> float:
    """How many syncs' worth of reading fell between `lo` and `hi`.

    A finished sync counts once, split by time when it crosses the window's edge. One that failed,
    was cancelled or is still running counts for the part of a typical run it has lasted.
    """
    share = 0.0
    for run in runs:
        started = _when(run["run_started_at"])
        done = run.get("status") == "completed"
        ended = _when(run["updated_at"]) if done else now
        seconds = max((ended - started).total_seconds(), 1.0)
        whole = done and run.get("conclusion") == "success"
        weight = 1.0 if whole else min(1.0, seconds / 60 / TYPICAL_SYNC_MIN)
        overlap = (min(ended, hi) - max(started, lo)).total_seconds()
        share += weight * max(overlap, 0.0) / seconds
    return share


def pooler_gb(share: float, lo: datetime, hi: datetime) -> float:
    return POOLER_BASE_GB * (hi - lo).total_seconds() / 86400 + POOLER_PER_SYNC_GB * share


def is_whole(day: dict, start: datetime) -> bool:
    """Measured up to its midnight: 24 hours, or the cycle's first day from the start to midnight."""
    first = day["day"] == start.strftime("%Y-%m-%d")
    to_midnight = 24 - (start.hour + start.minute / 60 + start.second / 3600)
    return day["hours"] >= (to_midnight if first else 24) - 0.01


def merge_days(previous: list[dict], fresh: list[dict], start: datetime) -> list[dict]:
    """The cycle's days: whole days carried from the last run, replaced by whatever this run measured."""
    first = start.strftime("%Y-%m-%d")
    days = {day["day"]: day for day in previous if day["day"] >= first and is_whole(day, start)}
    days.update({day["day"]: day for day in fresh})
    return [days[name] for name in sorted(days)]


def _daily_rate(days: list[dict], key: str) -> float:
    return sum(day[key] for day in days) / sum(day["hours"] for day in days) * 24


def _measured(days: list[dict]) -> list[dict]:
    return [day for day in days if day["source"] != "filled"]


def fill_gaps(days: list[dict], start: datetime, now: datetime) -> list[dict]:
    """Add a day at the measured average for every past day of the cycle that nobody measured."""
    known = {day["day"]: day for day in days}
    basis = [day for day in _measured(days) if is_whole(day, start)]
    today = now.strftime("%Y-%m-%d")
    for name, lo, hi in day_windows(start, now):
        if name in known or name == today or not basis:
            continue
        hours = (hi - lo).total_seconds() / 3600
        known[name] = {"day": name, "hours": hours, "source": "filled",
                       "rest_gb": _daily_rate(basis, "rest_gb") * hours / 24,
                       "pooler_gb": _daily_rate(basis, "pooler_gb") * hours / 24}
    return [known[name] for name in sorted(known)]


def totals(days: list[dict], now: datetime) -> dict:
    """Used so far, the daily rate (last seven whole measured days) and where the cycle would end at that rate."""
    used = sum(day["rest_gb"] + day["pooler_gb"] for day in days)
    start = cycle_start(now)
    whole = [day for day in _measured(days) if is_whole(day, start)][-AVERAGE_OVER_DAYS:]
    basis = whole or [day for day in _measured(days) if day["hours"] >= MIN_HOURS_FOR_RATE]
    rate = _daily_rate(basis, "rest_gb") + _daily_rate(basis, "pooler_gb") if basis else None
    days_left = (cycle_end(now) - now).total_seconds() / 86400
    return {"used_gb": used, "daily_avg_gb": rate,
            "projected_gb": None if rate is None else used + rate * days_left,
            "filled_days": [day["day"] for day in days if day["source"] == "filled"]}
