import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createMemoryStorage, installStorageFallback, readStored, removeStored, writeStored,
} from "../src/lib/safeStorage.mjs";

const denied = () => {
  throw new DOMException("Access is denied for this document.", "SecurityError");
};

/** A window whose storage getters throw, as with site data blocked. */
function blockedWindow({ redefinable = true } = {}) {
  const win = {};
  for (const kind of ["localStorage", "sessionStorage"]) {
    Object.defineProperty(win, kind, { configurable: redefinable, get: denied });
  }
  return win;
}

test("a window that refuses its storage gets an in-memory one", () => {
  const win = blockedWindow();
  assert.throws(() => win.localStorage, /Access is denied/);
  assert.deepEqual(installStorageFallback(win), ["localStorage", "sessionStorage"]);
  assert.equal(win.localStorage.getItem("theme"), null);
  win.localStorage.setItem("theme", "light");
  assert.equal(win.localStorage.getItem("theme"), "light");
  assert.equal(win.sessionStorage.getItem("theme"), null, "the two stores are separate");
});

test("working storage is left alone", () => {
  const real = createMemoryStorage();
  const win = { localStorage: real, sessionStorage: real };
  assert.deepEqual(installStorageFallback(win), []);
  assert.equal(win.localStorage, real);
});

test("the in-memory store behaves like Storage", () => {
  const store = createMemoryStorage();
  store.setItem("a", 1);
  store.setItem("b", "two");
  assert.equal(store.length, 2);
  assert.equal(store.getItem("a"), "1", "values are stored as strings");
  assert.equal(store.key(1), "b");
  assert.equal(store.key(5), null);
  store.removeItem("a");
  assert.equal(store.getItem("a"), null);
  store.clear();
  assert.equal(store.length, 0);
});

test("the guarded helpers never throw, even where the storage cannot be replaced", () => {
  const win = blockedWindow({ redefinable: false });
  assert.deepEqual(installStorageFallback(win), []);
  assert.throws(() => win.localStorage);
  assert.equal(readStored("theme", "localStorage", win), null);
  assert.equal(writeStored("theme", "dark", "localStorage", win), false);
  assert.equal(removeStored("theme", "localStorage", win), false);
});

test("a full store reports the failed write and keeps reading", () => {
  const store = createMemoryStorage();
  store.setItem("lang", "zh");
  const win = { localStorage: { ...store, getItem: store.getItem, setItem: () => { throw new DOMException("full", "QuotaExceededError"); } } };
  assert.equal(writeStored("theme", "dark", "localStorage", win), false);
  assert.equal(readStored("lang", "localStorage", win), "zh");
});

test("no window (a build script importing the module) is not an error", () => {
  assert.deepEqual(installStorageFallback(undefined), []);
});
