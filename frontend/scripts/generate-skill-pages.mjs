/**
 * Build-time static HTML generator for SEO — V2 (Quality-First).
 *
 * Key changes from V1:
 *   - repository search eligibility and sitemap membership from skill-index.mjs
 *   - "Same Category" links block (top 5 by stars in same category; 10 until 2026-11)
 *   - "Same Language" links block (top 3 by stars in same language; 5 until 2026-11)
 *   - "Recently added" and "More from the catalog" blocks (related-links.mjs, 2026-11): every
 *     page used to link the same few most-starred repos; these spread the links over every
 *     indexable page, and the line under the page links the A–Z directory (/browse/).
 *
 * 2026-10-18, after reading Google's own docs (checked 2026-10-17):
 *   - The page opens with what only we have, the install command we found and the
 *     scan verdict; the README excerpt is a short summary further down. Google's
 *     "main content" guidance (creating-helpful-content, 2026-10-08) calls pages
 *     built from a feed near-zero effort, and attribution does not change that.
 *   - No FAQ block and no FAQPage JSON-LD: Google stopped showing FAQ results on
 *     2026-05-07, and the questions repeated sections already on the page. The old
 *     "500-word quality gate" does not exist; Google has no preferred word count.
 *   - Title and meta description come from src/lib/skillMeta.mjs, shared with the React page.
 *
 * Run: node scripts/generate-skill-pages.mjs  (after vite build)
 */

import { installCommands, installSectionHtml } from "./skill-install.mjs";
import { skillIndexRule, SKILL_MANIFEST } from "./skill-index.mjs";
import { skillPageRule } from "./skill-page-rule.mjs";
import { testedEntries, testedHtml, testedMeta } from "./skill-tested.mjs";
import { spotlightHtml } from "./skill-spotlight.mjs";
import { guidesHtml, guidesIndex, guidesMeta } from "./skill-guides.mjs";
import { catalogCounts, homeCountTexts, stampCatalogCounts, stampHomeCounts } from "./home-counts.mjs";
import { homeListsHtml, stampHomeLists } from "./home-lists.mjs";
import { skillPageLang, skillCopy, flagName, findingText } from "./skill-page-copy.mjs";
import { SKILL_LINKS, buildDay, firstPicks, linkRing, randomPicks, recentByCategory } from "./related-links.mjs";
import { browseFooter, relatedMeta, skillLinkBlocks } from "./related-links-html.mjs";
import { categoryStats, glanceFacts } from "../src/lib/skillGlance.mjs";
import { glanceHtml, glanceMeta } from "./skill-glance-html.mjs";
import { skillPageTitle, skillPageDescription, headingClause, brandedHeading, fallbackTitle, TITLE_FALLBACK, DESCRIPTION_LIMIT } from "../src/lib/skillMeta.mjs";
import { comparisonsForRepo, comparisonsForCategory } from "../src/data/comparisonLinks.mjs";
import { HOW_WE_GRADE_PATH, RULE_COUNT } from "../src/lib/howWeGradeMeta.mjs";
import { SHELL_CLOSE, THEME_SCRIPT, shellOpen } from "../src/lib/ssrShell.mjs";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { displayName } from "../src/lib/repoBrand.mjs";
import { goneCopy, matchGoneGuide, rewriteMirrorCommand } from "../src/lib/goneRepo.mjs";
import {
  SUPABASE_URL, SUPABASE_ANON_KEY, SITE, CATEGORY_LABELS,
  esc, starsK, formatDate, stripMarkdown, truncate, parseJsonArray, biAttrs,
  extractAssetTags, fetchAllSkills, fetchReadmeMap, MIN_STARS_FOR_PAGE, MIN_CATEGORY_INDEX, gradeState,
} from "./shared-utils.mjs";

// Hand-written per-category copy (mirror of src/data/categoryCopy.ts); the
// static /category/ shell shows this title + intro so Google reads the
// purpose-built landing copy, not the generic template.
const CATEGORY_COPY = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "category-copy.json"), "utf-8"),
);

// Reverse index: repo_full_name (lowercased) → the /best/ guides that list it, so each
// skill page links UP to its guides and feeds them internal-link equity from the catalog.
// A guide's featured repos and, for a reviewed guide, its whole list (skill-guides.mjs).
const GUIDES = (() => {
  const read = (name) =>
    JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), name), "utf-8"));
  return guidesIndex(read("scenario-keywords.json"), read("scenario-kinds.json"), read("scenario-zh.json"));
})();

/**
 * Topic → the live scenario page that covers it (match.topic_matches). Topic chips used
 * to link to /?search=<topic>: every topic became a crawlable search URL, and Bing listed
 * thousands of them (2026-10-14). A chip now links to a real page when one covers the
 * topic and is plain text otherwise.
 */
const TOPIC_SCENARIO = (() => {
  const scenarios = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "scenario-keywords.json"), "utf-8"),
  );
  const map = new Map();
  for (const sc of scenarios.filter((x) => !x.retired)) {
    for (const t of sc.match?.topic_matches || []) {
      if (!map.has(t.toLowerCase())) map.set(t.toLowerCase(), { slug: sc.slug, title: sc.title });
    }
  }
  return map;
})();

const CHIP_STYLE = "display:inline-block;padding:2px 10px;border-radius:12px;background:#f0f0ff;color:#4f46e5;font-size:13px;text-decoration:none";

/** The README is background now, not the body of the page: one short paragraph. */
const README_EXCERPT_CHARS = 400;

function topicChip(topic) {
  const sc = TOPIC_SCENARIO.get(topic.toLowerCase());
  return sc
    ? `<a href="/best/${esc(sc.slug)}/" title="${esc(sc.title)}" style="${CHIP_STYLE}">${esc(topic)}</a>`
    : `<span style="${CHIP_STYLE}">${esc(topic)}</span>`;
}

async function fetchAllCompositions() {
  const comps = new Map();
  let offset = 0;
  const limit = 1000;

  while (true) {
    const url = `${SUPABASE_URL}/rest/v1/skill_compositions?select=skill_id,compatible_skill_id,compatibility_score,reason&order=skill_id.asc,compatibility_score.desc&offset=${offset}&limit=${limit}`;
    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
    });
    const data = await res.json();
    if (!Array.isArray(data) || !data.length) break;
    for (const row of data) {
      if (!comps.has(row.skill_id)) comps.set(row.skill_id, []);
      comps.get(row.skill_id).push(row);
    }
    offset += limit;
    if (data.length < limit) break;
  }
  return comps;
}

/* ── Alternatives: topic-overlap + size-similar ── */

/**
 * Find alternative skills to the current one.
 * Strategy:
 *   1) Prefer same-category skills with overlapping topics (intent match).
 *   2) Filter: different author, star range 0.2x..5x (similar scale).
 *   3) Fall back to same-category top-star if not enough topic overlap.
 * Returns up to `limit` skills.
 */

