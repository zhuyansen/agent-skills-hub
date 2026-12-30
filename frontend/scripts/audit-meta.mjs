/**
 * Title and meta description of an /audit/<owner>/<repo>/ page, cut to what a results page
 * shows. Used by generate-audit-pages.mjs (the pages are static, there is no React version).
 *
 * Until 2026-11-20 every title read "Is <repo> Safe? Security Audit of <owner/repo> — Agent
 * Skills Hub": 674 of the 679 audit pages the OpenSEO audit reached were over 60 characters
 * (median 79), so the owner/repo and the site name were what a results page cut. These pages
 * are found by the repo's name ("xxxxxccc", "synthadoc", "is codexbar safe"): Search Console,
 * 08-18 to 11-18, 322 clicks on 14,438 impressions at position 6-7. The question and the name
 * stay; the site name goes (a results page shows it above the title).
 */
import { DESCRIPTION_LIMIT, TITLE_MAX_WIDTH, displayWidth, fitName } from "../src/lib/skillMeta.mjs";
import { looksStarFarmed } from "./star-farm.mjs";
import { brandedName } from "../src/lib/repoBrand.mjs";
import { hash32, seeded } from "./related-links.mjs";

/** Report names for the A–Z directory, excluding rename stubs. */
export const AUDIT_MANIFEST = ".audit-pages.json";

/*
 * Title test (2026-11, audit-title-test.json; logged in ops/geo/experiments.json before it went
 * live, stopped with B2). For historical reads only. A stable 10% of audit pages put the grade and the month of the scan in the title; the
 * rest keep the title below. Search Console clicks and CTR per group are the result
 * (ops/gsc/audit_title_test.py). Product-Led SEO (p. 192): test a template on a share of its
 * pages, decided by the page, and keep both groups alike in everything else.
 */

/** 0–99 for a page, from its lowercased owner/repo; the same in ops/gsc/audit_title_test.py. */
export function titleBucket(fullName, testId) {
  return seeded(hash32(`${testId}|${fullName.toLowerCase()}`))() % 100;
}

/** "treated", "control" or "excluded" (listed in the test file, or never scanned). */
export function titleTestGroup(skill, test) {
  const name = skill.repo_full_name.toLowerCase();
  if (test.excludedSet.has(name) || !skill.security_scanned_at) return "excluded";
  return titleBucket(name, test.id) < test.share_percent ? "treated" : "control";
}

