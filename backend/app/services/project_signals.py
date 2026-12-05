"""Two checks on the project itself, read from its metadata rather than its README.

The README rules in security_scanner.py read what a README asks you to do. These read what the
project says it is (repository name, description, topics) and how its popularity looks (stars,
forks, when it was created, when it was last pushed):

- GAME_CHEAT_FLAG: it presents itself as a game cheat or exploit tool, such as a Roblox
  "executor" or script hub, an aimbot, ESP or a Kahoot hack. Never graded Safe.
- POPULARITY_FLAG: MIN_STARS or more stars, no forks, and nothing pushed after its first
  QUIET_DAYS days, from an author without an audience (under ESTABLISHED_FOLLOWERS followers).
  A flag only: it does not change the grade.

Both keep a project off the homepage's Trending rails.

2026-12-05: the Trending rail ("New this week") showed rickhayashi296/codex-executor-luau (617
stars) and fuseairflow57/codex-executor (469), "Luau script hub, auto-farm configuration, ESP
visual module", graded Safe: 0 forks, one push, an MIT license, and 100+ stars put them in trust
tier 4; by the time anyone looked, GitHub had removed both. Of the 10 rail entries that day, 5
matched one of these checks. Dry run over the whole catalog that day (293,983 rows): the game check
names 56 repos (33 of them graded Safe until then) and leaves 5 security tools alone (anti-cheat
engines, FiveM audit skills, a Roblox anti-exploit guide); the popularity check names 47, nearly
all Windows-installer lures, Roblox executors and token-abuse tools under throwaway accounts.
84 repos in all; of 22 hits looked up on GitHub, 14 had already been deleted by GitHub.

frontend/src/lib/projectSignals.mjs applies the same checks in the browser (the rails, /analyzer/);
tests/test_project_signals.py checks the two agree.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone

GAME_CHEAT_FLAG = "game_cheat_tool"
GAME_CHEAT_DESC = ("Presents itself as a game cheat or exploit tool (a game script executor or "
                   "script hub, an aimbot, ESP, a mod menu); these are a common way to spread malware")
POPULARITY_FLAG = "popularity_anomaly"
POPULARITY_DESC = ("100+ stars but no forks, and nothing pushed after its first two days: "
                   "the stars may be bought")
PROJECT_FLAG_NAMES = frozenset({GAME_CHEAT_FLAG, POPULARITY_FLAG})

MIN_STARS = 100
QUIET_DAYS = 2
# An author with an audience gets stars from people who install rather than fork; in the dry run
# one hit had 50+ followers (xiaozhangup/Oh-My-McDonald, 58, a developer since 2020).
ESTABLISHED_FOLLOWERS = 50

# Text is lowercased and every run of spaces, hyphens and underscores becomes one space first,
# so "roblox-executor" (a topic) and "Roblox Executor" (a description) read the same.
# A cheat term counts next to a game title: "executor", "exploit" and "ESP" mean other things
# elsewhere (task executors, CVE exploits, the ESP32 board). "Hacking" is left out: "Hacking
# Minecraft" (synacktraa) is a tutorial for building bots.
GAME_TITLES = (
    "roblox", "rblx", "luau", "fortnite", "valorant", "cs2", "csgo", "counter strike", "apex legends",
    "pubg", "warzone", "minecraft", "mcpe", "gta", "fivem", "redm", "blox fruits", "da hood", "bedwars",
    "genshin", "blooket", "kahoot", "gimkit", "overwatch", "rainbow six", "rocket league",
    "league of legends", "dota", "call of duty",
)
CHEAT_TERMS = (
    "executor", "executors", "injector", "injectors", "exploit", "exploits", "exploiting", "exploiter",
    "hack", "hacks", "hacked", "esp", "spoofer", "spoofers", "script runner", "script runners",
    "script hub", "script hubs", "unc", "sunc", "keyless", "mod menu", "mod menus", "modmenu",
    "auto farm", "autofarm", "auto farming", "aim assist", "aimassist",
)
# Cheat terms with no other meaning: they count without a game title.
STRONG_CHEAT_TERMS = (
    "aimbot", "aimbots", "wallhack", "wallhacks", "wall hack", "wall hacks", "triggerbot", "triggerbots",
    "ragebot", "ragebots", "silent aim", "esp hack", "esp hacks", "hwid spoofer", "hwid spoofers",
    "anticheat bypass", "anti cheat bypass", "bypass anticheat", "bypass anti cheat",
)
# Tools that defend a game name the attacks they catch. Unless the text also promises to evade
# detection, a match in one of them is not a cheat.
DEFENSIVE_TERMS = (
    "anticheat", "anti cheat", "anti exploit", "antiexploit", "cheat detection", "exploit detection",
    "security audit", "security audits", "audit", "audits", "auditing", "find exploits in your",
)
EVASION_TERMS = ("bypass", "bypasses", "bypassing", "undetected", "undetectable", "anti ban", "antiban")

_SEPARATORS = re.compile(r"[\s_-]+")


def _any_of(terms: tuple[str, ...]) -> re.Pattern:
    # ASCII word boundaries, as the browser twin's: "roblox执行器" matches in both.
    return re.compile(r"\b(?:" + "|".join(re.escape(t) for t in terms) + r")\b", re.ASCII)


_GAME = _any_of(GAME_TITLES)
_CHEAT = _any_of(CHEAT_TERMS)
_STRONG = _any_of(STRONG_CHEAT_TERMS)
_DEFENSIVE = _any_of(DEFENSIVE_TERMS)
_EVASION = _any_of(EVASION_TERMS)


def _topics_text(topics) -> str:
    """Topics arrive as a JSON array string from the database, or as a list."""
    if isinstance(topics, str):
        try:
            topics = json.loads(topics)
        except ValueError:
            return topics
    return " ".join(str(t) for t in topics) if isinstance(topics, (list, tuple)) else ""


def _project_text(name, description, topics) -> str:
    raw = f"{name or ''} {description or ''} {_topics_text(topics or [])}".lower()
    return _SEPARATORS.sub(" ", raw)


def game_cheat_term(name, description, topics) -> str:
    """The cheat term that names this project a game cheat or exploit tool, or ""."""
    text = _project_text(name, description, topics)
    match = _STRONG.search(text)
    if not match and _GAME.search(text):
        match = _CHEAT.search(text)
    if not match or (_DEFENSIVE.search(text) and not _EVASION.search(text)):
        return ""
    return match.group(0)


def _naive_utc(value) -> datetime | None:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def popularity_anomaly(stars, forks, created_at, pushed_at, author_followers=None) -> bool:
    """MIN_STARS+ stars, no forks, no push after the first QUIET_DAYS days, and an author with
    fewer than ESTABLISHED_FOLLOWERS followers.

    Unknown forks or dates never count: only a reported 0 forks does."""
    created, pushed = _naive_utc(created_at), _naive_utc(pushed_at)
    if forks is None or forks != 0 or (stars or 0) < MIN_STARS or not created or not pushed:
        return False
    return pushed - created <= timedelta(days=QUIET_DAYS) and (author_followers or 0) < ESTABLISHED_FOLLOWERS


def _pushed_at(skill):
    return getattr(skill, "pushed_at", None) or getattr(skill, "last_commit_at", None)


def skill_game_cheat_term(skill) -> str:
    return game_cheat_term(getattr(skill, "repo_name", None) or (getattr(skill, "repo_full_name", "") or "")
                           .rpartition("/")[2], getattr(skill, "description", None), getattr(skill, "topics", None))


def skill_popularity_anomaly(skill) -> bool:
    return popularity_anomaly(getattr(skill, "stars", None), getattr(skill, "forks", None),
                              getattr(skill, "created_at", None), _pushed_at(skill),
                              getattr(skill, "author_followers", None))


def project_flags(skill) -> list[str]:
    """The flags these checks raise for a skill row (an ORM Skill or anything with its fields)."""
    flags = [GAME_CHEAT_FLAG] if skill_game_cheat_term(skill) else []
    return flags + ([POPULARITY_FLAG] if skill_popularity_anomaly(skill) else [])


def excluded_from_rails(skill) -> bool:
    """Kept off Trending and the other homepage rails: a game cheat, popularity that looks bought,
    or a repository GitHub no longer serves (repo_status 'gone', set by ops/probe_dead_repos.py)."""
    return getattr(skill, "repo_status", None) == "gone" or bool(project_flags(skill))
