import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASH_ORG_SAME_AS, RETIRED_SAME_AS, sameAsJson } from "./ash-org-ld.mjs";

const ORG = "https://agentskillshub.top/#organization";
const LD = /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;

/** The sameAs lists of the nodes in `html` that carry the Agent Skills Hub @id and list one. */
function orgSameAs(html) {
  const lists = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    if (node["@id"] === ORG && node.sameAs) lists.push(node.sameAs);
    Object.values(node).forEach(walk);
  };
  for (const [, raw] of html.matchAll(LD)) walk(JSON.parse(raw));
  return lists;
}

test("the list is the home page's, entry for entry, without the retired links", () => {
  const home = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const lists = orgSameAs(home);
  assert.equal(lists.length, 1, "the home page lists the Organization's sameAs once");
  // The home page dropped its retired link on 2026-12-24; one that comes back is rule 14's to report. Nothing else may differ.
  assert.deepEqual(lists[0].filter((u) => !RETIRED_SAME_AS.includes(u)), [...ASH_ORG_SAME_AS]);
});

test("a retired link is not in the list", () => {
  assert.ok(RETIRED_SAME_AS.length > 0);
  for (const u of RETIRED_SAME_AS) assert.ok(!ASH_ORG_SAME_AS.includes(u), u);
});

test("written into a JSON-LD block it parses back to the same list", () => {
  assert.ok(Object.isFrozen(ASH_ORG_SAME_AS));
  const block = `{\n      "sameAs": ${sameAsJson(6)}\n    }`;
  assert.deepEqual(JSON.parse(block).sameAs, [...ASH_ORG_SAME_AS]);
  assert.match(block, /\n {8}"https:\/\/x\.com\/agentskillshub",\n/);
  assert.match(block, /\n {6}\]\n/);
});
