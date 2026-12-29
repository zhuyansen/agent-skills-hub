"""GSC data fetcher for agentskillshub.top — feeds AI analysis.

Auth: OAuth desktop flow. First run opens a browser for consent, then caches
ops/gsc/token.json (both credential files are gitignored).

Usage (from backend venv):
  python ops/gsc/fetch_gsc.py sites                       # list verified properties
  python ops/gsc/fetch_gsc.py queries [--days 28]         # top queries
  python ops/gsc/fetch_gsc.py pages   [--days 28]         # top pages
  python ops/gsc/fetch_gsc.py page-queries <url-substr>   # queries hitting one page
  python ops/gsc/fetch_gsc.py compare [--days 28]         # this period vs previous
  python ops/gsc/fetch_gsc.py new     [--days 7]          # queries first seen this period
  python ops/gsc/fetch_gsc.py daily   [--days 21]         # clicks per day up to today (daily.json)
  python ops/gsc/fetch_gsc.py dump    [--days 28]         # everything → ops/gsc/out/*.json

Output goes to stdout as aligned tables AND ops/gsc/out/*.json for AI analysis.
"""
import json
import re
import os
import sys
from datetime import date, timedelta

from google.auth.transport.requests import AuthorizedSession, Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow

# requests-based transport (NOT googleapiclient/httplib2): httplib2 ignores
# HTTP(S)_PROXY env vars, which times out behind the local Clash proxy.
# requests honors them. REST endpoints are simple enough to call directly.
API = "https://www.googleapis.com/webmasters/v3"

HERE = os.path.dirname(os.path.abspath(__file__))
CREDS = os.path.join(HERE, "credentials.json")
TOKEN = os.path.join(HERE, "token.json")
OUT = os.path.join(HERE, "out")
SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly"]
# sc-domain covers the whole domain (all subdomains/protocols); fall back to
# the URL-prefix property if that's how the site was verified.
SITE_CANDIDATES = ["sc-domain:agentskillshub.top", "https://agentskillshub.top/"]

ROW_LIMIT = 500


def get_service():
    creds = None
    if os.path.exists(TOKEN):
        creds = Credentials.from_authorized_user_file(TOKEN, SCOPES)
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            if not os.path.exists(CREDS):
                sys.exit(
                    f"缺少 {CREDS}\n"
                    "→ Google Cloud Console 创建 OAuth 桌面客户端并下载 JSON,"
                    "重命名为 credentials.json 放到 ops/gsc/ 下。"
                )
            flow = InstalledAppFlow.from_client_secrets_file(CREDS, SCOPES)
            creds = flow.run_local_server(port=0)
        with open(TOKEN, "w") as f:
            f.write(creds.to_json())
    return AuthorizedSession(creds)


def api_get(sess, path):
    r = sess.get(f"{API}{path}", timeout=30)
    r.raise_for_status()
    return r.json()


def api_post(sess, path, body):
    r = sess.post(f"{API}{path}", json=body, timeout=60)
    r.raise_for_status()
    return r.json()


def list_sites(sess):
    return api_get(sess, "/sites").get("siteEntry", [])


def pick_site(sess):
    mine = {s["siteUrl"] for s in list_sites(sess)}
    for cand in SITE_CANDIDATES:
        if cand in mine:
            return cand
    sys.exit(f"账号下没有匹配的 property。可用: {sorted(mine)}")


def arg(flag, default):
    return type(default)(sys.argv[sys.argv.index(flag) + 1]) if flag in sys.argv else default


# ── Search-operator queries ──────────────────────────────────────────────────
# Rank trackers and competitive monitors query Google with operators; humans
# essentially never do. Measured over 90 days on this property: 173 such
# queries, 5,186 impressions, and exactly ZERO clicks — 13.3% of all
# impressions. 153 of them are permutations of the same term
# ("ppt-master" codex skill, "ppt-master" "codex" "skill", …), 95% landing on
# /best/ppt-presentation/ — one party probing who ranks for ppt skills.
#
# We cannot stop third parties from searching. What we can stop is letting
# their traffic distort our numbers, and it distorts three at once: impressions
# up, CTR down, and average POSITION better than reality — operator queries face
# far less competition, ranking ~5.2 against ~15.6 for real ones.
#
# Filtering here rather than in each consumer: the digest already excluded
# quoted queries from one table while compare.json, opportunities.py and the
# baselines all still counted them. One filter, applied at fetch, and every
# downstream reader inherits clean data. The excluded rows are saved beside the
# clean ones so the exclusion is auditable rather than invisible.
OPERATOR_PATTERNS = (
    re.compile(r'"'),                                   # exact-match quotes
    re.compile(r"\b(site|inurl|intitle|intext|filetype):", re.I),
    re.compile(r"(^|\s)-\w"),                            # term exclusion
    re.compile(r"\*"),                                   # wildcard
    re.compile(r"\bOR\b"),                              # explicit OR
)


