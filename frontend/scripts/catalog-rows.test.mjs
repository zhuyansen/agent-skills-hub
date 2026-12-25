/**
 * The build's one read of the catalog and of the READMEs (catalogRows, fetchReadmeMap in
 * scripts/shared-utils.mjs): the database once, the saved file after that, and the same rows
 * either way.
 *
 * Run: node --test scripts/catalog-rows.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CATALOG_PAGE, catalogRows, fetchReadmeMap, pickFields } from "./shared-utils.mjs";
import { closeBuildCache, openBuildCache } from "./build-cache.mjs";

const scratch = () => join(mkdtempSync(join(tmpdir(), "catalog-rows-test-")), "cache");

/** A fake skills table answering `id=gt.N&limit=M` (and the README query's filters) the way PostgREST does. */
function table(rows) {
  const calls = [];
  const getPage = async (url) => {
    const q = new URL(url).searchParams;
    calls.push(url);
    const after = Number(q.get("id").replace("gt.", ""));
    const minStars = q.get("stars") ? Number(q.get("stars").replace("gte.", "")) : -Infinity;
    const fields = q.get("select").split(",").map((f) => f.replace(/\(.*\)$/, ""));
    return rows
      .filter((r) => r.id > after && (r.stars ?? 0) >= minStars && (q.get("readme_content") ? r.readme_content != null : true))
      .slice(0, Number(q.get("limit")))
      .map((r) => Object.fromEntries(fields.map((f) => [f, r[f] ?? null]))); // a column with no value comes back null
  };
  return { getPage, calls };
}

const catalog = (count) => Array.from({ length: count }, (_, i) => ({
  id: i + 1, repo_full_name: `o/r${i}`, stars: i % 90, is_official: i % 50 === 0, size_category: "small", repo_size_kb: i,
  security_checks: i % 3 ? null : { checked_at: "2026-12-08T09:30:00+00:00" },
}));

test("pickFields keeps the named fields in the named order and nothing else", () => {
  const row = { c: 3, a: 1, b: 2, extra: "x" };
  assert.deepEqual(Object.entries(pickFields(row, ["b", "a"])), [["b", 2], ["a", 1]]);
});

test("the catalog is read from the database once in a build, then from the file", async () => {
  const dir = scratch();
  openBuildCache(dir);
  const { getPage, calls } = table(catalog(CATALOG_PAGE * 2 + 5));
  const first = await catalogRows(getPage, dir);
  assert.equal(first.length, CATALOG_PAGE * 2 + 5);
  assert.equal(calls.length, 3);
  const second = await catalogRows(getPage, dir);
  assert.equal(calls.length, 3, "no further request");
  assert.deepEqual(second, first);
  closeBuildCache(dir);
});

test("the read asks for every field the generators use, embedded audit look included", async () => {
  const { getPage, calls } = table(catalog(3));
  const rows = await catalogRows(getPage, scratch());
  const select = new URL(calls[0]).searchParams.get("select").split(",");
  for (const field of ["repo_url", "security_checks(checked_at)", "readme_fetched_at", "size_category", "repo_size_kb", "is_official"]) {
    assert.ok(select.includes(field), field);
  }
  assert.ok(!select.includes("readme_content"));
  assert.deepEqual(rows[0].security_checks, { checked_at: "2026-12-08T09:30:00+00:00" });
  assert.equal(rows[0].is_official, true);
});

test("a script run on its own reads the database every time and saves nothing", async () => {
  const dir = scratch();
  const { getPage, calls } = table(catalog(10));
  await catalogRows(getPage, dir);
  await catalogRows(getPage, dir);
  assert.equal(calls.length, 2);
});

test("a page that cannot be read throws, and nothing half-read is left for the next generator", async () => {
  const dir = scratch();
  openBuildCache(dir);
  const { getPage } = table(catalog(CATALOG_PAGE * 3));
  let n = 0;
  const failing = async (url, headers) => {
    n += 1;
    if (n === 2) throw new Error("fetchPage failed after 8 attempts: HTTP 500 57014");
    return getPage(url, headers);
  };
  await assert.rejects(() => catalogRows(failing, dir), /57014/);
  const { getPage: healthy, calls } = table(catalog(CATALOG_PAGE * 3));
  const rows = await catalogRows(healthy, dir);
  assert.equal(rows.length, CATALOG_PAGE * 3);
  assert.equal(calls.length, 4, "read from the database again, not from a partial file");
  closeBuildCache(dir);
});

const withReadmes = [
  { id: 1, stars: 900, readme_content: "# One\n\n" + "a".repeat(3000) + "\nnpx one install" },
  { id: 2, stars: 60, readme_content: "# Two\n短的中文 README" },
  { id: 3, stars: 10, readme_content: "# below the floor" },
  { id: 4, stars: 700, readme_content: null },
];

test("READMEs: the second generator gets the same excerpts and full texts without a request", async () => {
  const dir = scratch();
  openBuildCache(dir);
  const { getPage, calls } = table(withReadmes);
  const fullA = new Map();
  const a = await fetchReadmeMap(50, (id, full) => fullA.set(id, full), { getPage, cacheDir: dir });
  assert.deepEqual([...a.keys()], [1, 2]);
  assert.equal(a.get(1).length, 1500);
  assert.ok(fullA.get(1).endsWith("npx one install"));
  const requests = calls.length;
  const fullB = new Map();
  const b = await fetchReadmeMap(50, (id, full) => fullB.set(id, full), { getPage, cacheDir: dir });
  assert.equal(calls.length, requests, "no further request");
  assert.deepEqual([...b], [...a]);
  assert.deepEqual([...fullB], [...fullA]);
  closeBuildCache(dir);
});

test("READMEs: another stars floor is another set, and without a build nothing is saved", async () => {
  const dir = scratch();
  openBuildCache(dir);
  const { getPage, calls } = table(withReadmes);
  await fetchReadmeMap(50, null, { getPage, cacheDir: dir });
  const before = calls.length;
  const low = await fetchReadmeMap(5, null, { getPage, cacheDir: dir });
  assert.ok(calls.length > before);
  assert.deepEqual([...low.keys()], [1, 2, 3]);
  closeBuildCache(dir);
  const alone = scratch();
  await fetchReadmeMap(50, null, { getPage, cacheDir: alone });
  const again = calls.length;
  await fetchReadmeMap(50, null, { getPage, cacheDir: alone });
  assert.ok(calls.length > again);
});
