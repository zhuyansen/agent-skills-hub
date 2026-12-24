#!/usr/bin/env node
/**
 * After a deploy: can Google still read and index the pages that matter? Reads the live site, not
 * the build, so it also sees what the edge proxy and GitHub Pages do to a page.
 *
 * Pages checked: KEY_PAGES (the ones that bring the search clicks) plus SAMPLES_PER_SITEMAP URLs of
 * every live sub-sitemap, so each page template is covered without a list to maintain.
 *
 * Errors (exit 1, the job goes red):
 *   - a page does not answer 200, or redirects
 *   - noindex, in a robots meta tag or an X-Robots-Tag header
 *   - the canonical is missing, repeated, or points at another URL
 *   - robots.txt blocks a page for Googlebot, or the sitemap index lists nothing
 * Warnings (exit 0), against the snapshot the previous run left:
 *   - the title changed, the visible text shrank by 40% or more, a JSON-LD type disappeared
 *   - the sitemaps list 20% fewer URLs
 * Not measured (exit 0): timeouts and 401/403/429. Those say our request was not served; they do
 * not say the page is broken for Google. If more than half the pages could not be measured, the
 * run says so and fails, because a green tick would claim a check that did not happen.
 *
 * Run:  node scripts/check-live-pages.mjs <snapshot.json> [<summary.md>]
 * Test: node --test scripts/check-live-pages.test.mjs
 */
import { existsSync, readFileSync, writeFileSync } from "fs";
import { pathToFileURL } from "url";
import { sitemapLocs, urlEntries } from "./indexnow-changes.mjs";

const SITE = "https://agentskillshub.top";
const SAMPLES_PER_SITEMAP = 3;
const FETCH_TIMEOUT_MS = 30_000;
const ATTEMPTS = 3;
const RETRY_WAIT_MS = 20_000;
const CONCURRENCY = 4;
const TEXT_SHRINK = 0.6;
const SITEMAP_SHRINK = 0.8;

/** Most Google clicks 2026-11-01..12-04, plus the pages that sell or explain the site. */
export const KEY_PAGES = [
  "/",
  "/best/claude-video-skills/",
  "/best/animation-skills/",
  "/best/ppt-presentation/",
  "/best/image-generation/",
  "/best/anti-slop/",
  "/best/code-review/",
  "/best/telegram-bot/",
  "/best/ai-design/",
  "/best/codex-skills/",
  "/best/claude-code-skills/",
  "/compare/",
  "/blog/",
  "/analyzer/",
  "/pro/",
  "/about/",
];

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"))?.slice(2).find((v) => v !== undefined) ?? null;

/** What the checks need from one page's HTML. */
export function readPage(html) {
  const live = html.replace(/<!--[\s\S]*?-->/g, "");
  const metas = live.match(/<meta\b[^>]*>/gi) ?? [];
  const links = live.match(/<link\b[^>]*>/gi) ?? [];
  const types = new Set();
  const collect = (node) => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (!node || typeof node !== "object") return;
    for (const type of [node["@type"]].flat()) if (typeof type === "string") types.add(type);
    if (node["@graph"]) collect(node["@graph"]);
  };
  for (const [, json] of live.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      collect(JSON.parse(json));
    } catch {
      types.add("(unreadable JSON-LD)");
    }
  }
  const text = live
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    title: live.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1].trim() ?? "",
    robots: metas.filter((m) => /^(robots|googlebot)$/i.test(attr(m, "name") ?? "")).map((m) => (attr(m, "content") ?? "").toLowerCase()),
    canonicals: links.filter((l) => /(^|\s)canonical(\s|$)/i.test(attr(l, "rel") ?? "")).map((l) => attr(l, "href") ?? ""),
    types: [...types].sort(),
    textLength: text.length,
  };
}

const blocksIndexing = (value) => /(^|[\s,:])(noindex|none)([\s,]|$)/i.test(value);

