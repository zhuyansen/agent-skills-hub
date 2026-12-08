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

test("ppt-presentation explainer renders Codex PPT comparison table including OpenAI $slides and non-DB nexu-io/codex-slides fallback", () => {
  const pptScenario = scenarios.find((s) => s.slug === "ppt-presentation");
  const skills = [
    { repo_full_name: "openai/skills", repo_name: "skills", stars: 29177, security_grade: "safe" },
    { repo_full_name: "hugohe3/ppt-master", repo_name: "ppt-master", stars: 82399, security_grade: "safe" },
    { repo_full_name: "ningzimu/codex-ppt-skill", repo_name: "codex-ppt-skill", stars: 8182, security_grade: "safe" },
    { repo_full_name: "qybaihe/codex-ppt", repo_name: "codex-ppt", stars: 57, security_grade: "safe" },
  ];
  const html = explainerHtml(pptScenario, skills);
  assert.match(html, /Codex PPT &amp; PowerPoint Skills: OpenAI Official \$slides vs codex-ppt-skill vs ppt-master/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/openai\/skills\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/ningzimu\/codex-ppt-skill\/"/);
  assert.match(html, /nexu-io\/codex-slides/);
  assert.match(html, /★ 1\.0k · GitHub/);
});

test("remotion-skills explainer renders official plugin, 7 sub-skills, and comparison table", () => {
  const remotionScenario = scenarios.find((s) => s.slug === "remotion-skills");
  assert.ok(remotionScenario, "remotion-skills scenario must exist");
  const skills = [
    { repo_full_name: "remotion-dev/skills", repo_name: "skills", stars: 8762, security_grade: "safe" },
    { repo_full_name: "remotion-dev/claude-code-plugin", repo_name: "claude-code-plugin", stars: 114, security_grade: "safe" },
    { repo_full_name: "Remocn/remocn", repo_name: "remocn", stars: 2095, security_grade: "safe" },
    { repo_full_name: "haidrrrry/claude-remotion-skill", repo_name: "claude-remotion-skill", stars: 1405, security_grade: "safe" },
    { repo_full_name: "wshuyi/remotion-video-skill", repo_name: "remotion-video-skill", stars: 492, security_grade: "caution" },
  ];
  const html = explainerHtml(remotionScenario, skills);
  assert.match(html, /\/remotion-best-practices/);
  assert.match(html, /\/remotion-elements/);
  assert.match(html, /npx remotion skills add/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/remotion-dev\/skills\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/remotion-dev\/claude-code-plugin\/"/);
});

test("ai-reverse-engineering explainer renders Ghidra MCP vs IDA Pro MCP vs REA comparison table", () => {
  const reScenario = scenarios.find((s) => s.slug === "ai-reverse-engineering");
  const skills = [
    { repo_full_name: "LaurieWired/GhidraMCP", repo_name: "GhidraMCP", stars: 12159, security_grade: "safe" },
    { repo_full_name: "mrexodia/ida-pro-mcp", repo_name: "ida-pro-mcp", stars: 13679, security_grade: "safe" },
    { repo_full_name: "bethington/ghidra-mcp", repo_name: "ghidra-mcp", stars: 6428, security_grade: "safe" },
    { repo_full_name: "morluto/rea", repo_name: "rea", stars: 489557, security_grade: "safe" },
    { repo_full_name: "zinja-coder/jadx-ai-mcp", repo_name: "jadx-ai-mcp", stars: 3053, security_grade: "safe" },
    { repo_full_name: "duty1g/x64dbg-mcp-server", repo_name: "x64dbg-mcp-server", stars: 2870, security_grade: "safe" },
  ];
  const html = explainerHtml(reScenario, skills);
  assert.match(html, /Ghidra MCP vs IDA Pro MCP vs REA vs JADX MCP/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/LaurieWired\/GhidraMCP\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/mrexodia\/ida-pro-mcp\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/morluto\/rea\/"/);
});

test("obsidian-second-brain explainer renders Obsidian Skills vs MCP vs Plugins comparison table", () => {
  const obsScenario = scenarios.find((s) => s.slug === "obsidian-second-brain");
  const skills = [
    { repo_full_name: "obsidianmd/obsidian-skills", repo_name: "obsidian-skills", stars: 54013, security_grade: "safe" },
    { repo_full_name: "AgriciDaniel/claude-obsidian", repo_name: "claude-obsidian", stars: 16935, security_grade: "safe" },
    { repo_full_name: "YishenTu/claudian", repo_name: "claudian", stars: 16175, security_grade: "safe" },
    { repo_full_name: "MarkusPfundstein/mcp-obsidian", repo_name: "mcp-obsidian", stars: 4551, security_grade: "safe" },
    { repo_full_name: "eugeniughelbur/obsidian-second-brain", repo_name: "obsidian-second-brain", stars: 5564, security_grade: "safe" },
    { repo_full_name: "logancyang/obsidian-copilot", repo_name: "obsidian-copilot", stars: 8037, security_grade: "safe" },
  ];
  const html = explainerHtml(obsScenario, skills);
  assert.match(html, /Obsidian Skills vs Obsidian MCP vs Embedded AI Plugins/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/obsidianmd\/obsidian-skills\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/MarkusPfundstein\/mcp-obsidian\/"/);
  assert.match(html, /href="https:\/\/agentskillshub\.top\/skill\/YishenTu\/claudian\/"/);
});
