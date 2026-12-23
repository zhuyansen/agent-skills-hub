import { test } from "node:test";
import assert from "node:assert/strict";
import { alternativesContext, findAlternatives, guideGroups } from "./skill-alternatives.mjs";

const repo = (name, stars, topics, author = name.split("/")[0]) =>
  ({ repo_full_name: name, author_name: author, stars, topics: JSON.stringify(topics) });
// Filler pages so that topic rarity means something: 200 pages that all share "ai" and "claude-code".
const filler = Array.from({ length: 200 }, (_, i) => repo(`f${i}/big-${i}`, 90000 - i, ["ai", "claude-code", `own-${i}`]));
const names = (list) => list.map((s) => s.repo_full_name);

test("sharing only broad topics such as ai or claude-code makes no alternative", () => {
  const me = repo("me/tool", 5000, ["ai", "claude-code"]);
  const ctx = alternativesContext([me, ...filler]);
  assert.deepEqual(findAlternatives(me, ctx), []);
});

test("a rare shared topic qualifies, and more rare topics in common rank higher", () => {
  const me = repo("me/ppt", 8000, ["ppt", "pptx", "ai"]);
  const both = repo("a/deck", 3000, ["ppt", "pptx"]);
  const one = repo("b/slides", 9000, ["pptx", "ai"]);
  const ctx = alternativesContext([me, both, one, ...filler]);
  assert.deepEqual(names(findAlternatives(me, ctx)), ["a/deck", "b/slides"]);
});

test("a repo a guide lists next to this one is an alternative even with no topics", () => {
  const me = repo("me/unslop", 30000, []);
  const peer = repo("c/stop-slop", 4000, []);
  const ctx = alternativesContext([me, peer, ...filler], [new Set(["me/unslop", "c/stop-slop"])]);
  assert.deepEqual(names(findAlternatives(me, ctx)), ["c/stop-slop"]);
});

test("the repo itself, its author's other repos and repos far below its stars are left out", () => {
  const me = repo("me/ppt", 100000, ["pptx"]);
  const mine = repo("me/other-ppt", 9000, ["pptx"]);
  const tiny = repo("d/tiny-ppt", 1000, ["pptx"]); // under 5% of 100,000 stars
  const fine = repo("e/ppt-ok", 6000, ["pptx"]);
  const ctx = alternativesContext([me, mine, tiny, fine, ...filler]);
  assert.deepEqual(names(findAlternatives(me, ctx)), ["e/ppt-ok"]);
});

test("guide groups follow run.page, skip sub-skill runs, excluded repos and retired guides", () => {
  const scenarios = [
    { slug: "anti-slop", match: { featured: ["a/one"], exclude_repos: ["x/excluded"] } },
    { slug: "old", retired: true, match: { featured: ["r/one", "r/two"] } },
  ];
  const runs = {
    "anti-slop-ui": { page: "anti-slop", runs: { "b/two": { ran: true }, "c/sub": { ran: true, sub: "s" }, "x/excluded": { ran: true } } },
  };
  assert.deepEqual(guideGroups(runs, scenarios).map((g) => [...g].sort()), [["a/one", "b/two"]]);
});