/** Internal creator-page link when the static page exists (author pages are
 *  generated first in the build chain); falls back to GitHub. Un-orphans
 *  /author/ + /organization/ pages — Ahrefs 2026-07-11 found them link-less. */
function creatorLinkHtml(author) {
  const name = esc(author);
  if (existsSync(`dist/organization/${author}/index.html`))
    return `<a href="/organization/${name}/" style="color:#4f46e5;text-decoration:none">${name}</a>`;
  if (existsSync(`dist/author/${author}/index.html`))
    return `<a href="/author/${name}/" style="color:#4f46e5;text-decoration:none">${name}</a>`;
  return `<a href="https://github.com/${name}" style="color:#4f46e5;text-decoration:none">${name}</a>`;
}

function findAlternatives(skill, categoryIndex, topicIndex, limit = 6) {
  const currentTopics = parseJsonArray(skill.topics).map((t) => t.toLowerCase());
  const minStars = Math.max(50, Math.floor(skill.stars * 0.2));
  const maxStars = Math.max(100, Math.ceil(skill.stars * 5));

  const scored = new Map(); // repo_full_name -> {skill, score}

  const consider = (candidate, baseScore) => {
    if (!candidate) return;
    if (candidate.repo_full_name === skill.repo_full_name) return;
    if (candidate.author_name && skill.author_name && candidate.author_name === skill.author_name) return;
    if (candidate.stars < minStars || candidate.stars > maxStars) return;

    // Topic overlap bonus
    const candTopics = parseJsonArray(candidate.topics).map((t) => t.toLowerCase());
    let overlap = 0;
    for (const t of currentTopics) {
      if (candTopics.includes(t)) overlap++;
    }

    const starsBoost = Math.log10(Math.max(candidate.stars, 1));
    const total = baseScore + overlap * 4 + starsBoost;
    const existing = scored.get(candidate.repo_full_name);
    if (!existing || existing.score < total) {
      scored.set(candidate.repo_full_name, { skill: candidate, score: total });
    }
  };

  // Pass 1: skills sharing any topic
  for (const topic of currentTopics) {
    const sharers = topicIndex.get(topic) || [];
    for (const s of sharers) consider(s, 5);
  }

  // Pass 2: same-category top-star fallback (weighted lower so topic matches win)
  const sameCat = categoryIndex.get(skill.category) || [];
  for (const s of sameCat) consider(s, 1);

  const sorted = [...scored.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.skill);

  return sorted;
}

/* ── build HTML for one skill ──────────────────── */

/** How many repos with a page share a rendered meta description (filled in main()). */
const SHARED_DESCRIPTION = new Map();
const skillDescMeta = (skill, installs) => ({
  grade: skill.security_grade,
  quality: skill.quality_score,
  score: skill.score,
  hasInstall: installs.length > 0,
});
// Two pages collide when their meta descriptions would read the same: same display name,
// grade/quality, and a description that is equal, missing, or only differs past DESCRIPTION_LIMIT.
const descriptionKey = (skill) => {
  const installs = skill.repo_status === "gone" ? [] : skill.install_commands || [];
  return skillPageDescription(
    displayName(skill.repo_full_name || "", skill.repo_name || ""),
    skill.description || "",
    installs,
    skillDescMeta(skill, installs),
  );
};

/**
 * The recently-added and random links of one page: indexable pages only, never the page itself
 * or a repo another block of the page already links.
 */
function rotatingLinks(skill, links, shown) {
  const skip = (s) => s.repo_full_name === skill.repo_full_name || shown.has(s.repo_full_name);
  const recent = firstPicks(links.recent.get(skill.category || "other"), SKILL_LINKS.recent, skip);
  for (const s of recent) shown.add(s.repo_full_name);
  const random = randomPicks(links.ring, links.day, skill.repo_full_name, SKILL_LINKS.random, skip);
  return { recent, random };
}

