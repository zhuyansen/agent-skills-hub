interface Props {
  platforms: string; // JSON string
  max?: number;
}

const PLATFORM_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  python: { label: "Python", color: "text-yellow-800 dark:text-yellow-300", bg: "bg-yellow-50 dark:bg-yellow-950/50" },
  node: { label: "Node.js", color: "text-green-800 dark:text-green-300", bg: "bg-green-50 dark:bg-green-950/50" },
  go: { label: "Go", color: "text-cyan-800 dark:text-cyan-300", bg: "bg-cyan-50 dark:bg-cyan-950/50" },
  rust: { label: "Rust", color: "text-orange-800 dark:text-orange-300", bg: "bg-orange-50 dark:bg-orange-950/50" },
  docker: { label: "Docker", color: "text-blue-800 dark:text-blue-300", bg: "bg-blue-50 dark:bg-blue-950/50" },
  cli: { label: "CLI", color: "text-gray-800 dark:text-gray-300", bg: "bg-gray-100 dark:bg-gray-800/80" },
  claude: { label: "Claude", color: "text-violet-800 dark:text-violet-300", bg: "bg-violet-50 dark:bg-violet-950/50" },
  codex: { label: "Codex", color: "text-emerald-800 dark:text-emerald-300", bg: "bg-emerald-50 dark:bg-emerald-950/50" },
  gemini: { label: "Gemini", color: "text-blue-800 dark:text-blue-300", bg: "bg-blue-50 dark:bg-blue-950/50" },
  mcp: { label: "MCP", color: "text-indigo-800 dark:text-indigo-300", bg: "bg-indigo-50 dark:bg-indigo-950/50" },
  vscode: { label: "VS Code", color: "text-blue-800 dark:text-blue-300", bg: "bg-blue-50 dark:bg-blue-950/50" },
  browser: { label: "Browser", color: "text-pink-800 dark:text-pink-300", bg: "bg-pink-50 dark:bg-pink-950/50" },
  java: { label: "Java", color: "text-red-800 dark:text-red-300", bg: "bg-red-50 dark:bg-red-950/50" },
  ruby: { label: "Ruby", color: "text-red-800 dark:text-red-300", bg: "bg-red-50 dark:bg-red-950/50" },
  shell: { label: "Shell", color: "text-gray-800 dark:text-gray-300", bg: "bg-gray-100 dark:bg-gray-800/80" },
};

export function PlatformBadges({ platforms, max = 4 }: Props) {
  let parsed: string[] = [];
  try {
    parsed = JSON.parse(platforms);
  } catch {
    return null;
  }

  if (parsed.length === 0) return null;

  const shown = parsed.slice(0, max);
  const remaining = parsed.length - max;

  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((p) => {
        const config = PLATFORM_CONFIG[p] || { label: p, color: "text-gray-700 dark:text-gray-300", bg: "bg-gray-50 dark:bg-gray-800/80" };
        return (
          <span
            key={p}
            className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded ${config.bg} ${config.color}`}
          >
            {config.label}
          </span>
        );
      })}
      {remaining > 0 && (
        <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-800/80 rounded">
          +{remaining}
        </span>
      )}
    </div>
  );
}
