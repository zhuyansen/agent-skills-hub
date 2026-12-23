import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_PEERS, categoryStats, glanceFacts, glanceText, percentBelow } from "../src/lib/skillGlance.mjs";
import { glanceHtml, glanceMeta } from "./skill-glance-html.mjs";

const CAT = ["Agent Tool", "Agent 工具"];
const peers = (n, quality, tokens) => Array.from({ length: n }, (_, i) => ({
  category: "agent-tool", quality_score: quality(i), estimated_tokens: tokens(i),
}));

test("percentages count the peers strictly below, and need enough peers", () => {
  const sorted = Array.from({ length: 40 }, (_, i) => i); // 0..39
  assert.equal(percentBelow(sorted, 10), 25);
  assert.equal(percentBelow(sorted, 0), 0);
  assert.equal(percentBelow(sorted, 100), 100);
  assert.equal(percentBelow(sorted.slice(0, MIN_PEERS - 1), 5), null);
  assert.equal(percentBelow(undefined, 5), null);
});

test("category stats sort each category's quality and tokens, skipping missing values", () => {
  const stats = categoryStats([
    { category: "a", quality_score: 70, estimated_tokens: 300 },
    { category: "a", quality_score: null, estimated_tokens: 0 },
    { category: "a", quality_score: 40, estimated_tokens: 100 },
    { category: "b", quality_score: 10, estimated_tokens: 5 },
  ]);
  assert.deepEqual(stats.get("a"), { quality: [40, 70], tokens: [100, 300] });
  assert.deepEqual(stats.get("b"), { quality: [10], tokens: [5] });
});

test("a safe, tested repository gets every part, in English and Chinese", () => {
  const stats = categoryStats(peers(100, (i) => i, (i) => (i + 1) * 1000)).get("agent-tool");
  const skill = { security_grade: "safe", security_flags: "[]", security_scanned_at: "2026-12-21T04:00:00Z",
    quality_score: 59.4, estimated_tokens: 22000 };
  const facts = glanceFacts(skill, stats, "2026-10-07", CAT);
  assert.equal(glanceText(facts, "en"),
    "SAFE on our 44-rule README scan (2026-12-21) · quality 59/100, higher than 60% of listed Agent Tool projects"
    + " · an estimated 22k tokens to load, more than 21% of listed Agent Tool projects · tested end to end by us (2026-10-07).");
  assert.equal(glanceText(facts, "zh"),
    "44 条规则的 README 扫描：安全（2026-12-21）；质量分 59/100，高于 60% 的 Agent 工具；估计加载约 2.2 万 token，比 21% 的 Agent 工具多；我们实测过（2026-10-07）。");
});

test("a flagged repository says how many patterns, and missing numbers are left out, not guessed", () => {
  const facts = glanceFacts({ security_grade: "caution", security_flags: '["sudo_usage","curl_pipe_shell"]',
    quality_score: null, estimated_tokens: 0 }, undefined, undefined, CAT);
  assert.equal(glanceText(facts, "en"), "CAUTION: our 44-rule README scan flagged 2 patterns.");
  assert.equal(facts.qualityPct, null);
  assert.equal(facts.tested, null);
});

test("an ungraded repository with no numbers gets no line and no tag", () => {
  const facts = glanceFacts({ security_grade: "unknown", estimated_tokens: 0 }, undefined, undefined, CAT);
  assert.equal(glanceText(facts, "en"), "");
  assert.equal(glanceHtml(facts, "en"), "");
  assert.equal(glanceMeta(facts), "");
  assert.equal(glanceHtml(null, "en"), "");
});

test("the static line carries both languages and the tag carries the facts", () => {
  const facts = glanceFacts({ security_grade: "safe", security_flags: "[]", quality_score: 80, estimated_tokens: 1500 },
    undefined, undefined, CAT);
  const html = glanceHtml(facts, "en");
  assert.match(html, /<strong data-en="At a glance:" data-zh="一眼看清：">At a glance:<\/strong>/);
  assert.match(html, /data-zh="44 条规则的 README 扫描：安全；质量分 80\/100；估计加载约 1500 token。"/);
  const meta = glanceMeta(facts).match(/content="([^"]*)"/)[1].replaceAll("&quot;", '"');
  assert.deepEqual(JSON.parse(meta).cat, CAT);
});

test("a Chinese category label that ends in Latin letters keeps a space before 多", () => {
  const stats = categoryStats(peers(100, (i) => i, (i) => (i + 1) * 1000)).get("agent-tool");
  const facts = glanceFacts({ security_grade: "safe", security_flags: "[]", quality_score: 50, estimated_tokens: 30000 },
    stats, undefined, ["Claude Skill", "Claude Skill"]);
  assert.match(glanceText(facts, "zh"), /比 29% 的 Claude Skill 多。$/);
  assert.match(glanceText(facts, "zh"), /高于 50% 的 Claude Skill；/);
});
