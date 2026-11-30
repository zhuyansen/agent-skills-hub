import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASH_ORG_SAME_AS, sameAsJson } from "./ash-org-ld.mjs";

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

test("the list is the home page's, entry for entry", () => {
  const home = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const lists = orgSameAs(home);
  assert.equal(lists.length, 1, "the home page lists the Organization's sameAs once");
  assert.deepEqual(lists[0], [...ASH_ORG_SAME_AS]);
});

test("written into a JSON-LD block it parses back to the same list", () => {
  assert.ok(Object.isFrozen(ASH_ORG_SAME_AS));
  const block = `{\n      "sameAs": ${sameAsJson(6)}\n    }`;
  assert.deepEqual(JSON.parse(block).sameAs, [...ASH_ORG_SAME_AS]);
  assert.match(block, /\n {8}"https:\/\/x\.com\/agentskillshub",\n/);
  assert.match(block, /\n {6}\]\n/);
});
