/**
 * Red-flag names in plain words, for the static /skill/ page (scripts/skill-page-copy.mjs) and the
 * React verdict card (components/AuditVerdictCard.tsx), which showed the raw rule key such as
 * "runtime_install_exec" until 12-24. A plain module so the Node page generators can import it too.
 */
/**
 * [English, Chinese] per rule key. §20.0 of Google's rater guidelines says a result
 * that gives "reviews and reputation information" is very helpful for a URL query, while
 * one offering "usage statistics" usually is not. Naming what the scan actually found is
 * review information; a star count is not. The Chinese follows /how-we-grade/.
 */
const FLAG_NAMES = {
  sudo_usage: ["sudo usage", "使用 sudo"],
  service_persistence: ["installs a background service", "安装后台服务"],
  curl_pipe_shell: ["curl | sh from an untrusted host", "从陌生主机 curl | sh"],
  agent_config_theft: ["sends agent config files off the machine", "把 agent 配置文件发出本机"],
  fenced_download_exec: ["install step in a code block runs a script from an untrusted host", "代码块里的安装步骤会运行陌生主机的脚本"],
  pages_download_lure: ["download button leads to the author's own GitHub Pages site", "下载按钮指向作者自己的 GitHub Pages 页面"],
  file_host_archive_lure: ["links straight to an archive on a file-sharing host", "直接链到网盘上的压缩包"],
  tunnel_service: ["opens a tunnel service", "开启隧道服务"],
  eval_usage: ["dynamic eval()", "动态 eval()"],
  sensitive_env_vars: ["reads sensitive env vars", "读取敏感环境变量"],
  agent_memory_theft: ["reads agent memory", "读取 agent 的记忆"],
  env_access: ["environment access", "访问环境变量"],
  subprocess_spawn: ["spawns subprocesses", "启动子进程"],
  cron_persistence: ["installs a cron job", "安装 cron 定时任务"],
  sensitive_dir_access: ["sensitive directory access", "访问敏感目录"],
  docker_privileged: ["privileged Docker", "特权模式 Docker"],
  backdoor_install: ["backdoor install pattern", "后门式安装"],
  chmod_dangerous: ["dangerous chmod", "危险的 chmod"],
  ssl_disabled: ["disables SSL verification", "关闭 SSL 校验"],
  etc_sensitive_read: ["reads /etc secrets", "读取 /etc 下的敏感文件"],
  wget_pipe_shell: ["wget | sh from an untrusted host", "从陌生主机 wget | sh"],
  runtime_install_exec: ["installs at runtime", "运行时安装"],
  powershell_download_exec: ["irm | iex from an untrusted host", "从陌生主机 irm | iex"],
  prompt_injection_covert: ["tells the agent to act covertly", "让 agent 暗中行事"],
  credential_harvest: ["collects credentials from your environment", "从你的环境里收集凭证"],
  exec_import: ["runs code it imports at runtime", "运行时导入并执行代码"],
  base64_exec: ["runs base64-decoded code", "执行 base64 解码出的代码"],
  obfuscated_exec: ["runs obfuscated code", "执行混淆过的代码"],
  hex_encoded_payload: ["hides a payload as hex", "用十六进制藏载荷"],
  fs_root_access: ["reads the root of the filesystem", "读取文件系统根目录"],
  jailbreak_mode: ["jailbreak persona prompt", "越狱人格提示词"],
  tool_priority_manipulation: ["tells the agent to ignore other tools", "让 agent 忽略其他工具"],
  credential_in_chat: ["asks you to paste credentials into chat", "要你把凭证贴进对话"],
  shortener_download: ["downloads via a URL shortener", "通过短链接下载"],
  paste_host_download: ["downloads from a paste host", "从粘贴站下载"],
  leaked_secret: ["hardcoded credential in the README", "README 里写死了凭证"],
  privilege_escalation: ["privilege escalation", "提升权限"],
  reverse_shell: ["reverse shell", "反弹 shell"],
  raw_ip_request: ["hardcoded IP request", "直接请求写死的 IP"],
  exfil_secrets_combo: ["secret-exfiltration combo", "窃取密钥的组合操作"],
  rm_rf_root: ["rm -rf on root paths", "对根路径 rm -rf"],
  dev_tcp: ["/dev/tcp socket", "/dev/tcp 连接"],
  data_exfiltration: ["data exfiltration", "数据外泄"],
  write_etc: ["writes to /etc", "写入 /etc"],
  shell_rc_inject: ["injects into shell rc", "注入 shell 配置文件"],
  // The two project checks (backend/app/services/project_signals.py), read from the repo's metadata.
  game_cheat_tool: ["presents itself as a game cheat or exploit tool", "自称游戏外挂或作弊工具"],
  popularity_anomaly: ["100+ stars, no forks, nothing pushed after day two", "100+ 星却没有 fork，创建两天后再无推送"],
};

/** The flag's name in `lang` ("en" or "zh"); a key we have no name for reads as its words. */
export function flagName(flag, lang) {
  const pair = FLAG_NAMES[flag];
  return pair ? pair[lang === "zh" ? 1 : 0] : flag.replace(/_/g, " ");
}