function buildSkillHtml(skill, assetTags, compositions, indexedById, categoryIndex, languageIndex, topicIndex, links, glanceStats) {
  const {
    repo_full_name, repo_url, repo_name, author_name, author_avatar_url,
    stars, forks, description, category, language, score, license,
    readme_content, last_commit_at, created_at, topics,
    quality_score, platforms, estimated_tokens, open_issues, total_commits,
    security_grade,
  } = skill;

  const indexed = indexedById.has(skill.id);
  const catLabel = CATEGORY_LABELS[category] || "AI Tool";
  // A repo that describes itself in Chinese gets a Chinese page (skill-page-copy.mjs);
  // title, meta description and JSON-LD stay as they are.
  const lang = skillPageLang(description);
  const c = skillCopy(lang);
  const catText = c.catLabel(category);
  const pageUrl = `${SITE}/skill/${repo_full_name}/`;
  // repo_url, not a re-derivation from repo_full_name: the two diverge when a
  // repo's canonical home moves and we retarget the link while freezing the
  // indexed page slug. The SPA already reads repo_url — the static shell used
  // to disagree with it, so crawlers saw a stale link the hydrated page didn't.
  const ghUrl = repo_url || `https://github.com/${repo_full_name}`;
  // Repos that 404 on GitHub (deleted, or the owning account was removed).
  // These pages stay available: "what happened to <repo>?" is a real
  // query with real volume — /skill/Manavarya09/design-extract/ still ranks
  // pos 4.3 for its own name — and nowhere else on the web answers it. What we
  // owe the visitor is an honest label, not a link that dumps them on a 404.
  const isGone = skill.repo_status === "gone";
  // Human-readable red-flag names (skill-page-copy.mjs says why they are named).
  const flagList = (() => {
    let v = skill.security_flags;
    try {
      if (typeof v === "string") v = JSON.parse(v);
      if (typeof v === "string") v = JSON.parse(v);
    } catch { return []; }
    return Array.isArray(v) ? v : [];
  })();
  const flagNames = flagList.map((f) => flagName(f, lang));

  // The verdict, above the fold. This is the review information §20.0 rewards:
  // what was scanned, what was found, what was not. A SAFE grade with an empty
  // flag list is itself a finding — "we looked for these RULE_COUNT rules and
  // found none" — and stating it is the whole reason to prefer this page over
  // the repo's own README, which cannot make that claim about itself.
  const GRADE_STYLE = {
    safe: ["#065f46", "#ecfdf5", "#a7f3d0"],
    caution: ["#92400e", "#fffbeb", "#fde68a"],
    unsafe: ["#991b1b", "#fef2f2", "#fecaca"],
    reject: ["#991b1b", "#fef2f2", "#fecaca"],
  };
  // No links to /audit/ since 12-23: that URL now redirects here (generate-audit-pages.mjs).
  const guides =GUIDES.get(repo_full_name.toLowerCase()) || [];
  const ogImage = `${SITE}/og-image.png`;

  const gone = isGone ? goneCopy(repo_full_name, repo_url) : null;
  const substitute = gone?.targetSlug || null;
  const primaryGuide = guides[0] || (isGone ? matchGoneGuide(skill) : null);
  const goneGuideCta = isGone && primaryGuide
    ? `<div style="margin-top:8px"><a href="/best/${esc(primaryGuide.slug)}/" style="color:#4f46e5;font-weight:600;text-decoration:none" ${biAttrs(
        `Looking for actively maintained alternatives? See ${primaryGuide.title} →`,
        `寻找仍在持续维护的同类工具？查看「${primaryGuide.titleZh}」→`,
      )}>${esc(lang === "zh"
        ? `寻找仍在持续维护的同类工具？查看「${primaryGuide.titleZh}」→`
        : `Looking for actively maintained alternatives? See ${primaryGuide.title} →`)}</a></div>`
    : "";
  const goneBanner = isGone && gone
    ? `<div style="margin:16px 0;padding:12px 16px;border:1px solid ${gone.kind === "mirror" ? "#fde68a" : "#fecaca"};background:${gone.kind === "mirror" ? "#fffbeb" : "#fef2f2"};border-radius:8px;font-size:14px;color:${gone.kind === "mirror" ? "#92400e" : "#991b1b"}">
        <strong ${biAttrs(gone.headingEn, gone.headingZh)}>${esc(lang === "zh" ? gone.headingZh : gone.headingEn)}</strong>
        <span ${biAttrs(gone.bodyEn, gone.bodyZh)}>${esc(lang === "zh" ? gone.bodyZh : gone.bodyEn)}</span>${goneGuideCta}
      </div>`
    : "";

  // SEO-optimized title: exact repo_full_name matches brand-name queries
  // (e.g. "higgsfield-seedance2-jineng" hit 19.1% CTR in GSC data 2026-04).
  // Full name goes first so Google SERP shows it at line 1.
  // 2026-10-14 (owner's decision): /skill/ answers what it is, how to install it and
  // what to use instead; "is it safe" belongs to /audit/, which held the same intent
  // under a second self-canonical URL. "install" is only promised when the README
  // gave us a command to show.
  const installs = isGone
    ? (gone?.kind === "mirror" && gone.targetSlug
        ? (skill.install_commands || []).map((cmd) => rewriteMirrorCommand(cmd, repo_full_name, gone.targetSlug))
        : [])
    : skill.install_commands || [];
  const intent = installs.length ? "what it is, how to install & alternatives" : TITLE_FALLBACK;
  // No "| Agent Skills Hub": Google prints the site name above the title, and the
  // suffix pushed the median title to 83 characters, past what the SERP shows.
  // 2026-10-18: the part that varies is the repo's own description (skillMeta.mjs),
  // the same function the React page uses for its <title>. Deleted repos keep the old
  // title: /skill/Manavarya09/design-extract/ earns its CTR with it.
  const serpMeta = { grade: security_grade, quality: quality_score, score };
  const title = isGone ? fallbackTitle(repo_full_name) : skillPageTitle(repo_full_name, repo_name, description, serpMeta);
  const h1Clause = isGone ? "" : headingClause(repo_name, description);
  // A repo named "skills" or "mcp" is headed by its brand: "Remotion Skills (remotion-dev/skills)".
  const h1Branded = isGone ? null : brandedHeading(repo_full_name, repo_name, description);
  // Lead the snippet with the VERDICT, not the repo's own blurb.
  //
  // Nearly every query these pages win is what Google's rater guidelines call a
  // Website query — specifically an "imperfect URL query" (§12.7.3): strings
  // like [manavarya09/design-extract] or [ppt master codex] that look like a
  // URL but do not load. The user has one specific page in mind, and its target
  // is the GitHub repo, which will always outrank us for it.
  //
  // §20.0 says what the runner-up slot is for: "Results that give reviews and
  // reputation information can be very helpful for a URL query" — a review site
  // rates Highly Meets for [potterybarn.com]. And it draws the line we were on
  // the wrong side of: "websites that offer usage statistics about a website
  // are not usually helpful results for URL queries."
  //
  // The old description was exactly that — the repo's own blurb (which GitHub
  // already shows, so zero added value) plus a star count. It never stated the
  // one thing only we have. The grade goes first now; the blurb only fills the
  // remaining room.
  const GRADE_COPY = {
    safe: "SAFE",
    caution: "CAUTION",
    unsafe: "UNSAFE",
    reject: "REJECT",
  };
  const gradeLabel = GRADE_COPY[security_grade];

  // End-to-end tests this repo was in (scenario-runs.json), under the verdict (skill-tested.mjs).
  const tested = isGone ? [] : testedEntries(repo_full_name);
  // One sentence of our own numbers under the byline (src/lib/skillGlance.mjs), since 12-23.
  const glance = isGone ? null : glanceFacts(skill, glanceStats?.get(category), tested.map((e) => e.date).sort().at(-1),
    [skillCopy("en").catLabel(category), skillCopy("zh").catLabel(category)]);
  const verdictBlock = (() => {
    if (isGone || !gradeLabel) return "";
    const [fg, bg, br] = GRADE_STYLE[security_grade] || GRADE_STYLE.caution;
    const finding = findingText(c, flagNames, RULE_COUNT);
    const q = typeof quality_score === "number" ? Math.round(quality_score) : null;
    const rules = `<a href="${HOW_WE_GRADE_PATH}" style="color:${fg}">${c.rulesLink(RULE_COUNT)}</a>`;
    return `<section style="margin:0 0 16px;padding:14px 16px;border:1px solid ${br};background:${bg};border-radius:10px">
        <h2 style="font-size:16px;color:${fg};margin:0 0 6px">${c.verdictTitle(security_grade, gradeLabel, q)}</h2>
        <p style="margin:0;line-height:1.6;color:${fg};font-size:14px">${finding}${c.scanned(rules)}</p>
      </section>`;
  })();
  const qualityPart = typeof quality_score === "number"
    ? ` · quality ${Math.round(quality_score)}/100`
    : "";
  // A deleted repo must not be advertised as SAFE. That grade describes a
  // snapshot of code that no longer exists, and this is the highest-CTR page
  // type we have — /skill/Manavarya09/design-extract/ runs 18.6% at position
  // 3.7 precisely because it answers "what happened to this repo?" honestly.
  // Saying "SAFE" in the snippet and "no longer available" on the page would
  // trade that away.
  const verdict = isGone
    ? `Repository deleted from GitHub. Last audit before removal: ${gradeLabel || "ungraded"}${qualityPart}.`
    : gradeLabel
      ? `Security grade: ${gradeLabel}${qualityPart}.`
      : gradeState(skill) === "no_readme"
        ? `No README on GitHub, so it cannot be security-graded${qualityPart}.`
        : `Not yet audited${qualityPart}.`;
  // Measure the real prefix rather than estimating it — the previous arithmetic
  // undercounted the fixed clause and produced 185-189 char descriptions, which
  // Google truncates around 155.
  // Build in priority order and stop when the budget runs out, so a long repo
  // name can never push the description past what Google shows (~155). The
  // verdict is never sacrificed; the clause after it is, then the blurb.
  const LIMIT = DESCRIPTION_LIMIT;
  const clause = isGone
    ? ` Archived record of ${repo_full_name} on Agent Skills Hub.`
    : ` Independent audit of ${repo_full_name} against ${RULE_COUNT} published rules.`;
  // A deleted repo's description is the verdict, which leaves no room for its name: three
  // deleted repos shared one description (OpenSEO audit 2026-11-19). The name goes first.
  let metaDesc = isGone ? truncate(`${repo_full_name}: ${verdict}`, LIMIT - 3) : "";
  if (isGone && metaDesc.length + clause.length <= LIMIT) metaDesc += clause;
  if (!isGone) metaDesc = skillPageDescription(displayName(repo_full_name, repo_name), description, installs, serpMeta);
  // Copies of a repo keep its name and description word for word, so their pages had the same
  // meta description (OpenSEO audit 2026-11-19: anthropics/claude-code and two copies). Which
  // one is the original cannot be told from stars (clone campaigns buy them), so every page in
  // such a group names its owner instead of the bare repo name.
  if (!isGone && (SHARED_DESCRIPTION.get(descriptionKey(skill)) || 0) > 1) {
    metaDesc = skillPageDescription(repo_full_name, description, installs, serpMeta);
  }

  // README excerpt: a short summary below our own data (see the file header)
  const readmeText = stripMarkdown(readme_content);
  const excerpt = readmeText
    ? truncate(readmeText, README_EXCERPT_CHARS)
    : (description || `${repo_name} is a ${catLabel.toLowerCase()} by ${author_name}.`);

  const topicsList = parseJsonArray(topics);
  const platformsList = parseJsonArray(platforms);
  const keywords = [repo_name, author_name, catLabel, ...topicsList.slice(0, 5), "Agent Skills", "GitHub"].join(", ");

  // Compatible skills internal links (only to indexed pages)
  const compLinks = compositions.slice(0, 8).map((c) => {
    const target = indexedById.get(c.compatible_skill_id);
    if (!target) return null;
    return { name: target.repo_name, slug: target.repo_full_name, score: c.compatibility_score, reason: c.reason };
  }).filter(Boolean).slice(0, 5);

  // Same-category links (the most-starred few, excluding self, only indexed pages)
  const sameCatSkills = (categoryIndex.get(category) || [])
    .filter((s) => s.repo_full_name !== repo_full_name)
    .slice(0, SKILL_LINKS.popular);

  // Same-language links (the most-starred few, excluding self, only indexed pages)
  const sameLangSkills = language
    ? (languageIndex.get(language) || [])
      .filter((s) => s.repo_full_name !== repo_full_name)
      .slice(0, SKILL_LINKS.language)
    : [];

  // Alternatives — topic overlap + similar size, different author, same category preferred
  const alternatives = findAlternatives(skill, categoryIndex, topicIndex, 6);

  // Recently added + random: whatever the blocks above do not already link
  const shown = new Set([...compLinks.map((x) => x.slug), ...alternatives, ...sameCatSkills, ...sameLangSkills]
    .map((x) => (typeof x === "string" ? x : x.repo_full_name)));
  const rotating = rotatingLinks(skill, links, shown);

  // JSON-LD: SoftwareSourceCode
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareSourceCode",
    name: displayName(repo_full_name, repo_name),
    url: pageUrl,
    codeRepository: ghUrl,
    description: description || `${catLabel} by ${author_name}`,
    author: { "@type": "Person", name: author_name, url: `https://github.com/${author_name}` },
    programmingLanguage: language || undefined,
    license: license && license !== "NOASSERTION" ? `https://spdx.org/licenses/${license}` : undefined,
    dateCreated: created_at ? formatDate(created_at) : undefined,
    dateModified: last_commit_at ? formatDate(last_commit_at) : undefined,
    keywords: topicsList.length ? topicsList.join(", ") : undefined,
    applicationCategory: catLabel,
    interactionStatistic: stars > 0 ? {
      "@type": "InteractionCounter",
      interactionType: "https://schema.org/LikeAction",
      userInteractionCount: stars,
    } : undefined,
  }, null, 2);

  // JSON-LD: BreadcrumbList
  const breadcrumbLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE },
      { "@type": "ListItem", position: 2, name: catLabel, item: `${SITE}/category/${category}/` },
      { "@type": "ListItem", position: 3, name: displayName(repo_full_name, repo_name), item: pageUrl },
    ],
  });

  const { scriptTags, linkTags } = assetTags;

  // Quick Facts rows — expanded
  const f = c.facts;
  const factsRows = [
    `<tr><td>${f.stars}</td><td>${stars.toLocaleString()}</td></tr>`,
    `<tr><td>${f.forks}</td><td>${(forks || 0).toLocaleString()}</td></tr>`,
    language ? `<tr><td>${f.language}</td><td>${esc(language)}</td></tr>` : "",
    `<tr><td>${f.category}</td><td><a href="/category/${esc(category)}/">${esc(catText)}</a></td></tr>`,
    license && license !== "NOASSERTION" ? `<tr><td>${f.license}</td><td>${esc(license)}</td></tr>` : "",
    quality_score ? `<tr><td>${f.quality}</td><td>${Math.round(quality_score)}/100</td></tr>` : "",
    total_commits ? `<tr><td>${f.commits}</td><td>${total_commits.toLocaleString()}</td></tr>` : "",
    open_issues ? `<tr><td>${f.issues}</td><td>${open_issues}</td></tr>` : "",
    last_commit_at ? `<tr><td>${f.updated}</td><td>${formatDate(last_commit_at)}</td></tr>` : "",
    created_at ? `<tr><td>${f.created}</td><td>${formatDate(created_at)}</td></tr>` : "",
    platformsList.length ? `<tr><td>${f.platforms}</td><td>${esc(platformsList.join(", "))}</td></tr>` : "",
    estimated_tokens ? `<tr><td>${f.tokens}</td><td>~${(estimated_tokens / 1000).toFixed(0)}k</td></tr>` : "",
  ].filter(Boolean).join("\n          ");

  // Topics HTML
  const topicsHtml = topicsList.length > 0
    ? `<div style="margin:12px 0;display:flex;flex-wrap:wrap;gap:6px">${topicsList.slice(0, 10).map(topicChip).join("")}</div>`
    : "";

  // Compatible skills HTML
  const compsHtml = compLinks.length > 0
    ? `<section style="margin-top:20px">
        <h2 style="font-size:18px;color:#1e293b;margin-bottom:8px">${c.compatTitle}</h2>
        <p style="color:#64748b;font-size:14px;margin-bottom:8px">${c.compatIntro(repo_name)}</p>
        <ul style="list-style:none;padding:0">${compLinks.map((c) => `
          <li style="margin:6px 0"><a href="/skill/${esc(c.slug)}/" style="color:#4f46e5;text-decoration:none;font-weight:500">${esc(c.name)}</a> <span style="color:#94a3b8;font-size:13px">— ${esc(c.reason)} (${Math.round(c.score * 100)}%)</span></li>`).join("")}
        </ul>
      </section>`
    : "";

  // Alternatives HTML — explicitly targets "{repo_name} alternative" queries
  // (exact-phrase match matters for SERP snippets — per aaron-he-zhu audit).
  const alternativesHtml = alternatives.length > 0
    ? `<section style="margin-top:20px">
        <h2 style="font-size:18px;color:#1e293b;margin-bottom:8px">${c.altTitle(repo_name, alternatives.length)}</h2>
        <p style="color:#64748b;font-size:14px;margin-bottom:12px">${c.altIntro(repo_name, catText, alternatives.length)}</p>
        <ul style="list-style:none;padding:0">${alternatives.map((a) => {
          // Our numbers, not the other repository's own description (12-23: a /skill/ page
          // was 14-15% other repositories' descriptions).
          const grade = c.gradeName(a.security_grade);
          const quality = typeof a.quality_score === "number" ? c.qualityShort(Math.round(a.quality_score)) : "";
          return `
          <li style="margin:8px 0;padding:10px 12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0">
            <a href="/skill/${esc(a.repo_full_name)}/" style="color:#4f46e5;text-decoration:none;font-weight:600">${esc(displayName(a.repo_full_name, a.repo_name))}</a>
            <span style="color:#94a3b8;font-size:13px">${c.byAuthor(a.author_name)} · ⭐ ${starsK(a.stars)}${grade ? ` · ${grade}` : ""}${quality ? ` · ${quality}` : ""}</span>
          </li>`;
        }).join("")}
        </ul>
      </section>`
    : "";

  // Same-category links HTML
  const sameCatHtml = sameCatSkills.length > 0
    ? `<section style="margin-top:20px">
        <h2 style="font-size:18px;color:#1e293b;margin-bottom:8px">${c.moreCat(catText)}</h2>
        <p style="color:#64748b;font-size:14px;margin-bottom:8px">${c.exploreCat(catText)}</p>
        <ul style="list-style:none;padding:0">${sameCatSkills.map((s) => `
          <li style="margin:4px 0"><a href="/skill/${esc(s.repo_full_name)}/" style="color:#4f46e5;text-decoration:none">${esc(displayName(s.repo_full_name, s.repo_name))}</a> <span style="color:#94a3b8;font-size:13px">⭐ ${starsK(s.stars)}</span></li>`).join("")}
        </ul>
        <a href="/category/${esc(category)}/" style="color:#4f46e5;font-size:14px">${c.viewAllCat(catText)}</a>
      </section>`
    : "";

  // Same-language links HTML
  const sameLangHtml = sameLangSkills.length > 0
    ? `<section style="margin-top:20px">
        <h2 style="font-size:18px;color:#1e293b;margin-bottom:8px">${c.popularLang(language)}</h2>
        <ul style="list-style:none;padding:0">${sameLangSkills.map((s) => `
          <li style="margin:4px 0"><a href="/skill/${esc(s.repo_full_name)}/" style="color:#4f46e5;text-decoration:none">${esc(displayName(s.repo_full_name, s.repo_name))}</a> <span style="color:#94a3b8;font-size:13px">⭐ ${starsK(s.stars)} · ${esc(c.catLabel(s.category))}</span></li>`).join("")}
        </ul>
      </section>`
    : "";

  // B2 keeps withdrawn pages available at the same URL
  const robotsMeta = indexed
    ? ""
    : `\n  <meta name="robots" content="noindex, follow" />`;

  return `<!doctype html>
<html lang="${c.htmlLang}">
<head>
  <meta charset="UTF-8" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="referrer" content="strict-origin-when-cross-origin" />${robotsMeta}
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(metaDesc)}" />${installs.length ? `
  <meta name="ash:install" content="${esc(JSON.stringify(installs))}" />` : ""}${testedMeta(tested)}${guidesMeta(guides)}${relatedMeta({ ...rotating, alts: alternatives })}${glanceMeta(glance)}
  <meta name="keywords" content="${esc(keywords)}" />

  <!-- Open Graph -->
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(metaDesc)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${esc(pageUrl)}" />
  <meta property="og:site_name" content="Agent Skills Hub" />
  <meta property="og:image" content="${esc(ogImage)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(metaDesc)}" />
  <meta name="twitter:site" content="@agentskillshub" />
  <meta name="twitter:image" content="${esc(ogImage)}" />

  <!-- Canonical -->
  <link rel="canonical" href="${esc(pageUrl)}" />

  <!-- JSON-LD: SoftwareSourceCode -->
  <script type="application/ld+json">
${jsonLd}
  </script>
  <!-- JSON-LD: BreadcrumbList -->
  <script type="application/ld+json">
${breadcrumbLd}
  </script>

  <link rel="preconnect" href="https://vknzzecmzsfmohglpfgm.supabase.co" />
  <link rel="dns-prefetch" href="https://avatars.githubusercontent.com" />
  ${THEME_SCRIPT}
  ${scriptTags.join("\n  ")}
  ${linkTags.join("\n  ")}
</head>
<body>
  <div id="root">
    <!-- Static SEO content — replaced by React on hydration -->
    ${shellOpen("skill")}
      <!-- Breadcrumb -->
      <nav style="font-size:13px;color:#64748b;margin-bottom:16px">
        <a href="/" style="color:#4f46e5;text-decoration:none">${c.home}</a>
        <span style="margin:0 6px">&gt;</span>
        <a href="/category/${esc(category)}/" style="color:#4f46e5;text-decoration:none">${esc(catText)}</a>
        <span style="margin:0 6px">&gt;</span>
        <span>${esc(repo_name)}</span>
      </nav>

      <!-- Title & Author -->
      <!-- h1 keeps repo_name first so it still matches the query verbatim, then says
           what the repo is in its own words (headingClause), else the page's intent. -->
      <h1 style="font-size:28px;margin:0 0 8px">${h1Branded ? esc(h1Branded) : `${esc(repo_name)}${
        isGone ? c.goneHeading : `: ${esc(h1Clause || intent)}`
      }`}</h1>
      ${goneBanner}
      <p style="color:#64748b;margin:0 0 8px">
        ${c.by(creatorLinkHtml(author_name))}
        &middot; <a href="/category/${esc(category)}/" style="color:#4f46e5;text-decoration:none">${esc(catText)}</a>
        &middot; &#9733; ${starsK(stars)}
      </p>
      <!-- Freshness signal for E-E-A-T -->
      <p style="color:#94a3b8;font-size:13px;margin:0 0 16px">
        ${last_commit_at ? `${c.lastUpdated}<time datetime="${last_commit_at}">${formatDate(last_commit_at)}</time> &middot; ` : ""}${c.synced}
      </p>
      ${glanceHtml(glance, lang)}
      ${guidesHtml(guides, lang, c.featuredIn)}

      <!-- What only this page has comes first: the install command we found, then the scan verdict -->
      ${installSectionHtml(repo_name, installs, null, lang)}
      ${verdictBlock}
      ${testedHtml(tested, lang)}
      ${isGone ? "" : spotlightHtml(repo_full_name, lang)}
      <!--sub-skills: generate-sub-skill-pages.mjs puts this repository's skill list here-->

      <!-- Topics -->
      ${topicsHtml}

      <!-- Quick Facts -->
      <section style="margin:20px 0">
        <h2 style="font-size:18px;color:#1e293b;margin-bottom:8px">${c.quickFacts}</h2>
        <table style="border-collapse:collapse;width:100%">
          ${factsRows}
        </table>
      </section>

      <!-- README summary: background, after our own data -->
      <section style="margin:20px 0">
        <h2 style="font-size:18px;color:#1e293b;margin-bottom:8px">${c.about(repo_name)}</h2>
        <p style="line-height:1.6;color:#475569">${esc(excerpt)}</p>
      </section>

      <!-- Head-to-Head Comparisons -->
      ${(() => {
        const pairs = isGone ? [] : comparisonsForRepo(repo_full_name);
        if (!pairs.length) return "";
        const heading = lang === "zh" ? "正面对比评测" : "Head-to-Head Comparisons";
        const allLabel = lang === "zh" ? "查看全部对比 →" : "All comparisons →";
        const items = pairs.map((p) => `<a href="/compare/${esc(p.slug)}/" style="display:inline-block;padding:6px 12px;margin:0 8px 8px 0;background:#eef2ff;color:#4338ca;border:1px solid #c7d2fe;border-radius:8px;text-decoration:none;font-size:13px;font-weight:500">${esc(lang === "zh" ? p.labelZh : p.labelEn)} &rarr;</a>`).join("\n        ");
        return `<section style="margin:20px 0">
        <h2 style="font-size:18px;color:#1e293b;margin-bottom:8px">${heading}</h2>
        <div>${items}<a href="/compare/" style="display:inline-block;padding:6px 10px;color:#4f46e5;text-decoration:none;font-size:13px">${allLabel}</a></div>
      </section>`;
      })()}

      <!-- Compatible Skills -->
      ${compsHtml}

      <!-- Alternatives (directly targets "X alternative" queries) -->
      ${alternativesHtml}

      <!-- Same Category -->
      ${sameCatHtml}

      <!-- Same Language -->
      ${sameLangHtml}

      <!-- Recently added + a daily random selection (related-links.mjs) -->
      ${skillLinkBlocks(rotating, c, catText)}

      <!-- Who made the numbers. The full method lives on /how-we-grade/; until 12-23 every
           /skill/ page repeated it (trustBlock, ~780 characters of the same text). -->
      <p style="margin:24px 0 0;font-size:13px;color:#64748b">${c.attribution} <a href="${HOW_WE_GRADE_PATH}" style="color:#4f46e5">${c.howWeGrade}</a> · <a href="/about/" style="color:#4f46e5">${c.whoRuns}</a></p>

      <!-- Links -->
      <div style="margin:24px 0;display:flex;gap:16px;flex-wrap:wrap">
        <a href="${esc(ghUrl)}" style="display:inline-block;padding:8px 20px;background:#1e293b;color:#fff;border-radius:8px;text-decoration:none;font-size:14px" ${
          substitute
            ? gone?.kind === "mirror"
              ? biAttrs(`View mirror: ${substitute} →`, `查看社区镜像:${substitute} →`)
              : biAttrs(`View alternative: ${substitute} →`, `查看替代项目:${substitute} →`)
            : biAttrs("View on GitHub →", "在 GitHub 上查看 →")
        }>${
          substitute
            ? gone?.kind === "mirror"
              ? esc(lang === "zh" ? `查看社区镜像:${substitute} →` : `View mirror: ${substitute} →`)
              : c.viewAlt(substitute)
            : c.viewGithub
        }</a>
        <a href="/category/${esc(category)}/" style="display:inline-block;padding:8px 20px;background:#f0f0ff;color:#4f46e5;border-radius:8px;text-decoration:none;font-size:14px">${c.browseCat(catText)}</a>
      </div>
      ${browseFooter([c.browseAll, c.browseAudits])}
    ${SHELL_CLOSE}
  </div>
  <noscript>
    <p style="text-align:center;padding:20px">${c.noscript}</p>
  </noscript>
</body>
</html>`;
}

