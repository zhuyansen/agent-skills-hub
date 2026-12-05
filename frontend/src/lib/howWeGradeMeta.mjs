/**
 * Where /how-we-grade/ lives, its title and meta description, and the label of the
 * links that point at it. Shared by the static generator
 * (scripts/generate-how-we-grade-page.mjs: what non-JS crawlers and AI bots read), the
 * React page (src/pages/HowWeGradePage.tsx: what Google indexes, since it renders JS)
 * and the sitemap, so the two versions of the page can never disagree.
 *
 * Kept apart from the page text (howWeGradeContent.mjs): the footer and the security
 * badge import this file, and they ship on every page.
 */

export const HOW_WE_GRADE_PATH = "/how-we-grade/";
export const HOW_WE_GRADE_URL = `https://agentskillshub.top${HOW_WE_GRADE_PATH}`;
/** Anchor of the section that explains each grade; the badge links there. */
export const GRADES_ANCHOR = "the-grades";
/**
 * Distinct README rules the scanner applies (backend security_scanner.py: 3 reject, 22 high,
 * 19 medium). Every "N rules" on the site reads this; change it with the scanner. The two
 * project checks (project_signals.py, 2026-12-05) read metadata, not the README, and are
 * described apart on the page ("Two checks on the project itself"), not counted here.
 */
export const RULE_COUNT = 44;

/** First published. */
export const HOW_WE_GRADE_PUBLISHED = "2026-10-22";
/**
 * The day the text was last checked against the scanner and scorers. Shown on the page
 * and used as the Article dateModified, which the sitemap reads as lastmod: bump it
 * whenever the text changes, never on a rebuild.
 */
export const HOW_WE_GRADE_UPDATED = "2026-12-05";

export const HOW_WE_GRADE_META = {
  en: {
    title: "How We Grade Skills: Security Grades & Quality Scores",
    description:
      `The ${RULE_COUNT} rules behind every Agent Skills Hub security grade, what Safe, Caution, Unsafe, Reject and Unaudited mean, the five source tiers and known limits.`,
  },
  zh: {
    title: "我们怎么给 skill 评级：安全评级与质量分 | Agent Skills Hub",
    description:
      `Agent Skills Hub 每个安全评级背后的 ${RULE_COUNT} 条规则，Safe、Caution、Unsafe、Reject、Unaudited 各是什么意思，五档来源分级，以及已知局限。`,
  },
};

/** Text of the small links to the page (footer, security badge, analyzer). */
export const HOW_WE_GRADE_LINK = { en: "How we grade", zh: "评级方法" };
