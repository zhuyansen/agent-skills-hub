/**
 * scripts/withdrawn-sitemap.mjs: the withdrawn URLs at the end of sitemap-top.xml, and the
 * readers that stop before them.
 *
 * Run: node --test scripts/withdrawn-sitemap.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WITHDRAWN_FILE, WITHDRAWN_MARKER, liveUrlset, withdrawnBlocks, withWithdrawnTail } from "./withdrawn-sitemap.mjs";
import { urlEntries } from "./indexnow-changes.mjs";
import { sample } from "./check-live-pages.mjs";

const SITE = "https://example.test";
const TOP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>${SITE}/best/</loc>
    <lastmod>2026-12-25</lastmod>
  </url>
  <url>
    <loc>${SITE}/skill/kept/one/</loc>
  </url>
</urlset>`;
const LIST = `<?xml version="1.0" encoding="UTF-8"?>
<!-- a note -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/audit/a/b/</loc><lastmod>2026-12-23</lastmod></url>
  <url><loc>${SITE}/skill/cut/one/</loc><lastmod>2026-12-23</lastmod></url>
  <url><loc>${SITE}/skill/kept/one/</loc><lastmod>2026-12-23</lastmod></url>
</urlset>`;
const live = new Set([`${SITE}/best/`, `${SITE}/skill/kept/one/`]);

test("the tail holds the withdrawn URLs with their date, after the marker and inside the urlset", () => {
  const out = withWithdrawnTail(TOP, withdrawnBlocks(LIST, live));
  assert.equal(out.split(WITHDRAWN_MARKER).length, 2);
  assert.ok(out.trimEnd().endsWith("</urlset>"));
  assert.equal((out.match(/<\/urlset>/g) ?? []).length, 1);
  const tail = out.slice(out.indexOf(WITHDRAWN_MARKER));
  assert.ok(tail.includes(`<url><loc>${SITE}/audit/a/b/</loc><lastmod>2026-12-23</lastmod></url>`));
  assert.ok(tail.includes(`${SITE}/skill/cut/one/`));
});

test("a URL that is back in a sitemap as a page to index is not listed as withdrawn", () => {
  const blocks = withdrawnBlocks(LIST, live);
  assert.equal(blocks.length, 2);
  assert.ok(!blocks.join("").includes("/skill/kept/one/"));
  const out = withWithdrawnTail(TOP, blocks);
  assert.equal((out.match(/\/skill\/kept\/one\//g) ?? []).length, 1);
});

test("nothing withdrawn, or no list: the urlset is left as it was", () => {
  assert.equal(withWithdrawnTail(TOP, []), TOP);
  assert.deepEqual(withdrawnBlocks("", live), []);
});

test("the marker comment is one XML comment: no double hyphen inside it", () => {
  const out = withWithdrawnTail(TOP, withdrawnBlocks(LIST, live));
  const comment = out.slice(out.indexOf(WITHDRAWN_MARKER), out.indexOf("-->", out.indexOf(WITHDRAWN_MARKER)));
  assert.ok(!comment.slice(4).includes("--"), comment);
});

test("readers of live pages stop at the marker: the IndexNow diff and the live-page check never see the tail", () => {
  const out = withWithdrawnTail(TOP, withdrawnBlocks(LIST, live));
  assert.equal(liveUrlset(TOP), TOP);
  assert.ok(!liveUrlset(out).includes("/audit/"));
  const entries = urlEntries(out);
  assert.deepEqual(entries, { [`${SITE}/best/`]: "2026-12-25", [`${SITE}/skill/kept/one/`]: null });
  // check-live-pages samples from these same keys.
  assert.deepEqual(sample(Object.keys(entries), 3), [`${SITE}/best/`, `${SITE}/skill/kept/one/`]);
});

test("the list in public/: 8,107 URLs dated 2026-12-23, 157 /daily/ day pages dated 2026-12-25, 858 /skill/ pages dated 2026-12-29, all distinct", () => {
  const xml = readFileSync(new URL(`../public/${WITHDRAWN_FILE}`, import.meta.url), "utf8");
  const blocks = withdrawnBlocks(xml, new Set());
  const locs = blocks.map((block) => block.match(/<loc>([^<]+)<\/loc>/)[1]);
  assert.equal(new Set(locs).size, blocks.length);
  const dated = (day) => locs.filter((loc, i) => blocks[i] === `<url><loc>${loc}</loc><lastmod>${day}</lastmod></url>`);
  // First round, 2026-12-23: cut /skill/, /audit/ redirects, /browse/, /category/.
  assert.equal(dated("2026-12-23").length, 8107);
  // 2026-12-25: the day pages went noindex.
  const dayPage = /^https:\/\/agentskillshub\.top\/daily\/\d{4}-\d{2}-\d{2}\/$/;
  const days = dated("2026-12-25");
  assert.equal(days.length, 157);
  assert.ok(days.every((loc) => dayPage.test(loc)));
  // 2026-12-29: the second /skill/ round raised the search floor.
  const repoPage = /^https:\/\/agentskillshub\.top\/skill\/[\w.-]+\/[\w.-]+\/$/;
  const second = dated("2026-12-29");
  assert.equal(second.length, 858);
  assert.ok(second.every((loc) => repoPage.test(loc)));
  assert.equal(locs.length, 8107 + 157 + 858);
  // The /daily/ index stays a page to index and must never be listed here.
  assert.ok(!locs.includes("https://agentskillshub.top/daily/"));
});

test("a /skill/ page withdrawn in the second round is not in the search snapshot any more", () => {
  // The two files change together: the snapshot loses a repo, the list gains its page.
  const xml = readFileSync(new URL(`../public/${WITHDRAWN_FILE}`, import.meta.url), "utf8");
  const second = [...xml.matchAll(/<loc>https:\/\/agentskillshub\.top\/skill\/([\w.-]+\/[\w.-]+)\/<\/loc><lastmod>2026-12-29<\/lastmod>/g)].map((m) => m[1].toLowerCase());
  const snapshot = new Set(JSON.parse(readFileSync(new URL("./skill-search.json", import.meta.url), "utf8")).repos);
  assert.equal(second.length, 858);
  assert.deepEqual(second.filter((repo) => snapshot.has(repo)), []);
});

test("the tail's note does not date every URL to the first day", () => {
  const out = withWithdrawnTail(TOP, withdrawnBlocks(LIST, live));
  assert.match(out, /<!-- withdrawn-urls: 2 URLs taken out of the index since 2026-12-23, /);
});

test("the Python readers hold the same marker", () => {
  for (const file of ["../../ops/index/index_watch.py", "../../ops/geo/entity_edges.py"]) {
    assert.ok(readFileSync(new URL(file, import.meta.url), "utf8").includes(`"${WITHDRAWN_MARKER}"`), file);
  }
});
