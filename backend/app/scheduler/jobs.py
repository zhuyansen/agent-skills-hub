import asyncio
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.config import settings
from app.services.readme_coverage import readme_update
from app.services.sync_selection import (
    MAX_SEARCH_PAGES, PAGE_SIZE, is_rate_limited, keep_paging, select_readme_targets, wave_slices, with_push_filter,
)

logger = logging.getLogger(__name__)
scheduler = AsyncIOScheduler()

# ── Core queries: run EVERY sync (11 queries) ──
CORE_QUERIES = [
    "mcp-server in:name,topics",
    "claude-mcp in:name,description,topics",
    "model-context-protocol in:name,description,topics",
    "mcp in:topics language:python",
    "mcp in:topics language:typescript",
    "mcp-tool in:name,topics",
    "claude-skill in:name,description,topics",
    "claude-code in:topics",
    "agent-skill in:name,topics",
    "ai-agent-tool in:name,description,topics",
    # Vendor-neutral skill repos say "agent skills" in the description and tag
    # generic topics ("ai", "skills"), so no query above sees them. Dry run
    # 2026-09-17: of the top 300 by stars, 74 non-fork repos were missing from
    # the catalog — cloudflare/security-audit-skill (8K★), expo/skills,
    # microsoft/waza, TanStack/cli — and 215 visitors hit a 404 for
    # jtydhr88/screenwriting-skills (1.2K★). The singular form returns the same
    # set (GitHub stems it); "SKILL.md in:readme" was rejected as ~all noise.
    '"agent skills" in:description stars:>50',
    # TypeSafe released its Jev decision model on 2026-09-16; two days later
    # 726 repos named or described with "jev" existed and the catalog had 2 of
    # the 22 with 50+ stars. created:>= keeps out older namesakes (JeVois, Jevons,
    # Scala's Typesafe) and exempts these from the incremental pushed:> filter
    # (see sync_selection.with_push_filter), so the whole wave is fetched.
    "jev in:name,description,topics created:>=2026-09-15",
    "typesafe in:name,description,topics created:>=2026-09-15",
    # Code-driven video with Claude (2026-09-27, /best/claude-video-skills/): after Opus 5.5
    # shipped, repos that make music videos and motion graphics by writing code appeared
    # daily; HyperFrames and Remotion skills are the tools they are built on.
    '"opus 5.5" video in:name,description created:>=2026-09-15',
    "hyperframes in:name,description,topics",
    "remotion skill in:name,description,topics",
    "claude video skill in:name,description",
]

# ── OpenClaw / NanoClaw ecosystem queries ──
OPENCLAW_QUERIES = [
    "openclaw in:topics stars:>50",
    "openclaw-skills in:topics",
    "nanoclaw in:topics,name stars:>50",
    "clawdbot in:topics stars:>50",
    "clawhub in:topics",
    "openclaw-plugin in:topics stars:>50",
]

# ── Extended queries: run WEEKLY (Sunday) or on full sync ──
EXTENDED_QUERIES = [
    "mcp-plugin in:name,description,topics",
    "claude-code-skill in:name,description,topics",
    "anthropic in:topics language:python",
    "anthropic in:topics language:typescript",
    "agent-tools in:name,description,topics",
    "llm-tool in:name,description,topics",
    "llm-agent in:name,topics stars:>10",
    "ai-tools in:topics stars:>20",
    "codex-skills in:name,description,topics",
    "codex-cli in:name,topics",
    "codex in:topics stars:>100",
    "agent-skills in:topics stars:>50",
    "openai-agent in:name,topics",
    "openai-tool in:name,topics",
    "gemini-agent in:name,topics",
    "gemini-tool in:name,description,topics",
    "youmind in:name,description,topics",
    "youmind-plugin in:name,topics",
    "function-calling in:topics language:python stars:>50",
    "tool-use in:topics language:typescript stars:>50",
    "ai-automation in:topics stars:>20",
]

# Combined for backwards compatibility
SEARCH_QUERIES = CORE_QUERIES + OPENCLAW_QUERIES + EXTENDED_QUERIES

# Masters / influencers whose repos should always be collected
MASTERS_USERS = [
    "op7418", "zarazhangrui",
    "joeseesun",  # vista8 / 向阳乔木
    "JimLiu",  # 宝玉 (dotey account deleted/private)
    "Panniantong",
    "abczsl520",  # Node.js 架构 / 中文记忆修复 / 调试方法论
]

# Specific repos to always include (manually curated)
EXTRA_REPOS = [
    "runningZ1/union-search-skill",
    "Panniantong/Agent-Reach",
    "JimLiu/baoyu-skills",
    "joeseesun/yt-search-download",
    "joeseesun/anything-to-notebooklm",
    "joeseesun/skill-publisher",
    "joeseesun/defuddle-skill",
    "joeseesun/qiaomu-x-article-publisher",
    "joeseesun/knowledge-site-creator",
    "joeseesun/qiaomu-music-player-spotify",
    "joeseesun/qiaomu-design-advisor",
    # abczsl520 skills
    "abczsl520/nodejs-project-arch",
    "abczsl520/openclaw-memory-cn",
    "abczsl520/debug-methodology",
    "abczsl520/bug-audit-skill",
    "abczsl520/codex-review",
    "abczsl520/browser-use-skill",
    "abczsl520/game-quality-gates",
    # MediaCrawler - multi-platform social media crawler (45k+ stars)
    "NanmiCoder/MediaCrawler",
    # x-tweet-fetcher - fetch tweets without login/API keys (OpenClaw skill)
    "ythx-101/x-tweet-fetcher",
    # Cloudflare official Agent Skills (601 stars)
    "cloudflare/skills",
    # agent-fetch - full-content web fetcher for AI agents (186 stars)
    "teng-lin/agent-fetch",
    # great-product-skills - Cursor skills for full-cycle product development (81 stars)
    "sukilll/great-product-skills",
    # cc-switch-cli - Claude Code/Codex/Gemini CLI config manager (1085 stars)
    "SaladDay/cc-switch-cli",
    # openclaw-wx-echo - WeChat AI assistant, OpenClaw skill (81 stars)
    "laolin5564/openclaw-wx-echo",
    # seo-audit-skill - SEO audit agent skill with HTML reports (248 stars)
    "JeffLi1993/seo-audit-skill",
]