/** Errors on one page that answered 200. `robotsHeader` is its X-Robots-Tag, or null. */
export function pageErrors(url, page, robotsHeader) {
  const errors = [];
  if (page.robots.some(blocksIndexing)) errors.push(`robots meta says "${page.robots.find(blocksIndexing)}"`);
  // "bingbot: noindex" is not about Google; a bare value or "googlebot:" is.
  const header = (robotsHeader ?? "").split(/,(?=\s*[a-z]+bot\s*:)/i).filter((part) => !/^\s*(?!googlebot\b)[a-z]+bot\s*:/i.test(part));
  if (header.some(blocksIndexing)) errors.push(`X-Robots-Tag says "${robotsHeader}"`);
  if (page.canonicals.length === 0) errors.push("no canonical");
  else if (page.canonicals.length > 1) errors.push(`${page.canonicals.length} canonicals: ${page.canonicals.join(", ")}`);
  else if (page.canonicals[0] !== url) errors.push(`canonical points at ${page.canonicals[0] || "(empty)"}`);
  if (!page.title) errors.push("no title");
  return errors;
}

/** What changed on one page since the last run and deserves a look. */
export function pageWarnings(prev, next) {
  if (!prev) return [];
  const warnings = [];
  if (prev.title !== next.title) warnings.push(`title was "${prev.title}", now "${next.title}"`);
  if (next.textLength < prev.textLength * TEXT_SHRINK) warnings.push(`visible text fell from ${prev.textLength} to ${next.textLength} characters`);
  const lost = prev.types.filter((type) => !next.types.includes(type));
  if (lost.length > 0) warnings.push(`JSON-LD lost ${lost.join(", ")}`);
  return warnings;
}

/**
 * Whether robots.txt lets Googlebot fetch a path: its own group if there is one, else "*"; the
 * longest matching rule wins and Allow wins a tie, as Google documents.
 */
export function googlebotAllowed(robotsTxt, path) {
  const groups = [];
  let current = null;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const [, field, value] = raw.replace(/#.*$/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i) ?? [];
    if (!field) continue;
    if (/^user-agent$/i.test(field)) {
      if (!current || current.closed) groups.push((current = { agents: [], rules: [], closed: false }));
      current.agents.push(value.toLowerCase());
    } else if (current) {
      current.closed = true;
      if (/^(allow|disallow)$/i.test(field) && value) current.rules.push({ allow: /^allow$/i.test(field), value });
    }
  }
  const own = groups.filter((g) => g.agents.includes("googlebot"));
  const rules = (own.length > 0 ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  const matches = rules.filter(({ value }) => {
    const pattern = value.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$$/, "\u0000").replace(/\$/g, "\\$").replace("\u0000", "$");
    return new RegExp(`^${pattern}`).test(path);
  });
  matches.sort((a, b) => b.value.length - a.value.length || Number(b.allow) - Number(a.allow));
  return matches[0]?.allow ?? true;
}

/** `count` URLs spread evenly over a sitemap: the first, the last and the ones between. */
export function sample(urls, count) {
  if (urls.length <= count) return [...urls];
  return Array.from({ length: count }, (_, i) => urls[Math.round((i * (urls.length - 1)) / (count - 1))]);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One URL, retried: { status, html, robotsHeader, location } or { unmeasured }. */
async function get(url) {
  let last;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await wait(RETRY_WAIT_MS);
    try {
      // A fresh query string gets past the CDN copy of the page the deploy just replaced.
      const res = await fetch(`${url}?v=${Date.now()}`, {
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; agentskillshub-deploy-check/1.0; +https://agentskillshub.top)", Accept: "text/html,*/*" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      const html = await res.text();
      if ([401, 403, 429].includes(res.status)) last = { unmeasured: `HTTP ${res.status}` };
      else last = { status: res.status, html, robotsHeader: res.headers.get("x-robots-tag"), location: res.headers.get("location") };
      if (last.status === 200) return last;
    } catch (err) {
      last = { unmeasured: err.name === "TimeoutError" ? "timed out" : err.message };
    }
  }
  return last;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]);
      }
    }),
  );
  return results;
}

