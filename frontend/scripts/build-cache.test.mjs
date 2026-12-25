/**
 * scripts/build-cache.mjs: what one build read from the database, kept for the generators after it.
 *
 * Run: node --test scripts/build-cache.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCacheOpen, cacheWriter, cachedRows, closeBuildCache, openBuildCache, readCached } from "./build-cache.mjs";

function scratch() {
  return join(mkdtempSync(join(tmpdir(), "build-cache-test-")), "cache");
}

async function save(name, rows, dir) {
  const out = cacheWriter(name, dir);
  for (const row of rows) out.add(row);
  await out.flush();
  await out.done();
}

test("rows written in an open cache come back the same, in order", async () => {
  const dir = scratch();
  openBuildCache(dir);
  // U+2028 and U+2029 end a line for some readers and are not escaped by JSON.stringify.
  const rows = [
    { id: 1, name: "a", readme: "line\nbreak \"quoted\" 中文 carriage\rreturn" },
    { id: 2, name: null, tags: ["x", "y"], description: "line\u2028separator and paragraph\u2029separator" },
    { id: 3, emoji: "🧪", nested: { checked_at: "2026-12-08T09:30:00+00:00" } },
  ];
  await save("catalog", rows, dir);
  assert.deepEqual(await readCached("catalog", dir), rows);
  assert.deepEqual(readdirSync(dir).sort(), ["OPEN", "catalog.ndjson"]);
});

test("a script run on its own (no open cache) neither writes nor reads", async () => {
  const dir = scratch();
  await save("catalog", [{ id: 1 }], dir);
  assert.equal(existsSync(dir), false);
  assert.equal(await readCached("catalog", dir), null);
  assert.equal(cachedRows("catalog", dir), null);
});

test("opening a cache forgets what an earlier build saved", async () => {
  const dir = scratch();
  openBuildCache(dir);
  await save("catalog", [{ id: 1 }], dir);
  openBuildCache(dir);
  assert.equal(await readCached("catalog", dir), null);
});

test("closing the cache removes the files and stops reads", async () => {
  const dir = scratch();
  openBuildCache(dir);
  await save("catalog", [{ id: 1 }], dir);
  closeBuildCache(dir);
  assert.equal(existsSync(dir), false);
  assert.equal(await readCached("catalog", dir), null);
});

test("an open mark left by a build that died two hours ago does not count", () => {
  const dir = scratch();
  const now = Date.parse("2026-12-25T12:00:00Z");
  openBuildCache(dir, now - 3 * 60 * 60 * 1000);
  assert.equal(buildCacheOpen(dir, now), false);
  openBuildCache(dir, now - 60 * 60 * 1000);
  assert.equal(buildCacheOpen(dir, now), true);
  writeFileSync(join(dir, "OPEN"), "not a time");
  assert.equal(buildCacheOpen(dir, now), false);
});

test("a file without its end line, or with the wrong count, is not served", async () => {
  const dir = scratch();
  openBuildCache(dir);
  writeFileSync(join(dir, "half.ndjson"), '{"id":1}\n{"id":2}\n');
  assert.equal(await readCached("half", dir), null);
  writeFileSync(join(dir, "short.ndjson"), '{"id":1}\n{"__rows":2}\n');
  assert.equal(await readCached("short", dir), null);
  await save("whole", [{ id: 1 }], dir);
  appendFileSync(join(dir, "whole.ndjson"), '{"id":2}\n');
  assert.equal(await readCached("whole", dir), null);
});

test("a write in progress is not visible under the final name", async () => {
  const dir = scratch();
  openBuildCache(dir);
  const out = cacheWriter("catalog", dir);
  out.add({ id: 1 });
  await out.flush();
  assert.equal(await readCached("catalog", dir), null);
  await out.done();
  assert.deepEqual(await readCached("catalog", dir), [{ id: 1 }]);
});

test("rows can be read one at a time, and a set of 50,000 rows survives the round trip", async () => {
  const dir = scratch();
  openBuildCache(dir);
  const out = cacheWriter("big", dir);
  for (let page = 0; page < 100; page++) {
    for (let i = 0; i < 500; i++) out.add({ id: page * 500 + i, text: "x".repeat(200) });
    await out.flush();
  }
  await out.done();
  let seen = 0;
  let last = -1;
  for await (const row of cachedRows("big", dir)) {
    assert.equal(row.id, last + 1);
    last = row.id;
    seen += 1;
  }
  assert.equal(seen, 50000);
  assert.match(readFileSync(join(dir, "big.ndjson"), "utf8").trimEnd().split("\n").at(-1), /^\{"__rows":50000\}$/);
  rmSync(dir, { recursive: true, force: true });
});
