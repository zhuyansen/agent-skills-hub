"""Client for the radar's paid data source: Glasser.ai (primary when GLASSER_API_KEY is set)
or AIsa's tool router (fallback when only AISA_API_KEY is set).

Used for signal ① (X posts of labs and AI bloggers), use-case sizing (X search, Google Ads
search volume, DataForSEO Trends), memes/appstore (TikHub), and the 14-day review (Trends).
When GLASSER_API_KEY is set (and RADAR_BACKEND != "aisa"):
  - call() / call_all() translate each AIsa tool name to the corresponding Glasser.ai
    provider/endpoint via POST https://api.glasser.ai/v1/runs, normalize the response to the
    exact shape callers expect, and return real charge_usd converted to micro-USD.
  - chat() routes to OpenRouter (OPENROUTER_API_KEY) or FlatRouter/APIMart (FLATROUTER_API_KEY)
    because Glasser is a data-API router rather than an LLM chat proxy.
Without GLASSER_API_KEY, behavior is unchanged and goes directly through AIsa.
"""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import html
import json
import os
import re
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

URL = os.environ.get("AISA_ROUTER_BASE_URL", "https://tools.aisa.one") + "/v1/tool-router/aisa-batch-use"
GLASSER_BASE = os.environ.get("GLASSER_API_BASE_URL", "https://api.glasser.ai").rstrip("/")
GLASSER_RUNS = GLASSER_BASE + "/v1/runs"
MAX_CALLS = 20      # AIsa router's own limit per batch (1–20 calls)
BATCH = 3           # what call_all sends at once on AIsa, about 30 s a batch
TIMEOUT = 240
GATEWAY = {502, 503, 504}   # answered by the gateway, not the router: worth one more try
GLASSER_RETRY = {429, 502, 503, 504}
RETRY_AFTER = 10            # seconds
GLASSER_POLL_MAX = 60
GLASSER_POLL_SLEEP = 2

# Maps each AIsa tool name to (glasser_provider, glasser_endpoint, adapter_mode).
# Modes:
#   dfs         — unwrap arguments["body"][0] -> input; output is raw DataForSEO JSON
#   tw_user     — anyapi /twitter.user_posts; normalize to {"data": {"tweets": [...]}}
#   tw_search   — anyapi /twitter.search; normalize to {"tweets": [...], "data": {"tweets": [...]}}
#   pass        — pass arguments dict straight through; output is raw TikHub JSON
#   body_dict   — unwrap arguments["body"] dict -> input; output is raw TikHub JSON
#   tikhub_ads  — unwrap arguments["body"] dict, rename period -> time_range
GLASSER_TOOLS: dict[str, tuple[str, str, str]] = {
    "post_dataforseo_keywords_gads_search_volume_live": (
        "dataforseo", "/v3/keywords_data/google_ads/search_volume/live", "dfs",
    ),
    "post_dataforseo_keywords_trends_explore_live": (
        "dataforseo", "/v3/keywords_data/dataforseo_trends/explore/live", "dfs",
    ),
    "post_dataforseo_serp_google_organic_live_regular": (
        "dataforseo", "/v3/serp/google/organic/live/regular", "dfs",
    ),
    "get_twitter_user_last_tweets": ("anyapi", "/twitter.user_posts", "tw_user"),
    "get_twitter_tweet_advanced_search": ("anyapi", "/twitter.search", "tw_search"),
    "get_tikhub_instagram_v2_search_reels": ("tikhub", "/api/v1/instagram/v2/search_reels", "pass"),
    "get_tikhub_tiktok_app_v3_fetch_music_detail": ("tikhub", "/api/v1/tiktok/app/v3/fetch_music_detail", "pass"),
    "get_tikhub_tiktok_app_v3_fetch_video_comments": ("tikhub", "/api/v1/tiktok/app/v3/fetch_video_comments", "pass"),
    "get_tikhub_tiktok_app_v3_fetch_video_search_result": (
        "tikhub", "/api/v1/tiktok/app/v3/fetch_video_search_result", "pass",
    ),
    "get_tikhub_xiaohongshu_app_v2_search_notes": ("tikhub", "/api/v1/xiaohongshu/app_v2/search_notes", "pass"),
    "get_tikhub_youtube_web_v2_get_shorts_search": ("tikhub", "/api/v1/youtube/web_v2/get_shorts_search", "pass"),
    "post_tikhub_tiktok_ads_get_trends_hashtag_list": (
        "tikhub", "/api/v1/tiktok/ads/get_trends_hashtag_list", "tikhub_ads",
    ),
    "post_tikhub_douyin_search_fetch_video_search_v5": (
        "tikhub", "/api/v1/douyin/search/fetch_video_search_v2", "body_dict",
    ),
}

