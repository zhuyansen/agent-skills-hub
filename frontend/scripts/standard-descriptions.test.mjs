/**
 * scripts/standard-descriptions.mjs: the 2026-12-01 standard descriptions match ops/geo/brand-facts.json word for
 * word, and /about/ and /ai-info/ carry them.
 *
 * Run: node --test scripts/standard-descriptions.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASH_STANDARD, COMPANY_STANDARD, PERSON_STANDARD } from "./standard-descriptions.mjs";

const ledger = JSON.parse(readFileSync("../ops/geo/brand-facts.json", "utf8")).standard_descriptions;

test("the sentences are the ones in the fact ledger", () => {
  assert.deepEqual({ ...ASH_STANDARD }, ledger.agent_skills_hub);
  assert.deepEqual({ ...PERSON_STANDARD }, ledger.founder);
  assert.deepEqual({ ...COMPANY_STANDARD }, ledger.company);
});

test("no sentence holds a count or a character that would break an HTML attribute", () => {
  for (const { en, zh } of [ASH_STANDARD, PERSON_STANDARD, COMPANY_STANDARD]) {
    for (const s of [en, zh]) {
      assert.doesNotMatch(s, /\d{2,}/);
      assert.doesNotMatch(s, /["<>&]/);
    }
  }
});

test("/about/ and /ai-info/ use them", () => {
  const src = readFileSync("scripts/generate-static-pages.mjs", "utf8");
  assert.equal(src.match(/data-en="\$\{ASH_STANDARD\.en\}" data-zh="\$\{ASH_STANDARD\.zh\}"/g)?.length, 2);
  assert.match(src, /\$\{PERSON_STANDARD\.en\}/);
  assert.match(src, /\$\{PERSON_STANDARD\.zh\}/);
});
