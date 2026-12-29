"""Google's own list of Search ranking updates, for the daily digest.

Writes ops/gsc/out/google-status.json: the core and spam updates first posted in the last 120 days,
newest first, each with its state (preannounced, rolling out, complete) and the dates behind it.

Added 2026-12-29 with `fetch_gsc.py daily` (Jason: 「日报加一栏 Google 每天的点击」). The January
2027 core update was preannounced on 12-16 with no date. Google can post a release late: the
December 2026 core update began on 12-02 and the status page said so on 12-16. So the daily clicks
are the early signal and this list is the explanation, not the other way round.

Run: python ops/gsc/google_status.py
"""
import json
import os
import re
import urllib.request
from datetime import date, datetime, timedelta, timezone

URL = "https://status.search.google.com/incidents.json"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "google-status.json")
DAYS = 120
UPDATE = re.compile(r"\b(core|spam) update\b", re.I)
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September",
          "October", "November", "December")
# "Released the December 2026 core update on December 2, 2026." The release post can come weeks
# after the release itself, so the day in the text wins over the post's own time.
RELEASED_ON = re.compile(r"\bon (" + "|".join(MONTHS) + r") (\d{1,2}), (\d{4})")


def summarize(incidents, today):
    """Core and spam updates first posted less than DAYS before `today`, newest first."""
    out = []
    for incident in incidents:
        name = incident.get("external_desc") or ""
        posts = sorted(((u.get("when") or ""), (u.get("text") or "")) for u in incident.get("updates") or [])
        if not UPDATE.search(name) or not posts:
            continue
        announced = posts[0][0][:10]
        if date.fromisoformat(announced) < today - timedelta(days=DAYS):
            continue
        release = next(((when, text) for when, text in posts if text.startswith("Released")), None)
        released = None
        if release:
            m = RELEASED_ON.search(release[1])
            released = date(int(m[3]), MONTHS.index(m[1]) + 1, int(m[2])).isoformat() if m else release[0][:10]
        end = (incident.get("end") or "")[:10] or None
        out.append({
            "name": name,
            "state": "complete" if end else "rolling" if release else "preannounced",
            "announced": announced,
            "released": released,
            "released_posted": release[0][:10] if release else None,
            "end": end,
            "latest": posts[-1][1][:300],
        })
    return sorted(out, key=lambda e: e["announced"], reverse=True)


def main():
    request = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
    incidents = json.loads(urllib.request.urlopen(request, timeout=60).read())
    rows = summarize(incidents, datetime.now(timezone.utc).date())
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
    print(f"  → {OUT} ({len(rows)} updates)")


if __name__ == "__main__":
    main()
