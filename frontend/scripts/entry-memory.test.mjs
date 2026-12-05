// node --test scripts/entry-memory.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { createEntryMemory } from "../src/lib/entryMemory.mjs";

test("an entry gets back what was written for it", () => {
  const memory = createEntryMemory();
  memory.set("a", 2600);
  memory.set("b", 0);
  assert.equal(memory.get("a"), 2600);
  assert.equal(memory.get("b"), 0, "the top of the page is a position too");
});

test("an entry nothing was written for reads as null", () => {
  assert.equal(createEntryMemory().get("default"), null);
});

test("the newest write wins", () => {
  const memory = createEntryMemory();
  memory.set("a", 100);
  memory.set("a", 300);
  assert.equal(memory.get("a"), 300);
  assert.equal(memory.size, 1);
});

test("past the limit, the entry written longest ago is dropped", () => {
  const memory = createEntryMemory(2);
  memory.set("a", 1);
  memory.set("b", 2);
  memory.set("a", 3); // written again, so b is now the oldest
  memory.set("c", 4);
  assert.equal(memory.get("b"), null);
  assert.equal(memory.get("a"), 3);
  assert.equal(memory.get("c"), 4);
  assert.equal(memory.size, 2);
});
