/**
 * Build sitemaps after the page generators. B2 uses the repository manifest
 * to shrink the sitemap without changing page availability. The separate catalog
 * read supplies category counts and dates only. Audit and A–Z pages stay live
 * with noindex, follow and have no sitemap entries.
 */
import { writeFileSync, readdirSync, existsSync, rmSync, readFileSync } from "fs";
import { HOW_WE_GRADE_PATH } from "../src/lib/howWeGradeMeta.mjs";
import { DIRECTORIES_PATH } from "../src/lib/directoriesMeta.mjs";
import { SUB_SKILL_MANIFEST } from "./sub-skills.mjs";
import { buildSitemapIndex } from "./sitemap-index.mjs";
import { MODIFIED_PATH, declaredDateIn } from "./scenario-modified.mjs";
import { SKILL_MANIFEST } from "./skill-index.mjs";
import { MIN_CATEGORY_INDEX } from "./shared-utils.mjs";
import { withoutCloneCampaigns } from "./clone-campaigns.mjs";
import { WITHDRAWN_FILE, withdrawnBlocks, withWithdrawnTail } from "./withdrawn-sitemap.mjs";

const SUPABASE_URL = "https://vknzzecmzsfmohglpfgm.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZrbnp6ZWNtenNmbW9oZ2xwZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI4MDQ3MzIsImV4cCI6MjA4ODM4MDczMn0.zFAGZH-lDcL-GwyMkR-9sSV8pJToVzomsJ_fuXZIoDo";
const SITE = "https://agentskillshub.top";

// Sitemap generation is crawl-budget-critical: a partial or empty sitemap
// withdraws thousands of skill URLs from Google, so a transient Supabase blip
// must NOT be allowed to ship one. Retry each page, and refuse to emit if the
// fetch comes back implausibly small (the catalog is 180K+ rows).
const FETCH_MAX_RETRIES = 4;
const MIN_EXPECTED_SKILLS = 10000;

// Dynamically fetched from DB — no hardcoded list needed
// Old hardcoded list removed to prevent 404s from empty categories

function getPriority(stars) {
  if (stars >= 1000) return "0.9";
  if (stars >= 500) return "0.8";
  if (stars >= 100) return "0.7";
  if (stars >= 50) return "0.6";
  return "0.5";
}

async function fetchAllSkills() {
  const skills = [];
  let lastId = 0;
  const limit = 300; // small pages survive a slow/warming Supabase (under statement_timeout)

  // Keyset pagination by primary key — deep OFFSET on the 78K-row skills table
  // forced a sort + skip on every page and exceeded Supabase's statement_timeout
  // (57014), failing deploys. Ordering by the indexed `id` PK keeps each page O(limit).
  while (true) {
    const url = `${SUPABASE_URL}/rest/v1/skills?select=id,repo_full_name,author_name,created_at,stars,last_commit_at,category,description,readme_size&order=id.asc&id=gt.${lastId}&limit=${limit}`;
    // Retry a single page before giving up: Supabase timeout (57014) and 402
    // blips are transient, and one flaky page must not abort the whole sitemap.
    // If every retry fails we throw — main() turns that into a non-zero exit so
    // the build FAILS instead of silently shipping a decimated sitemap.
    const data = await fetchPage(url, lastId);
    if (!data.length) break;
    skills.push(...data);
    lastId = data[data.length - 1].id;
    if (data.length < limit) break;
  }
  return withoutCloneCampaigns(skills);
}

async function fetchPage(url, lastId) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      });
      const data = await res.json();
      if (Array.isArray(data)) return data;
      throw new Error(`non-array response: ${JSON.stringify(data).slice(0, 200)}`);
    } catch (err) {
      if (attempt >= FETCH_MAX_RETRIES) {
        throw new Error(
          `Sitemap skills fetch failed after ${FETCH_MAX_RETRIES} tries (id>${lastId}): ${err.message}`,
        );
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

function buildUrlEntries(skills) {
  const today = new Date().toISOString().split("T")[0];
  return skills.map((skill) => {
    const encoded = encodeURI(`${SITE}/skill/${skill.repo_full_name}/`);
    const priority = getPriority(skill.stars);
    const changefreq = skill.stars >= 500 ? "weekly" : "monthly";
    const lastmod = skill.last_commit_at ? skill.last_commit_at.split("T")[0] : today;
    return `  <url>
    <loc>${encoded}</loc>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
    <lastmod>${lastmod}</lastmod>
  </url>`;
  });
}

function wrapUrlset(entries) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join("\n")}
</urlset>`;
}

// Variant with the xhtml namespace so entries can carry <xhtml:link hreflang>
// alternates (Google's bilingual signal). Used by the blog sitemap.
function wrapUrlsetI18n(entries) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join("\n")}
</urlset>`;
}

