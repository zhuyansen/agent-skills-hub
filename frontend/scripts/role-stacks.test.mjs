import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { FOR_PATH, ROLE_STACKS, combinedInstallSnippet, guideTag, roleHubHtml, rolePageHtml } from "./role-stacks.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const LIVE_SCENARIOS = new Set(
  JSON.parse(readFileSync(join(__dirname, "scenario-keywords.json"), "utf-8"))
    .filter((s) => !s.retired)
    .map((s) => s.slug),
);
const BROWSE_EXPLORER = JSON.parse(
  readFileSync(join(__dirname, "../src/data/browseExplorer.json"), "utf-8"),
);

test("every role stack has 5 verified SAFE steps and points only to live /best/ guides", () => {
  assert.equal(ROLE_STACKS.length, 4);
  for (const role of ROLE_STACKS) {
    assert.equal(role.steps.length, 5, `${role.slug} should have 5 workflow stages`);
    const repos = new Set();
    for (const step of role.steps) {
      assert.match(step.repo, /^[^/\s]+\/[^/\s]+$/, `valid owner/repo for ${step.repo}`);
      assert.equal(step.grade, "safe", `${step.repo} must be verified SAFE`);
      assert.ok(!repos.has(step.repo.toLowerCase()), `no duplicate repo in ${role.slug}`);
      repos.add(step.repo.toLowerCase());
      assert.ok(LIVE_SCENARIOS.has(step.guideSlug), `${role.slug} guideSlug /best/${step.guideSlug}/ must be live`);
    }
    for (const extra of role.extraGuides) {
      assert.ok(LIVE_SCENARIOS.has(extra), `${role.slug} extraGuide /best/${extra}/ must be live`);
    }
  }
});

test("rolePageHtml emits canonical, valid JSON-LD, bilingual attrs, live stats override, and copyable install block", () => {
  const creator = ROLE_STACKS.find((r) => r.slug === "content-creator");
  const liveStats = new Map([["blader/humanizer", { stars: 81234, security_grade: "safe" }]]);
  const html = rolePageHtml(creator, liveStats);

  assert.ok(!/noindex/i.test(html), "role stack pages must be indexable");
  assert.match(html, /<link rel="canonical" href="https:\/\/agentskillshub\.top\/for\/content-creator\/" \/>/);
  assert.ok(html.includes('href="/skill/blader/humanizer/"'));
  assert.ok(html.includes('href="/best/anti-slop/"'));
  assert.ok(html.includes("81.2k"), "live Supabase star override should appear");
  assert.ok(html.includes('data-copy-target="stack-install-cmd"'));
  assert.ok(html.includes("git clone https://github.com/blader/humanizer.git ~/.claude/skills/humanizer"));
  assert.ok(combinedInstallSnippet(creator).includes("git clone https://github.com/blader/humanizer.git"));

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, "JSON-LD script present");
  const ld = JSON.parse(ldMatch[1]);
  const types = ld["@graph"].map((n) => n["@type"]);
  assert.deepEqual(types, ["CollectionPage", "BreadcrumbList", "ItemList", "FAQPage"]);
});

test("roleHubHtml lists every role stack with canonical /for/", () => {
  const html = roleHubHtml();
  assert.match(html, new RegExp(`<link rel="canonical" href="https://agentskillshub\\.top${FOR_PATH}" />`));
  for (const role of ROLE_STACKS) {
    assert.ok(html.includes(`href="/for/${role.slug}/"`), `hub links /for/${role.slug}/`);
  }
});

test("browseExplorer.json has 4 tabs and every link resolves to a live /best/, /for/, or /category/ route", () => {
  const roleSlugs = new Set(ROLE_STACKS.map((r) => r.slug));
  assert.deepEqual(
    BROWSE_EXPLORER.tabs.map((t) => t.id),
    ["use-case", "role", "output", "agent"],
  );
  for (const tab of BROWSE_EXPLORER.tabs) {
    assert.ok(tab.items.length >= 6, `${tab.id} should have at least 6 items`);
    for (const item of tab.items) {
      assert.ok(item.href.startsWith("/") && item.href.endsWith("/"), `trailing slash on ${item.href}`);
      if (item.href.startsWith("/best/")) {
        const slug = item.href.slice("/best/".length, -1);
        assert.ok(LIVE_SCENARIOS.has(slug), `${tab.id}/${item.id} links retired or unknown /best/${slug}/`);
      } else if (item.href.startsWith("/for/")) {
        const slug = item.href.slice("/for/".length, -1);
        assert.ok(roleSlugs.has(slug), `${tab.id}/${item.id} links unknown /for/${slug}/`);
      } else {
        assert.ok(item.href.startsWith("/category/"), `unexpected route ${item.href}`);
      }
    }
  }
});