OPENROUTER_MODELS = {
    "claude-sonnet-4-6": "anthropic/claude-sonnet-4.6",
    "claude-sonnet-4-5": "anthropic/claude-sonnet-4.5",
    "claude-opus-4-6": "anthropic/claude-opus-4.6",
    "claude-haiku-4-5": "anthropic/claude-haiku-4.5",
}


class AisaError(RuntimeError):
    pass


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise AisaError("Glasser redirect refused: API key stays on api.glasser.ai")


_GLASSER_OPENER = urllib.request.build_opener(_NoRedirect())


def glasser_key() -> str:
    return (os.environ.get("GLASSER_API_KEY") or "").strip()


def use_glasser() -> bool:
    backend = (os.environ.get("RADAR_BACKEND") or "").strip().lower()
    if backend == "aisa":
        return False
    if backend == "glasser":
        return True
    return bool(glasser_key())


def key() -> str:
    if os.environ.get("AISA_API_KEY"):
        return os.environ["AISA_API_KEY"].strip()
    home = Path.home() / ".aisa"
    if (home / "key").exists():
        return (home / "key").read_text().strip()
    if (home / "tokens.json").exists():
        return json.loads((home / "tokens.json").read_text()).get("accessToken", "")
    raise AisaError("no AIsa key: set AISA_API_KEY")


def send(req: urllib.request.Request, timeout: int, tries: int = 2) -> dict:
    """The JSON answer to one request. A 5xx from the gateway is sent once more after a
    pause; anything else raises at once."""
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.load(res)
    except urllib.error.HTTPError as exc:
        if exc.code in GATEWAY and tries > 1:
            time.sleep(RETRY_AFTER)
            return send(req, timeout, tries - 1)
        raise AisaError(http_error(exc)) from exc
    except (OSError, ValueError) as exc:
        raise AisaError(f"{type(exc).__name__}: {exc}") from exc


def http_error(exc: urllib.error.HTTPError) -> str:
    """'HTTP 504 Gateway Time-out' for a gateway's HTML page, else the start of the body
    as plain text: the report mail renders markdown, so a page's tags would become HTML."""
    body = exc.read().decode("utf-8", "replace")
    title = re.search(r"<title>(.*?)</title>", body, re.I | re.S)
    if title:
        name = re.sub(rf"^{exc.code}\s*", "", " ".join(html.unescape(title.group(1)).split()))
        return f"HTTP {exc.code} {name}".strip()[:200]
    text = " ".join(re.sub(r"<[^>]*>?", " ", body).split())[:200]
    return f"HTTP {exc.code}: {text}" if text else f"HTTP {exc.code}"


def _glasser_request(url: str, body: dict | None, idem: str = "", tries: int = 2) -> dict:
    gkey = glasser_key()
    if not gkey:
        raise AisaError("no Glasser key: set GLASSER_API_KEY")
    headers = {
        "Authorization": f"Bearer {gkey}",
        "Accept": "application/json",
        "User-Agent": "agentskillshub-radar/1.0",
    }
    if body is not None:
        headers["Content-Type"] = "application/json"
        if idem:
            headers["Idempotency-Key"] = idem
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode() if body is not None else None,
        headers=headers,
        method="POST" if body is not None else "GET",
    )
    try:
        with _GLASSER_OPENER.open(req, timeout=TIMEOUT) as res:
            return json.load(res)
    except urllib.error.HTTPError as exc:
        if exc.code in GLASSER_RETRY and tries > 1:
            time.sleep(5)
            return _glasser_request(url, body, idem, tries - 1)
        raise AisaError(f"Glasser {http_error(exc)}") from exc
    except (OSError, ValueError) as exc:
        raise AisaError(f"Glasser {type(exc).__name__}: {exc}") from exc