/**
 * The date a built page says it last changed (dateModified or lastReviewed in its
 * JSON-LD), or null. Every sub-sitemap used to stamp every URL with the build date,
 * which tells Google our lastmod is noise and gets it ignored for all pages
 * (2026-10-14). A date equal to the build date is the same noise and is dropped;
 * a page with no date of its own gets no lastmod at all.
 */
function declaredDate(path, today) {
  try {
    return declaredDateIn(readFileSync(`dist${path}index.html`, "utf-8"), today);
  } catch {
    return null;
  }
}

/**
 * The day each /best/ page's content last changed, by slug, as generate-scenario-pages.mjs
 * worked it out (scenario-modified.mjs). The pages' own lastReviewed is a hand-set review
 * date that new cards and retitles never moved (2026-11-01).
 */
function readModified() {
  try {
    return JSON.parse(readFileSync(`dist${MODIFIED_PATH}`, "utf-8")).pages || {};
  } catch {
    return {};
  }
}

/**
 * True for a page left behind by a rename: a meta refresh to the new URL with its
 * canonical pointing there. Listing one asks Google to crawl a URL it must not index
 * (2026-10-14: /best/ppt-skills/ and /best/opus-5-5-video/ were in sitemap-scenarios).
 */
function isRedirectStub(path) {
  try {
    return /http-equiv="refresh"/i.test(readFileSync(`dist${path}index.html`, "utf-8"));
  } catch {
    return false;
  }
}

/**
 * Sitemap entries for one /best/ page: the English page and, when it has one, its
 * Chinese twin at /best/<slug>/zh/, both carrying reciprocal hreflang (2026-10-14).
 */
function scenarioEntriesFor(slug, today, modified) {
  const en = `/best/${slug}/`;
  const zh = `${en}zh/`;
  const hasZh = existsSync(`dist${zh}index.html`);
  const date = modified[slug]?.date ?? declaredDate(en, today);
  const alts = hasZh ? `
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${en}"/>
    <xhtml:link rel="alternate" hreflang="zh" href="${SITE}${zh}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${en}"/>` : "";
  const entry = (path, priority) => `  <url>
    <loc>${SITE}${path}</loc>
    <changefreq>weekly</changefreq>
    <priority>${priority}</priority>${lastmodLine(date)}${alts}
  </url>`;
  return hasZh ? [entry(en, "0.85"), entry(zh, "0.75")] : [entry(en, "0.85")];
}

/**
 * The /best/ hub and its Chinese twin at /best/zh/, with the same reciprocal hreflang the pages
 * carry. Both are indexable; sitemap-scenarios.xml listed every scenario page but not the hub
 * that links to them (OpenSEO audit, 2026-11-20).
 */
function bestHubEntries(today) {
  if (!existsSync("dist/best/index.html")) return [];
  const twin = existsSync("dist/best/zh/index.html");
  const alts = twin ? `
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}/best/"/>
    <xhtml:link rel="alternate" hreflang="zh" href="${SITE}/best/zh/"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/best/"/>` : "";
  const entry = (path, priority) => `  <url>
    <loc>${SITE}${path}</loc>
    <changefreq>weekly</changefreq>
    <priority>${priority}</priority>${lastmodLine(declaredDate(path, today))}${alts}
  </url>`;
  return twin ? [entry("/best/", "0.9"), entry("/best/zh/", "0.8")] : [entry("/best/", "0.9")];
}

