/**
 * "Last reviewed" is never older than the test the page shows (2026-12-05: hooks, code-review, ai-design, obsidian
 * and skill-management-tools said 10-08/10-09 above tests run on 10-09/10-10; seo-tools 10-17 above 11-11), and
 * every tested page carries the author box, with or without a method section (3d-mcp had none).
 *
 * Run: node --test scripts/scenario-reviewed.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { methodHtml, methodLd, reviewedOn, testAuthorHtml, hasMethod } from "./scenario-method.mjs";
import { allRuns, extraRunsFor, lastTestDate, runsFor } from "./scenario-runs.mjs";
import { kindsFor } from "./scenario-kinds.mjs";

const SCENARIOS = JSON.parse(readFileSync(new URL("./scenario-keywords.json", import.meta.url), "utf-8"));

test("the review date is the later of the hand-set date and the last test", () => {
  assert.equal(reviewedOn("2026-10-08", "2026-10-10"), "2026-10-10");
  assert.equal(reviewedOn("2026-11-27", "2026-11-08"), "2026-11-27");
  assert.equal(reviewedOn("2026-10-08", ""), "2026-10-08");
});

test("the last test counts entries added after the main run", () => {
  assert.equal(lastTestDate([runsFor("ppt-presentation")]), "2026-11-01");
  assert.equal(lastTestDate([runsFor("anti-slop"), ...extraRunsFor("anti-slop")]), "2026-11-08");
  assert.equal(lastTestDate([null]), "");
});

test("no tested page says it was last reviewed before its test", () => {
  const tested = new Set(Object.entries(allRuns()).map(([key, run]) => run.page || key));
  for (const sc of SCENARIOS.filter((s) => tested.has(s.slug))) {
    const testedOn = lastTestDate([runsFor(sc.slug), ...extraRunsFor(sc.slug)]);
    const kinds = kindsFor(sc.slug);
    if (!hasMethod(sc, kinds)) {
      assert.match(testAuthorHtml(testedOn), new RegExp(`Jason Zhu[\\s\\S]*Last reviewed ${testedOn}`), `${sc.slug}: no author box`);
      continue;
    }
    const shown = methodHtml(sc, [], kinds, testedOn).match(/Last reviewed (\d{4}-\d{2}-\d{2})/)[1];
    assert.ok(shown >= testedOn, `${sc.slug}: last reviewed ${shown}, tested ${testedOn}`);
    assert.match(methodLd(sc, "https://agentskillshub.top/best/x/", testedOn), new RegExp(`"lastReviewed":"${shown}"`));
  }
});

test("no author box without a test date", () => {
  assert.equal(testAuthorHtml(""), "");
});
