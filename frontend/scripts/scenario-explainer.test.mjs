import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { explainerHtml } from "./scenario-explainer.mjs";
import { zhTwin } from "./scenario-zh-page.mjs";

const scenarios = JSON.parse(
  readFileSync(new URL("./scenario-keywords.json", import.meta.url), "utf-8"),
);
const browserScenario = scenarios.find((s) => s.slug === "browser-automation");

const mockSkills = [
  { repo_full_name: "microsoft/playwright-mcp", repo_name: "playwright-mcp", stars: 15200, security_grade: "safe" },
  { repo_full_name: "browser-use/browser-use", repo_name: "browser-use", stars: 62000, security_grade: "safe" },
  { repo_full_name: "browserbase/stagehand", repo_name: "stagehand", stars: 12400, security_grade: "safe" },
];

test("browser-automation explainer renders head-to-head Playwright MCP vs browser-use vs Stagehand comparison table with live stars & grades", () => {
  const html = explainerHtml(browserScenario, mockSkills);
  assert.match(html, /id="head-to-head"/);
  assert.match(html, /Playwright MCP vs browser-use vs Stagehand/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/microsoft\/playwright-mcp\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/browser-use\/browser-use\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/browserbase\/stagehand\/"/);
  assert.match(html, /★ 15\.2k · SAFE/);
  assert.match(html, /★ 62\.0k · SAFE/);
  assert.match(html, /★ 12\.4k · SAFE/);
  assert.doesNotMatch(html, /&amp;amp;/);
});

test("zhTwin translates browser-automation comparison table cleanly into Chinese", () => {
  const body = explainerHtml(browserScenario, mockSkills);
  const doc = `<html lang="en"><head>
<title>Test</title>
<meta name="description" content="Test" />
<meta property="og:title" content="Test" />
<meta property="og:description" content="Test" />
<meta property="og:url" content="https://agentskillshub.top/best/browser-automation/" />
<meta name="twitter:title" content="Test" />
<meta name="twitter:description" content="Test" />
<link rel="canonical" href="https://agentskillshub.top/best/browser-automation/" />
</head><body>${body}</body></html>`;
  const twin = zhTwin(doc, {
    enPath: "/best/browser-automation/",
    title: "中文标题",
    description: "中文描述",
    twinPaths: new Set(),
  });
  const visible = (twin.match(/<body>([\s\S]*)<\/body>/)?.[1] ?? twin).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.match(visible, /Playwright MCP vs browser-use vs Stagehand 核心对比表/);
  assert.match(visible, /核心架构/);
  assert.match(visible, /星标与安全/);
  assert.match(visible, /无障碍树驱动的官方 MCP 服务/);
  assert.doesNotMatch(visible, /Accessibility-tree MCP server/);
});