/** The test file with its exclusion list as a Set. */
export function loadTitleTest(json) {
  return { ...json, excludedSet: new Set(json.excluded.map((n) => n.toLowerCase())) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Nov 2026" for an ISO timestamp, or null. */
export function scanMonth(iso) {
  const m = /^(\d{4})-(\d{2})/.exec(String(iso || ""));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null;
}

/**
 * A skills row with security_scanned_at moved to the grader's last look (security_checks.checked_at,
 * migration 049) when that is later. From 2026-12-08 a look that finds nothing the rules read has
 * changed is recorded there instead of rewriting the grade, so the "Audited:" date and the treated
 * title's month keep moving as they did. A row never scanned stays so: the title test excludes it.
 */
export function withAuditDate(row) {
  const { security_checks: look, ...skill } = row;
  const checkedAt = (Array.isArray(look) ? look[0] : look)?.checked_at;
  if (checkedAt && skill.security_scanned_at && Date.parse(checkedAt) > Date.parse(skill.security_scanned_at)) {
    skill.security_scanned_at = checkedAt;
  }
  return skill;
}

/** The treated title: "Is nginx-ui Safe? Graded SAFE, Scanned Nov 2026"; null without a scan date. */
export function auditTitleVariant(skill, gradeLabel, sharedNames = new Set()) {
  const month = scanMonth(skill.security_scanned_at);
  if (!month) return null;
  const { repo_name: repo, repo_full_name: full } = skill;
  const names = [brandedName(full), sharedNames.has(repo.toLowerCase()) ? null : repo, full].filter(Boolean);
  const short = `${gradeLabel}, ${month}`;
  for (const tail of [`Graded ${gradeLabel}, Scanned ${month}`, short]) {
    const fitted = names.map((name) => `Is ${name} Safe? ${tail}`).find((t) => displayWidth(t) <= TITLE_MAX_WIDTH);
    if (fitted) return fitted;
  }
  return `Is ${fitName(full, TITLE_MAX_WIDTH - displayWidth(`Is  Safe? ${short}`))} Safe? ${short}`;
}

/**
 * One page per repository since 12-23 (Jason: 「把 /audit/ 的安全报告并进 /skill/ 页」): a report
 * whose repository has a /skill/ page becomes a redirect to it, because the /skill/ page carries
 * the same verdict. The few without a /skill/ page keep their report, except a star-farmed repo
 * (star-farm.mjs): it has no /skill/ page on purpose since 2026-12-30, and without this it would
 * get its "Safe" verdict back here as a report.
 */
export function splitReports(graded, hasSkillPage) {
  const merged = [];
  const reports = [];
  for (const s of graded) {
    if (hasSkillPage(s.repo_full_name)) merged.push(s);
    else if (!looksStarFarmed(s)) reports.push(s);
  }
  return { merged, reports };
}

/** Where an old repository name's /audit/ URL points: the new name's /skill/ page when it has
 *  one, else the new name's report. One hop either way. */
export function oldNameSection(newName, hasSkillPage) {
  return hasSkillPage(newName) ? "skill" : "audit";
}

/** Lowercased repo names that more than one of these repos has ("skills", "mcp"): a title
 *  without the owner would be the same on each of their pages. */
export function sharedRepoNames(skills) {
  const counts = new Map();
  for (const s of skills) {
    const name = s.repo_name.toLowerCase();
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n > 1).map(([name]) => name));
}

/** Falls back to a separator-capped owner/repo inside the question when nothing shorter fits. */
export function auditTitle(skill, sharedNames = new Set()) {
  const { repo_name: repo, repo_full_name: full } = skill;
  const ownName = sharedNames.has(repo.toLowerCase()) ? [] : [repo];
  const question = `Is ${full} Safe?`;
  // "Is Remotion Skills Safe?": the brand is what people search for a repo named "skills".
  const branded = brandedName(full);
  const candidates = [
    ...(branded ? [`Is ${branded} Safe? Security Audit of ${full}`, `Is ${branded} Safe? Security Audit`] : []),
    `Is ${repo} Safe? Security Audit of ${full}`,
    `Is ${full} Safe? Security Audit`,
    ...ownName.map((name) => `Is ${name} Safe? Security Audit`),
    question,
    ...ownName.map((name) => `Is ${name} Safe?`),
  ];
  const fitted = candidates.find((title) => displayWidth(title) <= TITLE_MAX_WIDTH);
  return fitted ?? `Is ${fitName(full, TITLE_MAX_WIDTH - "Is  Safe?".length)} Safe?`;
}

/** A long owner/repo gives up words from the middle, never the result. */
export function auditDescription(skill, gradeLabel, flagCount) {
  const found = flagCount ? `${flagCount} flag${flagCount > 1 ? "s" : ""} found.` : "No dangerous patterns found.";
  const result = `${found} Quality score ${Math.round(skill.quality_score || 0)}/100.`;
  const subject = `${skill.repo_full_name} security audit: graded ${gradeLabel} by`;
  const suffix = `: graded ${gradeLabel} by AgentSkillsHub. ${result}`;
  const candidates = [
    `${subject} AgentSkillsHub's rule-based security scan. ${result}`,
    `${subject} AgentSkillsHub's rule-based scan. ${result}`,
    `${subject} AgentSkillsHub. ${result}`,
    `${skill.repo_full_name}${suffix}`,
  ];
  const fitted = candidates.find((text) => text.length <= DESCRIPTION_LIMIT);
  if (fitted) return fitted;
  const budget = DESCRIPTION_LIMIT - suffix.length;
  return budget >= 12 ? `${fitName(skill.repo_full_name, budget)}${suffix}` : candidates[candidates.length - 1];
}
