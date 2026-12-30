/**
 * Which repos get a /skill/<owner>/<repo>/ page: 50 stars, or a scenario page that lists the
 * repo under that floor. generate-skill-pages.mjs writes the pages by this rule; the path of a
 * repo without a page answers 404. Author, category and home-list links ask this rule; audit,
 * daily, stats and redirect pages look for the written page. /best/ cards and the RSS feed ask
 * neither (see FROZEN_PAGE_LINKS).
 *
 * 2026-11-20: author pages (/author/, /organization/) linked every Skill they listed. Counted on
 * a full build: 308 of their 1,606 list links, on 170 of the 500 pages, led to a 404. Category
 * pages had the same fault until the OpenSEO audit of 2026-11-18 (18 of its 27 broken links).
 *
 * 2026-12-30 (Jason: 「刷星仓库不出页」): a repo that looks star-farmed (star-farm.mjs: 100 stars
 * or more and no fork) gets no page, unless someone chose it or people search for it: pinned,
 * admitted by a scenario review, tested or recommended by a live guide, in a comparison, or in
 * the search snapshot.
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { MIN_STARS_FOR_PAGE, admittedByReview } from "./shared-utils.mjs";
import { isFeaturedRepo } from "./featured-repos.mjs";
import { isPinnedTopSkill } from "./pinned-top-skills.mjs";
import { reviewedOnlyRepos } from "./scenario-kinds.mjs";
import { isCompared, readSearchSnapshot } from "./skill-index.mjs";
import { looksStarFarmed } from "./star-farm.mjs";

const SCENARIOS_PATH = join(dirname(fileURLToPath(import.meta.url)), "scenario-keywords.json");

/**
 * Star-farmed repos that pages frozen for the GIGALinks read-out link to, and that no rule above
 * keeps: read on the live site on 2026-12-30 (every /best/ page, retired ones and their lazy
 * cards included, every /daily/ page, /, /zh/ and /stats/). Without a page their /best/ cards
 * would lead to a 404 and their /daily/ links would turn into GitHub links
 * (generate-daily-pages.mjs), both before the freeze ends (ops/geo/check_frozen.py checks until
 * 2027-01-01). All 20 pages are noindex. Empty the list once the freeze is over, together with a
 * /best/ matcher that leaves star-farmed repos out; skill-page-rule.test.mjs fails after that day
 * while the list still holds names.
 */
export const FROZEN_PAGE_LINKS_UNTIL = "2027-01-01";
export const FROZEN_PAGE_LINKS = new Set([
  // /best/ cards (the page; "retired" = noindex, out of the sitemap)
  "assembly895/react-best-practices-vercel-kit", // agent-deployment, retired
  "aulite-ai/aulite", // agent-governance, retired
  "coil692/llamaindex-vitest-testing-kit", // test-generation, retired
  "covehypervisor/playwright-testing-kit", // test-generation, retired
  "crane921/skill-creator-remotion-kit", // skill-creation-tools, retired
  "el1ght/aulite", // agent-governance, retired
  "eltoneverett402/kubernetes-deployment-ci-cd-pipeline-kit", // ci-cd, retired
  "jwtbacktrack/opentelemetry-observability-kit", // monitoring, retired
  "rupert863/security-auth-kit", // authentication
  "sfedfcv/redesigned-pancake", // git-tools, retired
  "slate7814/codex-cloudflare-workers-kit", // agent-deployment, retired
  "sotamullins7189/github-turborepo-kit", // mcp-for-github
  // /daily/ picks (the day)
  "carlosz16420/hamster-archiver", // 2026-09-17
  "klarluft/pitupitu", // 2026-11-04
  "linxidnju/opentag", // 2026-07-01
  "mr-potato-123/dsh-mcp", // 2026-08-20
  "pax-beehive/dsh-hub-cli", // 2026-09-08
  "samuto69/claude-ai-desktop-app", // 2026-06-28
  "xiaozhangup/oh-my-mcdonald", // 2026-10-25
  "yapengl490-cmd/order-policy-assistant", // 2026-11-26
]);

/** The scenario definitions, where a page admits a repo under the star floor. */
export function readScenarioDefs() {
  return JSON.parse(readFileSync(SCENARIOS_PATH, "utf-8"));
}

/** Whether a star-farmed repo keeps its page anyway (lowercased owner/repo). */
function keptAnyway(snapshot) {
  const searched = new Set(snapshot.repos ?? []);
  return (key) => isFeaturedRepo(key) || isCompared(key) || searched.has(key) || FROZEN_PAGE_LINKS.has(key);
}

/**
 * Returns `hasPage(skill)`. A reviewed-only page lists every repo its review kept, under the
 * floor too, not only the ones in `admit_reviewed` (/best/seo-tools/ linked 7 of them to 404s,
 * 2026-10-17).
 */
export function skillPageRule(scenarioDefs = readScenarioDefs(), snapshot = readSearchSnapshot()) {
  const admitted = admittedByReview(scenarioDefs);
  for (const name of reviewedOnlyRepos(scenarioDefs)) admitted.add(name);
  const kept = keptAnyway(snapshot);
  return (skill) => {
    const name = skill.repo_full_name || "";
    if (name.split("/").length !== 2) return false;
    const key = name.toLowerCase();
    if (admitted.has(key) || isPinnedTopSkill(key)) return true;
    if ((skill.stars || 0) < MIN_STARS_FOR_PAGE) return false;
    return !looksStarFarmed(skill) || kept(key);
  };
}
