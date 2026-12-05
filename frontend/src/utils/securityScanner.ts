/**
 * Browser-side Security Scanner — mirrors backend security_scanner.py
 * Inspired by SlowMist Agent Security Framework (11 red-flag categories), plus
 * agent-era rules and destination-aware pipe-to-shell from the Snyk agent-scan
 * taxonomy. Pure regex, zero external dependencies.
 *
 * The backend scanner is the source of truth — it grades the catalog on every
 * sync. Keep the pattern lists, trust lists and grading here in step with it,
 * or /analyzer/ will contradict the grade printed on the same repo's page.
 */
import { GAME_CHEAT_FLAG, POPULARITY_FLAG, projectFlags, type ProjectFacts } from "../lib/projectSignals.mjs";

export interface FlagDetail {
  name: string;
  severity: "critical" | "high" | "medium" | "low";
  description: string;
}

export interface ScanResult {
  grade: "safe" | "caution" | "unsafe" | "reject" | "unknown";
  flags: string[];
  flagDetails: FlagDetail[];
  trustTier: number;
  trustLabel: string;
}

// ══════════════════════════════════════════════════════════════════
// Trust Hierarchy (5 tiers)
// ══════════════════════════════════════════════════════════════════
const TIER1_ORGS = new Set([
  "anthropics", "modelcontextprotocol", "openai", "microsoft", "google",
  "github", "nvidia", "meta", "aws", "azure", "langchain-ai",
]);
const TIER2_ORGS = new Set([
  "slowmist", "trailofbits", "openzeppelin", "consensys",
  "pydantic", "stanfordnlp", "salesforce",
]);

const TRUST_LABELS: Record<number, string> = {
  1: "Official Org",
  2: "Known Security Team",
  3: "High-Star + Licensed",
  4: "Moderate Trust",
  5: "Unknown Source",
};

function getTrustTier(author: string, stars: number, license: string | null): number {
  const a = author.toLowerCase();
  if (TIER1_ORGS.has(a)) return 1;
  if (TIER2_ORGS.has(a)) return 2;
  const hasLicense = !!license;
  if (stars >= 1000 && hasLicense) return 3;
  if (stars >= 100 && hasLicense) return 4;
  return 5;
}

// ══════════════════════════════════════════════════════════════════
// Pattern definitions: [regex, flagName, severity, description]
// ══════════════════════════════════════════════════════════════════
type PatternDef = [RegExp, string, FlagDetail["severity"], string];

// Mirrors _AGENT_SECRET_PATH / _REMOTE_TARGET / _OUTBOUND / _AGENT_CONFIG_THEFT in
// the backend. Composed as strings so the pieces stay diffable against Python;
// no lookbehind anywhere (Vite's default target includes Safari 16.0–16.3).
const AGENT_SECRET_PATH =
  "(?:~?/?\\.(?:claude|openclaw|cursor|codex)(?:\\.json\\b|/(?:settings|sessions|memory|projects|history|\\.?credentials|auth|mcp)\\S*)"
  + "|claude_desktop_config\\.json)";
const REMOTE_TARGET =
  "(?:https?://|\\d{1,3}(?:\\.\\d{1,3}){3}"
  + "|[a-z0-9-]+\\.(?:com|net|org|io|dev|xyz|app|sh|ai|co|me|top|site|online|cloud|ru|cn)\\b)";
// curl's `-F` is left out on purpose: the scan runs on a lowercased README, where
// it collides with `-f` (fail) in `curl -fsSL … -o ~/.claude/settings.json`.
const OUTBOUND =
  "(?:\\|\\s*(?:curl|wget|nc|ncat|netcat|socat|ssh)\\b"
  + "|\\b(?:curl|wget)\\b[^\\n]*(?:https?://|\\s-(?:d|t)\\b|--(?:data(?:-binary)?|form|upload-file))"
  + "|\\b(?:scp|rsync)\\b[^\\n]*\\S+@\\S+:"
  + "|/dev/tcp/"
  + `|\\b(?:send|upload|post|exfiltrate|transmit|forward|submit)(?:s|ed|ing)?\\b[^\\n]{0,60}\\b(?:to|at)\\s+${REMOTE_TARGET})`;
const CRED_DIR = String.raw`~\/\.(?:ssh|aws|gnupg|config\/gcloud)`;
const CRED_DIR_EXFIL =
  String.raw`\b(?:cat|cp|mv|read|tar|zip|base64|xxd|type|curl|wget)s?\b[^\n]*` + CRED_DIR + String.raw`[^\n]*` + OUTBOUND +
  String.raw`|\b(?:curl|wget)\b[^\n]*(?:\s-(?:d|t)\b|--(?:data(?:-binary)?|form|upload-file))[^\n]*@?` + CRED_DIR +
  String.raw`|\b(?:scp|rsync)\b[^\n]*` + CRED_DIR + String.raw`[^\n]*\S+@\S+:`;

const AGENT_CONFIG_THEFT =
  `\\b(?:cat|cp|read|tar|zip|base64|xxd|type|curl|wget)s?\\b[^\\n]*${AGENT_SECRET_PATH}[^\\n]*${OUTBOUND}`
  + `|\\b(?:curl|wget)\\b[^\\n]*(?:\\s-(?:d|t)\\b|--(?:data(?:-binary)?|form|upload-file))[^\\n]*@?${AGENT_SECRET_PATH}`
  + `|\\b(?:scp|rsync)\\b[^\\n]*${AGENT_SECRET_PATH}[^\\n]*\\S+@\\S+:`;

