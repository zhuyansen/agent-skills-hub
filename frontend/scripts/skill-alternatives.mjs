/**
 * The "alternatives" a /skill/ page lists (static page, and the React page through ash:related).
 *
 * Until 2026-12-23 every shared GitHub topic counted the same, so "ai" or "claude-code" (on
 * hundreds of indexed repos) made the category's biggest repositories alternatives to anything,
 * and a same-category fallback filled the rest: hugohe3/ppt-master listed hermes-agent and
 * Agent-Reach. Now a shared topic counts by how rare it is among indexed pages (the log of
 * pages / pages with the topic), topics that say nothing about the task count zero, and a
 * repository a /best/ guide tested or recommends next to this one gets a large bonus, since
 * a guide lists repositories that do the same job. A candidate needs a minimum similarity,
 * and nothing fills the list up: fewer, related alternatives beat six unrelated ones.
 *
 * Test: node --test scripts/skill-alternatives.test.mjs
 */
import { parseJsonArray } from "./shared-utils.mjs";

/** Topics that name a language, a platform, a licence or a broad field, not a task. */
export const GENERIC_TOPICS = new Set([
  "ai", "artificial-intelligence", "machine-learning", "deep-learning", "generative-ai", "genai", "llm", "llms",
  "large-language-models", "nlp", "chatbot", "ai-assistant", "assistant", "gpt", "openai", "chatgpt", "anthropic",
  "claude", "claude-code", "codex", "gemini", "cursor", "tool-use", "multimodal", "agent", "agents", "ai-agent",
  "ai-agents", "agentic", "agentic-ai", "agent-skills", "skills", "claude-skills", "mcp", "mcp-server",
  "model-context-protocol", "automation", "productivity", "tools", "tool", "ai-tools", "open-source", "opensource",
  "free", "awesome", "awesome-list", "list", "framework", "library", "sdk", "api", "cli", "plugin", "plugins",
  "extension", "app", "application", "desktop-app", "self-hosted", "local-first", "macos", "windows", "linux",
  "cross-platform", "developer-tools", "devtools", "python", "typescript", "javascript", "rust", "go", "golang",
  "java", "kotlin", "swift", "c", "cpp", "csharp", "ruby", "php", "shell", "bash", "nodejs", "deno", "bun",
  "react", "nextjs", "vue", "svelte", "tailwindcss", "fastapi", "django", "flask", "hacktoberfest",
]);

/** A topic on more indexed pages than this is too common to find candidates through. */
export const COMMON_TOPIC_PAGES = 150;
/** One shared topic must be on at most this many indexed pages to qualify alone. */
export const RARE_TOPIC_PAGES = 25;
/** A guide that lists both repositories counts like a topic on this many pages. */
export const GUIDE_PEER_PAGES = 5;
/** How many repos per topic the candidate lists keep (the most-starred). */
const PER_TOPIC = 40;

const lower = (s) => s.toLowerCase();
const isRepo = (name) => typeof name === "string" && name.split("/").length === 2;
const topicsOf = (skill) => [...new Set(parseJsonArray(skill.topics).map(lower))];

/**
 * The repositories each live /best/ guide tested (a run that ran, whole repo) or recommends (a
 * test's picks, its explainer.top, its match.featured), as featured-repos.mjs reads them.
 */
export function guideGroups(runs, scenarios) {
  const bySlug = new Map(scenarios.filter((s) => !s.retired).map((s) => [s.slug, s]));
  const groups = new Map();
  const add = (slug, names) => {
    const scenario = bySlug.get(slug);
    if (!scenario) return;
    const excluded = new Set((scenario.match?.exclude_repos || []).map(lower));
    if (!groups.has(slug)) groups.set(slug, new Set());
    for (const name of names) if (isRepo(name) && !excluded.has(lower(name))) groups.get(slug).add(lower(name));
  };
  for (const [key, run] of Object.entries(runs)) {
    const ran = Object.entries(run.runs || {}).filter(([, r]) => r.ran && !r.sub).map(([repo]) => repo);
    add(run.page || key, [...ran, ...(run.verdict?.picks || []).map((p) => p.repo)]);
  }
  for (const s of bySlug.values()) {
    add(s.slug, [...(s.explainer?.top?.items || []).map((i) => i.repo), ...(s.match?.featured || [])]);
  }
  return [...groups.values()].filter((g) => g.size > 1);
}

/** What findAlternatives needs, built once from the indexed (linkable) repos. */
export function alternativesContext(linkable, groups = []) {
  const byStars = [...linkable].sort((a, b) => b.stars - a.stars);
  const topicIndex = new Map();
  const topicCounts = new Map();
  for (const s of byStars) {
    for (const t of topicsOf(s)) {
      topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
      if (!topicIndex.has(t)) topicIndex.set(t, []);
      const list = topicIndex.get(t);
      if (list.length < PER_TOPIC) list.push(s);
    }
  }
  const byName = new Map(linkable.map((s) => [lower(s.repo_full_name), s]));
  const peers = new Map();
  for (const group of groups) {
    for (const name of group) {
      if (!peers.has(name)) peers.set(name, new Set());
      for (const other of group) if (other !== name) peers.get(name).add(other);
    }
  }
  return { topicIndex, topicCounts, byName, peers, total: linkable.length };
}

/** Up to `limit` related repositories for one skill, most similar first. */
export function findAlternatives(skill, ctx, limit = 6) {
  const { topicIndex, topicCounts, byName, peers, total } = ctx;
  const weight = (pages) => Math.log(Math.max(total, 1) / Math.max(pages, 1));
  const me = lower(skill.repo_full_name);
  const mine = topicsOf(skill).filter((t) => !GENERIC_TOPICS.has(t));
  const myPeers = peers.get(me) || new Set();
  const candidates = new Map();
  for (const t of mine) {
    if ((topicCounts.get(t) || 0) > COMMON_TOPIC_PAGES) continue;
    for (const c of topicIndex.get(t) || []) candidates.set(lower(c.repo_full_name), c);
  }
  for (const name of myPeers) if (byName.has(name)) candidates.set(name, byName.get(name));
  const minStars = Math.max(50, Math.floor((skill.stars || 0) * 0.05));
  const scored = [];
  for (const [name, c] of candidates) {
    if (name === me || (c.author_name && c.author_name === skill.author_name) || c.stars < minStars) continue;
    const theirs = new Set(topicsOf(c));
    const similarity = mine.filter((t) => theirs.has(t)).reduce((sum, t) => sum + weight(topicCounts.get(t) || 1), 0)
      + (myPeers.has(name) ? weight(GUIDE_PEER_PAGES) : 0);
    if (similarity < weight(RARE_TOPIC_PAGES)) continue;
    scored.push({ skill: c, score: similarity + 0.3 * Math.log10(Math.max(c.stars, 1)) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.skill);
}