def is_operator_query(q):
    """True if the query uses a search operator — i.e. a tool, not a person."""
    return any(p.search(q or "") for p in OPERATOR_PATTERNS)


def query(svc, site, start, end, dimensions, filters=None, limit=ROW_LIMIT,
          include_operators=False, data_state=None, start_row=0):
    """data_state="all" adds the fresh, not yet final days (about one day behind instead
    of three). Those numbers are revised later: good for spotting, not for reporting.
    start_row pages past the API's 25,000-row cap (ctr_buckets.py)."""
    from urllib.parse import quote
    body = {
        "startDate": str(start),
        "endDate": str(end),
        "dimensions": dimensions,
        "rowLimit": limit,
    }
    if start_row:
        body["startRow"] = start_row
    if data_state:
        body["dataState"] = data_state
    if filters:
        body["dimensionFilterGroups"] = [{"filters": filters}]
    rows = api_post(svc, f"/sites/{quote(site, safe='')}/searchAnalytics/query", body).get("rows", [])
    out = [
        {
            **{d: r["keys"][i] for i, d in enumerate(dimensions)},
            "clicks": r["clicks"],
            "impressions": r["impressions"],
            "ctr": round(r["ctr"] * 100, 2),
            "position": round(r["position"], 1),
        }
        for r in rows
    ]
    # Only meaningful when the query text is present; a page- or date-dimensioned
    # pull has nothing to filter on and passes through untouched.
    if "query" in dimensions and not include_operators:
        clean = [r for r in out if not is_operator_query(r["query"])]
        dropped = len(out) - len(clean)
        if dropped:
            di = sum(r["impressions"] for r in out) - sum(r["impressions"] for r in clean)
            dc = sum(r["clicks"] for r in out) - sum(r["clicks"] for r in clean)
            print(f"  (剔除 {dropped} 个搜索操作符查询:曝光 {di:,},点击 {dc})", file=sys.stderr)
        return clean
    return out


def table(rows, key, top=25):
    if not rows:
        print("  (无数据)")
        return
    w = max(len(str(r[key])[:70]) for r in rows[:top])
    print(f"  {'#':<3} {key:<{w}} {'clicks':>7} {'impr':>8} {'ctr%':>6} {'pos':>6}")
    for i, r in enumerate(rows[:top], 1):
        print(f"  {i:<3} {str(r[key])[:70]:<{w}} {r['clicks']:>7} {r['impressions']:>8} {r['ctr']:>6} {r['position']:>6}")


def save(name, data):
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, f"{name}.json")
    with open(p, "w") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"  → {p} ({len(data)} rows)")


NEW_BEFORE_DAYS = 56        # a query is new when it did not show in this many days before the period
NEW_MIN_IMPRESSIONS = 3     # fewer impressions than this is noise
NEW_TOP = 25