def _charge_micros(val) -> int:
    if val is None or val == "":
        return 0
    try:
        return int((Decimal(str(val)) * Decimal(1_000_000)).to_integral_value())
    except (InvalidOperation, ValueError):
        return 0


def _norm_tweet(t: dict, default_handle: str = "") -> dict:
    created = t.get("createdAt") or ""
    if not created and t.get("createdUtc") is not None:
        try:
            ts = float(t["createdUtc"])
            created = datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%a %b %d %H:%M:%S +0000 %Y")
        except (TypeError, ValueError, OSError):
            created = ""
    likes = t.get("likeCount") if t.get("likeCount") is not None else t.get("likes", 0)
    views = t.get("viewCount") if t.get("viewCount") is not None else t.get("views", 0)
    handle = (
        t.get("authorUsername")
        or t.get("authorHandle")
        or (t.get("author") or {}).get("userName")
        or default_handle
    )
    url = t.get("url") or t.get("twitterUrl") or ""
    return {
        "id": str(t.get("id") or ""),
        "text": t.get("text") or "",
        "likeCount": int(likes or 0),
        "viewCount": int(views or 0),
        "createdAt": created,
        "url": url,
        "twitterUrl": url,
        "lang": t.get("lang") or "",
        "author": {"userName": handle},
        "entities": t.get("entities") or {},
    }


def _glasser_input(mode: str, args: dict) -> dict:
    args = args or {}
    if mode == "dfs":
        body = args.get("body")
        if isinstance(body, list) and body:
            return dict(body[0])
        return dict(body) if isinstance(body, dict) else dict(args)
    if mode == "tw_user":
        handle = str(args.get("userName") or args.get("handle") or "").lstrip("@")
        return {"handle": handle}
    if mode == "tw_search":
        inp = {"query": args.get("query", "")}
        if args.get("queryType"):
            inp["queryType"] = args["queryType"]
        if args.get("limit"):
            inp["limit"] = args["limit"]
        return inp
    if mode == "body_dict":
        body = args.get("body")
        return dict(body) if isinstance(body, dict) else dict(args)
    if mode == "tikhub_ads":
        body = args.get("body")
        inp = dict(body) if isinstance(body, dict) else dict(args)
        if "period" in inp and "time_range" not in inp:
            inp["time_range"] = inp.pop("period")
        return inp
    return dict(args)


def _glasser_output(mode: str, raw, args: dict) -> dict:
    if not isinstance(raw, dict):
        return {}
    if mode == "tw_user":
        inner = raw.get("output") if isinstance(raw.get("output"), dict) else raw
        data = inner.get("data") if isinstance(inner.get("data"), dict) else {}
        tweets = data.get("tweets") or data.get("items") or []
        handle = str((args or {}).get("userName") or "").lstrip("@")
        return {"data": {"tweets": [_norm_tweet(t, handle) for t in tweets if isinstance(t, dict)]}}
    if mode == "tw_search":
        inner = raw.get("output") if isinstance(raw.get("output"), dict) else raw
        data = inner.get("data") if isinstance(inner.get("data"), dict) else {}
        tweets = data.get("items") or data.get("tweets") or []
        norm = [_norm_tweet(t) for t in tweets if isinstance(t, dict)]
        return {"tweets": norm, "data": {"tweets": norm}}
    return raw


def _glasser_run_one(tool: str, args: dict) -> tuple[dict | None, int]:
    spec = GLASSER_TOOLS.get(tool)
    if not spec:
        raise AisaError(f"Glasser has no mapping for tool {tool!r}")
    provider, endpoint, mode = spec
    payload = {"provider": provider, "endpoint": endpoint, "input": _glasser_input(mode, args)}
    run = _glasser_request(GLASSER_RUNS, payload, idem=str(uuid.uuid4()))
    for _ in range(GLASSER_POLL_MAX):
        if run.get("status") not in ("QUEUED", "RUNNING"):
            break
        time.sleep(GLASSER_POLL_SLEEP)
        run = _glasser_request(f"{GLASSER_RUNS}/{run['id']}", None)
    cost = _charge_micros(run.get("charge_usd"))
    if run.get("status") != "COMPLETED":
        return None, cost
    output = run.get("output")
    if output is None:
        rf = run.get("response_file") or {}
        if rf.get("state") == "available" and rf.get("download_url"):
            req = urllib.request.Request(rf["download_url"], headers={"User-Agent": "agentskillshub-radar/1.0"})
            with urllib.request.urlopen(req, timeout=60) as res:
                output = json.load(res)
    if output is None:
        return None, cost
    return _glasser_output(mode, output, args), cost


