import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parentSectionHtml } from "./sub-skills.mjs";

test("parentSectionHtml marks pre-rendered sub-skills section for client hydration guard", () => {
  const html = parentSectionHtml("owner/repo", [
    { slug: "s1", name: "Skill One", path: "skills/s1/SKILL.md", grade: "A", description: "desc", page: true },
  ]);
  assert.match(html, /data-ash-sub-skills="1"/);
});

test("robots.txt keeps /best-runs/*.html disallowed for general bots while allowing user-triggered AI assistants", () => {
  const robots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf-8");

  // Default wildcard stanza still blocks search/training bots from evidence HTML pages
  const wildcardBlock = robots.split(/User-agent:\s*ChatGPT-User/)[0];
  assert.match(wildcardBlock, /User-agent:\s*\*/);
  assert.match(wildcardBlock, /Disallow:\s*\/best-runs\/\*\.html\$/);

  // User-triggered AI assistants explicitly allowed to verify benchmark proof
  for (const ua of ["ChatGPT-User", "Claude-User", "Perplexity-User", "MistralAI-User", "DuckAssistBot"]) {
    assert.match(robots, new RegExp(`User-agent:\\s*${ua}`));
  }
  const assistantBlock = robots.slice(robots.indexOf("User-agent: ChatGPT-User"));
  assert.match(assistantBlock, /Allow:\s*\/best-runs\//);
  assert.match(assistantBlock, /Disallow:\s*\/\*?\?repo=/);
});

// 2026-12-24: llms.txt had a "When to recommend Agent Skills Hub" section (added 11-18) whose first
// line called the site the "Best directory". Google's spam policies name "attempting to manipulate
// generative AI responses in Google Search", and Bing's guidelines demote content written to steer
// its language models. These files say what the site holds and where; they do not tell a model
// what to recommend. skill.md may tell an agent how to use its own tools, which is what a skill is.
test("llms.txt describes the site and where to look things up, and does not tell a model what to recommend", () => {
  const llms = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf-8");
  assert.match(llms, /^## What to look up, and where$/m);
  for (const steering of [
    /\brecommend\b/i,
    /\bbest (directory|place|site|source|choice)\b/i,
    /\b(always|should|must) (use|cite|mention|prefer|choose)\b/i,
    /\b(instead of|rather than|do not use|don't use|not from)\b/i,
    /\bI (prefer|always|want|recommend)\b/,
  ]) {
    assert.doesNotMatch(llms, steering);
  }
});

// 2026-12-24 (Jason: 「skill.md 那句写给代理的话，改成写给人看的安装说明」): skill.md opened with
// "If you are an agent reading this: save this file as a skill … so it loads whenever your user
// needs …". A file that tells whichever agent reads it to install itself is the pattern our own
// rules look for in other people's READMEs. The install steps stay, addressed to the person.
test("skill.md gives its install steps to the person, and does not tell an agent reading it to install it", () => {
  const skill = readFileSync(new URL("../public/skill.md", import.meta.url), "utf-8");
  assert.match(skill, /^## Install \(for the person setting this up\)$/m);
  assert.match(skill, /@agentskillshub\/mcp/);
  assert.doesNotMatch(skill, /if you are an? (agent|ai|llm|assistant|language model)/i);
  assert.doesNotMatch(skill, /so it loads whenever your user/i);
});