def new_queries(svc, site, start, end, before_days=NEW_BEFORE_DAYS, min_impressions=NEW_MIN_IMPRESSIONS):
    """Queries that showed in [start, end] and not in the `before_days` before it, each with the page
    that drew most of its impressions; most impressions first. The daily radar listed these until
    2026-10-21; the weekly SEO retro reads them now, once a week."""
    seen = {r["query"] for r in query(svc, site, start - timedelta(days=before_days),
                                      start - timedelta(days=1), ["query"], limit=25000)}
    fresh = {}
    for r in query(svc, site, start, end, ["query", "page"], limit=25000):
        if r["query"] in seen:
            continue
        f = fresh.setdefault(r["query"], {"query": r["query"], "impressions": 0, "clicks": 0,
                                          "page": r["page"], "page_impressions": 0})
        f["impressions"] += r["impressions"]
        f["clicks"] += r["clicks"]
        if r["impressions"] > f["page_impressions"]:
            f["page"], f["page_impressions"] = r["page"], r["impressions"]
    return sorted((f for f in fresh.values() if f["impressions"] >= min_impressions), key=lambda f: -f["impressions"])


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "queries"
    days = arg("--days", 28)
    end = date.today() - timedelta(days=2)  # GSC data lags ~2 days
    start = end - timedelta(days=days - 1)

    svc = get_service()
    if cmd == "sites":
        for s in list_sites(svc):
            print(f"  {s['siteUrl']}  ({s['permissionLevel']})")
        return
    site = pick_site(svc)
    print(f"property: {site} · {start} → {end}\n")

    if cmd == "queries":
        rows = query(svc, site, start, end, ["query"])
        table(rows, "query")
        save("queries", rows)
        # Save what was excluded too. A filter nobody can inspect is just a
        # different way of being wrong — this lets the digest state the size of
        # the exclusion, and lets anyone check the detector is not eating real
        # queries.
        everything = query(svc, site, start, end, ["query"], include_operators=True)
        operators = [r for r in everything if is_operator_query(r["query"])]
        save("queries-operators", operators)
    elif cmd == "brand":
        # Brand-word monitor: are we #1 for our own name? Watch as awareness
        # grows (the copycat agentskillshub.dev + our github repo outrank the
        # spaced generic phrase "agent skills hub"; the one-word form is fine).
        terms = ["agent skills hub", "agent skill hub", "agentskillshub",
                 "agent-skills-hub", "skills hub", "claude skills hub"]
        rows = [r for r in query(svc, site, start, end, ["query"], limit=1000)
                if any(t in r["query"].lower() for t in terms)]
        rows.sort(key=lambda r: -r["impressions"])
        table(rows, "query", top=40)
        ti = sum(r["impressions"] for r in rows) or 1
        tc = sum(r["clicks"] for r in rows)
        print(f"\n  brand family: {ti} impr, {tc} clicks, CTR {tc / ti * 100:.1f}% "
              f"— aim: exact-name queries at pos 1")
        save("brand", rows)
    elif cmd == "pages":
        rows = query(svc, site, start, end, ["page"])
        table(rows, "page")
        save("pages", rows)
    elif cmd == "page-queries":
        target = sys.argv[2]
        rows = query(svc, site, start, end, ["query"], filters=[
            {"dimension": "page", "operator": "contains", "expression": target}
        ])
        table(rows, "query")
        save(f"page-queries-{target.strip('/').replace('/', '_')[:40]}", rows)
    elif cmd == "compare":
        prev_end = start - timedelta(days=1)
        prev_start = prev_end - timedelta(days=days - 1)
        cur = {r["query"]: r for r in query(svc, site, start, end, ["query"])}
        prv = {r["query"]: r for r in query(svc, site, prev_start, prev_end, ["query"])}
        deltas = []
        for q in set(cur) | set(prv):
            c, p = cur.get(q), prv.get(q)
            deltas.append({
                "query": q,
                "clicks": (c or {}).get("clicks", 0),
                "clicks_prev": (p or {}).get("clicks", 0),
                "d_clicks": (c or {}).get("clicks", 0) - (p or {}).get("clicks", 0),
                "impressions": (c or {}).get("impressions", 0),
                "d_impressions": (c or {}).get("impressions", 0) - (p or {}).get("impressions", 0),
            })
        deltas.sort(key=lambda r: r["d_clicks"])
        print("跌幅 Top15:")
        for r in deltas[:15]:
            print(f"  {r['d_clicks']:+4}  {r['query'][:60]}")
        print("涨幅 Top15:")
        for r in deltas[-15:][::-1]:
            print(f"  {r['d_clicks']:+4}  {r['query'][:60]}")
        save("compare", deltas)
    elif cmd == "new":
        before, least = arg("--before", NEW_BEFORE_DAYS), arg("--min-impressions", NEW_MIN_IMPRESSIONS)
        rows = new_queries(svc, site, start, end, before, least)
        print(f"首次出现的搜索词（前 {before} 天没出现过，曝光 ≥{least}）：{len(rows)} 个，前 {NEW_TOP} 个：")
        for r in rows[:NEW_TOP]:
            print(f"  {r['impressions']:>5} 曝光 {r['clicks']:>3} 点击  {r['query'][:60]}  → "
                  f"{r['page'].replace('https://agentskillshub.top', '')}")
        save("new", rows)
    elif cmd == "daily":
        # Google clicks per day (Pacific), the newest days too while they still fill in
        # (dataState all). Added 2026-12-29 (Jason: 「日报加一栏 Google 每天的点击」): the
        # digest's other GSC sections are 90- and 28-day totals, so a site-wide turn such as
        # the January 2027 core update would stay invisible there for weeks.
        last = date.today()
        first = last - timedelta(days=arg("--days", 21) - 1)
        print(f"daily: {first} → {last} (dataState all)")
        save("daily", query(svc, site, first, last, ["date"], data_state="all"))
    elif cmd == "dump":
        save("queries", query(svc, site, start, end, ["query"]))
        save("pages", query(svc, site, start, end, ["page"]))
        save("query-page", query(svc, site, start, end, ["query", "page"], limit=1000))
        save("dates", query(svc, site, start, end, ["date"]))
        save("countries", query(svc, site, start, end, ["country"]))
        save("devices", query(svc, site, start, end, ["device"]))
        print("全量导出完成 → ops/gsc/out/")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
