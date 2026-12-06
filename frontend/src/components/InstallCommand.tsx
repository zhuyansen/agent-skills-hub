import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { trackEvent } from "../lib/analytics";
import { retargetKind, retargetedSlug, rewriteMirrorCommand } from "../lib/goneRepo.mjs";
import { withMethod } from "../lib/installLabels.mjs";
import type { Skill } from "../types/skill";

interface Props {
  skill: Skill;
  /** Install lines taken verbatim from the README, when the page has them. */
  readmeCommands?: string[];
}

export interface InstallOption {
  label: string;
  /** The label before numbering: "Claude Code 1/2" and "Claude Code 2/2" share "Claude Code". */
  method: string;
  command: string;
  primary?: boolean;
  fromReadme?: boolean;
}

// What the first word of a README install line says about it, as a tab label.
const LABELS: Record<string, string> = {
  npm: "npm", npx: "npx", pnpm: "pnpm", yarn: "yarn", bun: "bun", bunx: "bunx",
  pip: "pip", pipx: "pipx", uv: "uv", uvx: "uvx", brew: "Homebrew", cargo: "Cargo",
  go: "Go", gem: "gem", docker: "Docker", claude: "Claude Code", "/plugin": "Claude Code",
  codex: "Codex", git: "Git Clone",
};

const labelOf = (command: string) => LABELS[command.split(/\s+/)[0].toLowerCase()] ?? "README";

// The `skills` CLI copies a repository's SKILL.md folders into each agent's skill
// directory, so it works for any repository that holds skills.
const SKILL_AGENTS: [string, string][] = [
  ["claude-code", "Claude Code"],
  ["cursor", "Cursor"],
  ["codex", "Codex"],
  ["opencode", "OpenCode"],
];

/**
 * Install options for a repository: the README's own install lines first (verbatim),
 * then the `skills` CLI for skill repositories, then git clone. Nothing is guessed from
 * the category or the language, the same rule as the static page
 * (scripts/skill-install.mjs). A guessed `npx <repo>` or `pip install <repo>` names a
 * package that may not exist, and the old Claude Code tab handed the GitHub page to
 * mcp-remote as if it were a hosted MCP server, a command that can never run; it was the
 * default on 10,422 of 15,063 skill pages (reported by a maintainer, 2026-10-21).
 */
export function getInstallCommands(
  skill: Skill,
  readmeCommands: string[] = [],
): InstallOption[] {
  const isMirror =
    skill.repo_status === "gone" &&
    retargetKind(skill.repo_full_name, skill.repo_url) === "mirror";
  const mirrorSlug = isMirror ? retargetedSlug(skill.repo_full_name, skill.repo_url) : null;
  const name = mirrorSlug ?? skill.repo_full_name;
  const options: Omit<InstallOption, "method">[] = readmeCommands.map((raw) => {
    const command = mirrorSlug ? rewriteMirrorCommand(raw, skill.repo_full_name, mirrorSlug) : raw;
    return {
      label: labelOf(command),
      command,
      fromReadme: true,
    };
  });
  const taken = (label: string) => options.some((o) => o.label === label);
  if ((skill.category || "").toLowerCase().includes("skill")) {
    for (const [agent, label] of SKILL_AGENTS) {
      if (!taken(label)) options.push({ label, command: `npx skills add ${name} --agent ${agent}` });
    }
  }
  if (!taken("Git Clone")) {
    options.push({ label: "Git Clone", command: `git clone https://github.com/${name}.git` });
  }
  return withMethod(options).map((o, i) => ({ ...o, primary: i === 0 }));
}

/** How long the button says the command was copied. */
const COPIED_MS = 2000;

/**
 * Puts text on the clipboard; without clipboard permission, the old way through a selection.
 * False when neither worked, so the button does not claim a copy that did not happen.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  }
}

/**
 * Whether something was just copied, for COPIED_MS after the last copy. One timer, restarted
 * by each copy: two quick clicks used to leave two, and the first one hid the confirmation
 * of the second.
 */
function useCopied(): [boolean, (on: boolean) => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const mark = (on: boolean) => {
    window.clearTimeout(timer.current);
    setCopied(on);
    if (on) timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  };
  return [copied, mark];
}

export function InstallCommand({ skill, readmeCommands = [] }: Props) {
  const { lang, t } = useI18n();
  const commands = getInstallCommands(skill, readmeCommands);
  const [activeIdx, setActiveIdx] = useState(0);
  const [copied, markCopied] = useCopied();
  const isMirror =
    skill.repo_status === "gone" &&
    retargetKind(skill.repo_full_name, skill.repo_url) === "mirror";
  const mirrorSlug = isMirror ? retargetedSlug(skill.repo_full_name, skill.repo_url) : null;

  const active = commands[activeIdx];

  const handleCopy = async () => {
    const copied = await copyText(active.command);
    markCopied(copied);
    // The event the /best/ pages send for their Copy buttons, so a copy counts the same on
    // both; `surface` tells them apart (the /best/ script sends none). This button reported
    // nothing until 2026-12-06, while it took twice the clicks of the /best/ ones.
    // `method` is the tool; `tab` is the tab as shown, numbered when one tool has two commands.
    trackEvent("copy_install", {
      repo: skill.repo_full_name,
      surface: "skill_detail",
      method: active.method,
      tab: active.label,
      copied,
    });
  };

  return (
    <div className="w-full">
      {mirrorSlug && (
        <div className="mb-1.5 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 font-semibold">
            {lang === "zh" ? "镜像安装命令" : "Mirror install"}
          </span>
          <span>
            {lang === "zh"
              ? `指向归档镜像 ${mirrorSlug}（原仓库已 404）`
              : `Uses archived mirror ${mirrorSlug} (original repo 404)`}
          </span>
        </div>
      )}
      {/* Tab selector for multiple install methods */}
      {commands.length > 1 && (
        <div className="flex flex-wrap items-center gap-1 mb-2">
          {commands.map((cmd, i) => (
            <button
              key={cmd.label}
              onClick={() => {
                setActiveIdx(i);
                markCopied(false);
              }}
              className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                i === activeIdx
                  ? "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 font-medium"
                  : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
              }`}
            >
              {cmd.label}
            </button>
          ))}
        </div>
      )}

      {/* Command display with copy button */}
      <div className="flex items-center gap-2 bg-gray-900 dark:bg-gray-950 rounded-lg pl-4 pr-2 py-2.5 group">
        <code className="flex-1 min-w-0 text-sm text-green-400 font-mono whitespace-nowrap overflow-x-auto select-all">
          {active.command}
        </code>
        {/* The check alone was easy to miss (2026-12: repeated clicks on this button, with
            the command already copied), so the button also says so, to screen readers too. */}
        <button
          onClick={handleCopy}
          className={`shrink-0 h-8 flex items-center justify-center gap-1 rounded-md hover:bg-gray-700 transition-colors text-gray-400 hover:text-white cursor-pointer ${copied ? "px-2" : "w-8"}`}
          aria-label={copied ? t("detail.copied") : t("detail.copyCommand")}
          title={t("detail.copyCommand")}
        >
          {copied ? (
            <>
              <svg
                className="w-4 h-4 text-green-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
              <span className="text-xs font-medium text-green-400 whitespace-nowrap">
                {t("detail.copied")}
              </span>
            </>
          ) : (
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </svg>
          )}
        </button>
        <span className="sr-only" role="status">
          {copied ? t("detail.copied") : ""}
        </span>
      </div>
      {active.fromReadme && (
        <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
          {t("detail.installFromReadme")}
        </p>
      )}
    </div>
  );
}