# ── Security scan deadline ──
# The re-grade backlog a rules change leaves (app/services/grade_refresh.py) stops this long
# after the sync started, so the weekly snapshot, the homepage caches, the sync log and the
# deploy the sync triggers still happen inside sync.yml's 180-minute job limit; the next sync
# goes on from there. From 2026-10-22 the scan never finished: that limit cut it four times, a
# statement timeout twice.
SCAN_STOP_AFTER_SECONDS = 150 * 60

# ── Rate Limit Management ──
# GitHub API: 5000 requests/hour (core), 30 requests/min (search)
# Strategy: WAIT for reset instead of failing — GitHub Actions has 6hr timeout.

_rate_limit_remaining = 5000
_rate_limit_reset_at = 0

# Maximum time to wait for a rate limit reset (seconds)
MAX_RATE_LIMIT_WAIT = 3700  # ~61 minutes — covers a full reset window


async def _check_rate_limit(client: httpx.AsyncClient) -> dict:
    """Pre-flight: query GitHub's /rate_limit endpoint to know exact budget."""
    global _rate_limit_remaining, _rate_limit_reset_at

    headers = {"Accept": "application/vnd.github.v3+json"}
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"

    try:
        resp = await client.get("https://api.github.com/rate_limit", headers=headers)
        if resp.status_code == 200:
            data = resp.json()
            core = data.get("resources", {}).get("core", {})
            search = data.get("resources", {}).get("search", {})

            _rate_limit_remaining = core.get("remaining", 5000)
            _rate_limit_reset_at = core.get("reset", 0)

            logger.info(
                "Rate limit check: core=%d/%d (reset %s), search=%d/%d",
                _rate_limit_remaining, core.get("limit", 5000),
                datetime.fromtimestamp(_rate_limit_reset_at).strftime('%H:%M:%S') if _rate_limit_reset_at else "?",
                search.get("remaining", 30), search.get("limit", 30),
            )
            return {"core_remaining": _rate_limit_remaining, "search_remaining": search.get("remaining", 30)}
    except Exception as exc:
        logger.warning("Could not check rate limit: %s", exc)

    return {"core_remaining": _rate_limit_remaining, "search_remaining": 30}