/* ── build category page ──────────────────────── */

const TITLE_MAX = 60;
const BRAND_SUFFIX = " | Agent Skills Hub";
/** Append the brand suffix only when the whole title still fits TITLE_MAX. */
function withBrandSuffix(base) {
  return base.length + BRAND_SUFFIX.length <= TITLE_MAX ? base + BRAND_SUFFIX : base;
}

function buildCategoryHtml(catSlug, catSkills, assetTags, allCategories, hasPage) {
  const catLabel = CATEGORY_LABELS[catSlug] || "AI Tool";
  const pageUrl = `${SITE}/category/${catSlug}/`;
  const copy = CATEGORY_COPY[catSlug];
  // Titles ≤60 chars and descriptions ≤160 (OpenSEO audit 2026-11-18 flagged
  // 9 category titles at 71–77 and 4 descriptions at 226–307): the brand
  // suffix is only added when it still fits, and curated categories carry a
  // separate metaDescription so the long intro stays on-page only.
  const baseTitle = copy
    ? copy.title.replace("{year}", new Date().getFullYear())
    : `Best ${catLabel} — ${catSkills.length}+ Graded Skills & MCP Servers`;
  const title = withBrandSuffix(baseTitle);
  const metaDesc = copy
    ? copy.metaDescription || copy.intro
    : `Browse ${catSkills.length}+ open-source ${catLabel} — quality-scored, ranked by stars, compared side-by-side. Updated every 8 hours.`;
  // Thin list pages stay reachable but out of the index (MIN_CATEGORY_INDEX;
  // since 2026-12-23 that is every category page).
  const robotsMeta = catSkills.length < MIN_CATEGORY_INDEX
    ? `\n  <meta name="robots" content="noindex, follow" />`
    : "";
  const catHeading = copy ? copy.heading : `Best ${catLabel}`;

  const { scriptTags, linkTags } = assetTags;

  const topCommitDate = catSkills
    .slice(0, 20)
    .map((s) => (typeof s.last_commit_at === "string" ? s.last_commit_at.slice(0, 10) : ""))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
    .at(-1);

  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${catLabel} Tools`,
    url: pageUrl,
    description: metaDesc,
    dateModified: topCommitDate || undefined,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: catSkills.length,
      itemListElement: catSkills.slice(0, 20).map((s, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `${SITE}/skill/${s.repo_full_name}/`,
        name: s.repo_name,
      })),
    },
  }, null, 2);

  const breadcrumbLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE },
      { "@type": "ListItem", position: 2, name: catLabel, item: pageUrl },
    ],
  });

  const skillRows = catSkills.slice(0, 100).map((s, i) => {
    const desc = s.description ? esc(s.description.slice(0, 100)) : "";
    // Small categories reach below the 50-star page floor, and those repos have
    // no /skill/ page: linking there was 18 of the 27 broken internal links in
    // the OpenSEO audit of 2026-11-18. They link to GitHub instead.
    const href = hasPage(s)
      ? `/skill/${esc(s.repo_full_name)}/`
      : `https://github.com/${esc(s.repo_full_name)}" rel="nofollow noopener" target="_blank`;
    return `<tr>
        <td style="padding:8px 4px;font-size:14px;color:#64748b">${i + 1}</td>
        <td style="padding:8px"><a href="${href}" style="color:#4f46e5;text-decoration:none;font-weight:500">${esc(displayName(s.repo_full_name, s.repo_name))}</a><br><span style="color:#94a3b8;font-size:13px">${desc}</span></td>
        <td style="padding:8px;text-align:right;white-space:nowrap;font-size:14px">&#9733; ${starsK(s.stars)}</td>
        <td style="padding:8px;color:#64748b;font-size:13px">${esc(s.language || "")}</td>
      </tr>`;
  }).join("\n      ");

  const otherCats = allCategories
    .filter((c) => c !== catSlug)
    .map((c) => `<a href="/category/${esc(c)}/" style="display:inline-block;padding:4px 12px;margin:3px;border-radius:16px;background:#f8fafc;border:1px solid #e2e8f0;color:#475569;font-size:13px;text-decoration:none">${esc(CATEGORY_LABELS[c] || c)}</a>`)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(metaDesc)}" />${robotsMeta}
  <meta name="keywords" content="${esc(catLabel)}, Agent Skills, open source, AI tools, ${catSlug}" />

  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(metaDesc)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${esc(pageUrl)}" />
  <meta property="og:site_name" content="Agent Skills Hub" />

  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(metaDesc)}" />
  <meta name="twitter:site" content="@agentskillshub" />

  <link rel="canonical" href="${esc(pageUrl)}" />

  <script type="application/ld+json">
