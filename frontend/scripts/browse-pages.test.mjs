import { test } from "node:test";
import assert from "node:assert/strict";
import { BROWSE_PATH, hubHtml, letterOf, listHtml, pagePath, paginate } from "./browse-pages.mjs";

const links = (html, base) => [...html.matchAll(new RegExp(`href="${base}([^"]+)/"`, "g"))].map((m) => m[1]);

test("pages are filed under the first character of owner/repo", () => {
  assert.equal(letterOf("Anthropics/skills"), "a");
  assert.equal(letterOf("0xJacky/nginx-ui"), "0-9");
  assert.equal(letterOf("_x/y"), "other");
  assert.equal(pagePath("skills", "a", 1), "/browse/skills/a/");
  assert.equal(pagePath("audits", "0-9", 3), "/browse/audits/0-9/3/");
});

test("a letter is cut into pages of the given size, A–Z regardless of case", () => {
  const names = ["b/x", "a/z", "A/y", "a/b", "9/q", "c/1"];
  const pages = paginate("skills", names, 2);
  assert.deepEqual(pages.map((p) => [p.letter, p.n, p.of, p.start, p.names]), [
    ["0-9", 1, 1, 1, ["9/q"]],
    ["a", 1, 2, 1, ["a/b", "A/y"]],
    ["a", 2, 2, 3, ["a/z"]],
    ["b", 1, 1, 1, ["b/x"]],
    ["c", 1, 1, 1, ["c/1"]],
  ]);
  assert.deepEqual(pages.map((p) => p.path), ["/browse/skills/0-9/", "/browse/skills/a/", "/browse/skills/a/2/", "/browse/skills/b/", "/browse/skills/c/"]);
});

test("every name is linked exactly once across the pages", () => {
  const names = Array.from({ length: 1234 }, (_, i) => `${"abc"[i % 3]}owner${i}/repo-${i}`);
  const pages = paginate("audits", names);
  const linked = pages.flatMap((p) => links(listHtml(p, pages), "/audit/"));
  assert.equal(linked.length, names.length);
  assert.deepEqual([...linked].sort(), [...names].sort());
  assert.ok(pages.every((p) => p.names.length <= 500));
});

test("a listing page is noindex, follow, canonical to itself and chained to its neighbours", () => {
  const pages = paginate("skills", Array.from({ length: 1001 }, (_, i) => `a${String(i).padStart(4, "0")}/r`));
  const html = listHtml(pages[1], pages);
  assert.match(html, /<meta name="robots" content="noindex, follow" \/>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/agentskillshub\.top\/browse\/skills\/a\/2\/" \/>/);
  assert.match(html, /<link rel="prev" href="https:\/\/agentskillshub\.top\/browse\/skills\/a\/" \/>/);
  assert.match(html, /<link rel="next" href="https:\/\/agentskillshub\.top\/browse\/skills\/a\/3\/" \/>/);
  assert.match(html, /<ol start="501"/);
  assert.match(html, /<title>Skill pages A, page 2 of 3 \| Agent Skills Hub<\/title>/);
  assert.ok(!html.includes("/assets/"), "no SPA bundle");
});

test("the hub links the first page of every letter in both sections with its count", () => {
  const skills = paginate("skills", ["a/1", "a/2", "b/1"], 1);
  const audits = paginate("audits", ["z/1"]);
  const html = hubHtml({ skills, audits });
  assert.match(html, /<meta name="robots" content="noindex, follow" \/>/);
  assert.match(html, new RegExp(`<link rel="canonical" href="https://agentskillshub.top${BROWSE_PATH}" />`));
  assert.ok(html.includes('id="skills"') && html.includes('id="audits"'));
  assert.ok(html.includes('href="/browse/skills/a/"') && html.includes("(2)"));
  assert.ok(!html.includes('href="/browse/skills/a/2/"'), "later pages are reached from the letter page");
  assert.ok(html.includes('href="/browse/audits/z/"'));
});

test("names are escaped in links and text", () => {
  const pages = paginate("skills", ['a/"x<y'], 10);
  const html = listHtml(pages[0], pages);
  assert.ok(html.includes("a/&quot;x&lt;y"));
  assert.ok(!html.includes('a/"x<y'));
});

test("the /browse/ hub renders the 4-tab explorer (use-case, role, output, agent) with all panels in static HTML", () => {
  const html = hubHtml({ skills: paginate("skills", ["a/1"]), audits: paginate("audits", ["b/1"]) });
  for (const id of ["use-case", "role", "output", "agent"]) {
    assert.ok(html.includes(`data-tab="${id}"`), `tab button ${id}`);
    assert.ok(html.includes(`data-panel="${id}"`), `tab panel ${id}`);
  }
  assert.ok(html.includes('href="/for/content-creator/"'));
  assert.ok(html.includes('href="/for/designer/"'));
  assert.ok(html.includes('href="/for/researcher/"'));
  assert.ok(html.includes('href="/for/indie-hacker/"'));
  assert.ok(html.includes('href="/best/claude-video-skills/"'));
  assert.ok(!html.includes("/assets/"), "no SPA bundle on /browse/");
});


test("every browse page carries the site header, the shared stylesheet and the footer", () => {
  const skills = paginate("skills", ["acme/one", "acme/two"]);
  const audits = paginate("audits", ["acme/one"]);
  for (const html of [hubHtml({ skills, audits }), listHtml(skills[0], skills)]) {
    assert.match(html, /<link rel="stylesheet" href="\/best-pages\.css" \/>/);
    assert.match(html, /<header id="site-header" class="bp-header">/);
    assert.match(html, /<footer [^>]*>[\s\S]*href="\/for\/"[\s\S]*<\/footer>/);
    assert.equal((html.match(/id="lang-toggle"/g) || []).length, 1, "one language toggle, from the shared header");
  }
});

test("the explorer cannot push a phone screen sideways and card text is not clipped", () => {
  const html = hubHtml({ skills: paginate("skills", ["acme/one"]), audits: paginate("audits", ["acme/one"]) });
  // a grid item's minimum width is its content unless the track says minmax(0, …)
  assert.match(html, /\.bx-wrap\{display:grid;grid-template-columns:196px minmax\(0,1fr\)/);
  assert.match(html, /@media \(max-width:720px\)\{\.bx-wrap\{grid-template-columns:minmax\(0,1fr\)\}/);
  // overflow rules do nothing on an inline <span>: the description has to be a block
  assert.match(html, /\.bx-card-desc\{display:block;/);
  assert.ok(!/\.bx-card-desc\{[^}]*white-space:nowrap/.test(html));
});
