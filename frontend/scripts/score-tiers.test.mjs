/**
 * src/lib/scoreTiers.mjs: the Quality Grade filter's labels and queries come from one table, and
 * the Score badge keeps its own cut-offs (2026-12-05: the labels were typed by hand).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { QUALITY_TIERS, SCORE_TIERS, TIER_LETTERS, tierCondition, tierOf, tierRange } from "../src/lib/scoreTiers.mjs";

test("the filter's queries are the ones it always ran", () => {
  const conditions = TIER_LETTERS.map((t) => tierCondition(t, QUALITY_TIERS, "quality_score"));
  assert.deepEqual(conditions, [
    "quality_score.gte.80",
    "and(quality_score.gte.65,quality_score.lt.80)",
    "and(quality_score.gte.50,quality_score.lt.65)",
    "and(quality_score.gte.35,quality_score.lt.50)",
    "quality_score.lt.35",
  ]);
});

test("the labels say what the queries select", () => {
  assert.deepEqual(TIER_LETTERS.map((t) => tierRange(t, QUALITY_TIERS)), ["≥80", "65–79", "50–64", "35–49", "<35"]);
  assert.deepEqual(TIER_LETTERS.map((t) => tierRange(t, SCORE_TIERS)), ["≥90", "80–89", "60–79", "40–59", "<40"]);
});

test("a quality-70 row is an A on the quality scale and a B on the Score scale", () => {
  assert.equal(tierOf(70, QUALITY_TIERS), "A");
  assert.equal(tierOf(70, SCORE_TIERS), "B");
  assert.deepEqual([94.5, 90, 89.9, 80, 60, 40, 39.9, 0].map((s) => tierOf(s, SCORE_TIERS)), ["S", "S", "A", "A", "B", "C", "D", "D"]);
  assert.deepEqual([84, 80, 79.9, 65, 50, 35, 34.9].map((q) => tierOf(q, QUALITY_TIERS)), ["S", "S", "A", "A", "B", "C", "D"]);
});