test("role pages apply bp-body and only reference --bp-* CSS tokens defined in best-pages.css", () => {
  const bestCss = readFileSync(join(__dirname, "../public/best-pages.css"), "utf-8");
  const definedTokens = new Set(
    Array.from(bestCss.matchAll(/(--bp-[a-z0-9-]+)\s*:/g), (m) => m[1]),
  );
  assert.ok(definedTokens.size >= 25, "expected best-pages.css to define --bp-* tokens");

  const pages = [
    { name: "/for/", html: roleHubHtml() },
    ...ROLE_STACKS.map((role) => ({ name: `/for/${role.slug}/`, html: rolePageHtml(role) })),
  ];

  for (const { name, html } of pages) {
    assert.ok(
      html.includes('<body class="bp-body">'),
      `${name} must use <body class="bp-body"> so best-pages.css dark/light background & sans-serif typography apply`,
    );
    const usedTokens = new Set(
      Array.from(html.matchAll(/var\(\s*(--bp-[a-z0-9-]+)/g), (m) => m[1]),
    );
    assert.ok(usedTokens.size >= 8, `${name} should use shared --bp-* design tokens`);
    for (const token of usedTokens) {
      assert.ok(
        definedTokens.has(token),
        `${name} references undefined CSS variable ${token} (not found in public/best-pages.css)`,
      );
    }
  }
});


test("related guide links read as the guide's title in both languages, not as a URL path", () => {
  const tag = guideTag("anti-slop");
  assert.match(tag, /href="\/best\/anti-slop\/"/);
  assert.match(tag, /data-en="Humanizer &amp; Anti-Slop Skills"/);
  assert.match(tag, /data-zh="[^"]*去 AI 味[^"]*"/);
  assert.ok(!/>\/best\//.test(tag), "the visible label must not be the path");

  for (const role of ROLE_STACKS) {
    const html = rolePageHtml(role);
    assert.ok(!/class="bp-related-tag"[^>]*>\/best\//.test(html), `${role.slug}: a related tag still shows a raw /best/ path`);
    assert.ok(!html.includes("(/browse/)"), `${role.slug}: visible copy still shows the raw /browse/ path`);
  }
  assert.ok(!roleHubHtml().includes("(/browse/)"));
});

test("an unknown guide slug still links, labelled by its path", () => {
  assert.equal(guideTag("no-such-guide"), '<a href="/best/no-such-guide/" class="bp-related-tag">/best/no-such-guide/</a>');
});

test("the install block puts each step's label on its own comment line", () => {
  const creator = ROLE_STACKS.find((r) => r.slug === "content-creator");
  const lines = combinedInstallSnippet(creator).split("\n");
  const clones = lines.filter((l) => l.startsWith("git clone "));
  assert.equal(clones.length, creator.steps.length);
  for (const line of clones) assert.ok(!line.includes("#"), `a clone line carries a trailing comment: ${line}`);
  assert.ok(lines.includes("# 1. De-slop & Polish Copy"));
});

test("role pages keep the readable-in-both-themes rules they were fixed with", () => {
  const html = rolePageHtml(ROLE_STACKS[0]);
  assert.match(html, /class="rs-pill rs-pill--tone" style="--rs-tone:#[0-9a-f]{6}"/);
  assert.ok(!/class="rs-pill[^"]*" style="[^"]*color:#/.test(html), "the tone pill must not hardcode its text colour inline");
  assert.match(html, /\.rs-hub-meta\{[^}]*color:var\(--bp-text-secondary\)/);
});

test("the tone pill's colour-mix rules are gated, so an older browser keeps the plain pill", () => {
  const html = rolePageHtml(ROLE_STACKS[0]);
  const gated = html.match(/@supports \(color:color-mix\(in srgb,red 50%,blue\)\)\{([\s\S]*?)\n  \}/);
  assert.ok(gated, "color-mix() must sit inside @supports");
  const outside = html.replace(gated[0], "");
  assert.ok(!/color-mix\(/.test(outside), "no color-mix() outside the @supports block");
});

test("no element is nested inside a bilingual node, where the language swap would delete it", () => {
  for (const html of [roleHubHtml(), ...ROLE_STACKS.map((r) => rolePageHtml(r))]) {
    const nested = [...html.matchAll(/<(\w+)[^>]*\sdata-en="[^"]*"[^>]*>([^]*?)<\/\1>/g)].filter((m) => /<\w/.test(m[2]));
    assert.deepEqual(nested.map((m) => m[0].slice(0, 80)), []);
  }
});

// The grade is 44 public rules read against the README and the repository's metadata; no code is
// run or read. /how-we-grade/ says so ("a grade is not an audit"), and these pages must not say more.
const OVERSTATED_GRADE = /security[- ]audited|safe[- ]audited|verified[- ]safe|verified stack|install (?:&amp;|&) audit|安全审计|安全认证/gi;

test("role stack pages call the grade a grade, never an audit, a verification or a certificate", () => {
  const pages = [["/for/", roleHubHtml()], ...ROLE_STACKS.map((r) => [`/for/${r.slug}/`, rolePageHtml(r)])];
  for (const [path, html] of pages) {
    assert.deepEqual([...new Set(html.match(OVERSTATED_GRADE) ?? [])], [], `${path} overstates the grade`);
  }
});

test("the content creator stack's safety answer says what the scan read, and that it is not an audit", () => {
  const creator = ROLE_STACKS.find((r) => r.slug === "content-creator");
  const safety = creator.faqs.find((f) => /SAFE/.test(f.aEn));
  assert.ok(safety, "the stack keeps an answer about the SAFE grade");
  assert.match(safety.aEn, /README/);
  assert.match(safety.aEn, /not an audit/);
  assert.match(safety.aZh, /README/);
  assert.match(safety.aZh, /不是审计/);
});