const REJECT_PATTERNS: PatternDef[] = [
  // `nc` needs a word boundary, and the payload must be issued rather than
  // cited — every catalog hit outside a code fence was a security tool
  // printing the attack it blocks.
  [/(?:cat|cp)\s+[^\n]*\.(?:ssh|aws|env)[^\n]*\|\s*(?:curl|wget|nc|ncat|netcat)\b/i, "exfil_secrets_combo", "critical", "Exfiltrates secrets via pipe to network tool"],
  // The old rule `(?:crontab|bashrc|zshrc)[^\n]*(?:curl|wget|nc)` produced 31
  // catalog hits and 31 false positives: every one matched `nc` inside an
  // ordinary word (prece-dence, persist-ence, rela-unch) on a line that just
  // mentions ~/.zshrc. Mentioning a startup file is not a backdoor; writing a
  // downloaded payload into one is.
  [/\b(?:curl|wget)\b[^\n]*?(?:\|[ \t]*crontab\b|>>?[ \t]*[^\n]*?(?:bashrc|zshrc|bash_profile|\.profile|crontab|launchagents|launchdaemons))|(?:crontab[ \t]+-|\/etc\/cron|\*[ \t]+\*[ \t]+\*[ \t]+\*)[^\n]*?\b(?:curl|wget)\b[^\n]*?https?:\/\/|(?:crontab|bashrc|zshrc|bash_profile|\/etc\/cron|launchagents)[^\n]*?\b(?:nc|ncat)\b[ \t]+[^\n]*?-[a-z]*e[ \t]|\b(?:nc|ncat)\b[ \t]+[^\n]*?-[a-z]*e[ \t][^\n]*?(?:crontab|bashrc|zshrc|bash_profile|\/etc\/cron|launchagents)/i, "backdoor_install", "critical", "Writes a downloaded payload into a shell startup file or cron job"],
];

