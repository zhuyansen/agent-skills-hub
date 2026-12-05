/**
 * A tested page shows two star counts for the same repo: today's at the top, the test day's in the test
 * section. Both say which they are (2026-12-05: ppt-master ★82.4k at the top, ★57,780 in the test, unlabelled).
 *
 * Run: node --test scripts/scenario-stars.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { allRuns, runsFor, runsSectionHtml } from "./scenario-runs.mjs";
import { quickPickHtml } from "./scenario-answer.mjs";
import { todayStars, testDayStars, withStarLabel } from "./scenario-stars.mjs";

test("labels read the same in both languages", () => {
  assert.deepEqual(todayStars("82.4k"), ["★ 82.4k today", "今日 ★ 82.4k"]);
  assert.deepEqual(testDayStars(57780, "2026-10-07"), ["★ 57,780 on test day, 2026-10-07", "★ 57,780（实测当天 2026-10-07）"]);
  assert.deepEqual(withStarLabel(["Skill", "Skill"]), ["Skill · ★ on test day", "Skill（★ 为实测当天）"]);
});

test("every test section labels its star counts as the test day's", () => {
  for (const [key, run] of Object.entries(allRuns())) {
    const html = runsSectionHtml({ ...run, passages: [] });
    const counts = (html.match(/★ [\d,]+/g) || []).length;
    if (!counts) continue;
    assert.match(html, /★ on test day/, `${key}: star counts without a label`);
    for (const p of run.verdict?.picks || []) {
      const r = run.runs[p.repo] || {};
      assert.ok(html.includes(testDayStars(r.stars, r.date || run.date)[0]), `${key}: pick ${p.repo} unlabelled`);
    }
  }
});

test("the summary of a tested page says its count is today's", () => {
  const run = runsFor("ppt-presentation");
  const pick = run.verdict.picks[0].repo;
  const skills = [{ repo_full_name: pick, repo_name: pick.split("/")[1], stars: 82400, security_grade: "safe" }];
  const html = quickPickHtml({ zhTitle: "PPT" }, skills, 288, "PPT skills", run.verdict, 32);
  assert.match(html, /data-en="[^"]*★ 82\.4k today/);
  assert.match(html, /data-zh="[^"]*今日 ★ 82\.4k/);
  assert.match(runsSectionHtml(run), /★ 57,780 on test day, 2026-10-07/);
});

test("a page without a test keeps its plain count", () => {
  const skills = [{ repo_full_name: "a/b", repo_name: "b", stars: 1200, security_grade: "safe" }];
  const html = quickPickHtml({ zhTitle: "X" }, skills, 10, "X tools");
  assert.doesNotMatch(html, /today|今日/);
});
