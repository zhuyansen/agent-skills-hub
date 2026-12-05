/**
 * The two project checks the security grade applies on top of the README rules, read from a
 * repository's metadata: what it says it is (name, description, topics) and how its popularity
 * looks (stars, forks, creation and last push). The backend twin is
 * backend/app/services/project_signals.py, which grades the catalog; tests/test_project_signals.py
 * there checks this file uses the same words and thresholds.
 *
 * - game_cheat_tool: a game cheat or exploit tool (a Roblox "executor" or script hub, an aimbot,
 *   ESP, a Kahoot hack). Never graded Safe.
 * - popularity_anomaly: MIN_STARS+ stars, no forks, nothing pushed after the first QUIET_DAYS
 *   days, from an author with fewer than ESTABLISHED_FOLLOWERS followers. A flag only.
 *
 * Either keeps a repo off the homepage rails (Trending, New this week), as does a repo GitHub no
 * longer serves (repo_status "gone"). 2026-12-05: two Roblox
 * "executor" repos with 617 and 469 stars, 0 forks and one push were graded Safe and sat at #2
 * and #3 of the Trending rail.
 */

export const GAME_CHEAT_FLAG = "game_cheat_tool";
export const POPULARITY_FLAG = "popularity_anomaly";
export const MIN_STARS = 100;
export const QUIET_DAYS = 2;
/** An author with an audience gets stars from people who install rather than fork. */
export const ESTABLISHED_FOLLOWERS = 50;

// Lowercased, with every run of spaces, hyphens and underscores read as one space, so a topic
// ("roblox-executor") and a description ("Roblox Executor") match the same words. A cheat term
// counts next to a game title: "executor", "exploit" and "ESP" mean other things elsewhere.
export const GAME_TITLES = [
  "roblox", "rblx", "luau", "fortnite", "valorant", "cs2", "csgo", "counter strike", "apex legends",
  "pubg", "warzone", "minecraft", "mcpe", "gta", "fivem", "redm", "blox fruits", "da hood", "bedwars",
  "genshin", "blooket", "kahoot", "gimkit", "overwatch", "rainbow six", "rocket league",
  "league of legends", "dota", "call of duty",
];
export const CHEAT_TERMS = [
  "executor", "executors", "injector", "injectors", "exploit", "exploits", "exploiting", "exploiter",
  "hack", "hacks", "hacked", "esp", "spoofer", "spoofers", "script runner", "script runners",
  "script hub", "script hubs", "unc", "sunc", "keyless", "mod menu", "mod menus", "modmenu",
  "auto farm", "autofarm", "auto farming", "aim assist", "aimassist",
];
/** Cheat terms with no other meaning: they count without a game title. */
export const STRONG_CHEAT_TERMS = [
  "aimbot", "aimbots", "wallhack", "wallhacks", "wall hack", "wall hacks", "triggerbot", "triggerbots",
  "ragebot", "ragebots", "silent aim", "esp hack", "esp hacks", "hwid spoofer", "hwid spoofers",
  "anticheat bypass", "anti cheat bypass", "bypass anticheat", "bypass anti cheat",
];
/** Defensive tools name the attacks they catch; unless the text promises to evade detection, not a cheat. */
export const DEFENSIVE_TERMS = [
  "anticheat", "anti cheat", "anti exploit", "antiexploit", "cheat detection", "exploit detection",
  "security audit", "security audits", "audit", "audits", "auditing", "find exploits in your",
];
export const EVASION_TERMS = ["bypass", "bypasses", "bypassing", "undetected", "undetectable", "anti ban", "antiban"];

const SEPARATORS = /[\s_-]+/g;
const DAY_MS = 24 * 60 * 60 * 1000;

const anyOf = (terms) => new RegExp(`\\b(?:${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`);
const GAME = anyOf(GAME_TITLES);
const CHEAT = anyOf(CHEAT_TERMS);
const STRONG = anyOf(STRONG_CHEAT_TERMS);
const DEFENSIVE = anyOf(DEFENSIVE_TERMS);
const EVASION = anyOf(EVASION_TERMS);

/** Topics arrive as a JSON array string from the REST API, or as an array. */
function topicsText(topics) {
  if (Array.isArray(topics)) return topics.join(" ");
  if (typeof topics !== "string") return "";
  try {
    const parsed = JSON.parse(topics);
    return Array.isArray(parsed) ? parsed.join(" ") : topics;
  } catch {
    return topics;
  }
}

/** The cheat term that names a project a game cheat or exploit tool, or "". */
export function gameCheatTerm(name, description, topics) {
  const text = `${name ?? ""} ${description ?? ""} ${topicsText(topics)}`.toLowerCase().replace(SEPARATORS, " ");
  const match = text.match(STRONG) ?? (GAME.test(text) ? text.match(CHEAT) : null);
  if (!match || (DEFENSIVE.test(text) && !EVASION.test(text))) return "";
  return match[0];
}

const timeOf = (value) => (value ? Date.parse(value) : NaN);

/** MIN_STARS+ stars, no forks, no push after the first QUIET_DAYS days, an author under
 *  ESTABLISHED_FOLLOWERS followers. Unknown forks or dates never count. */
export function popularityAnomaly(stars, forks, createdAt, pushedAt, authorFollowers) {
  const created = timeOf(createdAt);
  const pushed = timeOf(pushedAt);
  if (forks !== 0 || (stars ?? 0) < MIN_STARS || Number.isNaN(created) || Number.isNaN(pushed)) return false;
  return pushed - created <= QUIET_DAYS * DAY_MS && (authorFollowers ?? 0) < ESTABLISHED_FOLLOWERS;
}

const repoNameOf = (s) => s.repo_name || String(s.repo_full_name ?? "").split("/").pop();

/** The flags the two checks raise for a catalog row (any object with the skills table's fields). */
export function projectFlags(s) {
  const flags = gameCheatTerm(repoNameOf(s), s.description, s.topics) ? [GAME_CHEAT_FLAG] : [];
  const pushed = s.pushed_at ?? s.last_commit_at;
  const anomaly = popularityAnomaly(s.stars, s.forks, s.created_at, pushed, s.author_followers);
  return anomaly ? [...flags, POPULARITY_FLAG] : flags;
}

/** Kept off Trending and the other homepage rails. */
export function excludedFromRails(s) {
  return s.repo_status === "gone" || projectFlags(s).length > 0;
}

/** `rows` without the ones kept off the rails; anything that is not an array becomes []. */
export function railSafe(rows) {
  return Array.isArray(rows) ? rows.filter((s) => !excludedFromRails(s)) : [];
}