async def _wait_for_rate_limit(reset_at: int, label: str = "core") -> None:
    """Wait until the rate limit resets. GitHub resets are at most ~60 min away."""
    if not reset_at:
        logger.warning("No reset timestamp for %s, sleeping 60s as fallback", label)
        await asyncio.sleep(60)
        return

    wait_seconds = max(reset_at - time.time(), 0) + 5  # 5s buffer
    if wait_seconds <= 0:
        return

    if wait_seconds > MAX_RATE_LIMIT_WAIT:
        logger.warning(
            "Rate limit %s reset too far away (%.0fs), capping at %ds",
            label, wait_seconds, MAX_RATE_LIMIT_WAIT,
        )
        wait_seconds = MAX_RATE_LIMIT_WAIT

    reset_time_str = datetime.fromtimestamp(reset_at).strftime('%H:%M:%S')
    minutes = int(wait_seconds // 60)
    logger.info(
        "⏳ Waiting %d min %.0f sec for %s rate limit reset at %s ...",
        minutes, wait_seconds % 60, label, reset_time_str,
    )
    await asyncio.sleep(wait_seconds)
    logger.info("✅ Rate limit wait complete for %s, resuming", label)


async def _ensure_rate_limit(client: httpx.AsyncClient, min_remaining: int = 50) -> None:
    """Check current rate limit and wait for reset if too low.

    Call this BETWEEN phases to avoid starting a phase with no budget.
    """
    budget = await _check_rate_limit(client)
    if budget["core_remaining"] < min_remaining:
        logger.warning(
            "Core rate limit too low (%d < %d), waiting for reset...",
            budget["core_remaining"], min_remaining,
        )
        await _wait_for_rate_limit(_rate_limit_reset_at, "inter-phase")
        # Re-check after wait
        await _check_rate_limit(client)


async def _github_request(
    client: httpx.AsyncClient,
    url: str,
    params: Optional[dict] = None,
    max_retries: int = 3,
    _retry: int = 0,
) -> dict[str, Any]:
    """Make a GitHub API request with smart rate limit handling.

    Key behavior: when rate limited, WAIT for the actual reset time
    (up to ~60 min) instead of giving up after a fixed retry.
    This guarantees the sync eventually completes.
    """
    global _rate_limit_remaining, _rate_limit_reset_at

    headers = {"Accept": "application/vnd.github.v3+json"}
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"

    try:
        resp = await client.get(url, headers=headers, params=params)
    except (httpx.ConnectError, httpx.ReadTimeout, httpx.ConnectTimeout) as exc:
        if _retry < max_retries:
            logger.warning("Network error for %s: %s. Retry %d/%d", url[:80], exc, _retry + 1, max_retries)
            await asyncio.sleep(5 * (_retry + 1))
            return await _github_request(client, url, params, max_retries, _retry + 1)
        raise

    # Update rate limit tracking from response headers
    remaining_hdr = resp.headers.get("X-RateLimit-Remaining")
    reset_hdr = resp.headers.get("X-RateLimit-Reset")
    if remaining_hdr is not None:
        _rate_limit_remaining = int(remaining_hdr)
    if reset_hdr:
        _rate_limit_reset_at = int(reset_hdr)

    # Log when rate limit is getting low
    if _rate_limit_remaining <= 100 and _rate_limit_remaining >= 0:
        logger.info(
            "Rate limit: %d remaining (reset %s)",
            _rate_limit_remaining,
            datetime.fromtimestamp(_rate_limit_reset_at).strftime('%H:%M:%S') if _rate_limit_reset_at else "?",
        )

    if resp.status_code in (403, 429):
        if _retry >= max_retries:
            logger.error("Max retries (%d) reached for %s, returning empty", max_retries, url[:80])
            return {"items": [], "total_count": 0}

        # Determine if this is a rate limit or a permission error
        is_rate_limit = (
            _rate_limit_remaining == 0
            or "rate limit" in resp.text.lower()
            or resp.status_code == 429
        )

        if is_rate_limit:
            # ── RATE LIMITED: WAIT for the actual reset time ──
            logger.warning(
                "Rate limited (HTTP %d, %d remaining). Waiting for reset at %s (attempt %d/%d)",
                resp.status_code, _rate_limit_remaining,
                datetime.fromtimestamp(_rate_limit_reset_at).strftime('%H:%M:%S') if _rate_limit_reset_at else "?",
                _retry + 1, max_retries,
            )
            await _wait_for_rate_limit(_rate_limit_reset_at, "request")
            return await _github_request(client, url, params, max_retries, _retry + 1)
        else:
            # Permission/abuse error — short wait then retry
            logger.warning("HTTP %d (not rate limit) for %s: %s", resp.status_code, url[:80], resp.text[:200])
            await asyncio.sleep(30)
            return await _github_request(client, url, params, max_retries, _retry + 1)

    if resp.status_code == 422:
        return {"items": [], "total_count": 0}

    resp.raise_for_status()
    return resp.json()


def _repo_names_settled(db: "Session", names: list[str], chunk: int = 1000) -> set[str]:
    """Which of these repos need no README fetch: they have one, or GitHub
    recently confirmed they don't (app/services/readme_coverage.py). Exact
    match on the unique index, in chunks."""
    from app.models.skill import Skill  # inline like the rest of this module, avoids a circular import
    from app.services.readme_coverage import HAS_README_SQL

    found: set[str] = set()
    for i in range(0, len(names), chunk):
        rows = _settled_query(db, names[i:i + chunk], HAS_README_SQL).all()
        found.update(r.repo_full_name for r in rows)
    return found


def _settled_query(db: "Session", names: list[str], has_readme_sql: str):
    from app.models.skill import Skill
    return (
        db.query(Skill.repo_full_name)
        .filter(Skill.repo_full_name.in_(names))
        .filter(text(has_readme_sql))
    )


def _get_last_successful_sync(db: "Session") -> Optional[datetime]:
    """Get the timestamp of the last successful sync for incremental mode."""
    from app.models.skill import SyncLog
    last = (
        db.query(SyncLog)
        .filter(SyncLog.status == "completed")
        .order_by(SyncLog.finished_at.desc())
        .first()
    )
    return last.finished_at if last else None


def _write_scan_alert(text: str) -> None:
    """Leave a note for sync.yml, which mails it. The sync itself goes on and still succeeds.

    A failed scan used to be only a WARNING in the log: from 2026-11-19 every scan died on one
    README and nobody knew until the daily report found no graded repos two days later.
    """
    path = os.environ.get("SCAN_ALERT_FILE")
    if not path:
        return
    try:
        with open(path, "a", encoding="utf-8") as f:
            f.write(text.rstrip() + "\n")
    except OSError as e:  # the alert is extra; it must not cost the sync
        logger.warning("Could not write the scan alert to %s: %s", path, e)


def _grade_security(db: "Session", deadline: float) -> None:
    """Security grades (non-fatal). A failure is rolled back so the steps after it start clean."""
    try:
        from app.services.grade_refresh import refresh_grades
        sec_stats = refresh_grades(db, deadline=deadline)
        logger.info("Security scan: %s", sec_stats)
    except Exception as e:
        logger.warning("Security scan failed (non-fatal): %s", e)
        # The failed statement aborts the transaction. Without this the weekly snapshot after
        # it failed with InFailedSqlTransaction (2026-10-22 23:03, 10-24 07:04).
        db.rollback()
        _write_scan_alert(f"The security scan stopped with an error, so the rows after it stay ungraded:\n{e!r}")
        return
    if sec_stats.get("failed"):
        _write_scan_alert(f"The scanner raised on {sec_stats['failed']} README(s); they were skipped and stay "
                          "ungraded until a sync grades them:\n" + "\n".join(sec_stats["failed_rows"]))


async def sync_all_skills(sync_log_id: Optional[int] = None, incremental: bool = True) -> None:
    """Main scheduled sync: fetch GitHub data, clean, upsert, and re-score.

    Rate limit strategy:
      - Pre-flight check: verify we have enough API budget before starting
      - Wait on limit: if rate limited, sleep until reset (~max 60 min)
      - Inter-phase check: verify budget between phases, wait if needed
      - Budget cap: enrichment limited to 500 API calls max
      - GitHub Actions timeout is 6 hours; rate limit resets in ≤1 hour.
    """
    from app.database import SessionLocal
    from app.models.skill import Skill, SyncLog
    from app.services.data_cleaner import DataCleaner
    from app.services.scorer import ScoringEngine, with_catch_up

    sync_started = time.monotonic()  # the security scan's deadline counts from here
    db = SessionLocal()
    sync_log_id_ref = sync_log_id

    if sync_log_id:
        sync_log = db.query(SyncLog).filter(SyncLog.id == sync_log_id).first()
        if not sync_log:
            sync_log = SyncLog(status="running")
            db.add(sync_log)
            db.commit()
            db.refresh(sync_log)
    else:
        sync_log = SyncLog(status="running")
        db.add(sync_log)
        db.commit()
        db.refresh(sync_log)

    sync_log_id_ref = sync_log.id

    # Clean up stuck "running" sync logs from previous failed runs
    stuck_logs = (
        db.query(SyncLog)
        .filter(SyncLog.status == "running", SyncLog.id != sync_log_id_ref)
        .all()
    )
    if stuck_logs:
        for sl in stuck_logs:
            sl.status = "failed"
            sl.error_message = "Marked as failed: stuck in running state"
            sl.finished_at = datetime.now(timezone.utc)
        db.commit()
        logger.info("Cleaned up %d stuck sync logs", len(stuck_logs))

    try:
        all_repos: dict[str, dict] = {}
        owner_cache: dict[str, int] = {}

        # ── Incremental sync: determine pushed:> filter ──
        pushed_filter = ""
        if incremental:
            last_sync_at = _get_last_successful_sync(db)
            if last_sync_at:
                since = last_sync_at - timedelta(hours=1)
                pushed_filter = f" pushed:>{since.strftime('%Y-%m-%dT%H:%M:%SZ')}"
                logger.info("Incremental sync: fetching repos pushed after %s", since.isoformat())
            else:
                logger.info("No previous sync found, performing full sync")

        # ── Load search queries with priority tiers ──
        is_full_sync = not pushed_filter
        is_weekly = datetime.now(timezone.utc).weekday() == 6  # Sunday
        if is_full_sync or is_weekly:
            all_queries = list(SEARCH_QUERIES)
            logger.info("Running FULL query set (%d queries): %s",
                        len(all_queries), "full sync" if is_full_sync else "weekly")
        else:
            all_queries = list(CORE_QUERIES) + list(OPENCLAW_QUERIES)
            logger.info("Running CORE + OPENCLAW query set (%d queries, incremental)", len(all_queries))

        try:
            from app.models.admin import SearchQuery as SQModel
            db_queries = db.query(SQModel).filter(SQModel.is_active == True).all()  # noqa: E712
            for sq in db_queries:
                if sq.query not in all_queries:
                    all_queries.append(sq.query)
            if db_queries:
                logger.info("Loaded %d additional search queries from DB", len(db_queries))
        except Exception as exc:
            logger.warning("Could not load DB search queries: %s", exc)

        # ── Load DB-managed extra repos ──
        extra_repos_list = list(EXTRA_REPOS)
        backfill_names: set[str] = set()
        try:
            from app.models.admin import ExtraRepo as ERModel
            from app.services.extra_repo_backfill import BACKFILL_TAG
            db_extras = db.query(ERModel).filter(ERModel.is_active == True).all()  # noqa: E712
            for er in db_extras:
                if er.full_name not in extra_repos_list:
                    extra_repos_list.append(er.full_name)
                if er.submitted_by == BACKFILL_TAG:
                    backfill_names.add(er.full_name.lower())
            if db_extras:
                logger.info("Loaded %d additional extra repos from DB", len(db_extras))
        except Exception as exc:
            logger.warning("Could not load DB extra repos: %s", exc)

        # ── Load DB-managed masters ──
        masters_list = list(MASTERS_USERS)
        try:
            from app.models.admin import SkillMaster as SMModel
            db_masters = db.query(SMModel).filter(SMModel.is_active == True).all()  # noqa: E712
            for m in db_masters:
                if m.github not in masters_list:
                    masters_list.append(m.github)
        except Exception:
            pass

        async with httpx.AsyncClient(timeout=30.0) as client:
            # ═══════════════════════════════════════════════════════
            # PRE-FLIGHT: Check rate limit before starting
            # ═══════════════════════════════════════════════════════
            budget = await _check_rate_limit(client)
            if budget["core_remaining"] < 100:
                logger.warning("Low rate limit at start (%d). Waiting for reset...", budget["core_remaining"])
                await _wait_for_rate_limit(_rate_limit_reset_at, "pre-flight")
                await _check_rate_limit(client)

            # ═══════════════════════════════════════════════════════
            # Phase 1: Search GitHub for repos
            # ═══════════════════════════════════════════════════════
            search_start = time.time()
            pages_read = 0
            for i, query in enumerate(all_queries):
                effective_query = with_push_filter(query, pushed_filter)
                for variant in [effective_query, *wave_slices(effective_query)]:
                    try:
                        for page in range(1, MAX_SEARCH_PAGES + 1):
                            data = await _github_request(
                                client,
                                "https://api.github.com/search/repositories",
                                params={"q": variant, "per_page": PAGE_SIZE, "page": page, "sort": "stars"},
                            )
                            items = data.get("items", [])
                            pages_read += 1
                            for repo in items:
                                fn = repo.get("full_name", "")
                                if fn and fn not in all_repos:
                                    all_repos[fn] = repo
                            if not keep_paging(page, items):
                                if page == MAX_SEARCH_PAGES and len(items) == PAGE_SIZE and items[-1].get("stargazers_count"):
                                    # GitHub's 1,000-result ceiling with starred repos still beyond it.
                                    logger.warning("Search truncated at %d for [%s]: total_count=%s",
                                                   MAX_SEARCH_PAGES * PAGE_SIZE, variant, data.get("total_count"))
                                break
                            # Respect search rate limit: 30 req/min → ~2s per request
                            await asyncio.sleep(2.5)
                    except Exception as exc:
                        logger.error("Search failed [%s]: %s", variant, exc)
                    await asyncio.sleep(2)

            logger.info("Phase 1 complete: %d unique repos from search, %d pages (%.0fs)",
                        len(all_repos), pages_read, time.time() - search_start)

            # ── Inter-phase rate check ──
            await _ensure_rate_limit(client, min_remaining=50)

            # ═══════════════════════════════════════════════════════
            # Phase 2: Fetch repos for masters (by username)
            # ═══════════════════════════════════════════════════════
            for username in masters_list:
                try:
                    for page in range(1, 4):
                        data = await _github_request(
                            client,
                            f"https://api.github.com/users/{username}/repos",
                            params={"per_page": 100, "page": page, "sort": "stars"},
                        )
                        items = data if isinstance(data, list) else data.get("items", [])
                        for repo in items:
                            fn = repo.get("full_name", "")
                            if fn and fn not in all_repos:
                                all_repos[fn] = repo
                        if len(items) < 100:
                            break
                        await asyncio.sleep(1)
                except Exception as exc:
                    logger.error("Masters fetch failed [%s]: %s", username, exc)
                await asyncio.sleep(1)

            logger.info("Phase 2 complete: %d unique repos after masters", len(all_repos))

            # ── Inter-phase rate check ──
            await _ensure_rate_limit(client, min_remaining=30)

            # ═══════════════════════════════════════════════════════
            # Phase 3: Fetch curated extra repos
            # ═══════════════════════════════════════════════════════
            for full_name in extra_repos_list:
                if full_name in all_repos:
                    continue
                try:
                    repo_data = await _github_request(
                        client, f"https://api.github.com/repos/{full_name}"
                    )
                    if repo_data.get("full_name"):
                        all_repos[full_name] = repo_data
                    await asyncio.sleep(0.5)
                except Exception as exc:
                    logger.error("Extra repo fetch failed [%s]: %s", full_name, exc)

            logger.info("Phase 3 complete: %d unique repos total", len(all_repos))

            # ═══════════════════════════════════════════════════════
            # Phase 4: Enrich with owner followers
            # ═══════════════════════════════════════════════════════
            try:
                existing_skills = db.query(Skill.author_name, Skill.author_followers).all()
                for name, followers in existing_skills:
                    if name and name not in owner_cache:
                        owner_cache[name] = followers or 0
                if owner_cache:
                    logger.info("Pre-loaded %d owner followers from DB cache", len(owner_cache))
            except Exception:
                pass

            # Check budget before enrichment
            await _ensure_rate_limit(client, min_remaining=100)

            enriched_count = 0
            skipped_enrichment = 0
            ENRICHMENT_BUDGET = 500  # Max API calls for enrichment per sync
            for fn, repo in all_repos.items():
                owner_login = repo.get("owner", {}).get("login", "")
                if owner_login and owner_login not in owner_cache:
                    if enriched_count >= ENRICHMENT_BUDGET:
                        owner_cache[owner_login] = 0
                        skipped_enrichment += 1
                    else:
                        try:
                            user_data = await _github_request(
                                client, f"https://api.github.com/users/{owner_login}"
                            )
                            owner_cache[owner_login] = user_data.get("followers", 0)
                            enriched_count += 1
                            await asyncio.sleep(0.3)
                        except Exception:
                            owner_cache[owner_login] = 0
                            skipped_enrichment += 1
                repo["_owner_followers"] = owner_cache.get(owner_login, 0)
                repo["_total_issues"] = repo.get("open_issues_count", 0) + repo.get("_closed_issues", 0)
                repo["_total_commits"] = repo.get("_total_commits", 0)

            logger.info("Phase 4 complete: enriched %d owners, skipped %d (budget %d)", enriched_count, skipped_enrichment, ENRICHMENT_BUDGET)

        # ═══════════════════════════════════════════════════════
        # Phase 5: Fetch README content
        # ═══════════════════════════════════════════════════════
        readme_cache: dict[str, str] = {}
        readme_absent: set[str] = set()  # GitHub answered: no README (404 or empty)
        try:
            # Clear any invalid transaction state from previous phases
            # (PgBouncer may have killed the connection during long API fetches)
            try:
                db.rollback()
            except Exception:
                pass
            # "Still needs a README" is one shared rule (readme_coverage.py): NULL,
            # or '' without a marker, or '' whose no-README verdict has expired.
            from app.services.readme_coverage import MISSING_README_SQL
            null_readme_skills = (
                db.query(Skill.repo_full_name)
                .filter(text(MISSING_README_SQL))
                .order_by(Skill.score.desc().nullslast())
                .limit(1000)
                .all()
            )
            readme_targets = {r.repo_full_name for r in null_readme_skills} & set(all_repos.keys())
            # Backfilled repos are fetched by name for a sync or two and then
            # retired. A new row is never in null_readme_skills, so without this
            # they would never get a README and the scanner could never grade
            # them. Fetch theirs in the same sync that inserts them.
            backfill_pending = [fn for fn in all_repos if fn.lower() in backfill_names]
            if backfill_pending:
                readme_targets |= set(backfill_pending) - _repo_names_settled(db, backfill_pending)
            # Everything this sync saw that still needs a README, new or not.
            readme_targets |= select_readme_targets(all_repos, _repo_names_settled(db, list(all_repos)))
            if readme_targets:
                logger.info("Fetching README for %d skills", len(readme_targets))
                # A renamed repo answers 301; without following it the fetch read as "no README".
                async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as readme_client:
                    await _ensure_rate_limit(readme_client, min_remaining=50)

                    readme_headers = {"Accept": "application/vnd.github.raw"}
                    if settings.github_token:
                        readme_headers["Authorization"] = f"Bearer {settings.github_token}"

                    fetched = 0
                    for full_name in readme_targets:
                        try:
                            resp = await readme_client.get(
                                f"https://api.github.com/repos/{full_name}/readme",
                                headers=readme_headers,
                            )
                            if resp.status_code == 200:
                                body = resp.text[:50000]
                                if body.strip():
                                    readme_cache[full_name] = body
                                else:
                                    readme_absent.add(full_name)
                            elif resp.status_code == 404:
                                readme_absent.add(full_name)
                            elif is_rate_limited(resp.status_code, resp.headers):
                                reset_ts = int(resp.headers.get("X-RateLimit-Reset", "0"))
                                if reset_ts:
                                    await _wait_for_rate_limit(reset_ts, "readme")
                                else:
                                    await asyncio.sleep(60)
                                continue
                            elif resp.status_code == 403:
                                # Blocked by GitHub (DMCA, trademark): there is no README to wait for.
                                logger.warning("README not available, repository blocked by GitHub: %s", full_name)
                                readme_absent.add(full_name)
                            fetched += 1
                            if fetched % 50 == 0:
                                logger.info("README fetch: %d/%d", fetched, len(readme_targets))
                            await asyncio.sleep(0.5)
                        except Exception:
                            pass
                logger.info("README fetch complete: %d/%d successful", len(readme_cache), len(readme_targets))
        except Exception as exc:
            # The type and the traceback: two bugs hid here for five days behind a
            # message that was one line, and once an empty one (AssertionError).
            logger.error("README fetch phase failed: %s: %s", type(exc).__name__, exc, exc_info=True)

        # ═══════════════════════════════════════════════════════
        # Phase 6: Clean, upsert, and score
        # ═══════════════════════════════════════════════════════
        if not all_repos:
            raise Exception("No repos found — sync produced empty result")

        logger.info("Processing %d repos for database upsert...", len(all_repos))

        cleaner = DataCleaner()
        cleaned = cleaner.process(list(all_repos.values()))

        # Refresh DB session — old connection may have been killed by
        # PgBouncer during the long API-fetch phase (could be 30-90 min).
        # NOTE: sync_log_id_ref was already saved at the start of the function
        # (line ~307). Do NOT access sync_log.id here — the connection may be
        # dead and SQLAlchemy's lazy-load will fail.
        db.close()
        db = SessionLocal()
        sync_log = db.query(SyncLog).filter(SyncLog.id == sync_log_id_ref).first()

        # ── Content-policy filter (2026-07-19) ──
        # blocked_repos = manually removed rows that must never re-ingest.
        # The description pattern catches clone-spam of the same propaganda
        # repos (they respawn under new names with identical descriptions);
        # the name pattern blocks new political-topic repos per site policy.
        import re as _re  # noqa: WPS433
        from sqlalchemy import text as _sql_text  # noqa: WPS433
        try:
            _blocked = {r[0] for r in db.execute(_sql_text("SELECT full_name FROM blocked_repos")).fetchall()}
        except Exception:
            _blocked = set()
        _prop_re = _re.compile(r"(反中共政治宣传|Anti Chinese government propaganda|大陆修宪香港恶法|六四|法轮|天安门)", _re.I)
        _pol_name_re = _re.compile(r"\b(election|politics|political|propaganda)\b", _re.I)
        _pre_filter = len(cleaned)
        cleaned = [
            r for r in cleaned
            if r.get("repo_full_name") not in _blocked
            and not _prop_re.search(r.get("description") or "")
            and not _pol_name_re.search(r.get("repo_full_name") or "")
        ]
        if len(cleaned) != _pre_filter:
            logger.info("Content-policy filter dropped %d repos", _pre_filter - len(cleaned))

        # Inline import to avoid circular at module load
        from app.services.tag_extractor import extract_tags  # noqa: WPS433

        BATCH_SIZE = 200
        new_count, updated_count = 0, 0
        new_repo_names = []  # Track truly new skill repo names for composability
        for i, repo_data in enumerate(cleaned):
            try:
                # Compute normalized tags once per row (used for scenario matching)
                repo_data["tags"] = extract_tags(
                    topics=repo_data.get("topics"),
                    description=repo_data.get("description"),
                    repo_name=repo_data.get("repo_name"),
                    language=repo_data.get("language"),
                    category=repo_data.get("category"),
                )

                existing = (
                    db.query(Skill)
                    .filter(Skill.repo_full_name == repo_data["repo_full_name"])
                    .first()
                )
                if existing:
                    existing.prev_stars = existing.stars
                    for key, val in repo_data.items():
                        setattr(existing, key, val)
                    name = existing.repo_full_name
                    for col, val in readme_update(existing.readme_content, readme_cache.get(name),
                                                  name in readme_absent, func.now()).items():
                        setattr(existing, col, val)
                    updated_count += 1
                else:
                    new_skill = Skill(**repo_data)
                    # A backfilled repo arrives with years of stars at once. With
                    # prev_stars left at 0, scoring and the daily report would
                    # count all of them as one day's gain.
                    if repo_data.get("repo_full_name", "").lower() in backfill_names:
                        new_skill.prev_stars = new_skill.stars
                    name = repo_data.get("repo_full_name", "")
                    for col, val in readme_update(None, readme_cache.get(name),
                                                  name in readme_absent, func.now()).items():
                        setattr(new_skill, col, val)
                    db.add(new_skill)
                    new_repo_names.append(repo_data.get("repo_full_name", ""))
                    new_count += 1
            except Exception as row_exc:
                logger.warning("Upsert failed for %s: %s", repo_data.get("repo_full_name", "?"), row_exc)
                db.rollback()

            if (i + 1) % BATCH_SIZE == 0:
                try:
                    db.commit()
                    logger.info("Batch commit: %d/%d (%d new, %d updated)", i + 1, len(cleaned), new_count, updated_count)
                except Exception as batch_exc:
                    logger.error("Batch commit failed at %d: %s", i + 1, batch_exc)
                    db.rollback()

        try:
            db.commit()
        except Exception as final_exc:
            logger.error("Final commit failed: %s", final_exc)
            db.rollback()

        logger.info("Database upsert complete: %d new, %d updated", new_count, updated_count)

        # Case-dedup backstop: GitHub repo names are case-insensitive, so a
        # casing rename between syncs leaves the old row behind as a duplicate.
        # Keep the most recently synced row per lower(repo_full_name).
        try:
            from sqlalchemy import text as _text
            dedup_result = db.execute(_text("""
                DELETE FROM skills s USING (
                    SELECT id, row_number() OVER (
                        PARTITION BY lower(repo_full_name)
                        ORDER BY last_synced DESC NULLS LAST,
                                 stars DESC NULLS LAST, id DESC
                    ) AS rn
                    FROM skills
                    WHERE lower(repo_full_name) IN (
                        SELECT lower(repo_full_name) FROM skills
                        GROUP BY 1 HAVING count(*) > 1
                    )
                ) d
                WHERE s.id = d.id AND d.rn > 1
            """))
            db.commit()
            if dedup_result.rowcount:
                logger.info("Case-dedup removed %d stale duplicate rows", dedup_result.rowcount)
        except Exception as dedup_exc:
            logger.warning("Case-dedup skipped: %s", dedup_exc)
            db.rollback()

        # Clone-campaign backstop: the search queries re-find the copies on every
        # sync, so they are removed after every upsert (rule in clone_campaigns.py).
        try:
            from app.services import clone_campaigns
            raw = db.connection().connection.cursor()
            removed = clone_campaigns.delete(raw)
            db.commit()
            if removed:
                logger.info("Clone-campaign cleanup removed %d rows", removed)
        except Exception as clone_exc:
            logger.warning("Clone-campaign cleanup skipped: %s", clone_exc)
            db.rollback()

        # Refresh DB connection before scoring — the upsert phase may have
        # taken minutes and PgBouncer could have closed the connection.
        try:
            db.rollback()
        except Exception:
            pass
        db.close()
        db = SessionLocal()

        # Incremental scoring: only analyze quality/platform/tokens for
        # skills touched in this sync (new + updated), not all 54K+.
        # This reduces scoring time from ~90 min to ~10 min.
        changed_names = [r["repo_full_name"] for r in cleaned]
        logger.info("Scoring %d changed skills (incremental mode)", len(changed_names))
        # Plus the rows an earlier sync failed to score: they sit at the default 0 and no later
        # sync would touch them until their Repo changed again (scorer.with_catch_up).
        to_score = with_catch_up(db, changed_names)
        if len(to_score) > len(changed_names):
            logger.info("Scoring %d more that earlier syncs left at score 0", len(to_score) - len(changed_names))
        scoring_engine = ScoringEngine()
        scoring_engine.score_all(db, changed_repo_names=to_score)

        # Refresh DB connection before composability
        try:
            db.rollback()
        except Exception:
            pass
        db.close()
        db = SessionLocal()

        from app.services.composability import ComposabilityEngine
        if new_count > 0 and new_repo_names:
            # Only recompute composability for truly NEW skills, not all updated ones.
            # Using last_synced >= started_at would include all updated skills (thousands),
            # making composability take hours. Instead, only pass new skill IDs.
            new_skill_ids = {
                s.id for s in db.query(Skill.id)
                .filter(Skill.repo_full_name.in_(new_repo_names))
                .all()
            }
            logger.info("Composability: %d truly new skills (not %d updated)", len(new_skill_ids), updated_count)
            ComposabilityEngine().compute_all(db, changed_ids=new_skill_ids)
        else:
            logger.info("Composability: full recompute (no new skills or first run)")
            ComposabilityEngine().compute_all(db)

        # Security scan (non-fatal if fails)
        _grade_security(db, deadline=sync_started + SCAN_STOP_AFTER_SECONDS)

        # LLM deep analysis for caution/unsafe skills (non-fatal, requires API key)
        try:
            llm_key = settings.llm_api_key or settings.anthropic_api_key
            if llm_key:
                from app.services.llm_security_analyzer import LLMSecurityAnalyzer
                llm_stats = LLMSecurityAnalyzer(
                    api_key=llm_key,
                    model=settings.llm_model,
                    base_url=settings.llm_base_url,
                ).analyze_flagged(db)
                logger.info("LLM security analysis: %s", llm_stats)
            else:
                logger.info("LLM security analysis skipped (no LLM_API_KEY)")
        except Exception as e:
            logger.warning("LLM security analysis failed (non-fatal): %s", e)

        # Take weekly trending snapshot (non-fatal if fails)
        maybe_take_weekly_snapshot(db)

        # Refresh homepage + masters caches so they reflect this sync.
        # These RPCs pre-compute aggregates that would otherwise time out
        # (57014) when run live against the full skills table. Non-fatal:
        # a stale cache is far better than a failed sync.
        # See supabase/migrations/013 (masters) + 014 (landing data).
        # `text` is the module-level import. Importing it again here made it a
        # local of this whole function, so the README phase above, which calls
        # text(...) first, raised UnboundLocalError on every sync from
        # 2026-09-23 to 2026-09-27 and fetched no README.
        for fn in (
            "refresh_master_aggregates",
            "refresh_landing_data",
            "refresh_org_builders",
        ):
            try:
                db.execute(text(f"SELECT {fn}()"))
                db.commit()
                logger.info("Refreshed cache: %s()", fn)
            except Exception as exc:  # noqa: BLE001
                db.rollback()
                logger.warning("Cache refresh %s() failed (non-fatal): %s", fn, exc)
        _curate_landing_rails(db)

        # Re-fetch sync_log — DB session may have been refreshed during
        # scoring/composability phases, detaching the old ORM object.
        sync_log = db.query(SyncLog).filter(SyncLog.id == sync_log_id_ref).first()
        sync_log.status = "completed"
        sync_log.repos_found = len(cleaned)
        sync_log.repos_new = new_count
        sync_log.repos_updated = updated_count
        sync_log.finished_at = datetime.now(timezone.utc)
        db.commit()

        logger.info(
            "✅ Sync completed: %d found, %d new, %d updated",
            len(cleaned), new_count, updated_count,
        )

    except Exception as exc:
        logger.exception("Sync job failed")
        try:
            # Get a fresh connection — the current one may be dead
            try:
                db.rollback()
            except Exception:
                pass
            db.close()
            db = SessionLocal()
            sync_log = db.query(SyncLog).filter(SyncLog.id == sync_log_id_ref).first()
            if sync_log:
                sync_log.status = "failed"
                sync_log.error_message = str(exc)[:1000]
                sync_log.finished_at = datetime.now(timezone.utc)
                db.commit()
        except Exception as log_exc:
            logger.error("Could not update sync log after failure: %s", log_exc)
        # Re-raise so sync_runner.py exits with code 1
        raise
    finally:
        db.close()


def _curate_landing_rails(db: "Session") -> None:
    """Take game cheats, bought-looking popularity, deleted repos and batch launches off the
    homepage's Trending rails (app/services/landing_rails.py). Non-fatal, like the refresh before
    it: the homepage filters the same rows out in the browser."""
    try:
        from app.services.landing_rails import curate
        stats = curate(db)
        db.commit()
        logger.info("Landing rails curated: %s", stats)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.warning("Landing rails curation failed (non-fatal): %s", exc)


def maybe_take_weekly_snapshot(db: "Session") -> None:
    """Update the weekly trending snapshot on every sync.

    Called at the end of each sync. Captures top 20 trending skills
    (by star velocity) for the current Monday→Sunday week.
    Deletes and re-inserts the current week's data each time so the
    snapshot always reflects the latest state.
    """
    from app.models.skill import Skill, WeeklyTrendingSnapshot

    try:
        # Determine current week boundaries (Monday start)
        today = datetime.now(timezone.utc).date()
        week_start = today - timedelta(days=today.weekday())  # Monday
        week_end = week_start + timedelta(days=6)  # Sunday

        # Delete existing snapshot for the current week (will be re-created)
        deleted = (
            db.query(WeeklyTrendingSnapshot)
            .filter(WeeklyTrendingSnapshot.week_start == week_start)
            .delete()
        )
        if deleted:
            logger.info("Deleted %d existing snapshot rows for week %s", deleted, week_start)

        # Compute star velocity for ALL skills with enough stars
        # Uses stars/age formula — covers both new and established projects
        now = datetime.now(timezone.utc)
        candidates = (
            db.query(Skill)
            .filter(Skill.stars >= 20)
            .filter(Skill.created_at.isnot(None))
            .all()
        )
        # The Trending page's history: no game cheats, bought-looking popularity or deleted repos.
        from app.services.project_signals import excluded_from_rails
        candidates = [s for s in candidates if not excluded_from_rails(s)]

        def star_velocity(skill: Skill) -> float:
            created = skill.created_at
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            age_days = max((now - created).total_seconds() / 86400, 1)
            return skill.stars / age_days

        ranked = sorted(candidates, key=star_velocity, reverse=True)[:20]

        if not ranked:
            logger.info("No trending skills to snapshot for week %s", week_start)
            return

        for i, skill in enumerate(ranked):
            snapshot = WeeklyTrendingSnapshot(
                week_start=week_start,
                week_end=week_end,
                rank=i + 1,
                skill_id=skill.id,
                repo_full_name=skill.repo_full_name,
                repo_name=skill.repo_name,
                author_name=skill.author_name,
                author_avatar_url=skill.author_avatar_url or "",
                stars=skill.stars,
                star_velocity=round(star_velocity(skill), 2),
                description=skill.description or "",
                repo_url=skill.repo_url or "",
                category=skill.category or "",
                created_at_snap=skill.created_at,
                last_commit_at_snap=skill.last_commit_at,
            )
            db.add(snapshot)

        db.commit()
        logger.info("📸 Weekly trending snapshot updated for %s: %d skills", week_start, len(ranked))

    except Exception as exc:
        logger.warning("Weekly snapshot failed (non-fatal): %s", exc)
        try:
            db.rollback()
        except Exception:
            pass


def run_sync(sync_log_id: int) -> None:
    """Synchronous wrapper for background task triggered by POST /api/sync."""
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        loop.run_until_complete(sync_all_skills(sync_log_id=sync_log_id))
    finally:
        loop.close()
