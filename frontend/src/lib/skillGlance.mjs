/**
 * The "At a glance" line at the top of a /skill/ page (2026-12-23, Jason: 「保留的 /skill/ 页改成以
 * 我们的数据为主」). One sentence built only from our own numbers: the scan verdict and its date,
 * the quality score and where it stands among the category's pages, the estimated context cost
 * and where that stands, and whether we tested the repository ourselves. No model writes any of
 * it, and a part with no number behind it is left out rather than filled in.
 *
 * The static generator computes the facts (it has the whole catalog for the percentiles) and
 * writes them into <meta name="ash:glance">; the React page, the one Google indexes, renders the
 * same sentence from that tag. A plain module so the Node page generators can import it too.
 */
import { RULE_COUNT } from "./howWeGradeMeta.mjs";

/** Fewer pages than this in a category and a percentage says little: leave it out. */
export const MIN_PEERS = 20;

const GRADES = {
  safe: ["SAFE", "安全"],
  caution: ["CAUTION", "注意"],
  unsafe: ["UNSAFE", "风险"],
  reject: ["REJECT", "已拒绝"],
};

/** Sorted quality scores and token estimates per category, over the skills that have a page. */
export function categoryStats(skills) {
  const stats = new Map();
  for (const s of skills) {
    if (!stats.has(s.category)) stats.set(s.category, { quality: [], tokens: [] });
    const entry = stats.get(s.category);
    if (typeof s.quality_score === "number") entry.quality.push(s.quality_score);
    if (s.estimated_tokens > 0) entry.tokens.push(s.estimated_tokens);
  }
  for (const entry of stats.values()) {
    entry.quality.sort((a, b) => a - b);
    entry.tokens.sort((a, b) => a - b);
  }
  return stats;
}

/** Whole-number share of `sorted` strictly below `x`, or null with too few values to compare. */
export function percentBelow(sorted, x) {
  if (!sorted || sorted.length < MIN_PEERS) return null;
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return Math.round((lo / sorted.length) * 100);
}

const day = (iso) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);

function flagCount(raw) {
  if (Array.isArray(raw)) return raw.length;
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

/**
 * The facts behind the sentence. `stats` is categoryStats(...).get(skill.category); `testedDate`
 * the date of the newest end-to-end test the repository was in; `cat` the category label [en, zh].
 */
export function glanceFacts(skill, stats, testedDate, cat) {
  const quality = typeof skill.quality_score === "number" ? Math.round(skill.quality_score) : null;
  const tokens = skill.estimated_tokens > 0 ? skill.estimated_tokens : null;
  return {
    grade: GRADES[skill.security_grade] ? skill.security_grade : null,
    flags: flagCount(skill.security_flags),
    scanned: day(skill.security_scanned_at),
    quality,
    qualityPct: quality === null ? null : percentBelow(stats?.quality, skill.quality_score),
    tokens,
    tokensPct: tokens === null ? null : percentBelow(stats?.tokens, tokens),
    tested: day(testedDate),
    cat,
  };
}

const thousands = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const wan = (n) => (n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, "")} 万` : String(n));

function scanPart(f) {
  if (!f.grade) return null;
  const [en, zh] = GRADES[f.grade];
  const when = f.scanned ? [` (${f.scanned})`, `（${f.scanned}）`] : ["", ""];
  if (f.grade === "safe" || f.flags === 0) {
    return [`${en} on our ${RULE_COUNT}-rule README scan${when[0]}`, `${RULE_COUNT} 条规则的 README 扫描：${zh}${when[1]}`];
  }
  const what = f.flags === 1 ? "1 pattern" : `${f.flags} patterns`;
  return [`${en}: our ${RULE_COUNT}-rule README scan flagged ${what}${when[0]}`, `${RULE_COUNT} 条规则的 README 扫描命中 ${f.flags} 项，评级${zh}${when[1]}`];
}

/** A space where Chinese meets a Latin word on either side: "的 Agent 工具", "的 Claude Skill 多". */
const lead = (s) => (/^[A-Za-z0-9]/.test(s) ? " " : "") + s;
const trail = (s) => s + (/[A-Za-z0-9]$/.test(s) ? " " : "");

// A share of 0 says nothing useful ("higher than 0%"), so it is left out like a missing one.
function qualityPart(f) {
  if (f.quality === null) return null;
  const versus = f.qualityPct
    ? [`, higher than ${f.qualityPct}% of listed ${f.cat[0]} projects`, `，高于 ${f.qualityPct}% 的${lead(f.cat[1])}`]
    : ["", ""];
  return [`quality ${f.quality}/100${versus[0]}`, `质量分 ${f.quality}/100${versus[1]}`];
}

function tokensPart(f) {
  if (f.tokens === null) return null;
  const versus = f.tokensPct
    ? [`, more than ${f.tokensPct}% of listed ${f.cat[0]} projects`, `，比 ${f.tokensPct}% 的${trail(lead(f.cat[1]))}多`]
    : ["", ""];
  return [`an estimated ${thousands(f.tokens)} tokens to load${versus[0]}`, `估计加载约 ${wan(f.tokens)} token${versus[1]}`];
}

/** The sentence's parts as [en, zh] pairs, in reading order; empty when there is nothing to say. */
export function glanceParts(f) {
  const tested = f.tested ? [`tested end to end by us (${f.tested})`, `我们实测过（${f.tested}）`] : null;
  return [scanPart(f), qualityPart(f), tokensPart(f), tested].filter(Boolean);
}

export const GLANCE_LABEL = ["At a glance:", "一眼看清："];

/** The whole sentence in one language, or "" when there is nothing to say. */
export function glanceText(f, lang = "en") {
  const i = lang === "zh" ? 1 : 0;
  const parts = glanceParts(f).map((p) => p[i]);
  if (!parts.length) return "";
  return `${parts.join(i ? "；" : " · ")}${i ? "。" : "."}`;
}
