"""Run one PDF test inside a fresh sandbox (Codex or Claude Code, PDF_AGENT) and save its evidence to /out."""
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time

HOME = Path.home()
WORK, SRC = HOME / "work", HOME / "src"
OUT, IN = Path("/out"), Path("/in")
AGENT = os.environ.get("PDF_AGENT", "codex")
MODEL = os.environ["PDF_CLAUDE_MODEL" if AGENT == "claude" else "PDF_CODEX_MODEL"]
CLI = "claude" if AGENT == "claude" else "codex"
FILES = ("report", "financials", "formulas", "scan", "slide", "annual")
RUN_SECONDS = int(os.environ["RUN_MINUTES"]) * 60
SETUP_SECONDS = int(os.environ["SETUP_MINUTES"]) * 60
MAX_REPLIES = 10


def codex_command(*args: str) -> list[str]:
    return ["codex", "exec", "--json", "-m", MODEL, "-c", 'model_reasoning_effort="high"',
            "-c", 'web_search="disabled"', "--disable", "multi_agent", *args]


# Claude Code with the same limits as the Codex runs: pinned model, high effort, no web search tool
# (Codex: web_search disabled) and no subagents (Codex: multi_agent disabled).
CLAUDE_FLAGS = ["--output-format", "stream-json", "--verbose", "--model", MODEL, "--effort", "high",
                "--disallowedTools=WebSearch,WebFetch,Task,Agent,Workflow", "--dangerously-skip-permissions"]

# The setup prompts and AGENTS.md name Codex; the Claude runs get the same text with the agent's own names.
CLAUDE_WORDS = [
    ("Codex with GPT-6.2-Sol", "Claude Code with Claude Opus 5.5"),
    ("a new Codex session", "a new Claude Code session"),
    ("a fresh Codex session", "a fresh Claude Code session"),
    ("unavailable in Codex", "unavailable in Claude Code"),
    ("~/.agents/skills or ~/work/.agents/skills", "~/.claude/skills or ~/work/.claude/skills"),
    ("~/.agents/skills/pdf", "~/.claude/skills/pdf"),
    ("`codex mcp add NAME -- COMMAND [ARGS...]`", "`claude mcp add --scope user NAME -- COMMAND [ARGS...]`"),
]


def for_agent(text: str) -> str:
    if AGENT != "claude":
        return text
    for old, new in CLAUDE_WORDS:
        text = text.replace(old, new)
    left = [w for w in ("Codex", "GPT", ".agents") if w in text]
    if left:
        raise RuntimeError(f"Prompt still names {left} for the Claude run")
    return text


def agent_turn(prompt: str, log: Path, seconds: float, resume: str = "") -> dict:
    """One non-interactive turn of the selected agent, with full permissions inside the sandbox."""
    if AGENT == "claude":
        args = ["claude", "-p", *CLAUDE_FLAGS, *(["--resume", resume] if resume else []), "--", prompt]
        return claude_turn(args, log, seconds)
    flags = ["--dangerously-bypass-approvals-and-sandbox"]
    args = ["resume", *flags, resume, prompt] if resume else [*flags, prompt]
    return exec_turn(codex_command(*args), log, seconds)


def claude_turn(args: list[str], log: Path, seconds: float) -> dict:
    start = time.monotonic()
    with log.open("w") as f:
        p = subprocess.Popen(args, cwd=WORK, stdin=subprocess.DEVNULL, stdout=f,
                             stderr=subprocess.STDOUT, start_new_session=True)
        timed_out = False
        try:
            p.wait(timeout=max(seconds, 1))
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(p.pid, signal.SIGKILL)
            p.wait()
    res = {"seconds": round(time.monotonic() - start), "timed_out": timed_out, "exit": p.returncode, "result": ""}
    with (OUT / "limits.jsonl").open("a") as limits:
        for line in log.read_text(errors="replace").splitlines():
            if not line.startswith("{"):
                continue
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if e.get("type") == "system" and e.get("subtype") == "init":
                res.setdefault("session_id", e["session_id"])
                res["model"] = e.get("model")
            elif e.get("type") == "rate_limit_event":
                info = e.get("rate_limit_info", {})
                limits.write(json.dumps({"log": log.name, **info}) + "\n")
                if info.get("status") == "rejected":
                    res["error"] = f"usage limit: rate limit status rejected ({info.get('rateLimitType')})"
            elif e.get("type") == "result":        # the last result wins (background tasks can add one)
                res["result"] = e.get("result") or ""
                res["usage"] = e.get("usage")
                res["cost_usd"] = e.get("total_cost_usd")
                res["terminal_reason"] = e.get("terminal_reason")
                if e.get("is_error"):
                    res["error"] = res["result"] or e.get("subtype") or "Claude Code reported an error"
                else:
                    res.pop("error", None)
    if not timed_out and p.returncode:
        res.setdefault("error", f"Claude Code exited with status {p.returncode}. See {log.name}.")
    return res


