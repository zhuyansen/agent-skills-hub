// node --test scripts/entry-memory.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { createEntryMemory, createScrollKeeper, entryKeyOf } from "../src/lib/entryMemory.mjs";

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

test("the entry a tab opened on is \"default\", as the router calls it", () => {
  // What the router leaves in history.state on the first entry, and on later ones.
  assert.equal(entryKeyOf({ idx: 0 }), "default");
  assert.equal(entryKeyOf(null), "default");
  assert.equal(entryKeyOf(undefined), "default");
  assert.equal(entryKeyOf({ usr: null, key: "6dk5o63n", idx: 1 }), "6dk5o63n");
  assert.equal(entryKeyOf({ key: 7 }), "default", "a key that is not the router's");
});

/** One mounted page for `key`, with the memory it shares with the other pages. */
function page(memory = createEntryMemory()) {
  return { memory, keeper: createScrollKeeper(memory) };
}

test("the page a visitor landed on has its position written", () => {
  // The first entry: history.state has no key, useLocation() says "default".
  const { memory, keeper } = page();
  keeper.settle("default", { returning: true, ready: true });
  keeper.record("default", entryKeyOf({ idx: 0 }), 2600);
  assert.equal(memory.get("default"), 2600);
});

test("a page opened by a link writes its position before its rows have loaded", () => {
  const { memory, keeper } = page();
  assert.equal(keeper.settle("a", { returning: false, ready: false }), null, "nothing to put back");
  keeper.record("a", "a", 900);
  assert.equal(memory.get("a"), 900);
});

test("going to another page of the list replaces the position of the one before", () => {
  // Page 2 at 2600, then page 3: the page scrolls to the top while page 3 loads.
  const { memory, keeper } = page();
  keeper.settle("a", { returning: false, ready: true });
  keeper.record("a", "a", 2600);
  keeper.settle("a", { returning: false, ready: false }); // page 3 is loading
  keeper.record("a", "a", 0);
  assert.equal(memory.get("a"), 0);
});

test("a return puts the position back once the page is ready, not before", () => {
  const memory = createEntryMemory();
  memory.set("a", 2600);
  const { keeper } = page(memory);
  assert.equal(keeper.settle("a", { returning: true, ready: false }), null);
  // The browser cut the position off on the short page; that scroll must not be kept.
  keeper.record("a", "a", 1527);
  assert.equal(memory.get("a"), 2600);
  assert.equal(keeper.settle("a", { returning: true, ready: true }), 2600);
  assert.equal(keeper.settle("a", { returning: true, ready: true }), null, "put back once");
  keeper.record("a", "a", 2610);
  assert.equal(memory.get("a"), 2610, "after that the page writes again");
});

test("a return whose page never becomes ready keeps the position it had", () => {
  const memory = createEntryMemory();
  memory.set("a", 2600);
  const { keeper } = page(memory);
  keeper.settle("a", { returning: true, ready: false });
  keeper.record("a", "a", 0);
  assert.equal(memory.get("a"), 2600);
});

test("a scroll that arrives after the browser moved to another entry is not this page's", () => {
  const { memory, keeper } = page();
  keeper.settle("a", { returning: false, ready: true });
  keeper.record("a", "a", 2600);
  keeper.record("a", "b", 0); // the next page scrolled to its top; this listener was still there
  assert.equal(memory.get("a"), 2600);
});
