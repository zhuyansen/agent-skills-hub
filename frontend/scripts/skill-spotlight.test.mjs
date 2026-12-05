import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SKILL_SPOTLIGHTS, spotlightFor, spotlightHtml } from "./skill-spotlight.mjs";

const SCENARIOS = JSON.parse(readFileSync(new URL("./scenario-keywords.json", import.meta.url), "utf8"));
const LIVE_SLUGS = new Set(SCENARIOS.filter((s) => !s.retired).map((s) => s.slug));

test("spotlightFor resolves case-insensitively and returns null for non-spotlight repos", () => {
  assert.ok(spotlightFor("Heydamir/Unslop"));
  assert.ok(spotlightFor("ZJU-REAL/Easel"));
  assert.equal(spotlightFor("unknown/repo"), null);
});

test("every spotlight points to a live /best/ guide and valid trailing-slash links", () => {
  for (const [repo, entry] of Object.entries(SKILL_SPOTLIGHTS)) {
    assert.ok(LIVE_SLUGS.has(entry.guide.slug), `${repo}: guide ${entry.guide.slug} is not live`);
    const en = spotlightHtml(repo, "en");
    const zh = spotlightHtml(repo, "zh");
    assert.match(en, new RegExp(`href="/best/${entry.guide.slug}/"`));
    assert.match(zh, new RegExp(`href="/best/${entry.guide.slug}/zh/"`));
    assert.ok(en.includes(entry.author), `${repo}: missing author ${entry.author} in EN`);
    assert.ok(zh.includes(entry.author), `${repo}: missing author ${entry.author} in ZH`);
    for (const alt of entry.alternatives || []) {
      assert.ok(en.includes(`href="/skill/${alt.repo}/"`), `${repo}: missing alt link ${alt.repo}`);
    }
  }
});
