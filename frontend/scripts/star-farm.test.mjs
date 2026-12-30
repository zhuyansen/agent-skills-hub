/**
 * scripts/star-farm.mjs: the bought-stars rule the pages share with the daily Top 10.
 *
 * Run: node --test scripts/star-farm.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STAR_FARM_MIN_STARS, looksStarFarmed } from "./star-farm.mjs";

const row = (stars, forks) => ({ repo_full_name: "owner/repo", stars, forks });

test("100 stars or more and not one fork looks star-farmed", () => {
  assert.equal(looksStarFarmed(row(STAR_FARM_MIN_STARS, 0)), true);
  assert.equal(looksStarFarmed(row(612, 0)), true); // Cli-red/autogen on 2026-12-30
});

test("one fork, or fewer stars, does not", () => {
  assert.equal(looksStarFarmed(row(9000, 1)), false);
  assert.equal(looksStarFarmed(row(STAR_FARM_MIN_STARS - 1, 0)), false);
});

test("a row that does not carry its fork or star count never counts", () => {
  for (const forks of [undefined, null]) assert.equal(looksStarFarmed(row(9000, forks)), false);
  assert.equal(looksStarFarmed({ repo_full_name: "owner/repo", forks: 0 }), false);
});

test("the daily Top 10 rejects at the same number of stars", () => {
  const report = readFileSync(new URL("../../ops/daily_skills_report.py", import.meta.url), "utf8");
  assert.match(report, new RegExp(`c\\["stars"\\] >= ${STAR_FARM_MIN_STARS} and forks == 0`));
});
