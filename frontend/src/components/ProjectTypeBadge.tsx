const TYPE_CONFIG: Record<string, { label: string; color: string }> = {
  "agent-framework": {
    label: "Agent框架",
    color: "text-purple-700 bg-purple-50 border-purple-200 dark:text-purple-300 dark:bg-purple-950/50 dark:border-purple-800/60",
  },
  "mcp-server": {
    label: "MCP",
    color: "text-indigo-700 bg-indigo-50 border-indigo-200 dark:text-indigo-300 dark:bg-indigo-950/50 dark:border-indigo-800/60",
  },
  "claude-skill": {
    label: "Claude Skill",
    color: "text-violet-700 bg-violet-50 border-violet-200 dark:text-violet-300 dark:bg-violet-950/50 dark:border-violet-800/60",
  },
  "codex-skill": {
    label: "OpenClaw",
    color: "text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/50 dark:border-emerald-800/60",
  },
  "agent-tool": {
    label: "Agent工具",
    color: "text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-950/50 dark:border-blue-800/60",
  },
  "llm-plugin": {
    label: "LLM插件",
    color: "text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/50 dark:border-amber-800/60",
  },
  skill: { label: "Skill", color: "text-cyan-700 bg-cyan-50 border-cyan-200 dark:text-cyan-300 dark:bg-cyan-950/50 dark:border-cyan-800/60" },
  tool: { label: "Tool", color: "text-gray-600 bg-gray-50 border-gray-200 dark:text-gray-300 dark:bg-gray-800/80 dark:border-gray-700" },
};

interface Props {
  type: string;
}

export function ProjectTypeBadge({ type }: Props) {
  const cfg = TYPE_CONFIG[type] || TYPE_CONFIG["tool"];
  return (
    <span
      className={`px-1.5 py-0.5 text-[10px] font-medium rounded border whitespace-nowrap shrink-0 ${cfg.color}`}
    >
      {cfg.label}
    </span>
  );
}