${jsonLd}
  </script>
  <script type="application/ld+json">
${breadcrumbLd}
  </script>

  <link rel="preconnect" href="https://vknzzecmzsfmohglpfgm.supabase.co" />
  ${THEME_SCRIPT}
  ${scriptTags.join("\n  ")}
  ${linkTags.join("\n  ")}
</head>
<body>
  <div id="root">
    ${shellOpen("category")}
      <nav style="font-size:13px;color:#64748b;margin-bottom:16px">
        <a href="/" style="color:#4f46e5;text-decoration:none">Home</a>
        <span style="margin:0 6px">&gt;</span>
        <span>${esc(catLabel)}</span>
      </nav>

      <h1 style="font-size:28px;margin:0 0 8px">${esc(catHeading)}</h1>
      <p style="color:#64748b;margin:0 0 16px">${catSkills.length}+ open-source ${esc(catLabel.toLowerCase())} tools ranked by stars</p>

      <section style="margin:0 0 24px;padding:16px 20px;background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;line-height:1.7">
        <h2 style="font-size:16px;margin:0 0 8px;color:#334155">What are ${esc(catLabel)} tools?</h2>
        <p style="margin:0 0 8px;font-size:14px;color:#475569">${copy ? esc(copy.intro) : `${esc(catLabel)} tools are open-source packages that extend AI coding agents like Claude Code, OpenAI Codex, Gemini CLI, and other AI assistants. They provide specialized capabilities ranging from code generation and debugging to API integration and workflow automation.`}</p>
        <p style="margin:0;font-size:14px;color:#475569">Agent Skills Hub indexes ${catSkills.length}+ ${esc(catLabel.toLowerCase())} tools from GitHub, ranked by community adoption (stars), code quality scores, and compatibility with popular AI agents. The top languages in this category are ${catSkills.slice(0, 50).reduce((langs, s) => { if (s.language && !langs.includes(s.language)) langs.push(s.language); return langs; }, []).slice(0, 5).join(", ") || "various languages"}.</p>
      </section>

      <div style="margin-bottom:24px">
        <span style="font-size:13px;color:#94a3b8;margin-right:8px">Also browse:</span>
        ${otherCats}
      </div>

      ${(() => {
        const pairs = comparisonsForCategory(catSlug);
        if (!pairs.length) return "";
        const chips = pairs.map((p) => `<a href="/compare/${esc(p.slug)}/" style="display:inline-block;padding:5px 12px;margin:0 8px 8px 0;background:#eef2ff;color:#4338ca;border:1px solid #c7d2fe;border-radius:8px;text-decoration:none;font-size:13px;font-weight:500">${esc(p.labelEn)} &rarr;</a>`).join("\n        ");
        return `<section style="margin:0 0 24px">
        <h2 style="font-size:16px;color:#1e293b;margin:0 0 8px">Head-to-Head Comparisons</h2>
        <div>${chips}<a href="/compare/" style="display:inline-block;padding:5px 10px;color:#4f46e5;text-decoration:none;font-size:13px">All comparisons &rarr;</a></div>
      </section>`;
      })()}

      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr style="border-bottom:2px solid #e2e8f0;text-align:left">
            <th style="padding:8px 4px;font-size:13px;color:#94a3b8;width:40px">#</th>
            <th style="padding:8px;font-size:13px;color:#94a3b8">Skill</th>
            <th style="padding:8px;font-size:13px;color:#94a3b8;text-align:right">Stars</th>
            <th style="padding:8px;font-size:13px;color:#94a3b8">Lang</th>
          </tr>
        </thead>
        <tbody>
      ${skillRows}
        </tbody>
      </table>

      <div style="margin:32px 0;text-align:center">
        <a href="/" style="display:inline-block;padding:10px 24px;background:#4f46e5;color:#fff;border-radius:8px;text-decoration:none;font-size:14px">Explore All Skills on Agent Skills Hub</a>
      </div>
      ${browseFooter(["Every skill page, A–Z", "Every security audit, A–Z"])}
    ${SHELL_CLOSE}
  </div>
  <noscript>
    <p style="text-align:center;padding:20px">Enable JavaScript for the full interactive experience.</p>
  </noscript>