/**
 * The home page, and its Chinese twin at /zh/ with reciprocal hreflang once the build wrote it
 * (generate-home-zh.mjs, 2026-11-03).
 */
function homeEntries(today) {
  const twin = existsSync("dist/zh/index.html");
  const alts = twin ? `
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}/"/>
    <xhtml:link rel="alternate" hreflang="zh" href="${SITE}/zh/"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/"/>` : "";
  const entry = (path, priority) => `  <url>
    <loc>${SITE}${path}</loc>
    <changefreq>daily</changefreq>
    <priority>${priority}</priority>
    <lastmod>${today}</lastmod>${alts}
  </url>`;
  return twin ? [entry("/", "1.0"), entry("/zh/", "0.9")] : [entry("/", "1.0")];
}

/** `<lastmod>` line for a page, or "" when the page has no real date. */
const lastmodLine = (date) => (date ? `\n    <lastmod>${date}</lastmod>` : "");

/**
 * /stats/ (State of Agent Skills) and its Chinese twin, plus every issue page except the
 * latest, whose permalink is canonical to /stats/ until the next issue (2026-10-19).
 * Nothing until the first monthly snapshot has been built.
 */
function statsEntries(today) {
  if (!existsSync("dist/stats/index.html")) return [];
  const issues = readdirSync("dist/stats").filter((d) => /^\d{4}-\d{2}$/.test(d)).sort();
  const alts = `
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}/stats/"/>
    <xhtml:link rel="alternate" hreflang="zh" href="${SITE}/stats/zh/"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/stats/"/>`;
  const entry = (path, priority, links = "") => `  <url>
    <loc>${SITE}${path}</loc>
    <changefreq>monthly</changefreq>
    <priority>${priority}</priority>${lastmodLine(declaredDate(path, today))}${links}
  </url>`;
  const archive = issues.slice(0, -1).map((p) => entry(`/stats/${p}/`, "0.6"));
  return [entry("/stats/", "0.85", alts), entry("/stats/zh/", "0.75", alts), ...archive];
}

/**
 * Top-level article pages, like /stats/: /how-we-grade/ (2026-10-22), how grades and scores are
 * made, and /agent-skills-directories/ (2026-11-10), the directories compared. They go into
 * sitemap-top.xml, the one sub-sitemap Google reads. Each one's lastmod is the Article
 * dateModified the page declares, bumped only when its text changes.
 */
const ARTICLE_PATHS = [HOW_WE_GRADE_PATH, DIRECTORIES_PATH];

function articleEntries(path, today) {
  if (!existsSync(`dist${path}index.html`)) return [];
  return [`  <url>
    <loc>${SITE}${path}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>${lastmodLine(declaredDate(path, today))}
  </url>`];
}

/**
 * Pages for single skills inside multi-skill repositories: the list generate-sub-skill-pages.mjs
 * wrote of the pages it actually published, independent of the parent’s B2 status.
 */
function subSkillEntries() {
  const file = `dist/${SUB_SKILL_MANIFEST}`;
  if (!existsSync(file)) return [];
  return JSON.parse(readFileSync(file, "utf-8")).map(({ loc, lastmod }) => `  <url>
    <loc>${encodeURI(loc)}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.6</priority>${lastmodLine(lastmod)}
  </url>`);
}

/**
 * Adds the withdrawn list to the end of sitemap-top.xml (see withdrawn-sitemap.mjs). `live` is
 * every URL this build's sitemaps list as a page to index; those are left out of the tail.
 */
function appendWithdrawn(live) {
  const list = `dist/${WITHDRAWN_FILE}`;
  if (!existsSync(list)) return;
  const blocks = withdrawnBlocks(readFileSync(list, "utf8"), live);
  const top = "dist/sitemap-top.xml";
  writeFileSync(top, withWithdrawnTail(readFileSync(top, "utf8"), blocks));
  console.log(`sitemap-top.xml: plus ${blocks.length} withdrawn URLs after the marker (temporary, from ${WITHDRAWN_FILE})`);
}

