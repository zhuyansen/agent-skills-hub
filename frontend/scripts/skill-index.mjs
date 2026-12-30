/**
 * B2 filters the previous sitemap candidates, not all 50★ pages. Keep the
 * directory and the frozen home lists independent of search performance.
 * Sub-skills have their own publication rule and manifest (sub-skills.mjs).
 */
import { readFileSync } from "node:fs";
import { COMPARISON_LINKS } from "../src/data/comparisonLinks.mjs";
import { isFeaturedRepo } from "./featured-repos.mjs";
import { isPinnedTopSkill } from "./pinned-top-skills.mjs";
import { MIN_STARS_FOR_PAGE, MIN_STARS_TO_INDEX } from "./shared-utils.mjs";

export const SKILL_MANIFEST = ".skill-pages.json";
const compared = new Set(COMPARISON_LINKS.flatMap(({ a, b }) => [a.toLowerCase(), b.toLowerCase()]));
const DAY = 86_400_000;

/** Whether a comparison page sets this repo against another (owner/repo, any case). */
export const isCompared = (name) => compared.has(String(name || "").toLowerCase());

/** The search snapshot (ops/gsc/skill_search.py): lowercased repos with search demand of their own. */
export function readSearchSnapshot() {
  return JSON.parse(readFileSync(new URL("./skill-search.json", import.meta.url), "utf8"));
}

// Supabase timestamps without an offset are UTC. Use the same midnight cutoff
// as the B2 inventory, even when the build host uses a different time zone.
function firstSeenMs(value) {
  if (!value) return NaN;
  return Date.parse(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(value) ? value + "Z" : value);
}

/** Classify only repositories for which this build is writing a page. */
export function skillIndexRule(day, snapshot = readSearchSnapshot()) {
  if (!Array.isArray(snapshot.repos) || !snapshot.repos.length) throw new Error("Empty skill search snapshot");
  const search = new Set(snapshot.repos);
  const midnight = Date.parse(day + "T00:00:00Z");
  return (skill) => {
    const name = skill.repo_full_name.toLowerCase();
    if (isPinnedTopSkill(name)) return "index";
    if ((skill.stars ?? 0) < MIN_STARS_FOR_PAGE) return "unlisted";
    if (isFeaturedRepo(name) || isCompared(name)) return "index";
    if (skill.stars < MIN_STARS_TO_INDEX) return "unlisted";
    const seen = firstSeenMs(skill.first_seen);
    const recent = seen > midnight - 28 * DAY && seen < midnight + DAY;
    return recent || search.has(name) ? "index" : "directory";
  };
}