def exec_turn(args: list[str], log: Path, seconds: float) -> dict:
    start = time.monotonic()
    with log.open("w") as f:
        p = subprocess.Popen(args, cwd=WORK, stdin=subprocess.DEVNULL, stdout=f,
                             stderr=subprocess.STDOUT, start_new_session=True)
        timed_out = False
        try:
            p.wait(timeout=max(seconds, 1))
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(p.pid, signal.SIGKILL)
            p.wait()
    res = {"seconds": round(time.monotonic() - start), "timed_out": timed_out, "exit": p.returncode, "result": ""}
    for line in log.read_text(errors="replace").splitlines():
        if not line.startswith("{"):
            continue
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e["type"] == "thread.started":
            res["session_id"] = e["thread_id"]
        elif e["type"] == "turn.completed":
            res["usage"] = e["usage"]
        elif e["type"] == "turn.failed":
            res["error"] = e["error"]["message"]
        elif e["type"] == "item.completed" and e["item"]["type"] == "agent_message":
            res["result"] = e["item"]["text"]
    if not timed_out and p.returncode:
        res.setdefault("error", f"Codex exited with status {p.returncode}. See {log.name}.")
    return res


def prepare(repo: str) -> None:
    if AGENT == "claude":
        # Keep the model fixed for any Claude Code a candidate invokes itself.
        (HOME / ".claude").mkdir(exist_ok=True)
        (HOME / ".claude" / "settings.json").write_text(json.dumps(
            {"model": MODEL, "effortLevel": "high",
             "permissions": {"deny": ["WebSearch", "WebFetch", "Task", "Agent", "Workflow"]}}, indent=1) + "\n")
    else:
        # Keep the model fixed for any Codex CLI a candidate invokes itself.
        (HOME / ".codex" / "config.toml").write_text(
            f'model = "{MODEL}"\nmodel_reasoning_effort = "high"\nweb_search = "disabled"\n'
        )
    (WORK / "in").mkdir(parents=True, exist_ok=True)
    for name in FILES:
        shutil.copyfile(IN / "fixtures" / f"{name}.pdf", WORK / "in" / f"{name}.pdf")
    base = "Use ~/work as the project folder. Keep the PDFs and outputs local. When finished, print DONE."
    if repo != "control":
        base += ("\nUse the candidate from ~/src as installed, according to its README and workflow. "
                 "Use only Codex with GPT-6.2-Sol for any agent-driven steps. "
                 "Read TOOL.md if present, then inspect the skills, MCP or CLI installed for this run. "
                 "If the candidate requires a document-processing cloud service, paid key or account, "
                 "or cannot run locally, stop and say BLOCKED: followed by the reason. Keep using the candidate for the conversion, "
                 "including any manual or built-in steps its own workflow calls for. "
                 "If its workflow asks the user a question, stop and ask only that question.")
    (WORK / ("CLAUDE.md" if AGENT == "claude" else "AGENTS.md")).write_text(for_agent(base) + "\n")
    subprocess.run(["git", "init", "-q", "-b", "main"], cwd=WORK, check=True)
    subprocess.run(["git", "add", "in"], cwd=WORK, check=True)
    subprocess.run(["git", "-c", "user.name=PDF Test", "-c", "user.email=pdf-test@example.com",
                    "commit", "-qm", "PDF fixtures"], cwd=WORK, check=True)


def setup(repo: str, only: str, phases: dict) -> str:
    start = time.monotonic()
    try:
        sparse = ["--filter=blob:none", "--sparse"] if only else []
        subprocess.run(["git", "clone", "-q", "--depth", "1", *sparse, f"https://github.com/{repo}.git", str(SRC)],
                       check=True, timeout=120)
        if only:
            subprocess.run(["git", "sparse-checkout", "set", only], cwd=SRC, check=True, timeout=120)
        (OUT / "commit.txt").write_text(subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=SRC, text=True))
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        (OUT / "setup.txt").write_text("SETUP: failed could not clone the source repository\n")
        phases["setup"] = round(time.monotonic() - start)
        return "setup failed"

    custom = IN / "setup_prompts" / f"{repo.replace('/', '__')}.txt"
    prompt = for_agent((custom if custom.exists() else IN / "setup_prompt.txt").read_text())
    (OUT / "setup-prompt.txt").write_text(prompt)
    res = agent_turn(prompt, OUT / "setup.jsonl", SETUP_SECONDS - (time.monotonic() - start))
    summary = next((x.lstrip() for x in res["result"].splitlines() if x.lstrip().startswith("SETUP:")), "")
    if not summary:
        summary = "SETUP: failed " + ("installation reached the time limit" if res["timed_out"] else "no installation confirmation")
    (OUT / "setup.txt").write_text(summary + "\n")
    (OUT / "setup-turn.json").write_text(json.dumps(res, indent=1, ensure_ascii=False))
    mcp = subprocess.run([CLI, "mcp", "list"], cwd=WORK, text=True, capture_output=True, timeout=60)
    skills = sorted(str(f) for h in (HOME / ".codex", HOME / ".agents", WORK / ".agents", HOME / ".claude", WORK / ".claude")
                    for f in (h / "skills").glob("**/SKILL.md"))
    (OUT / "installed.txt").write_text(mcp.stdout + mcp.stderr + "\n" + "\n".join(skills) + "\n")
    phases["setup"] = round(time.monotonic() - start)
    if res.get("error"):
        return "model error"
    return "installed" if summary.startswith("SETUP: done") else "setup failed"


