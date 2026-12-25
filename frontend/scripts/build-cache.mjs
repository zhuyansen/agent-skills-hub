#!/usr/bin/env node
/**
 * What one build has already read from the database, kept on disk for the generators that run
 * after it. `npm run build` runs about twenty scripts in a row; until 2026-12-25 six of them
 * each read the whole catalog (about 320,000 rows, 1,066 requests) and two each read every
 * README of a Repo with 50 stars or more. A 44-minute build spent 42 of them on those reads,
 * and they are the statements the database spends most time on. Now the first script that
 * needs a set reads it and the rest read the file.
 *
 * The files live in .build-cache/ next to dist/ and are not deployed. A build opens the cache
 * as its first step and closes it as its last (see "build" in package.json). A script run on
 * its own finds no open cache and reads the database as before, so nothing here can serve a
 * set that some earlier build left behind.
 *
 * Run:  node scripts/build-cache.mjs open | close
 * Test: node --test scripts/build-cache.test.mjs
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "fs";
import { once } from "events";
import { join } from "path";
import { pathToFileURL } from "url";

const DEFAULT_DIR = ".build-cache";
const OPEN_MARK = "OPEN";
// A build takes under two hours. An open mark older than this was left by a build that died.
const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const END_KEY = "__rows";

/** Forget whatever an earlier build read and start a cache for this one. */
export function openBuildCache(dir = DEFAULT_DIR, now = Date.now()) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, OPEN_MARK), String(now));
}

/** End of the build: remove the files. */
export function closeBuildCache(dir = DEFAULT_DIR) {
  rmSync(dir, { recursive: true, force: true });
}

/** Whether a build in progress opened this cache. */
export function buildCacheOpen(dir = DEFAULT_DIR, now = Date.now()) {
  const mark = join(dir, OPEN_MARK);
  if (!existsSync(mark)) return false;
  const opened = Number(readFileSync(mark, "utf8"));
  return Number.isFinite(opened) && now - opened >= 0 && now - opened < MAX_AGE_MS;
}

/**
 * The lines of a file, split at "\n" only. Not readline: it also ends a line at U+2028 and
 * U+2029, which JSON leaves unescaped inside strings, and a description holding one would be
 * cut in two.
 */
async function* lines(file) {
  let rest = "";
  for await (const chunk of createReadStream(file, "utf8")) {
    const parts = (rest + chunk).split("\n");
    rest = parts.pop();
    for (const part of parts) if (part) yield part;
  }
  if (rest) yield rest;
}

/**
 * The rows saved under `name`, one at a time, or null when there is nothing to read (no open
 * cache, or nothing saved yet). The iterator throws after the last row if the file's last line
 * does not state the count it holds: a write that stopped half-way.
 */
export function cachedRows(name, dir = DEFAULT_DIR) {
  const file = join(dir, `${name}.ndjson`);
  if (!buildCacheOpen(dir) || !existsSync(file)) return null;
  return (async function* rows() {
    let count = 0;
    let stated = null;
    for await (const line of lines(file)) {
      if (stated !== null) throw new Error(`${file}: a line after the end line`);
      const value = JSON.parse(line);
      if (Object.hasOwn(value, END_KEY)) stated = value[END_KEY];
      else {
        count += 1;
        yield value;
      }
    }
    if (stated !== count) throw new Error(`${file}: holds ${count} rows, states ${stated}`);
  })();
}

/** All the rows saved under `name` as an array, or null when there are none or the file is not whole. */
export async function readCached(name, dir = DEFAULT_DIR) {
  const saved = cachedRows(name, dir);
  if (!saved) return null;
  const rows = [];
  try {
    for await (const row of saved) rows.push(row);
  } catch {
    return null;
  }
  return rows;
}

/**
 * A writer for `name`: `add(row)` appends one row, `flush()` waits until what was added has
 * left memory (call it once a page), `done()` states the count and puts the file in place.
 * Without an open cache all three do nothing, so callers need not ask first.
 */
export function cacheWriter(name, dir = DEFAULT_DIR) {
  if (!buildCacheOpen(dir)) return { add() {}, async flush() {}, async done() {} };
  const file = join(dir, `${name}.ndjson`);
  const partial = `${file}.partial`;
  const out = createWriteStream(partial, "utf8");
  let count = 0;
  // writableNeedDrain, not a flag set when write() returns false: the stream may have drained
  // by the time the caller gets here, and a "drain" that already fired is never heard.
  const flush = async () => {
    if (out.writableNeedDrain) await once(out, "drain");
  };
  return {
    add(row) {
      count += 1;
      out.write(`${JSON.stringify(row)}\n`);
    },
    flush,
    async done() {
      await flush();
      out.end(`${JSON.stringify({ [END_KEY]: count })}\n`);
      await once(out, "finish");
      renameSync(partial, file);
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const step = process.argv[2];
  if (step === "open") openBuildCache();
  else if (step === "close") closeBuildCache();
  else {
    console.error("usage: node scripts/build-cache.mjs open | close");
    process.exit(1);
  }
  console.log(`Build cache: ${step === "open" ? "opened" : "closed"} (${DEFAULT_DIR}/)`);
}
