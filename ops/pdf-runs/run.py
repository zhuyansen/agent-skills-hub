"""Run the PDF benchmark serially in fresh Codex or Claude Code containers.

AGENT=codex (default) uses pdfrun:codex from ops/ppt-runs/sandbox/Dockerfile.pdf, writes out/ and results.json.
AGENT=claude uses pdfrun:claude from ops/ppt-runs/sandbox/Dockerfile.pdf-claude (the same image with Claude Code),
CLAUDE_CODE_OAUTH_TOKEN from ~/.claude/.env, and writes out-claude/ and results-claude.json.
Both are judged by Codex GPT-6.2-Sol (score_pdf.py). Use --login-check
to verify the exact model, then --next 12 to run the control and the eleven listed tools.
An interrupted attempt can be archived with --abort OWNER/REPO REASON.
"""
import argparse
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
CODEX_MODEL = "gpt-6.2-sol"
CODEX = {"cli": "Codex", "model": CODEX_MODEL, "reasoning_effort": "high", "auth": "ChatGPT"}
CLAUDE_MODEL = "claude-opus-5-5"
CLAUDE = {"cli": "Claude Code", "model": CLAUDE_MODEL, "reasoning_effort": "high", "auth": "Claude subscription"}
JUDGE_AGENT = CODEX                     # one judge for both tables
KIND = os.environ.get("AGENT", "codex")
if KIND not in ("codex", "claude"):
    sys.exit(f"AGENT must be codex or claude, not {KIND!r}")
if KIND == "claude":
    OUT, RESULTS, MARKS_FILE = HERE / "out-claude", HERE / "results-claude.json", HERE / "marks-claude.json"
    IMAGE, MODEL, AGENT = "pdfrun:claude", CLAUDE_MODEL, CLAUDE
else:
    OUT, RESULTS, MARKS_FILE = HERE / "out", HERE / "results.json", HERE / "marks.json"
    IMAGE, MODEL, AGENT = "pdfrun:codex", CODEX_MODEL, CODEX
MINUTES, SETUP_MINUTES, GRACE_MINUTES = 45, 20, 10
TAG = "[claude] " if KIND == "claude" else ""


def candidates() -> list:
    return json.loads((HERE / "candidates.json").read_text())


