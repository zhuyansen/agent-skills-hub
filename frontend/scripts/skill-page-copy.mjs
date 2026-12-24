/**
 * Language of a static /skill/ page, and the page's template text in English and Chinese.
 *
 * Most of our Bing impressions come from people in China searching a repository's name,
 * and Bing ranks by location and language. A repository that describes itself in Chinese
 * gets a Chinese page: html lang, headings and template text (owner's decision,
 * 2026-11-02). The URL, <title> and meta description stay as they are. Only the static
 * HTML changes: Bing stores it as served, while Google indexes the React page.
 */
import { esc, CATEGORY_LABELS, CATEGORY_LABELS_ZH } from "./shared-utils.mjs";

const HAN = /[㐀-䶿一-鿿]/g;
const KANA = /[぀-ヿ]/;
const LATIN = /[A-Za-z]/g;
/** "飞书" or "小红书" inside an English sentence is not a Chinese description. */
const MIN_HAN = 4;
/** One Han character carries about as much as three Latin letters. */
const HAN_PER_LATIN = 3;

/** "zh" when the repo's own description is mostly Chinese; kana means Japanese, so "en". */
export function skillPageLang(description) {
  const text = String(description || "");
  if (KANA.test(text)) return "en";
  const han = (text.match(HAN) || []).length;
  const latin = (text.match(LATIN) || []).length;
  return han >= MIN_HAN && han * HAN_PER_LATIN >= latin ? "zh" : "en";
}

/** Red-flag names live in src/lib/flagNames.mjs since 12-24, so the React verdict card can use them. */
export { flagName } from "../src/lib/flagNames.mjs";

/** The most flags a verdict names before it says how many more there are. */
const FLAGS_SHOWN = 4;

/** Chinese grade names, as the React page shows them (src/i18n/translations.ts). */
const GRADE_ZH = { safe: "安全", caution: "注意", unsafe: "风险", reject: "已拒绝" };

/** A space where Chinese meets a Latin word: "更多 Claude Skill", "更多教育". */
const lead = (s) => (/^[A-Za-z0-9]/.test(s) ? " " : "") + esc(s);

const EN = {
  htmlLang: "en",
  home: "Home",
  goneLabel: "Repository no longer available",
  goneHeading: " — repository deleted, archived audit",
  catLabel: (cat) => CATEGORY_LABELS[cat] || "AI Tool",
  by: (creatorHtml) => `by ${creatorHtml}`,
  lastUpdated: "Last updated: ",
  synced: "Indexed by AgentSkillsHub &middot; Auto-synced every 8h",
  featuredIn: "Featured in:",
  verdictTitle: (grade, label, q) => `Security audit verdict: ${esc(label)}${q !== null ? ` · quality ${q}/100` : ""}`,
  flagged: (names, more) => `Flagged: ${names.map(esc).join(", ")}${more ? ` and ${more} more` : ""}.`,
  // Next to each alternative: our grade and quality number, in place of its own description.
  gradeName: (grade) => ({ safe: "SAFE", caution: "CAUTION", unsafe: "UNSAFE", reject: "REJECT" })[grade] || "",
  qualityShort: (q) => `quality ${q}/100`,
  howWeGrade: "How we grade",
  whoRuns: "Who runs this",
  quickFacts: "Quick Facts",
  facts: { stars: "Stars", forks: "Forks", language: "Language", category: "Category", license: "License", quality: "Quality Score", commits: "Total Commits", issues: "Open Issues", updated: "Last Updated", created: "Created", platforms: "Platforms", tokens: "Est. Tokens" },
  about: (name) => `About ${esc(name)}`,
  altTitle: (name, n) => `${esc(name)} alternative? Top ${n} similar tools`,
  byAuthor: (author) => ` by ${esc(author)}`,
  moreCat: (cat) => `More ${esc(cat)} Tools`,
  viewAllCat: (cat) => `View all ${esc(cat)} tools →`,
  popularLang: (language) => `Popular ${esc(language)} Agent Tools`,
  recentTitle: (cat) => `Recently added ${esc(cat)} tools`,
  randomTitle: "More from the catalog",
  browseAll: "Every skill page, A–Z",
  browseAudits: "Every security audit, A–Z",
  viewGithub: "View on GitHub &rarr;",
  viewAlt: (sub) => `View alternative: ${esc(sub)} &rarr;`,
  browseCat: (cat) => `Browse ${esc(cat)} tools`,
  noscript: "Enable JavaScript for the full interactive experience, or browse the content above.",
};

const ZH = {
  htmlLang: "zh-CN",
  home: "首页",
  goneLabel: "仓库已下架",
  goneHeading: "——仓库已删除，这是存档的审计",
  catLabel: (cat) => CATEGORY_LABELS_ZH[cat] || "AI 工具",
  by: (creatorHtml) => `作者 ${creatorHtml}`,
  lastUpdated: "最后更新：",
  synced: "由 Agent Skills Hub 收录 &middot; 每 8 小时同步一次",
  featuredIn: "入选精选页：",
  verdictTitle: (grade, label, q) => `安全审计结论：${GRADE_ZH[grade] || esc(label)}${q !== null ? ` · 质量分 ${q}/100` : ""}`,
  flagged: (names, more) => `命中：${names.map(esc).join("、")}${more ? `，另有 ${more} 项` : ""}。`,
  gradeName: (grade) => GRADE_ZH[grade] || "",
  qualityShort: (q) => `质量分 ${q}/100`,
  howWeGrade: "评级方法",
  whoRuns: "谁在维护",
  quickFacts: "基本信息",
  facts: { stars: "Star 数", forks: "Fork 数", language: "语言", category: "分类", license: "许可证", quality: "质量分", commits: "提交数", issues: "未关闭的 Issue", updated: "最后更新", created: "创建时间", platforms: "支持平台", tokens: "估计 Token 数" },
  about: (name) => `关于 ${esc(name)}`,
  altTitle: (name, n) => `${esc(name)} 的替代品：最接近的 ${n} 个工具`,
  byAuthor: (author) => ` 作者 ${esc(author)}`,
  moreCat: (cat) => `更多${lead(cat)}`,
  viewAllCat: (cat) => `查看全部${lead(cat)} →`,
  popularLang: (language) => `热门 ${esc(language)} Agent 工具`,
  recentTitle: (cat) => `最近收录的${lead(cat)}`,
  randomTitle: "从目录里再看看",
  browseAll: "全部技能页（按字母）",
  browseAudits: "全部安全审计（按字母）",
  viewGithub: "在 GitHub 上查看 &rarr;",
  viewAlt: (sub) => `查看替代项目：${esc(sub)} &rarr;`,
  browseCat: (cat) => `浏览${lead(cat)}`,
  noscript: "开启 JavaScript 可以使用完整功能，也可以直接看上面的内容。",
};

/** Template text for a page in `lang` ("en" or "zh"). */
export function skillCopy(lang) {
  return lang === "zh" ? ZH : EN;
}

/** The verdict's finding: the flags it names, or "" when none matched. The glance line above it
 *  already says "SAFE on our 44-rule README scan"; the sentence that said it again read the same
 *  on every safe page (12-24). */
export function findingText(c, names) {
  if (!names.length) return "";
  const more = names.length > FLAGS_SHOWN ? names.length - FLAGS_SHOWN : 0;
  return c.flagged(names.slice(0, FLAGS_SHOWN), more);
}