</body>
</html>`;
}

/* ── main ──────────────────────────────────────── */

async function main() {
  const distDir = "dist";

  const indexHtml = readFileSync(join(distDir, "index.html"), "utf-8");
  const assetTags = extractAssetTags(indexHtml);
  console.log(`Assets: ${assetTags.scriptTags.length} scripts, ${assetTags.linkTags.length} links`);

  console.log("Fetching skills from Supabase...");
  const skills = await fetchAllSkills();
  console.log(`Fetched ${skills.length} skills`);

  // readme_content is no longer in the bulk catalog — pull it only for the
  // stars-gated subset that actually renders a page, then attach by id.
  const installsById = new Map();
  const nameById = new Map(skills.map((s) => [s.id, s.repo_name]));
  const readmes = await fetchReadmeMap(MIN_STARS_FOR_PAGE, (id, full) => installsById.set(id, installCommands(full, nameById.get(id))));
  for (const s of skills) {
    const r = readmes.get(s.id);
    if (r) s.readme_content = r;
    s.install_commands = installsById.get(s.id) || [];
  }

  console.log("Fetching compositions...");
  const compositions = await fetchAllCompositions();
  console.log(`Fetched compositions for ${compositions.size} skills`);

  // Repos a scenario page lists under the star floor need a page to link to.
  const scenarioDefs = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "scenario-keywords.json"), "utf-8"),
  );
  /** Whether this run writes a /skill/ page for the repo; links elsewhere must agree
   *  (skill-page-rule.mjs, shared with the creator pages). */
  const hasPage = skillPageRule(scenarioDefs);

  // All recommendation blocks draw from the same set as the page robots tags.
  const day = buildDay();
  const classify = skillIndexRule(day);
  const manifest = [];
  const linkable = [];
  const listed = [];
  for (const skill of skills) {
    if (!hasPage(skill)) continue;
    const policy = classify(skill);
    if (policy === "unlisted") continue;
    const { repo_full_name, stars, last_commit_at } = skill;
    manifest.push({ repo_full_name, stars, last_commit_at, indexed: policy === "index" });
    listed.push(skill);
    if (policy === "index") linkable.push(skill);
  }
  // The "At a glance" percentiles compare a repository with every listed page of its category.
  const glanceStats = categoryStats(listed);
  const indexedById = new Map(linkable.map((s) => [s.id, s]));
  const byStars = [...linkable].sort((a, b) => b.stars - a.stars);

  // Build category index: category → top skills (by stars)
  const categoryIndex = new Map();
  for (const s of byStars) {
    if (!categoryIndex.has(s.category)) categoryIndex.set(s.category, []);
    const arr = categoryIndex.get(s.category);
    if (arr.length < 15) arr.push(s); // already sorted by stars desc
  }

  // Build language index: language → top skills (by stars)
  const languageIndex = new Map();
  for (const s of byStars) {
    if (!s.language) continue;
    if (!languageIndex.has(s.language)) languageIndex.set(s.language, []);
    const arr = languageIndex.get(s.language);
    if (arr.length < 10) arr.push(s);
  }

  // Build topic index: topic(lowercase) → top skills (by stars) that have it.
  // Cap per-topic list to keep Alternatives lookup O(topics * limit).
  const topicIndex = new Map();
  for (const s of byStars) {
    if (!s.topics) continue;
    const topics = parseJsonArray(s.topics);
    for (const t of topics) {
      const key = t.toLowerCase();
      if (!topicIndex.has(key)) topicIndex.set(key, []);
      const arr = topicIndex.get(key);
      if (arr.length < 40) arr.push(s); // already sorted by stars desc
    }
  }

  for (const s of skills) {
    if (s.repo_status === "gone" || !hasPage(s)) continue;
    const k = descriptionKey(s);
    SHARED_DESCRIPTION.set(k, (SHARED_DESCRIPTION.get(k) || 0) + 1);
  }

  // The pool the recently-added and random blocks draw from: pages this run writes without noindex.
  const links = { day, ring: linkRing(linkable, day, (s) => s.repo_full_name), recent: recentByCategory(linkable) };
  console.log(`Rotating links: ${linkable.length} indexable pages to draw from, seeded by ${day}`);

  // Generate skill pages
  let ok = 0;
  let skipped = 0;
  let indexedCount = 0;
  let noindexCount = 0;
  const t0 = Date.now();

  for (const skill of skills) {
    const parts = skill.repo_full_name.split("/");
    if (parts.length !== 2) {
      skipped++;
      continue;
    }

    // Phase 2.1: Only generate pages for skills worth crawling (stars >= MIN_STARS_FOR_PAGE)
    const indexed = indexedById.has(skill.id);
    if (!hasPage(skill)) {
      skipped++;
      continue;
    }

    const [owner, repo] = parts;
    const dir = join(distDir, "skill", owner, repo);
    mkdirSync(dir, { recursive: true });

    const skillComps = compositions.get(skill.id) || [];
    writeFileSync(
      join(dir, "index.html"),
      buildSkillHtml(skill, assetTags, skillComps, indexedById, categoryIndex, languageIndex, topicIndex, links, glanceStats),
    );
    ok++;

    if (indexed) indexedCount++;
    else noindexCount++;
  }

  // The directory needs the pre-pruning list. The sitemap takes only indexed
  // pages from this same build, even if a sync runs before it is assembled.
  writeFileSync(join(distDir, SKILL_MANIFEST), JSON.stringify(manifest));
  const elapsed1 = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Skill pages: ${ok} generated (${indexedCount} indexed, ${noindexCount} noindex), ${skipped} skipped (${elapsed1}s)`);

  // Generate category pages — use actual categories from data, not hardcoded list
  const t1 = Date.now();
  const allCategories = [...new Set(skills.map((s) => s.category))].filter(Boolean);
  let catCount = 0;

  for (const catSlug of allCategories) {
    const catSkills = skills
      .filter((s) => s.category === catSlug)
      .sort((a, b) => b.stars - a.stars);
    if (!catSkills.length) continue;

    const dir = join(distDir, "category", catSlug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "index.html"),
      buildCategoryHtml(catSlug, catSkills, assetTags, allCategories, hasPage),
    );
    catCount++;
  }

  const elapsed2 = ((Date.now() - t1) / 1000).toFixed(1);
  console.log(`Category pages: ${catCount} generated (${elapsed2}s)`);

  const totalElapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Total: ${ok + catCount} pages in ${totalElapsed}s`);

  // The home page from the rows fetched above, one step at a time so a row one step trips on
  // can't cost the page the others: the numbers it states, its skill lists, the hero's counts.
  const indexPath = join(distDir, "index.html");
  updateHomePage(indexPath, "Could not update index.html count", (html) => {
    const texts = homeCountTexts(skills);
    return [stampHomeCounts(html, texts), Object.entries(texts).map(([key, text]) => `${key} ${text}`).join(", ")];
  });
  updateHomePage(indexPath, "Could not write the home lists", (html) => {
    const lists = homeListsHtml(skills);
    return [stampHomeLists(html, lists), `${(lists.match(/<li>/g) || []).length} skills listed`];
  });
  updateHomePage(indexPath, "Could not write the catalog counts", (html) => {
    const counts = catalogCounts(skills);
    return [stampCatalogCounts(html, counts), `catalog counts, ${counts.total} rows`];
  });
}

/** Rewrites dist/index.html with `step`, which returns the new page and what it wrote; a failure is logged and skipped. */
function updateHomePage(indexPath, failure, step) {
  try {
    const [html, wrote] = step(readFileSync(indexPath, "utf-8"));
    writeFileSync(indexPath, html);
    console.log(`Updated dist/index.html: ${wrote}`);
  } catch (e) {
    console.warn(`${failure}:`, e.message);
  }
}

main().catch((err) => {
  console.error("Failed to generate pages:", err);
  process.exit(1);
});