async function main(snapshotPath, summaryPath) {
  const prev = existsSync(snapshotPath) ? JSON.parse(readFileSync(snapshotPath, "utf-8")) : null;
  const errors = [];
  const warnings = [];
  const unmeasured = [];

  const robots = await get(`${SITE}/robots.txt`);
  if (robots.unmeasured) unmeasured.push(`/robots.txt: ${robots.unmeasured}`);
  else if (robots.status !== 200) errors.push(`/robots.txt: HTTP ${robots.status}`);

  const index = await get(`${SITE}/sitemap.xml`);
  const subs = index.status === 200 ? sitemapLocs(index.html) : [];
  if (index.unmeasured) unmeasured.push(`/sitemap.xml: ${index.unmeasured}`);
  else if (subs.length === 0) errors.push(`/sitemap.xml: HTTP ${index.status}, lists no sub-sitemaps`);

  const counts = {};
  const sampled = [];
  for (const loc of subs) {
    const name = loc.replace(SITE, "");
    const sub = await get(loc);
    if (sub.unmeasured) unmeasured.push(`${name}: ${sub.unmeasured}`);
    else if (sub.status !== 200) errors.push(`${name}: HTTP ${sub.status}`);
    else {
      const urls = Object.keys(urlEntries(sub.html));
      counts[name] = urls.length;
      sampled.push(...sample(urls, SAMPLES_PER_SITEMAP));
      const before = prev?.counts?.[name];
      if (before && urls.length < before * SITEMAP_SHRINK) warnings.push(`${name}: ${before} URLs before, ${urls.length} now`);
    }
  }

  const urls = [...new Set([...KEY_PAGES.map((path) => SITE + path), ...sampled])];
  const pages = {};
  let measured = 0;
  await mapLimit(urls, CONCURRENCY, async (url) => {
    const path = url.replace(SITE, "");
    const res = await get(url);
    if (res.unmeasured) return unmeasured.push(`${path}: ${res.unmeasured}`);
    measured++;
    if (res.status !== 200) return errors.push(`${path}: HTTP ${res.status}${res.location ? ` to ${res.location}` : ""}`);
    const page = readPage(res.html);
    pages[path] = { title: page.title, types: page.types, textLength: page.textLength };
    const found = pageErrors(url, page, res.robotsHeader);
    if (robots.status === 200 && !googlebotAllowed(robots.html, path)) found.push("robots.txt blocks it for Googlebot");
    errors.push(...found.map((what) => `${path}: ${what}`));
    warnings.push(...pageWarnings(prev?.pages?.[path], page).map((what) => `${path}: ${what}`));
  });
  if (measured * 2 < urls.length) errors.push(`only ${measured} of ${urls.length} pages could be measured; this run proves nothing`);

  // Pages not measured this time keep what the last run saw, so the next one still compares.
  writeFileSync(
    snapshotPath,
    JSON.stringify({ taken: new Date().toISOString(), counts: { ...prev?.counts, ...counts }, pages: { ...prev?.pages, ...pages } }),
  );

  const lines = [
    `${measured} of ${urls.length} pages read (${KEY_PAGES.length} key pages, the rest sampled from ${subs.length} sitemaps). ${prev ? `Compared with ${prev.taken}.` : "No earlier snapshot, so nothing to compare."}`,
    ...[["Errors", errors], ["Changed since the last run", warnings], ["Not measured", unmeasured]].flatMap(([title, items]) =>
      items.length > 0 ? ["", `**${title} (${items.length})**`, ...items.map((item) => `- ${item}`)] : [],
    ),
  ];
  console.log(lines.join("\n"));
  if (summaryPath) writeFileSync(summaryPath, `### Live page check\n\n${lines.join("\n")}\n`, { flag: "a" });
  for (const item of errors) console.log(`::error::${item}`);
  for (const item of [...warnings, ...unmeasured.map((u) => `not measured: ${u}`)].slice(0, 10)) console.log(`::warning::${item}`);
  if (errors.length > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [snapshotPath, summaryPath] = process.argv.slice(2);
  if (!snapshotPath) {
    console.error("usage: node scripts/check-live-pages.mjs <snapshot.json> [<summary.md>]");
    process.exit(2);
  }
  await main(snapshotPath, summaryPath);
}
