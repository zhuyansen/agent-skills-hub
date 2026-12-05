import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { FOR_PATH, ROLE_STACKS, combinedInstallSnippet, roleHubHtml, rolePageHtml } from "./role-stacks.mjs";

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