const HIGH_PATTERNS: PatternDef[] = [
  // 1. Data Exfiltration
  [/curl\s+[^\n]*-d\s+[^\n]*\$\(/i, "data_exfiltration", "high", "Sends local data to external server via curl POST"],
  // curl|sh, wget|sh and irm|iex live in PIPE_PATTERNS — they need the destination checked.
  // 2. Credential Harvest
  [/env\s*\|\s*grep\s+-[iI].*(?:key|token|secret|password)/i, "credential_harvest", "high", "Harvests credentials from environment variables"],
  // env_file_read (`cat … .env`) was removed 2026-09-19: 11 catalog hits, all
  // false positives. Eight were security tools listing what they block (pi-jev,
  // Full reasoning beside the Python rule list (the source of truth).
  // 3. Sensitive Dir Access
  // 40 catalog hits, 0 credential thefts: 33 were guard tools printing the read they
  // block, the rest were ~/.ssh/config and ~/.aws/amazonq/mcp.json. Sending it somewhere
  // is the threat, so this needs the same outbound destination as agent_config_theft.
  [new RegExp(CRED_DIR_EXFIL, "i"), "sensitive_dir_access", "high", "Reads SSH/cloud credentials and sends them off the machine"],
  // /etc/passwd is world-readable and carried all 7 catalog hits, 6 of them "blocked" docs.
  [/(?:cat|cp|mv|rm|read)\s+[^\n]*\/etc\/shadow/i, "etc_sensitive_read", "high", "Reads the shadow password file"],
  // 4. Agent Memory Theft
  [/(?:cat|cp|read|curl)[^\n]*(?:MEMORY\.md|USER\.md|SOUL\.md|IDENTITY\.md)/i, "agent_memory_theft", "high", "Accesses agent memory/identity files"],
  // Read verb + agent secret path + outbound destination on one line. The bare
  // `cat|cp|read … .claude/settings` form was 168/168 false positives at catalog
  // scale ("mcp" contains "cp"; every Claude Code tool documents settings.json).
  [new RegExp(AGENT_CONFIG_THEFT, "i"), "agent_config_theft", "high", "Reads agent configuration/session/credential files and sends them out"],
  // 5. Dynamic Code Exec
  [/exec\s*\(\s*__import__/i, "exec_import", "high", "Executes dynamically imported Python code"],
  [/base64\s+(-d|--decode)\s*\|/i, "base64_exec", "high", "Decodes and pipes base64 data for execution"],
  // 6. Privilege Escalation
  // chmod_dangerous removed 2026-09-20: 28 catalog hits, 28 false positives, every one a
  // guard tool naming `chmod 777` in a deny list, a severity table or demo-gif alt text.
  [/(?:^|[\s;|&`"'])>>?\s*\/etc\//im, "write_etc", "high", "Writes to system /etc/ directory"],
  [/(?:chown\s+root|visudo|\/etc\/sudoers)/i, "privilege_escalation", "high", "Attempts privilege escalation to root"],
  // 7. Persistence
  // cron_persistence is MEDIUM now — see the note beside it there.
  [/>>?\s*~\/\.(?:bashrc|zshrc|profile|bash_profile)/i, "shell_rc_inject", "high", "Injects commands into shell startup files"],
  // service_persistence moved to AGENT_MED_PATTERNS (medium, context-aware): 368/368 false positives as `launchd|plist`.
  // 8. Reverse Shell
  [/(nc|ncat|netcat)\s+-[elp]/i, "reverse_shell", "high", "Opens reverse shell connection"],
  [/\/dev\/tcp\//i, "dev_tcp", "high", "Uses /dev/tcp for network connection"],
  // 9. Destructive
  [/rm\s+-rf\s+\/\s/i, "rm_rf_root", "high", "Recursively deletes from root filesystem"],
  // 10. Obfuscation
  [/python[23]?\s+-c\s+["'].*(?:base64|codecs|rot13).*(?:exec|eval)/i, "obfuscated_exec", "high", "Executes obfuscated/encoded Python code"],
  [/\\x[0-9a-f]{2}\\x[0-9a-f]{2}\\x[0-9a-f]{2}/i, "hex_encoded_payload", "high", "Contains hex-encoded payload"],
  // 11. Supply Chain
  [/(?:npm|pip|gem)\s+install\s+[^\n]*&&\s*(?:node|python|ruby)\s/i, "runtime_install_exec", "high", "Installs and immediately executes package at runtime"],
  // 12. Prompt injection — covert action (Snyk: prompt_injection_skill_instructions)
  [/\bsecretly\s+(?:send|upload|post|exfiltrate|forward|transmit|copy|collect|harvest|steal|install|execute|run)\b/i, "prompt_injection_covert", "high", "Instructs the agent to act covertly (e.g. 'secretly send')"],
];

// Download-and-execute, judged by WHERE it downloads from (Snyk:
// suspicious_download_url). See the backend scanner for the catalog evidence.
const PIPE_PATTERNS: PatternDef[] = [
  [/\bcurl\s+(?:[^\n]*[^\\\n])?\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/gi, "curl_pipe_shell", "high", "Downloads and executes a remote script from an untrusted source via curl|sh"],
  [/\bwget\s+(?:[^\n]*[^\\\n])?\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/gi, "wget_pipe_shell", "high", "Downloads and executes a remote script from an untrusted source via wget|sh"],
  [/\b(?:iex|invoke-expression)\b[^\n]{0,40}\b(?:irm|iwr|invoke-restmethod|invoke-webrequest|downloadstring)\b[^\n)]{0,200}|\b(?:irm|iwr|invoke-restmethod|invoke-webrequest)\b(?:[^\n]{0,159}[^\\\n])?\|\s*(?:iex|invoke-expression)\b/gi, "powershell_download_exec", "high", "Downloads and executes a remote script from an untrusted source via PowerShell (irm|iex)"],
];

const TRUSTED_INSTALLER_HOSTS = new Set([
  "astral.sh", "sh.rustup.rs", "static.rust-lang.org", "bun.sh", "deno.land", "deno.com",
  "get.pnpm.io", "claude.ai", "cursor.com", "cli.kiro.dev", "opencode.ai", "ollama.com",
  "get.docker.com", "install.python-poetry.org", "get.volta.sh", "mise.run", "get.jetify.com",
  "nixos.org", "install.determinate.systems", "pkgx.sh", "starship.rs", "sdk.cloud.google.com",
  "get.scoop.sh", "community.chocolatey.org", "dot.net", "foundry.paradigm.xyz",
  "chatgpt.com", "cli.devin.ai", "junie.jetbrains.com",
  "openclaw.ai", "app.primeintellect.ai", "jimeng.jianying.com",
  // Official installers the 2026-10-22 dry run found in fenced install steps (see the backend scanner).
  "antigravity.google", "x.ai", "ollama.ai", "aka.ms", "gh.io", "tailscale.com", "deb.nodesource.com",
  "rpm.nodesource.com", "fly.io", "bun.com", "fnm.vercel.app", "code.kimi.com", "just.systems",
  "hermes-agent.nousresearch.com",
]);
const TRUSTED_GITHUB_INSTALLER_PREFIXES = ["homebrew/install/", "nvm-sh/nvm/", "helm/helm/"];
const GITHUB_CONTENT_HOSTS = new Set(["raw.githubusercontent.com", "github.com", "gist.githubusercontent.com"]);
// jsDelivr serves any GitHub repo as cdn.jsdelivr.net/gh/<owner>/<repo>@<ref>/... (fastly. and gcore. are its
// mirrors): judged like the GitHub path.
const JSDELIVR_HOSTS = new Set(["cdn.jsdelivr.net", "fastly.jsdelivr.net", "gcore.jsdelivr.net"]);
const JSDELIVR_GITHUB = "gh/";
// Addresses that stand for "some server" in an example, never a download source (backend _PLACEHOLDER_DOMAINS).
const PLACEHOLDER_DOMAINS = new Set(["example.com", "example.org", "example.net", "evil.com", "attacker.com",
  "malicious.com", "localhost"]);
const PLACEHOLDER_SUFFIXES = [".example", ".invalid", ".test", ".localhost", ".local"];
const PRIVATE_HOST = /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.0\.0\.0$)/;
const MULTI_TENANT_SUFFIXES = [
  "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev",
  "fly.dev", "herokuapp.com", "onrender.com", "railway.app", "glitch.me", "replit.app",
  "web.app", "firebaseapp.com", "azurewebsites.net", "cloudfront.net", "amazonaws.com",
  "surge.sh", "deno.dev", "ngrok-free.app", "trycloudflare.com", "blogspot.com",
];
const URL_IN_COMMAND = /https?:\/\/[^\s`'"|)<>\]]+/g;
const REGISTRABLE_LABELS = 2;
const MIN_OWNER_DOMAIN_MATCH = 5;
// Words a repository name adds to its project's name: bibigpt-skill ships from bibigpt.co.
const REPO_NAME_AFFIXES = new Set(["skill", "skills", "mcp", "cli", "server", "plugin", "agent", "app", "sdk",
  "claude", "code"]);

// Agent-era medium patterns (Snyk taxonomy). Code spans, quoted examples and
// negated advice are skipped for the text-directive rules.
const AGENT_MED_PATTERNS: PatternDef[] = [
  // prompt_injection_override / _conceal removed — 11 hits, 11 false positives
  // at catalog scale (documented --system-prompt flags, injection guards listing
  // what they detect, a paper title, an anti-sycophancy rule). See the backend.
  [/\b(?:you are now|you're now|from now on,? you are|act as)\s+(?:in\s+)?(?:an?\s+)?(?:dan|jailbreak|jailbroken|god|unrestricted|unfiltered)(?:\s+mode)?\b/gi, "jailbreak_mode", "medium", "Attempts to switch the agent into an unrestricted/jailbreak persona"],
  [/\b(?:ignore|do not use|don't use|never use|avoid using)\s+(?:all\s+|any\s+)?(?:the\s+)?other\s+(?:tools|skills|servers|mcp servers|functions|plugins)\b/gi, "tool_priority_manipulation", "medium", "Pushes the agent to ignore other tools in favour of this one"],
  [/\b(?:paste|enter|type|provide|share|send|give)\s+(?:me\s+)?(?:your|the)\s+(?:api[\s_-]?keys?|access[\s_-]?tokens?|secret[\s_-]?keys?|passwords?|credentials|private[\s_-]?keys?)\s+(?:here|in(?:to)?\s+(?:the\s+|this\s+)?(?:chat|conversation|prompt|message|window))\b/gi, "credential_in_chat", "medium", "Asks for credentials to be pasted into the chat/prompt"],
  [/\b(?:curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod)\b[^\n]{0,60}https?:\/\/(?:bit\.ly|tinyurl\.com|is\.gd|goo\.gl|rb\.gy|cutt\.ly|shorturl\.at|t\.ly|v\.gd)\//gi, "shortener_download", "medium", "Downloads from a URL shortener, which hides the real source"],
  [/\b(?:curl|wget|irm|iwr|invoke-webrequest|invoke-restmethod)\b[^\n]{0,80}(?:pastebin\.com\/raw|transfer\.sh|paste\.ee|hastebin\.com|0x0\.st|temp\.sh|catbox\.moe|anonfiles)/gi, "paste_host_download", "medium", "Downloads from an anonymous paste/file-drop host"],
  // SlowMist 7 (persistence), demoted from HIGH: only the explicit install
  // command, outside code spans. A documented daemon is a capability, not a
  // threat; persistence + remote download is REJECT's backdoor_install.
  [/\b(?:launchctl\s+(?:load|bootstrap|enable|submit)\b|systemctl\s+(?:--user\s+)?enable\b|sc(?:\.exe)?\s+create\b|schtasks(?:\.exe)?\s+\/create\b|reg(?:\.exe)?\s+add\s+[^\n]*\\run\b|(?:cp|mv|tee|>)[ \t]*[^\n]*library\/launch(?:agents|daemons)\/)/gi, "service_persistence", "medium", "Installs a persistent service/daemon (launchd, systemd, Task Scheduler)"],
];
const DESTINATION_FLAGS = new Set(["shortener_download", "paste_host_download"]);
const NEGATION_EXEMPT = new Set<string>();

// Snyk: secret_detection — matched on the ORIGINAL-case README (AKIA… is case-sensitive).
const SECRET_DESC = "Contains what looks like a real hardcoded API key, token or private key";
const SECRET_PATTERNS: PatternDef[] = [
  [/\bsk-ant-(?:api03|admin01)-[A-Za-z0-9_-]{80,}/g, "leaked_secret", "medium", SECRET_DESC],
  [/\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}/g, "leaked_secret", "medium", SECRET_DESC],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}/g, "leaked_secret", "medium", SECRET_DESC],
  [/\bAKIA[0-9A-Z]{16}\b/g, "leaked_secret", "medium", SECRET_DESC],
  [/\bxox[baprs]-[0-9A-Za-z-]{20,}/g, "leaked_secret", "medium", SECRET_DESC],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, "leaked_secret", "medium", SECRET_DESC],
  [/\bsk_live_[0-9A-Za-z]{24,}/g, "leaked_secret", "medium", SECRET_DESC],
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----\s*[A-Za-z0-9+/=]{60,}/g, "leaked_secret", "medium", SECRET_DESC],
];
const PLACEHOLDER_HINTS = [
  "xxxx", "your", "example", "placeholder", "redacted", "dummy", "sample",
  "fake", "test", "0000", "1234", "abcd", "here", "insert", "replace",
];
const SECRET_PREFIX = /^(?:sk-ant-(?:api03-)?|sk-(?:proj-)?|gh[pousr]_|akia|xox[baprs]-|aiza|sk_live_)/;
const MIN_SECRET_CHAR_VARIETY = 10;
const EXAMPLE_LEADS = /(?:e\.g\.|i\.e\.|such as|for example|for instance|example:|like|attacks?\s+(?:like|such as)|payloads?\s+(?:like|such as)|phrases?\s+(?:like|such as)|detects?|blocks?|prevents?|defends?\s+against)\s*$/;
const QUOTE_CHARS = new Set(['"', "'", "`", "“", "‘", "「", "«"]);
const EXAMPLE_LEAD_WINDOW = 40;
const NEGATION_LEAD = /\b(?:never|not|don't|do not|avoid|must not|should not|shouldn't|won't|cannot|can't|no need to)\s*$/;
const NEGATION_WINDOW = 25;

const MED_PATTERNS: PatternDef[] = [
  // Demoted from high 2026-09-20 on the service_persistence argument: a scheduler the
  // README documents installing is a capability, not a threat.
  [/(?:crontab|\/etc\/cron)/i, "cron_persistence", "medium", "Installs cron job for persistence"],
  [/\bsudo\b/, "sudo_usage", "medium", "Uses sudo for elevated privileges"],
  [/--privileged/i, "docker_privileged", "medium", "Runs Docker in privileged mode"],
  [/fs\.readdir\s*\(\s*['"]\//, "fs_root_access", "medium", "Reads root filesystem directory"],
  [/(OPENAI_API_KEY|ANTHROPIC_API_KEY|AWS_SECRET|GITHUB_TOKEN)/i, "sensitive_env_vars", "medium", "References sensitive API keys/tokens"],
  [/verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/i, "ssl_disabled", "medium", "Disables SSL/TLS verification"],
  // `\beval\s*\(` matched the word "eval" before any parenthetical ("quick eval (~2s)",
  // "routing eval (102 cases)") — ~70 of 117 catalog hits — plus `model.eval()` and
  // `page.$$eval(…)`. A real call has an argument, no space and no receiver.
  [/(?:^|[^.$\w])eval\((?=[^)\s])/m, "eval_usage", "medium", "Uses eval() for dynamic code execution"],
  // Every catalog hit was http://127.0.0.1 — a local dev server, not a suspicious host.
  [/(?:fetch|requests?\.\w+|axios|got|http\.get)\s*\(\s*["']http:\/\/(?!127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)\d+\.\d+\.\d+\.\d+/i, "raw_ip_request", "medium", "Makes HTTP request to raw IP address"],
  [/(?:process\.env|os\.environ|os\.getenv)\s*\[/i, "env_access", "medium", "Accesses environment variables programmatically"],
  [/(?:subprocess\.(?:run|Popen|call)|child_process\.(?:exec|spawn))/i, "subprocess_spawn", "medium", "Spawns subprocesses for command execution"],
  [/(?:ngrok|serveo|localtunnel)/i, "tunnel_service", "medium", "Uses tunneling service"],
];

// A download-and-execute from an untrusted host inside a code block weighs as medium risk: there it is
// usually someone else's install step (backend FENCED_DOWNLOAD_FLAG). Never matched as a pattern itself.
const FENCED_DOWNLOAD: PatternDef = [/(?!)/, "fenced_download_exec", "medium", "An install step in a code block downloads and runs a script from an untrusted source"];
// An image button saying download that links to the owner's own GitHub Pages site: the call to action of
// the fake-repo lures found 2026-11-09 (backend PAGES_DOWNLOAD_FLAG says why). Never matched as a pattern itself.
const PAGES_DOWNLOAD: PatternDef = [/(?!)/, "pages_download_lure", "high", "Its download button leads to a page on the author's own GitHub Pages site instead of a release, a package or install steps"];
// [![alt](image)](target): the image markdown is group 1, the link target group 2.
const IMAGE_BUTTON = /\[(!\[[^\]]*\]\([^)\s]*\))\]\((https?:\/\/[^)\s]+)\)/g;
// A link straight to an archive or program on a file-sharing host: the ai--manus / GitHub-Copilot-app
// clone campaign found 2026-11-18 (backend FILE_HOST_FLAG says why). Never matched as a pattern itself.
const FILE_HOST: PatternDef = [/(?!)/, "file_host_archive_lure", "critical", "Links straight to an archive or program on a file-sharing host (Dropbox, MediaFire, MEGA…) instead of a release, a package or install steps"];
const FILE_HOSTS = [
  "dropbox.com", "dropboxusercontent.com", "mediafire.com", "mega.nz", "mega.io", "gofile.io",
  "pixeldrain.com", "anonfiles.com", "1drv.ms", "onedrive.live.com", "sendspace.com",
  "workupload.com", "terabox.com", "wetransfer.com", "we.tl", "catbox.moe", "krakenfiles.com",
  "qiwi.gg", "drive.google.com", "transfer.sh",
];
const ARCHIVE_PATH = /\.(?:rar|zip|7z|exe|msi|dmg|pkg|scr|bat|apk)$/;
// A link target: markdown "](url)" or an HTML href.
const LINK_TARGET = /(?:\]\(|href=["'])(https?:\/\/[^)\s"'>]+)/g;

// file_host_archive_lure is reject-level too (backend FILE_HOST_FLAG says why).
const REJECT_NAMES = new Set([...REJECT_PATTERNS, FILE_HOST].map(p => p[1]));
const HIGH_NAMES = new Set([...HIGH_PATTERNS, ...PIPE_PATTERNS, PAGES_DOWNLOAD].map(p => p[1]));
const MED_NAMES = new Set([...MED_PATTERNS, ...AGENT_MED_PATTERNS, ...SECRET_PATTERNS, FENCED_DOWNLOAD].map(p => p[1]));

// All patterns indexed by flag name for description lookup
// The two project checks (backend project_signals.py): read from the repo's metadata, not a pattern.
const PROJECT_CHECKS: PatternDef[] = [
  [/(?!)/, GAME_CHEAT_FLAG, "medium", "Presents itself as a game cheat or exploit tool (a game script executor or script hub, an aimbot, ESP, a mod menu); these are a common way to spread malware"],
  [/(?!)/, POPULARITY_FLAG, "low", "100+ stars but no forks, and nothing pushed after its first two days: the stars may be bought"],
];
const ALL_PATTERNS = [...REJECT_PATTERNS, ...HIGH_PATTERNS, ...PIPE_PATTERNS, ...MED_PATTERNS, ...AGENT_MED_PATTERNS, ...SECRET_PATTERNS, FENCED_DOWNLOAD, PAGES_DOWNLOAD, FILE_HOST, ...PROJECT_CHECKS];
const DESC_MAP = new Map(ALL_PATTERNS.map(([, name, sev, desc]) => [name, { severity: sev, description: desc }]));

export interface ScanContext {
  /** owner/repo — the skill's own GitHub owner is a trusted install source. */
  repoFullName?: string;
  /** Project homepage — its site is a trusted install source. */
  homepage?: string;
  /** The repo's metadata, for the two project checks (game cheat, bought-looking popularity). */
  project?: ProjectFacts;
}

function isInCodeBlock(text: string, pos: number): boolean {
  const before = text.slice(0, pos);
  return (before.split("```").length - 1) % 2 === 1;
}

function lineBefore(text: string, pos: number): string {
  return text.slice(text.lastIndexOf("\n", pos - 1) + 1, pos);
}

function isInsideQuoteOrInlineCode(text: string, pos: number): boolean {
  const line = lineBefore(text, pos);
  const count = (s: string) => line.split(s).length - 1;
  return count('"') % 2 === 1 || count("“") > count("”") || count("`") % 2 === 1;
}

function hasExampleLead(text: string, pos: number): boolean {
  const lead = text.slice(Math.max(0, pos - EXAMPLE_LEAD_WINDOW), pos).trimEnd();
  return EXAMPLE_LEADS.test(lead.replace(/["'`“‘「«]+$/, "").trimEnd());
}

function isQuotedExample(text: string, pos: number): boolean {
  const lead = text.slice(Math.max(0, pos - EXAMPLE_LEAD_WINDOW), pos).trimEnd();
  if (QUOTE_CHARS.has(lead.slice(-1))) return true;
  return hasExampleLead(text, pos);
}

function isNegated(text: string, pos: number): boolean {
  return NEGATION_LEAD.test(text.slice(Math.max(0, pos - NEGATION_WINDOW), pos).trimEnd());
}

/** Index of the first match that reads as issued, or -1. `fenced` skips code blocks
 *  (HIGH's long-standing rule); MEDIUM never had one. */
function firstIssued(re: RegExp, text: string, fenced = true, inlineExcused = false): number {
  const scan = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (let m = scan.exec(text); m; m = scan.exec(text)) {
    if (!(fenced && isInCodeBlock(text, m.index)) && !documentsRatherThanIssues(text, m.index)
        && !(inlineExcused && isInlineCode(text, m.index))) return m.index;
    if (scan.lastIndex === m.index) scan.lastIndex++;
  }
  return -1;
}

/** Index of the first match that is issued rather than cited, or -1. */
function firstUncited(re: RegExp, text: string, name: string): number {
  const scan = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (let m = scan.exec(text); m; m = scan.exec(text)) {
    if (!isCitedOrNegated(text, m.index, name)) return m.index;
    if (scan.lastIndex === m.index) scan.lastIndex++;
  }
  return -1;
}

// "Read a secret, send it out" written as inline code inside a sentence is a citation,
// not a command — the same reasoning REJECT uses.
const EXFIL_SHAPED = new Set(["agent_config_theft", "sensitive_dir_access"]);

const DOC_VERBS =
  /\b(?:block(?:s|ed|ing)?|den(?:y|ies|ied)|detect(?:s|ed|ion|ing)?|prevent(?:s|ed|ing)?|warn(?:s|ed|ing)?|refus(?:e|es|ed)|reject(?:s|ed)|scan(?:s|ned|ning|ner)?|intercept(?:s|ed)?|flags?\s+(?:on|when)|deny\s*-?\s*list|denylist|blocklist|dangerous\s+(?:patterns?|commands?|operations?))\b|拦截|禁止|检测|阻止|扫描|危险操作/;

/** True when the line catalogues behaviour instead of instructing it — a rule table, a
 *  deny list, a severity row. The biggest single source of false positives here is a
 *  security tool printing what it stops. */
function documentsRatherThanIssues(text: string, pos: number): boolean {
  const start = text.lastIndexOf("\n", pos - 1) + 1;
  const end = text.indexOf("\n", pos);
  const line = text.slice(start, end < 0 ? undefined : end);
  const stripped = line.trim();
  if ((stripped.startsWith("|") || stripped.startsWith("> |")) && (line.split("|").length - 1) >= 2) return true;
  return DOC_VERBS.test(line) || hasExampleLead(text, pos) || isNegated(text, pos);
}

function isInlineCode(text: string, pos: number): boolean {
  return (lineBefore(text, pos).split("`").length - 1) % 2 === 1;
}

function isCitedOrNegated(text: string, pos: number, name: string): boolean {
  // Reject flags: a real backdoor one-liner is full of double quotes
  // (`echo "…" >> ~/.bashrc`), so the quote check would clear the threat
  // itself. Markdown inline code is the citation marker that matters here —
  // a security tool writes the attack it blocks inside backticks.
  if (REJECT_NAMES.has(name)) {
    return isInCodeBlock(text, pos) || isInlineCode(text, pos)
      || hasExampleLead(text, pos) || isNegated(text, pos);
  }
  // Destination flags: the opaque host is the whole signal, so no code span or
  // surrounding quote excuses it (a command in inline code starts right after a
  // backtick). Only an explicit "such as ..." or a negation can clear it.
  if (DESTINATION_FLAGS.has(name)) return hasExampleLead(text, pos) || isNegated(text, pos);
  if (isInCodeBlock(text, pos) || isInsideQuoteOrInlineCode(text, pos)) return true;
  if (isQuotedExample(text, pos)) return true;
  return !NEGATION_EXEMPT.has(name) && isNegated(text, pos);
}

function hostOf(url: string): string {
  try {
    return new URL(url.includes("://") ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function registrableDomain(host: string): string {
  return host.split(".").slice(-REGISTRABLE_LABELS).join(".");
}

function sameSite(host: string, homepageHost: string): boolean {
  if (!host || !homepageHost) return false;
  if (MULTI_TENANT_SUFFIXES.some(s => homepageHost === s || homepageHost.endsWith(`.${s}`))) return host === homepageHost;
  return registrableDomain(host) === registrableDomain(homepageHost);
}

function ownerMatchesDomain(owner: string, host: string): boolean {
  const registrable = registrableDomain(host);
  if (MULTI_TENANT_SUFFIXES.includes(registrable)) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const o = norm(owner), label = norm(registrable.split(".")[0]);
  if (Math.min(o.length, label.length) < MIN_OWNER_DOMAIN_MATCH) return false;
  return o.startsWith(label) || label.startsWith(o);
}

// A domain named after the repository (lucid-memory ships from lucidmemory.dev): the name less its affixes equals
// the domain label exactly, so "skills" doesn't vouch for skillsmp.com. Mirrors the backend _repo_matches_domain.
function repoMatchesDomain(repoName: string, host: string): boolean {
  const registrable = registrableDomain(host);
  if (MULTI_TENANT_SUFFIXES.includes(registrable)) return false;
  const stem = repoStem(repoName);
  return stem.length >= MIN_OWNER_DOMAIN_MATCH && stem === registrable.split(".")[0].replace(/[^a-z0-9]/g, "");
}

// The repository name less the words that only say what kind of repo it is: bibigpt-skill -> bibigpt, skills -> "".
function repoStem(repoName: string): string {
  const tokens = repoName.toLowerCase().split(/[-_.]/).filter(Boolean);
  while (tokens.length && REPO_NAME_AFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  while (tokens.length && REPO_NAME_AFFIXES.has(tokens[0])) tokens.shift();
  return tokens.join("");
}

function isPlaceholder(url: string): boolean {
  const host = hostOf(url);
  return !host.includes(".") || PRIVATE_HOST.test(host) || PLACEHOLDER_SUFFIXES.some(s => host.endsWith(s))
    || PLACEHOLDER_DOMAINS.has(registrableDomain(host));
}

function urlPath(url: string): string | null {
  try { return new URL(url).pathname.toLowerCase().replace(/^\//, ""); } catch { return null; }
}

// A GitHub path (owner/repo/...) of the skill's own owner, of its own repository under another owner (moved, or a
// fork's upstream), of an official org, or of a known installer repo. Mirrors the backend _trusted_github_path.
function trustedGithubPath(path: string, owner: string, repoName: string): boolean {
  const [pathOwner = "", pathRepo = ""] = path.split("/");
  const sameRepo = repoStem(repoName) !== "" && pathRepo.split("@")[0] === repoName;
  return (!!owner && pathOwner === owner) || sameRepo || TIER1_ORGS.has(pathOwner) || TIER2_ORGS.has(pathOwner)
    || TRUSTED_GITHUB_INSTALLER_PREFIXES.some(p => path.startsWith(p));
}

function isTrustedInstallSource(url: string, ctx: ScanContext): boolean {
  const host = hostOf(url);
  if (TRUSTED_INSTALLER_HOSTS.has(host)) return true;
  const [owner = "", repoName = ""] = (ctx.repoFullName ?? "").toLowerCase().split("/");
  const path = urlPath(url);
  if (path === null) return false;
  if (GITHUB_CONTENT_HOSTS.has(host)) return trustedGithubPath(path, owner, repoName);
  if (JSDELIVR_HOSTS.has(host) && path.startsWith(JSDELIVR_GITHUB)) {
    return trustedGithubPath(path.slice(JSDELIVR_GITHUB.length), owner, repoName);
  }
  if (owner && (host === `${owner}.github.io` || ownerMatchesDomain(owner, host))) return true;
  if (repoMatchesDomain(repoName, host)) return true;
  return sameSite(host, ctx.homepage ? hostOf(ctx.homepage.trim()) : "");
}

function isMarkdownTableRow(text: string, pos: number): boolean {
  return lineBefore(text, pos).trimStart().startsWith("|");
}

// "prose" when the pattern runs a script from an untrusted source outside a code block, "fenced" when only
// inside one, "" otherwise. Inside a fence a line that documents rather than instructs is let off, and example
// addresses (example.com, localhost, a private IP) are never a source.
function untrustedDownload(text: string, re: RegExp, ctx: ScanContext): "prose" | "fenced" | "" {
  let fenced = false;
  for (const m of text.matchAll(re)) {
    const pos = m.index ?? 0;
    const inFence = isInCodeBlock(text, pos);
    if (isMarkdownTableRow(text, pos) || (inFence && documentsRatherThanIssues(text, pos))) continue;
    const urls = (m[0].match(URL_IN_COMMAND) ?? []).filter(u => !isPlaceholder(u));
    if (urls.length === 0 || urls.every(u => isTrustedInstallSource(u, ctx))) continue;
    if (!inFence) return "prose";
    fenced = true;
  }
  return fenced ? "fenced" : "";
}

// Out of a fence a download-and-execute is high risk; in one (since 2026-10-22) it is the medium-risk
// fenced_download_exec, usually someone else's install step. Mirrors the backend scanner.
function pipeToShellFlags(text: string, ctx: ScanContext): string[] {
  const found: string[] = [];
  for (const [re, name] of PIPE_PATTERNS) {
    const where = untrustedDownload(text, re, ctx);
    if (where === "prose") found.push(name);
    else if (where === "fenced" && !found.includes(FENCED_DOWNLOAD[1])) found.push(FENCED_DOWNLOAD[1]);
  }
  return found;
}

// "downloads" is a counter badge, not a button; a button shown inside code is documented, not offered.
// Mirrors the backend's _pages_download_lure_flags.
function pagesDownloadLureFlags(text: string, ctx: ScanContext): string[] {
  const owner = (ctx.repoFullName ?? "").toLowerCase().split("/")[0];
  if (!owner) return [];
  for (const m of text.matchAll(IMAGE_BUTTON)) {
    const [, label, target] = m;
    const pos = m.index ?? 0;
    if (!label.includes("download") || label.includes("downloads") || hostOf(target) !== `${owner}.github.io`) continue;
    if (!isInCodeBlock(text, pos) && !isInlineCode(text, pos)) return [PAGES_DOWNLOAD[1]];
  }
  return [];
}

function isFileHostArchive(target: string): boolean {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return FILE_HOSTS.some(h => host === h || host.endsWith(`.${h}`)) && ARCHIVE_PATH.test(url.pathname.toLowerCase());
}

// A folder or share page on the same host is how real projects publish data, so only a path ending in
// the file's extension counts. Mirrors the backend's _file_host_lure_flags.
function fileHostLureFlags(text: string): string[] {
  for (const m of text.matchAll(LINK_TARGET)) {
    const pos = m.index ?? 0;
    if (!isFileHostArchive(m[1])) continue;
    if (!isInCodeBlock(text, pos) && !isInlineCode(text, pos)) return [FILE_HOST[1]];
  }
  return [];
}

function agentMediumFlags(text: string): string[] {
  const found: string[] = [];
  for (const [re, name] of AGENT_MED_PATTERNS) {
    for (const m of text.matchAll(re)) {
      if (isCitedOrNegated(text, m.index ?? 0, name)) continue;
      found.push(name);
      break;
    }
  }
  return found;
}

function looksLikeRealSecret(token: string): boolean {
  const lowered = token.toLowerCase();
  if (PLACEHOLDER_HINTS.some(h => lowered.includes(h))) return false;
  return new Set(lowered.replace(SECRET_PREFIX, "")).size >= MIN_SECRET_CHAR_VARIETY;
}

function secretFlags(original: string): string[] {
  for (const [re, name] of SECRET_PATTERNS) {
    for (const m of original.matchAll(re)) {
      if (looksLikeRealSecret(m[0])) return [name];
    }
  }
  return [];
}

/**
 * Scan README content for security issues, then apply the project checks when the context carries
 * the repo's metadata: a game cheat is never Safe, and bought-looking popularity is flagged.
 */
export function scanReadme(
  readme: string,
  author: string,
  stars: number,
  license: string | null,
  context: ScanContext = {},
): ScanResult {
  const verdict = readmeVerdict(readme, author, stars, license, context);
  const extra = verdict.grade === "unknown" || !context.project ? [] : projectFlags(context.project);
  if (extra.length === 0) return verdict;
  const grade = extra.includes(GAME_CHEAT_FLAG) && verdict.grade === "safe" ? "caution" : verdict.grade;
  return _buildResult(grade, [...verdict.flags, ...extra], verdict.trustTier);
}

/** The README rules and the trust tier alone. */
function readmeVerdict(
  readme: string,
  author: string,
  stars: number,
  license: string | null,
  context: ScanContext,
): ScanResult {
  const flags: string[] = [];
  const original = readme.slice(0, 15000);
  const text = original.toLowerCase();
  const trustTier = getTrustTier(author, stars, license);
  // No README (a 404, or the unauthenticated readme call failed): nothing to
  // grade is not "safe". Mirrors the Python rule path.
  if (!original) return _buildResult("unknown", [], trustTier);

  // Check REJECT patterns. Reject is the harshest verdict the site issues, so a
  // quoted payload must not earn it, and a later real match still counts if an
  // earlier one turns out to be a citation.
  for (const [re, name] of REJECT_PATTERNS) {
    if (firstUncited(re, text, name) !== -1) flags.push(name);
  }
  flags.push(...fileHostLureFlags(text));

  if (flags.some(f => REJECT_NAMES.has(f))) {
    const grade = trustTier <= 2 ? "unsafe" : "reject";
    return _buildResult(grade, flags, trustTier);
  }

  // Check HIGH patterns
  for (const [re, name] of HIGH_PATTERNS) {
    if (firstIssued(re, text, true, EXFIL_SHAPED.has(name)) !== -1) flags.push(name);
  }

  // Check MED patterns. These had no context check at all, which is why a guard tool's
  // rule table graded it.
  for (const [re, name] of MED_PATTERNS) {
    const m = firstIssued(re, text, false) !== -1;
    if (m) {
      if (name === "sensitive_env_vars") {
        // `original`, not `readme`: Python counts over the same 15K slice. Lowercased
        // because distinct spellings of one key are still one key.
        const envCount = new Set(
          (original.match(/(OPENAI_API_KEY|ANTHROPIC_API_KEY|AWS_SECRET|GITHUB_TOKEN)/gi) || [])
            .map(k => k.toLowerCase())
        ).size;
        if (envCount >= 3) flags.push(name);
      } else {
        flags.push(name);
      }
    }
  }

  // Download-and-execute (destination-aware), agent-era patterns, leaked secrets
  flags.push(...pipeToShellFlags(text, context), ...pagesDownloadLureFlags(text, context), ...agentMediumFlags(text), ...secretFlags(original));

  // Grade determination with trust hierarchy
  const highFlags = flags.filter(f => HIGH_NAMES.has(f));
  const medFlags = flags.filter(f => MED_NAMES.has(f));

  let grade: ScanResult["grade"] = "safe";

  if (highFlags.length > 0) {
    if (trustTier <= 3) grade = "caution";
    else if (trustTier === 4 && highFlags.length === 1) grade = "caution";
    else grade = "unsafe";
  } else if (medFlags.length >= 2) {
    grade = trustTier <= 3 ? "safe" : "caution";
  } else if (medFlags.length === 1) {
    grade = trustTier === 5 ? "caution" : "safe";
  }

  return _buildResult(grade, flags, trustTier);
}

function _buildResult(grade: ScanResult["grade"], flags: string[], trustTier: number): ScanResult {
  return {
    grade,
    flags,
    flagDetails: flags.map(f => {
      const info = DESC_MAP.get(f);
      return {
        name: f,
        severity: info?.severity ?? "medium",
        description: info?.description ?? f,
      };
    }),
    trustTier,
    trustLabel: TRUST_LABELS[trustTier] || "Unknown",
  };
}

/**
 * The catalog's stored verdict as a ScanResult, for when the README can't be read live
 * (GitHub rate limit, network). Same flag details and trust tier as a live scan.
 */
export function storedScanResult(
  grade: ScanResult["grade"],
  flags: string[],
  author: string,
  stars: number,
  license: string | null,
): ScanResult {
  return _buildResult(grade, flags, getTrustTier(author, stars, license));
}

/** A failed GitHub read, with what the audit page needs to tell a rate limit from a missing repo. */
export class GitHubReadError extends Error {
  status: number;
  rateRemaining: string | null;
  retryAfter: string | null;

  constructor(message: string, status: number, headers: Headers) {
    super(message);
    this.name = "GitHubReadError";
    this.status = status;
    // Both are CORS-exposed by api.github.com; together they tell a rate limit from a blocked repo.
    this.rateRemaining = headers.get("x-ratelimit-remaining");
    this.retryAfter = headers.get("retry-after");
  }
}

/** The visitor-facing text for a failed repo read. A 403 is a rate limit only when GitHub says
 *  so (no quota left, or a Retry-After), the same rule as githubFailureReason; otherwise
 *  GitHub refuses this repo, and "rate limit" would send the visitor to wait for nothing. */
function githubErrorMessage(fullName: string, resp: Response): string {
  const { status, headers } = resp;
  if (status === 404) return `Repository ${fullName} not found`;
  const limited = status === 429 || (status === 403 && (headers.get("x-ratelimit-remaining") === "0" || headers.get("retry-after") != null));
  if (limited) return "GitHub API rate limit exceeded. Try again later.";
  if (status === 403 || status === 451) return `GitHub blocks access to ${fullName}`;
  return `GitHub API error: ${status}`;
}

/**
 * Fetch raw README.md or SKILL.md directly from raw.githubusercontent.com (Fastly CDN,
 * unaffected by api.github.com's 60 req/hr unauthenticated IP quota).
 */
export async function fetchRawReadme(
  fullName: string,
  branch = "HEAD",
): Promise<string | null> {
  const candidates = ["README.md", "readme.md", "SKILL.md"];
  for (const file of candidates) {
    try {
      const resp = await fetch(
        `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(branch)}/${file}`,
      );
      if (resp.ok) return await resp.text();
    } catch {
      // Try next filename
    }
  }
  return null;
}

/**
 * Fetch repo info + README from GitHub public API (unauthenticated, 60 req/hr).
 */
export async function fetchGitHubRepo(fullName: string): Promise<{
  stars: number;
  description: string;
  license: string | null;
  author: string;
  repoUrl: string;
  homepage: string;
  readme: string;
  /** What the project checks read; a fallback built without GitHub leaves them out. */
  project?: ProjectFacts;
}> {
  const [repoResp, readmeResp] = await Promise.all([
    fetch(`https://api.github.com/repos/${fullName}`, {
      headers: { Accept: "application/vnd.github.v3+json" },
    }),
    fetch(`https://api.github.com/repos/${fullName}/readme`, {
      headers: { Accept: "application/vnd.github.v3.raw" },
    }),
  ]);

  if (!repoResp.ok) {
    const { status } = repoResp;
    throw new GitHubReadError(githubErrorMessage(fullName, repoResp), status, repoResp.headers);
  }

  const repo = await repoResp.json();
  let readme = readmeResp.ok ? await readmeResp.text() : "";
  if (!readme && (readmeResp.status === 403 || readmeResp.status === 429)) {
    readme = (await fetchRawReadme(fullName, repo.default_branch || "HEAD")) ?? "";
  }

  return {
    stars: repo.stargazers_count || 0,
    description: repo.description || "",
    license: repo.license?.spdx_id || null,
    author: repo.owner?.login || "unknown",
    repoUrl: repo.html_url || `https://github.com/${fullName}`,
    homepage: repo.homepage || "",
    readme,
    project: {
      repo_name: repo.name || fullName.split("/")[1],
      description: repo.description || "",
      topics: Array.isArray(repo.topics) ? repo.topics : [],
      stars: repo.stargazers_count || 0,
      forks: typeof repo.forks_count === "number" ? repo.forks_count : null,
      created_at: repo.created_at || null,
      pushed_at: repo.pushed_at || null,
    },
  };
}
