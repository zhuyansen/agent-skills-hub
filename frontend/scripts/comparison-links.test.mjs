import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  COMPARISON_LINKS,
  FOOTER_COMPARISON_LINKS,
  comparisonsForRepo,
  comparisonsForCategory,
  guideSlugsForComparison,
} from "../src/data/comparisonLinks.mjs";

const pairs = JSON.parse(readFileSync(new URL("./comparison-pairs.json", import.meta.url), "utf-8"));
const scenarios = JSON.parse(readFileSync(new URL("./scenario-keywords.json", import.meta.url), "utf-8"));
const liveScenarios = new Set(scenarios.filter((s) => !s.retired).map((s) => s.slug));

test("COMPARISON_LINKS stays in 1:1 parity with comparison-pairs.json", () => {
  const linkSlugs = new Set(COMPARISON_LINKS.map((c) => c.slug));
  for (const p of pairs) {
    assert.ok(linkSlugs.has(p.slug), `missing ${p.slug} in COMPARISON_LINKS`);
  }
  assert.equal(COMPARISON_LINKS.length, pairs.length);
});

test("FOOTER_COMPARISON_LINKS surfaces all 9 priority head-to-head pages", () => {
  const expected = [
    "langgraph-vs-crewai",
    "langchain-vs-langgraph",
    "browser-use-vs-claude-code",
    "claude-code-vs-claude-skills",
    "autogen-vs-crewai",
    "n8n-vs-langflow",
    "github-mcp-vs-n8n-mcp",
    "deepagents-vs-autogen",
    "official-mcp-vs-awesome-mcp",
  ];
  assert.deepEqual(FOOTER_COMPARISON_LINKS.map((c) => c.slug), expected);
});

test("every guide slug referenced by a comparison is a live /best/ scenario", () => {
  for (const item of COMPARISON_LINKS) {
    assert.ok(item.guideSlugs.length > 0, `${item.slug} has no guideSlugs`);
    for (const slug of item.guideSlugs) {
      assert.ok(liveScenarios.has(slug), `${item.slug} references non-live guide ${slug}`);
    }
  }
});

test("comparisonsForRepo and comparisonsForCategory resolve case-insensitively", () => {
  assert.deepEqual(
    comparisonsForRepo("Anthropics/Claude-Code").map((c) => c.slug),
    ["browser-use-vs-claude-code", "claude-code-vs-claude-skills"],
  );
  assert.ok(comparisonsForCategory("mcp-server").some((c) => c.slug === "official-mcp-vs-awesome-mcp"));
  assert.ok(guideSlugsForComparison("browser-use-vs-claude-code").includes("browser-automation"));
});
