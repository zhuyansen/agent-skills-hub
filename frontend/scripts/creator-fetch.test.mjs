/**
 * scripts/creator-fetch.mjs: the creator pages are built from every catalog row or not at all.
 *
 * Run: node --test scripts/creator-fetch.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGE_ROWS, fetchAuthorSkills, fetchCreatorProfiles, rpcWithRetry } from "./creator-fetch.mjs";

/** `count` catalog rows served a page at a time, the way PostgREST answers id=gt.N&limit=M. */
function catalog(count, { failAfterId = Infinity } = {}) {
  const rows = Array.from({ length: count }, (_, i) => ({ id: i + 1, author_name: `a${i % 7}` }));
  const calls = [];
  const getPage = async (url) => {
    const after = Number(new URL(url).searchParams.get("id").replace("gt.", ""));
    const limit = Number(new URL(url).searchParams.get("limit"));
    calls.push(after);
    if (after >= failAfterId) throw new Error("fetchPage failed after 8 attempts: HTTP 500 57014");
    return rows.filter((r) => r.id > after).slice(0, limit);
  };
  return { getPage, calls };
}

test("reads every row across pages, the last page short", async () => {
  const { getPage, calls } = catalog(PAGE_ROWS * 2 + 17);
  const rows = await fetchAuthorSkills(getPage);
  assert.equal(rows.length, PAGE_ROWS * 2 + 17);
  assert.deepEqual(calls, [0, PAGE_ROWS, PAGE_ROWS * 2]);
});

test("a catalog that ends on a full page costs one more, empty, page", async () => {
  const { getPage, calls } = catalog(PAGE_ROWS * 2);
  const rows = await fetchAuthorSkills(getPage);
  assert.equal(rows.length, PAGE_ROWS * 2);
  assert.equal(calls.length, 3);
});

test("a page that cannot be read stops the build; the rows read so far are not returned", async () => {
  // 2026-12-25 00:35 UTC: the loop ended here with 239,100 of 319,824 rows and the build went on.
  const { getPage } = catalog(PAGE_ROWS * 5, { failAfterId: PAGE_ROWS * 3 });
  await assert.rejects(() => fetchAuthorSkills(getPage), /57014/);
});

test("an error object in place of a page stops the build too", async () => {
  const getPage = async () => ({ code: "57014", message: "canceling statement due to statement timeout" });
  await assert.rejects(() => fetchAuthorSkills(getPage), /expected an array/);
});

const MASTERS = {
  masters: [{ github: "LiJiGang", name: "李继刚", github_aliases: ["lijigang-old"], is_verified: true }],
  emerging: [{ github: "steipete", name: "Peter Steinberger" }],
};
const ORGS = [{ github: "Open-WebUI" }, { github: "github" }, { name: "no github name" }];
const goodRpc = async (fn) => (fn === "get_masters" ? MASTERS : ORGS);

test("profiles: masters and their aliases by lowercase name, orgs by lowercase name", async () => {
  const { masterMap, orgSet } = await fetchCreatorProfiles(goodRpc);
  assert.deepEqual([...masterMap.keys()].sort(), ["lijigang", "lijigang-old", "steipete"]);
  assert.equal(masterMap.get("lijigang-old").name, "李继刚");
  assert.deepEqual([...orgSet].sort(), ["github", "open-webui"]);
});

test("profiles: a failed RPC stops the build, it does not build pages without profiles", async () => {
  // Without the org list /organization/open-webui/ would be written as /author/open-webui/.
  const noOrgs = async (fn) => {
    if (fn === "get_org_builders") throw new Error("get_org_builders failed 5 times: HTTP 500");
    return MASTERS;
  };
  await assert.rejects(() => fetchCreatorProfiles(noOrgs), /get_org_builders/);
  const noMasters = async (fn) => {
    if (fn === "get_masters") throw new Error("get_masters failed 5 times: HTTP 500");
    return ORGS;
  };
  await assert.rejects(() => fetchCreatorProfiles(noMasters), /get_masters/);
});

test("profiles: an answer of the wrong shape stops the build", async () => {
  await assert.rejects(() => fetchCreatorProfiles(async (fn) => (fn === "get_masters" ? { message: "timeout" } : ORGS)), /get_masters: expected/);
  await assert.rejects(() => fetchCreatorProfiles(async (fn) => (fn === "get_masters" ? MASTERS : { message: "timeout" })), /get_org_builders: expected/);
});

test("an RPC is tried five times, waiting 1, 2, 4 and 8 seconds, then throws", async () => {
  const waits = [];
  let calls = 0;
  const failing = async () => { calls++; throw new Error("HTTP 500"); };
  await assert.rejects(() => rpcWithRetry("get_masters", failing, async (ms) => { waits.push(ms); }), /get_masters failed 5 times: HTTP 500/);
  assert.equal(calls, 5);
  assert.deepEqual(waits, [1000, 2000, 4000, 8000]);
});

test("an RPC that answers on the third try returns that answer", async () => {
  let calls = 0;
  const flaky = async () => { calls++; if (calls < 3) throw new Error("HTTP 500"); return ORGS; };
  assert.equal(await rpcWithRetry("get_org_builders", flaky, async () => {}), ORGS);
  assert.equal(calls, 3);
});