def proxy_env() -> list:
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if not proxy:
        return []
    proxy = re.sub(r"//(127\.0\.0\.1|localhost)(?=[:/]|$)", "//host.docker.internal", proxy)
    return [arg for k in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy") for arg in ("-e", f"{k}={proxy}")]


def claude_token() -> str:
    for line in (Path.home() / ".claude" / ".env").read_text().splitlines():
        k, _, v = line.partition("=")
        if k.strip().removeprefix("export ").strip() == "CLAUDE_CODE_OAUTH_TOKEN" and v.strip():
            return v.strip().strip("'\"")
    raise RuntimeError("CLAUDE_CODE_OAUTH_TOKEN is missing from ~/.claude/.env")


def agent_env() -> dict:
    """Environment for docker: the Claude token is passed by name, never on the command line."""
    return {**os.environ, "CLAUDE_CODE_OAUTH_TOKEN": claude_token()} if KIND == "claude" else dict(os.environ)


@contextmanager
def agent_auth():
    if KIND == "claude":
        yield None
    else:
        with auth_file() as auth:
            yield auth


@contextmanager
def auth_file():
    """Use a temporary snapshot of the same native Codex login as on the host."""
    path = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")) / "auth.json"
    auth = json.loads(path.read_text())
    if auth.get("auth_mode") != "chatgpt" or not auth.get("tokens", {}).get("access_token"):
        raise RuntimeError("A native Codex ChatGPT login is needed (codex login)")
    auth["OPENAI_API_KEY"] = None
    auth["tokens"]["refresh_token"] = ""
    with tempfile.NamedTemporaryFile(dir=OUT, prefix=".codex-auth-", mode="w") as f:
        json.dump(auth, f)
        f.flush()
        yield f.name


def docker(name: str, auth: str, out: Path, args: list, interactive: bool = False, kind: str = "",
           cache: Path | None = None) -> list:
    """kind: "codex" or "claude"; the default is the AGENT of this run. The judge always passes "codex".
    cache: a pre-fetched download cache (prefetch.sh) mounted at ~/.cache, used only when the network crawled."""
    kind = kind or KIND
    if kind == "claude":
        agent = ["-e", "PDF_AGENT=claude", "-e", f"PDF_CLAUDE_MODEL={CLAUDE_MODEL}", "-e", "CLAUDE_CODE_OAUTH_TOKEN",
                 "-e", f"ANTHROPIC_MODEL={CLAUDE_MODEL}", "-e", "DISABLE_AUTOUPDATER=1"]
        image = "pdfrun:claude"
    else:
        agent = ["-e", f"PDF_CODEX_MODEL={CODEX_MODEL}", "-v", f"{auth}:/home/runner/.codex/auth.json:ro"]
        image = "pdfrun:codex"
    return ["docker", "run", "--rm", "--init", *(["-i"] if interactive else []), "--name", name, *proxy_env(),
            *agent, *(["-v", f"{cache}:/home/runner/.cache"] if cache else []), "-e", f"RUN_MINUTES={MINUTES}", "-e", f"SETUP_MINUTES={SETUP_MINUTES}",
            "-v", f"{HERE / 'in'}:/in:ro", "-v", f"{out}:/out",
            "--entrypoint", "python3", image, "/in/pdf.py", *args]


def read_json(path: Path) -> dict:
    return json.loads(path.read_text()) if path.exists() else {}


def usage_limit(logs) -> str:
    """Return the first quota error from Codex or Claude Code events, if any."""
    for log in logs:
        for line in log.read_text(errors="replace").splitlines():
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if not isinstance(event, dict):
                continue
            if event.get("type") == "rate_limit_event" and event.get("rate_limit_info", {}).get("status") == "rejected":
                info = event["rate_limit_info"]
                return f"Claude {info.get('rateLimitType')} limit reached (rate limit status rejected)"
            if event.get("type") == "result" and event.get("is_error"):
                message = event.get("result") or ""
            elif event.get("type") == "turn.failed":
                message = event.get("error", {}).get("message", "")
            elif event.get("type") == "error":
                message = event.get("message", "")
            else:
                continue
            if re.search(r"usage limit|usage_limit_reached|rate limit reached", message, re.I):
                return message
    return ""


def run(cand: dict) -> dict:
    repo = cand["repo"]
    out = OUT / repo.replace("/", "__")
    out.mkdir()
    name = f"pdf-{KIND}-{out.name.lower()}"
    start = time.monotonic()
    cache = OUT / "cache" / out.name
    cache = cache if cache.is_dir() else None
    with agent_auth() as auth, (out / "docker.log").open("w") as log:
        try:
            p = subprocess.run(docker(name, auth, out, [repo, cand.get("only", "")], cache=cache), stdout=log,
                               stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=agent_env(),
                               timeout=60 * (SETUP_MINUTES + MINUTES + GRACE_MINUTES))
            status = "done" if p.returncode == 0 else f"exit {p.returncode}"
        except subprocess.TimeoutExpired:
            subprocess.run(["docker", "rm", "-f", name], capture_output=True)
            status = "timeout"
    meta = {"repo": repo, "status": status, "seconds": round(time.monotonic() - start),
            "finished": time.strftime("%Y-%m-%d %H:%M:%S %z"), "agent": AGENT,
            **({"prefetched_cache": str(cache.relative_to(HERE))} if cache else {})}
    (out / "run.json").write_text(json.dumps(meta, indent=1) + "\n")
    return meta


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repos", nargs="*")
    parser.add_argument("--next", type=int)
    parser.add_argument("--login-check", action="store_true")
    parser.add_argument("--abort", nargs=2, metavar=("REPO", "REASON"))
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    with (OUT / ".serial.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.abort:
            repo, why = args.abort
            source = OUT / repo.replace("/", "__")
            dest = OUT / "aborted" / f"{KIND}-{source.name}-{why}"
            dest.parent.mkdir(exist_ok=True)
            if dest.exists():
                sys.exit(f"Archive already exists: {dest}")
            source.rename(dest)
            print(f"Archived {repo} in {dest}")
            return
        if args.login_check:
            out = OUT / f"{KIND}-login-check"
            out.mkdir(exist_ok=True)
            with agent_auth() as auth:
                p = subprocess.run(docker(f"pdf-{KIND}-login-check", auth, out, ["--login-check"]),
                                   timeout=180, stdin=subprocess.DEVNULL, env=agent_env())
            sys.exit(p.returncode)
        selected = {c["repo"]: c for c in candidates()}
        if args.next is not None:
            runs = [c for repo, c in selected.items() if not (OUT / repo.replace("/", "__")).exists()][:args.next]
        else:
            if not args.repos or set(args.repos) - selected.keys():
                parser.error("Specify --next N or a candidate from candidates.json")
            runs = [selected[repo] for repo in args.repos]
        for cand in runs:
            print(f"{time.strftime('%Y-%m-%d %H:%M:%S %z')} {TAG}{cand['repo']}: starting", flush=True)
            meta = run(cand)
            out = OUT / cand["repo"].replace("/", "__")
            phase = read_json(out / "phases.json")
            print(f"{meta['finished']} {TAG}{cand['repo']}: {meta['status']}, "
                  f"{phase.get('ending', 'no phases.json')} in {meta['seconds']}s "
                  f"(setup {phase.get('setup', 0)}s, conversion {phase.get('build', 0)}s)", flush=True)
            limit = usage_limit(out.glob("*.jsonl"))
            if limit or meta["status"] != "done" or phase.get("ending") == "model error":
                reason = limit or phase.get("ending", meta["status"])
                print(f"{meta['finished']} {TAG}STOP at {cand['repo']}: {reason}", flush=True)
                sys.exit(2)


if __name__ == "__main__":
    main()
