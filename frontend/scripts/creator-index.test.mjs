/**
 * scripts/creator-index.mjs: the creator pages taken out of the index on 2026-12-24.
 *
 * Run: node --test scripts/creator-index.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creatorWithdrawn, WITHDRAWN_CREATORS } from "./creator-index.mjs";

const list = JSON.parse(readFileSync(new URL("./creator-no-demand.json", import.meta.url), "utf8"));

test("the list is 126 lowercase names, sorted, none twice", () => {
  assert.equal(list.names.length, 126);
  assert.equal(WITHDRAWN_CREATORS, 126);
  assert.deepEqual(list.names, [...new Set(list.names)].sort());
  for (const name of list.names) assert.equal(name, name.toLowerCase());
});

test("a listed creator is withdrawn whatever the case of the name", () => {
  const name = list.names[0];
  assert.equal(creatorWithdrawn(name), true);
  assert.equal(creatorWithdrawn(name.toUpperCase()), true);
});

test("creators with search demand, curated ones and anyone new stay indexable", () => {
  // Top creator pages by clicks 09-05..12-04, and the three curated ones left off the list.
  for (const name of ["open-webui", "github", "HKUDS", "zarazhangrui", "lijigang", "steipete", "morluto"]) {
    assert.equal(creatorWithdrawn(name), false, name);
  }
  assert.equal(creatorWithdrawn("someone-who-qualifies-next-month"), false);
  assert.equal(creatorWithdrawn(null), false);
});
