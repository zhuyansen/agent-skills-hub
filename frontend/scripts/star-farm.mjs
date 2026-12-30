/**
 * Bought stars: a repo with STAR_FARM_MIN_STARS stars or more and not one fork. It is the daily
 * Top 10's rule (ops/daily_skills_report.py hard_reject, 「刷星嫌疑：N★ 却 0 个 fork」). Since
 * 2026-12-30 (Jason: 「刷星仓库不出页」) such a repo also gets no /skill/ page
 * (skill-page-rule.mjs) and no /audit/ report (audit-meta.mjs splitReports).
 *
 * That morning the catalog held 464 repos at 100+ stars with no fork, all with pages (the five
 * read were titled "<repo>: 1-Click Install, SAFE Audit, Score NN/100 & Setup"); 307 of them no
 * longer existed on GitHub. The build after the next sync counted 463. 34 were indexable
 * through the 28-day "recent" rule, and 32 of those were one campaign: accounts made days before
 * the repo, 500-700 stars, names of known projects (AutoGen, Phidata, SWE-agent), one README
 * template. The daily Top 10 had turned the same repos away on 12-18, 12-19 and 12-26.
 *
 * Fork counts come from the catalog row, so a repo forked since its last sync still counts until
 * the next one updates it.
 */

/** The daily report's threshold (`c["stars"] >= 100 and forks == 0`). */
export const STAR_FARM_MIN_STARS = 100;

/** No fork at STAR_FARM_MIN_STARS stars or more. A row without a fork count never counts. */
export function looksStarFarmed(skill) {
  return skill.forks === 0 && (skill.stars ?? 0) >= STAR_FARM_MIN_STARS;
}