def _call_glasser(calls: list[dict]) -> tuple[dict[str, dict], int]:
    out, cost = {}, 0
    for c in calls:
        data, spent = _glasser_run_one(c["tool"], c.get("arguments") or {})
        cost += spent
        if data is not None:
            out[c["call_id"]] = data
    return out, cost


def call_all(calls: list[dict]) -> tuple[dict[str, dict], int]:
    """call() in batches of BATCH on AIsa, or directly per call on Glasser."""
    if not calls:
        return {}, 0
    if use_glasser():
        return _call_glasser(calls)
    out, cost = {}, 0
    for i in range(0, len(calls), BATCH):
        data, c = call(calls[i:i + BATCH])
        out.update(data)
        cost += c
    return out, cost


def call(calls: list[dict]) -> tuple[dict[str, dict], int]:
    """Run one batch. Returns ({call_id: data}, cost in micro-USD). Calls that failed are
    left out of the dict; the batch as a whole only raises when the request fails."""
    if not calls:
        return {}, 0
    if use_glasser():
        return _call_glasser(calls)
    if len(calls) > MAX_CALLS:
        raise AisaError(f"{len(calls)} calls in one batch, the cap is {MAX_CALLS}")
    req = urllib.request.Request(URL, data=json.dumps({"calls": calls}).encode(), method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {key()}", "x-aisa-source": "agentskillshub-radar"})
    body = send(req, TIMEOUT)
    if "error" in body:
        raise AisaError(str(body["error"].get("message") or body["error"])[:200])
    out, cost = {}, 0
    for r in body.get("results", []):
        cost += int(r.get("customer_cost_micros_usd") or 0)
        if r.get("successful"):
            out[r["call_id"]] = r.get("data") or {}
    return out, cost


CHAT = os.environ.get("AISA_API_BASE_URL", "https://api.aisa.one") + "/v1/chat/completions"
OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions"


def _openrouter_model(model: str) -> str:
    if "/" in model:
        return model
    return OPENROUTER_MODELS.get(model, f"anthropic/{model}" if model.startswith("claude-") else model)


def chat(model: str, system: str, user: str, max_tokens: int = 1500) -> str:
    """OpenAI-compatible chat endpoint. When Glasser is active (or AIsa key is absent),
    routes to OpenRouter (or FlatRouter) instead of AIsa."""
    or_key = (os.environ.get("OPENROUTER_API_KEY") or "").strip()
    fr_key = (os.environ.get("FLATROUTER_API_KEY") or "").strip()
    if use_glasser() or not (os.environ.get("AISA_API_KEY") or "").strip():
        if or_key:
            url, auth_key, req_model = OPENROUTER_CHAT, or_key, _openrouter_model(model)
        elif fr_key:
            base = (os.environ.get("FLATROUTER_BASE_URL") or "https://api.apimart.ai/v1").rstrip("/")
            url, auth_key, req_model = f"{base}/chat/completions", fr_key, model
        else:
            url, auth_key, req_model = CHAT, key(), model
    else:
        url, auth_key, req_model = CHAT, key(), model

    req = urllib.request.Request(url, data=json.dumps({"model": req_model, "temperature": 0, "max_tokens": max_tokens, "messages": [
        {"role": "system", "content": system}, {"role": "user", "content": user}]}).encode(), method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {auth_key}", "User-Agent": "agentskillshub-radar/1.0"})
    try:
        return send(req, 90)["choices"][0]["message"]["content"] or ""
    except (KeyError, IndexError, TypeError) as exc:
        raise AisaError(f"{type(exc).__name__}: {exc}") from exc

