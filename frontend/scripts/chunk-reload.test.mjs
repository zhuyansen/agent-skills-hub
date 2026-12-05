// node --test scripts/chunk-reload.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { RELOAD_WINDOW_MS, shouldReloadForMissingChunk } from "../src/lib/chunkReload.mjs";
import { createMemoryStorage, installStorageFallback } from "../src/lib/safeStorage.mjs";

/** A sessionStorage that survives a reload, as a real one does. */
function persistentStorage() {
  const items = new Map();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, String(v)) };
}

test("a missing chunk reloads the page once, then lets the error show", () => {
  const storage = persistentStorage();
  const t0 = 1_800_000_000_000;
  assert.equal(shouldReloadForMissingChunk(() => storage, t0), true);
  assert.equal(shouldReloadForMissingChunk(() => storage, t0 + 5_000), false, "the reload did not help");
  assert.equal(shouldReloadForMissingChunk(() => storage, t0 + RELOAD_WINDOW_MS + 1), true, "a later deploy");
});

test("a browser that blocks storage is never reloaded", () => {
  const blocked = () => {
    throw new DOMException("Access is denied for this document.", "SecurityError");
  };
  assert.equal(shouldReloadForMissingChunk(blocked), false);
  assert.equal(shouldReloadForMissingChunk(() => null), false);
});

test("the in-memory stand-in cannot remember a reload, so it never asks for one", () => {
  // Each reload starts with a new, empty stand-in: with it this said yes every time.
  for (let reload = 0; reload < 5; reload += 1) {
    const storage = createMemoryStorage();
    assert.equal(shouldReloadForMissingChunk(() => storage, 1_800_000_000_000 + reload), false);
  }
});

test("the stand-in that installStorageFallback puts on a window is recognised", () => {
  const win = {};
  Object.defineProperty(win, "sessionStorage", {
    configurable: true,
    get() {
      throw new DOMException("Access is denied for this document.", "SecurityError");
    },
  });
  Object.defineProperty(win, "localStorage", { configurable: true, value: persistentStorage() });
  assert.deepEqual(installStorageFallback(win), ["sessionStorage"]);
  assert.equal(shouldReloadForMissingChunk(() => win.sessionStorage), false);
});