def finished() -> bool:
    return all((WORK / "out" / f"{n}.md").is_file() and (WORK / "out" / f"{n}.md").stat().st_size for n in FILES)


def build(phases: dict) -> str:
    start = time.monotonic()
    turns = []
    prompt, session = (IN / "brief.txt").read_text().strip(), ""
    ending = "replies used up"
    for n in range(MAX_REPLIES + 1):
        res = agent_turn(prompt, OUT / f"build-{n}.jsonl", start + RUN_SECONDS - time.monotonic(), session)
        turns.append({"turn": n, **res})
        (OUT / "turns.json").write_text(json.dumps(turns, indent=1, ensure_ascii=False))
        if res.get("error"):
            ending = "model error"
            break
        if finished():
            ending = "finished"
            break
        if res["timed_out"] or time.monotonic() - start > RUN_SECONDS - 60:
            ending = "out of time"
            break
        if not res.get("session_id"):
            ending = "session crashed"
            break
        if res["result"].lstrip().startswith("BLOCKED:"):
            ending = "tool blocked"
            break
        prompt, session = (IN / "reply.txt").read_text().strip(), res["session_id"]
    phases["build"] = round(time.monotonic() - start)
    return ending


def login_check() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    if AGENT == "claude":
        result = claude_turn(["claude", "-p", "--output-format", "stream-json", "--verbose", "--model", MODEL,
                              "--tools", "", "--", "Reply with the single word OK. Do not use tools."],
                             OUT / "sandbox.jsonl", 165)
        print(json.dumps(result, ensure_ascii=False))
        sys.exit(0 if result["exit"] == 0 and result["result"].strip() == "OK" and result.get("model") == MODEL else 1)
    result = exec_turn(codex_command("--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral",
                                    "Reply with the single word OK. Do not use tools."), OUT / "sandbox.jsonl", 165)
    print(json.dumps(result, ensure_ascii=False))
    sys.exit(0 if result["exit"] == 0 and result["result"].strip() == "OK" else 1)


def judge() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    cmd = codex_command("--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral",
                        "-o", str(OUT / "judge-last.txt"), "-")
    p = subprocess.run(cmd, cwd=WORK, timeout=895, capture_output=True, text=True, input=sys.stdin.read())
    print(p.stdout, end="")
    print(p.stderr, file=sys.stderr, end="")
    for line in p.stdout.splitlines():
        e = json.loads(line)
        if e["type"].startswith("item.") and e["item"]["type"] not in {"reasoning", "agent_message"}:
            sys.exit("Judge attempted a tool call")
    sys.exit(p.returncode)


def main() -> None:
    subprocess.run(f"which {CLI} && {CLI} --version && which git && git --version", shell=True, check=True)
    if sys.argv[1] == "--judge":
        judge()
    if sys.argv[1] == "--login-check":
        login_check()
    repo = sys.argv[1]
    version = subprocess.check_output([CLI, "--version"], text=True).strip()
    (OUT / "env.txt").write_text(f"{version}\nmodel {MODEL}\nreasoning effort high\n")
    prepare(repo)
    phases, ending = {}, "setup failed"
    try:
        ending = setup(repo, sys.argv[2], phases) if repo != "control" else "installed"
        if ending == "installed":
            ending = build(phases)
    finally:
        target = WORK / "out"
        if target.is_dir():
            shutil.copytree(target, OUT / "deliverables", ignore=shutil.ignore_patterns(".git", "__pycache__"))
        sessions = HOME / ".claude" / "projects" if AGENT == "claude" else HOME / ".codex" / "sessions"
        if sessions.is_dir():
            shutil.copytree(sessions, OUT / "sessions")
        (OUT / "phases.json").write_text(json.dumps({**phases, "ending": ending}, indent=1) + "\n")
    print(f"{repo}: {ending}")


if __name__ == "__main__":
    main()