async function main() {
  console.log("Fetching skills from Supabase...");
  const allSkills = await fetchAllSkills();
  console.log(`Found ${allSkills.length} total skills`);
  // Last line of defence: a fetch that "succeeded" but returned far too few rows
  // must not overwrite good sitemaps with a gutted one. Refuse rather than ship.
  if (allSkills.length < MIN_EXPECTED_SKILLS) {
    throw new Error(
      `Sitemap aborted: only ${allSkills.length} skills fetched (< ${MIN_EXPECTED_SKILLS}) — refusing to ship a partial sitemap`,
    );
  }

  const today = new Date().toISOString().split("T")[0];
  const topSkills = JSON.parse(readFileSync(`dist/${SKILL_MANIFEST}`, "utf8")).filter((s) => s.indexed);
  if (!topSkills.length) throw new Error("No indexable skill pages. Refusing to publish an empty skill sitemap.");

  // 1. sitemap-static.xml
  const staticEntries = [
    ...homeEntries(today),
    `  <url>
    <loc>${SITE}/about/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>`,
    `  <url>
    <loc>${SITE}/ai-info/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`,
    `  <url>
    <loc>${SITE}/contact/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`,
    `  <url>
    <loc>${SITE}/privacy/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.4</priority>
  </url>`,
    `  <url>
    <loc>${SITE}/terms/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.4</priority>
  </url>`,
    `  <url>
    <loc>${SITE}/enterprise/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>`,
    `  <url>
    <loc>${SITE}/verified-creator/apply/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>`,
    // Indexable and linked from every page, but in no sitemap until the OpenSEO audit of
    // 2026-11-20 listed them (/analyzer/ is the free security check, the site's main tool).
    `  <url>
    <loc>${SITE}/analyzer/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>`,
    `  <url>
    <loc>${SITE}/submit/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`,
  ];
  writeFileSync("dist/sitemap-static.xml", wrapUrlsetI18n(staticEntries));
  console.log(`sitemap-static.xml: ${staticEntries.length} URLs`);

  // 2. sitemap-categories.xml — derive categories from actual data (no hardcoded list)
  const catSkillsMap = new Map();
  for (const s of allSkills) {
    if (!s.category) continue;
    let arr = catSkillsMap.get(s.category);
    if (!arr) { arr = []; catSkillsMap.set(s.category, arr); }
    arr.push(s);
  }
  // Same cut as generate-skill-pages.mjs: categories under MIN_CATEGORY_INDEX ship noindex, so they
  // stay out of here. Since 2026-12-23 that is every category, and this file is an empty urlset.
  const catsWithSkills = [...catSkillsMap].filter(([, arr]) => arr.length >= MIN_CATEGORY_INDEX).map(([cat]) => cat);
  // Real lastmod = newest last_commit_at among the top-20 displayed skills (matches CollectionPage.dateModified).
  const catLastmod = (cat) => {
    const arr = (catSkillsMap.get(cat) || []).slice().sort((a, b) => (b.stars || 0) - (a.stars || 0)).slice(0, 20);
    return arr
      .map((s) => (typeof s.last_commit_at === "string" ? s.last_commit_at.slice(0, 10) : ""))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
      .at(-1) || null;
  };
  const catEntries = catsWithSkills.map((cat) => `  <url>
    <loc>${SITE}/category/${cat}/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.85</priority>${lastmodLine(catLastmod(cat))}
  </url>`);
  writeFileSync("dist/sitemap-categories.xml", wrapUrlset(catEntries));
  // Hub pages (categories, /best/ scenarios and their Chinese twins, /compare/) also go into
  // sitemap-top.xml. Google never read sitemap-categories / -scenarios / -comparisons, not
  // through the index since March and not when submitted on their own (10-16, 10-17: pending,
  // while sitemap-top was read within a second both times). The three files stay so their
  // submissions do not turn into 404s; listing a URL in two sitemaps is allowed.
  // Checked again 2026-12-25: Search Console still shows the three as pending, and under the
  // index it lists only static, blog, book and daily. The edge log (since 11-27) has one day
  // with a verified Googlebot fetch for each of the three, against 22 days for sitemap-top.
  const hubEntries = [...catEntries];
  console.log(`sitemap-categories.xml: ${catsWithSkills.length} URLs (derived from data)`);

  // 3. sitemap-top.xml is assembled after the hub pages are known.
  const topEntries = buildUrlEntries(topSkills);
  // Incremental builds may still have these withdrawn files.
  for (const file of ["sitemap-mid.xml", "sitemap-audit.xml"]) rmSync(`dist/${file}`, { force: true });

  // 5. sitemap-scenarios.xml — scenario landing pages (/best/{slug}/)
  let scenarioCount = 0;
  try {
    // Retired scenarios carry noindex; submitting them would ask Google to
    // prioritise pages we have just told it not to index. Read the same source
    // of truth the page generator uses rather than re-deriving the list.
    const retiredSlugs = new Set(
      JSON.parse(
        readFileSync(new URL("./scenario-keywords.json", import.meta.url), "utf-8"),
      ).filter((s) => s.retired).map((s) => s.slug),
    );
    const scenarioSlugs = readdirSync("dist/best");
    const modified = readModified();
    const roleEntries = [];
    if (existsSync("dist/for/index.html")) {
      const roleDate = (path) => {
        try {
          const html = readFileSync(`dist${path}index.html`, "utf-8");
          const m = html.match(/"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})"/);
          return m ? m[1] : null;
        } catch {
          return null;
        }
      };
      roleEntries.push(`  <url>
    <loc>${SITE}/for/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.85</priority>${lastmodLine(roleDate("/for/"))}
  </url>`);
      for (const slug of readdirSync("dist/for").filter((s) => !s.includes(".") && existsSync(`dist/for/${s}/index.html`))) {
        roleEntries.push(`  <url>
    <loc>${SITE}/for/${slug}/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.85</priority>${lastmodLine(roleDate(`/for/${slug}/`))}
  </url>`);
      }
    }
    // Files (index.html, modified.json, dotfiles) sit next to the page directories.
    const scenarioEntries = [
      ...bestHubEntries(today),
      ...scenarioSlugs
        .filter((slug) => !slug.includes(".") && slug !== "zh"
                          && !retiredSlugs.has(slug) && !isRedirectStub(`/best/${slug}/`))
        .flatMap((slug) => scenarioEntriesFor(slug, today, modified)),
      ...roleEntries,
    ];
    writeFileSync("dist/sitemap-scenarios.xml", wrapUrlsetI18n(scenarioEntries));
    hubEntries.push(...scenarioEntries);
    scenarioCount = scenarioEntries.length;
    console.log(`sitemap-scenarios.xml: ${scenarioCount} URLs (incl. ${roleEntries.length} /for/ role stacks)`);
  } catch {
    console.log("sitemap-scenarios.xml: skipped (no dist/best/ directory)");
  }

  // 6b. sitemap-book.xml — Blue Book index + chapter pages
  let bookCount = 0;
  try {
    const { readdirSync: rds, existsSync: exs } = await import("fs");
    if (exs("dist/book")) {
      const bookEntries = [];
      // Index page first
      bookEntries.push(`  <url>
    <loc>${SITE}/book/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.85</priority>${lastmodLine(declaredDate(`/book/`, today))}
  </url>`);
      // Chapter pages
      const chapterSlugs = rds("dist/book").filter(
        (slug) => !slug.startsWith(".") && slug !== "index.html" && slug !== "assets",
      );
      for (const slug of chapterSlugs) {
        bookEntries.push(`  <url>
    <loc>${SITE}/book/${slug}/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.80</priority>${lastmodLine(declaredDate(`/book/${slug}/`, today))}
  </url>`);
      }
      writeFileSync("dist/sitemap-book.xml", wrapUrlset(bookEntries));
      bookCount = bookEntries.length;
      console.log(`sitemap-book.xml: ${bookCount} URLs`);
    }
  } catch (e) {
    console.log(`sitemap-book.xml: skipped (${e.message})`);
  }

  // 6c. sitemap-blog.xml — blog index + posts (EN + zh). Blog was previously
  // absent from the sitemap entirely, so Google had no pointer to /blog/ posts.
  let blogCount = 0;
  try {
    const { readdirSync: rdb, existsSync: exb } = await import("fs");
    if (exb("dist/blog")) {
      const blogEntries = [];
      // When a post has a zh twin, emit reciprocal hreflang alternates on BOTH
      // URLs (en↔zh + x-default→en) so Google serves the right language.
      const addPair = (enPath, zhPath, priority) => {
        const alts =
          zhPath &&
          `
    <xhtml:link rel="alternate" hreflang="en" href="${SITE}${enPath}"/>
    <xhtml:link rel="alternate" hreflang="zh" href="${SITE}${zhPath}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${enPath}"/>`;
        blogEntries.push(`  <url>
    <loc>${SITE}${enPath}</loc>
    <changefreq>monthly</changefreq>
    <priority>${priority}</priority>${lastmodLine(declaredDate(enPath, today))}${alts || ""}
  </url>`);
        if (zhPath) {
          blogEntries.push(`  <url>
    <loc>${SITE}${zhPath}</loc>
    <changefreq>monthly</changefreq>
    <priority>${(Number(priority) - 0.2).toFixed(1)}</priority>${lastmodLine(declaredDate(zhPath, today))}${alts}
  </url>`);
        }
      };
      addPair("/blog/", "/blog/zh/", "0.8"); // index has a zh twin
      const slugs = rdb("dist/blog").filter((s) => !s.startsWith(".") && s !== "index.html" && s !== "zh");
      for (const slug of slugs) {
        const zh = exb(`dist/blog/${slug}/zh/index.html`) ? `/blog/${slug}/zh/` : null;
        addPair(`/blog/${slug}/`, zh, "0.8");
      }
      writeFileSync("dist/sitemap-blog.xml", wrapUrlsetI18n(blogEntries));
      blogCount = blogEntries.length;
      console.log(`sitemap-blog.xml: ${blogCount} URLs`);
    }
  } catch (e) {
    console.log(`sitemap-blog.xml: skipped (${e.message})`);
  }

  // 6a. Author pages are deliberately NOT in the sitemap.
  //
  // 90-day GSC measurement (2026-08-16): 500 submitted author URLs produced 26
  // clicks — 0.052 clicks per submitted URL, against 10.2 for the 85 /best/
  // scenario pages. That is a 196x gap, and the budget is finite: URL
  // inspection showed /best/security-audit/ (37 internal links) and
  // /best/mcp-browser/ (39) as "unknown to Google, never crawled", while
  // /best/telegram-bot/ with 3 links is indexed and earning 9,548 impressions.
  // Internal linking had no explanatory power — the pages Google never reached
  // simply lost the crawl-budget auction, and author pages were bidding.
  //
  // This was already tightened once (2026-04-29, 500 → stars>=1000 or >=5
  // skills) and the return stayed flat, which is the signal that the problem is
  // the page type, not the threshold.
  //
  // The pages STAY: they are the creator-flywheel surface, every master/org has
  // a shareable URL, skill pages link to them, and they remain crawlable. Only
  // the "crawl these first" request is withdrawn. Restore by reinstating this
  // block and the sitemapFiles.push below.
  const authorCount = 0;
  // A stale file from an earlier build would keep being served and counted;
  // drop it explicitly rather than relying on dist/ being clean.
  if (existsSync("dist/sitemap-authors.xml")) {
    rmSync("dist/sitemap-authors.xml");
    console.log("sitemap-authors.xml: removed (withdrawn from sitemap)");
  }

  // 6. sitemap-comparisons.xml — comparison landing pages (/compare/{slug}/)
  // Comparison pages are pure static HTML (no SPA shell build-date stamp); their JSON-LD
  // dateModified is the real newest last_commit_at of the compared repos, so keep today too.
  const staticDateModified = (path) => {
    try {
      const html = readFileSync(`dist${path}index.html`, "utf-8");
      const dates = [...html.matchAll(/"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]);
      return dates.sort().at(-1) || null;
    } catch {
      return null;
    }
  };
  let comparisonCount = 0;
  try {
    const compareSlugs = readdirSync("dist/compare");
    const comparisonEntries = compareSlugs
      .filter((slug) => !slug.startsWith(".") && slug !== "index.html")
      .map((slug) => `  <url>
    <loc>${SITE}/compare/${slug}/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.80</priority>${lastmodLine(staticDateModified(`/compare/${slug}/`))}
  </url>`);
    // Also add the /compare/ index page
    comparisonEntries.unshift(`  <url>
    <loc>${SITE}/compare/</loc>
    <changefreq>weekly</changefreq>
    <priority>0.85</priority>${lastmodLine(staticDateModified(`/compare/`))}
  </url>`);
    writeFileSync("dist/sitemap-comparisons.xml", wrapUrlset(comparisonEntries));
    hubEntries.push(...comparisonEntries);
    comparisonCount = comparisonEntries.length;
    console.log(`sitemap-comparisons.xml: ${comparisonCount} URLs`);
  } catch {
    console.log("sitemap-comparisons.xml: skipped (no dist/compare/ directory)");
  }

  const stats = statsEntries(today);
  hubEntries.push(...stats);
  if (stats.length) console.log(`/stats/: ${stats.length} URLs into sitemap-top.xml`);
  for (const path of ARTICLE_PATHS) {
    const entries = articleEntries(path, today);
    hubEntries.push(...entries);
    if (entries.length) console.log(`${path}: into sitemap-top.xml`);
  }
  // /pro/, the Pro offer page, indexable from 2026-12-11. Before that it was a noindex member-tool
  // page, and URL Inspection still answered "URL is unknown to Google" on 2026-12-10.
  hubEntries.push(`  <url>
    <loc>${SITE}/pro/</loc>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>`);

  // 6b-bis. sitemap-top.xml: hub pages first, then indexable skills. The i18n wrapper
  // declares the xhtml namespace the scenario entries' hreflang links need.
  const subSkills = subSkillEntries();
  writeFileSync("dist/sitemap-top.xml", wrapUrlsetI18n([...hubEntries, ...topEntries, ...subSkills]));
  console.log(`sitemap-top.xml: ${hubEntries.length} hub + ${topSkills.length} skill + ${subSkills.length} sub-skill URLs`);

  // 7. sitemap.xml (index) — only top-tier to conserve crawl budget
  // An empty urlset has no place in the index. Every category page is noindex since 2026-12-23, so
  // sitemap-categories.xml lists nothing; the file itself is still written (see above), so the
  // submission Search Console holds for it does not turn into a 404.
  const sitemapFiles = [
    "sitemap-static.xml",
    ...(catsWithSkills.length > 0 ? ["sitemap-categories.xml"] : []),
    "sitemap-top.xml",
  ];
  if (scenarioCount > 0) {
    sitemapFiles.push("sitemap-scenarios.xml");
  }
  if (comparisonCount > 0) {
    sitemapFiles.push("sitemap-comparisons.xml");
  }
  if (authorCount > 0) {
  // (author sitemap withdrawn — see 6a)
  }
  if (bookCount > 0) {
    sitemapFiles.push("sitemap-book.xml");
  }
  if (blogCount > 0) {
    sitemapFiles.push("sitemap-blog.xml");
  }
  if (existsSync("dist/sitemap-daily.xml")) {
    sitemapFiles.push("sitemap-daily.xml");
  }
  // Each sub-sitemap is dated by its newest URL, read back from what was just written.
  writeFileSync("dist/sitemap.xml", buildSitemapIndex(SITE, sitemapFiles, (f) => readFileSync(`dist/${f}`, "utf-8")));
  console.log(`\nsitemap.xml (index): ${sitemapFiles.length} sub-sitemaps`);

  // Hub URLs appear in more than one file. Count distinct submitted URLs.
  const submitted = new Set();
  for (const file of sitemapFiles) {
    const xml = readFileSync(`dist/${file}`, "utf8");
    for (const [, loc] of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) submitted.add(loc);
  }
  console.log(`Total distinct sitemap URLs: ${submitted.size}`);
  appendWithdrawn(submitted);
}

main().catch((err) => {
  // Fail LOUD. The build chains with `&&`, so a non-zero exit stops the build
  // and keeps the previous good deploy — the opposite of the old
  // `.catch(console.error)`, which printed the error, exited 0, and let a broken
  // or stale sitemap ship as if the build had succeeded.
  console.error(err);
  process.exit(1);
});
