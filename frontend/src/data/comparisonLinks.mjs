/**
 * Canonical head-to-head comparison metadata shared by the React SPA
 * (SiteFooter, SkillComparisons) and static HTML generators
 * (generate-skill-pages.mjs, generate-comparison-pages.mjs).
 *
 * Every slug matches frontend/scripts/comparison-pairs.json and uses
 * canonical trailing slashes (/compare/<slug>/).
 */

export const COMPARISON_LINKS = [
  {
    slug: "langgraph-vs-crewai",
    a: "langchain-ai/langgraph",
    b: "crewAIInc/crewAI",
    labelEn: "LangGraph vs CrewAI",
    labelZh: "LangGraph vs CrewAI 对比",
    categories: ["agent-tool", "ai-skill"],
    guideSlugs: ["multi-agent", "knowledge-base", "cli-tools"],
  },
  {
    slug: "langchain-vs-langgraph",
    a: "langchain-ai/langchain",
    b: "langchain-ai/langgraph",
    labelEn: "LangChain vs LangGraph",
    labelZh: "LangChain vs LangGraph 对比",
    categories: ["agent-tool"],
    guideSlugs: ["multi-agent", "knowledge-base"],
  },
  {
    slug: "browser-use-vs-claude-code",
    a: "browser-use/browser-use",
    b: "anthropics/claude-code",
    labelEn: "Browser Use vs Claude Code",
    labelZh: "Browser Use vs Claude Code 对比",
    categories: ["agent-tool", "claude-skill"],
    guideSlugs: ["browser-automation", "claude-code-skills", "web-scraping"],
  },
  {
    slug: "claude-code-vs-claude-skills",
    a: "anthropics/claude-code",
    b: "anthropics/skills",
    labelEn: "Claude Code vs Claude Skills",
    labelZh: "Claude Code vs Claude Skills 对比",
    categories: ["claude-skill", "agent-tool"],
    guideSlugs: ["claude-code-skills", "cli-tools", "refactoring"],
  },
  {
    slug: "autogen-vs-crewai",
    a: "microsoft/autogen",
    b: "crewAIInc/crewAI",
    labelEn: "AutoGen vs CrewAI",
    labelZh: "AutoGen vs CrewAI 对比",
    categories: ["agent-tool"],
    guideSlugs: ["multi-agent", "code-review"],
  },
  {
    slug: "n8n-vs-langflow",
    a: "n8n-io/n8n",
    b: "langflow-ai/langflow",
    labelEn: "n8n vs Langflow",
    labelZh: "n8n vs Langflow 对比",
    categories: ["agent-tool", "llm-plugin"],
    guideSlugs: ["mcp-api", "multi-agent", "browser-automation"],
  },
  {
    slug: "github-mcp-vs-n8n-mcp",
    a: "github/github-mcp-server",
    b: "czlonkowski/n8n-mcp",
    labelEn: "GitHub MCP vs n8n MCP",
    labelZh: "GitHub MCP vs n8n MCP 对比",
    categories: ["mcp-server"],
    guideSlugs: ["mcp-for-github", "mcp-api", "cli-tools"],
  },
  {
    slug: "deepagents-vs-autogen",
    a: "langchain-ai/deepagents",
    b: "microsoft/autogen",
    labelEn: "DeepAgents vs AutoGen",
    labelZh: "DeepAgents vs AutoGen 对比",
    categories: ["agent-tool"],
    guideSlugs: ["multi-agent", "knowledge-base"],
  },
  {
    slug: "official-mcp-vs-awesome-mcp",
    a: "modelcontextprotocol/servers",
    b: "punkpeye/awesome-mcp-servers",
    labelEn: "Official MCP vs Awesome MCP",
    labelZh: "官方 MCP vs 社区 MCP 清单",
    categories: ["mcp-server"],
    guideSlugs: ["mcp-for-github", "mcp-database", "mcp-api"],
  },
  {
    slug: "ollama-vs-open-webui",
    a: "ollama/ollama",
    b: "open-webui/open-webui",
    labelEn: "Ollama vs Open WebUI",
    labelZh: "Ollama vs Open WebUI 对比",
    categories: ["llm-plugin", "agent-tool"],
    guideSlugs: ["local-llm", "knowledge-base"],
  },
  {
    slug: "openmotion-vs-hyperframes",
    a: "nexu-io/openmotion",
    b: "heygen-com/hyperframes",
    labelEn: "OpenMotion vs HyperFrames",
    labelZh: "OpenMotion vs HyperFrames 对比",
    categories: ["claude-skill", "ai-skill"],
    guideSlugs: ["claude-motion-alternatives", "animation-skills", "claude-video-skills"],
  },
  {
    slug: "openmotion-vs-remotion",
    a: "nexu-io/openmotion",
    b: "remotion-dev/remotion",
    labelEn: "OpenMotion vs Remotion",
    labelZh: "OpenMotion vs Remotion 对比",
    categories: ["claude-skill", "ai-skill"],
    guideSlugs: ["claude-motion-alternatives", "animation-skills", "claude-video-skills", "remotion-skills"],
  },
  {
    slug: "hyperframes-vs-remotion",
    a: "heygen-com/hyperframes",
    b: "remotion-dev/remotion",
    labelEn: "HyperFrames vs Remotion",
    labelZh: "HyperFrames vs Remotion 对比",
    categories: ["claude-skill", "ai-skill"],
    guideSlugs: ["claude-motion-alternatives", "animation-skills", "claude-video-skills", "remotion-skills"],
  },
  {
    slug: "openai-slides-vs-codex-ppt-skill",
    a: "openai/skills",
    b: "ningzimu/codex-ppt-skill",
    labelEn: "OpenAI $slides vs codex-ppt-skill",
    labelZh: "OpenAI 官方 $slides vs codex-ppt-skill 对比",
    categories: ["codex-skill", "ai-skill"],
    guideSlugs: ["ppt-presentation", "codex-skills"],
  },
];

/** Priority comparisons surfaced in the sitewide footer (the 9 flagship head-to-head pages). */
export const FOOTER_COMPARISON_SLUGS = [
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

export const FOOTER_COMPARISON_LINKS = FOOTER_COMPARISON_SLUGS.map((slug) =>
  COMPARISON_LINKS.find((item) => item.slug === slug),
).filter(Boolean);

/** Head-to-head comparisons featuring a specific repository (case-insensitive owner/repo). */
export function comparisonsForRepo(repoFullName) {
  if (!repoFullName) return [];
  const key = repoFullName.toLowerCase();
  return COMPARISON_LINKS.filter(
    (item) => item.a.toLowerCase() === key || item.b.toLowerCase() === key,
  );
}

/** Head-to-head comparisons relevant to a /category/<slug>/ page. */
export function comparisonsForCategory(catSlug) {
  if (!catSlug) return [];
  return COMPARISON_LINKS.filter((item) => item.categories.includes(catSlug));
}

/** Related /best/<slug>/ guide slugs for a /compare/<slug>/ page. */
export function guideSlugsForComparison(slug) {
  const found = COMPARISON_LINKS.find((item) => item.slug === slug);
  return found ? found.guideSlugs : [];
}
