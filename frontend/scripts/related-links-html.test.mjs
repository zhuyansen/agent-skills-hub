import { test } from "node:test";
import assert from "node:assert/strict";
import { relatedMeta } from "./related-links-html.mjs";

const skill = (name, stars) => ({ repo_full_name: name, repo_name: name.split("/")[1], stars });
const content = (html) => JSON.parse(html.match(/content="([^"]*)"/)[1].replaceAll("&quot;", '"'));

test("the meta tag carries the alternatives next to the recent and random links", () => {
  const html = relatedMeta({
    recent: [skill("a/one", 10)],
    random: [skill("b/two", 20)],
    alts: [skill("c/three", 30), skill("d/four", 0)],
  });
  const lists = content(html);
  assert.deepEqual(lists.alts.map(([slug, , stars]) => [slug, stars]), [["c/three", 30], ["d/four", 0]]);
  assert.equal(lists.recent[0][0], "a/one");
  assert.equal(lists.random[0][0], "b/two");
});

test("alternatives alone still write the tag; nothing at all writes none", () => {
  assert.match(relatedMeta({ recent: [], random: [], alts: [skill("c/three", 30)] }), /ash:related/);
  assert.equal(relatedMeta({ recent: [], random: [] }), "");
});
