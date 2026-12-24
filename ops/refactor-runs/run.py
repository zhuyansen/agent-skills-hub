"""Run the refactoring test in the sandbox, strictly one run at a time.

  python3 ops/refactor-runs/run.py control owner/repo [...]   # these runs
  python3 ops/refactor-runs/run.py --all                      # control first, then candidates.json; finished runs skipped
  python3 ops/refactor-runs/run.py --dry-run --all            # print the docker commands, secrets as <NAMES>; runs nothing

Each run uses ops/ppt-runs' image (pptrun:1) and its run_one.sh, unchanged: clone the repo to ~/src, install it
(SKILL.md folders, a plugin, or an agent setup session with in/setup_prompt.txt), copy in/input/ to
~/work/input/, then `claude -p` with in/prompt.txt (the control run: in/control_prompt.txt). The agent refactors
~/work/input/ledger in place, but run_one.sh copies back only ~/work/output, so the entrypoint is a wrapper:
run_one.sh, then ~/work/input copied to /out/result (no __pycache__ or virtualenvs). NO_RENDER=1 and
RUN_MINUTES=30 are set here. Results land in out/<owner__repo>/ (out/control/); score them with score_refactor.py.

env_file() and docker_env() come from ops/ppt-runs/run.py, imported after RUNS_DIR is set to this folder, so its
switches work as in the other tests: CLAUDE_VIA=api (Claude Code through CLAUDE_RUN_BASE_URL, billed per token;
otherwise the OAuth token), TEXT_PROXY=1 (with IMAGE_API_* in ~/.claude/.env: the sandbox's adapter at
OPENAI_BASE_URL=http://127.0.0.1:8787/v1 forwards chat calls, for tools that need an LLM key), FORCE_SETUP=1,
SKILL_DIR. A candidate's "env" in candidates.json is set for its own run only.

The batch stops, as ops/ppt-runs/queue.py would, when Docker is not running or the API route is out of credit (that
run's folder is removed, so it runs again), or on a usage limit (that run moves to out-limited/ and runs again).
"""
import contextlib
import importlib.util
import json
import os
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ["RUNS_DIR"] = str(HERE)   # ppt-runs/run.py reads it at import: its HERE, OUT and container names
os.environ["NO_RENDER"] = "1"        # no deck to render; ~/work/output stays empty
os.environ["RUN_MINUTES"] = "30"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ppt = _load("ppt_run", HERE.parent / "ppt-runs" / "run.py")
pq = _load("ppt_queue", HERE.parent / "ppt-runs" / "queue.py")   # its stop rules and run_text(); nothing runs on import

SETUP_MINUTES, GRACE_MINUTES = 15, 10    # run_one.sh allows an agent setup session 15 minutes before the task
HEAVY = ("__pycache__", "node_modules", ".venv", "venv")
WRAPPER = ('bash /home/runner/bin/run_one.sh "$0"; rm -rf /out/result && cp -r ~/work/input /out/result && '
           "find /out/result -type d \\( " + " -o ".join(f"-name {h}" for h in HEAVY) + " \\) -prune -exec rm -rf {} +")


def candidates() -> list:
    """Control first, then candidates.json ({"candidates": [...], "left_out": {...}}) in its order."""
    data = json.loads((HERE / "candidates.json").read_text())
    return [{"repo": "control"}] + list(data["candidates"])


def out_dir(repo: str) -> Path:
    return ppt.OUT / repo.replace("/", "__")


def pending() -> list:
    return [c["repo"] for c in candidates() if not (out_dir(c["repo"]) / "run.json").exists()]


@contextlib.contextmanager
def run_env(extra: dict):
    """A candidate's own switches (FORCE_SETUP, SKILL_DIR, TEXT_PROXY, ...), for docker_env() to read."""
    saved = {k: os.environ.get(k) for k in extra}
    os.environ.update({k: str(v) for k, v in extra.items()})
    try:
        yield
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


def command(repo: str, env: dict, extra: dict) -> list:
    out = out_dir(repo)
    with run_env(extra):
        env_args = ppt.docker_env(env)
    return ["docker", "run", "--rm", "--name", ppt.container(out), *env_args,
            "-v", f"{HERE / 'in'}:/in:ro", "-v", f"{out}:/out", "--entrypoint", "bash", ppt.IMAGE, "-c", WRAPPER, repo]


def run(repo: str, env: dict, extra: dict) -> dict:
    out = out_dir(repo)
    out.mkdir(parents=True, exist_ok=True)
    cmd = command(repo, env, extra)
    t0 = time.time()
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=(SETUP_MINUTES + ppt.RUN_MINUTES + GRACE_MINUTES) * 60)
        status, said = ("done" if p.returncode == 0 else f"exit {p.returncode}"), p.stderr
    except subprocess.TimeoutExpired:
        subprocess.run(["docker", "rm", "-f", ppt.container(out)], capture_output=True)
        status, said = "timeout", ""
    meta = {"repo": repo, "status": status, "seconds": round(time.time() - t0), "finished": time.strftime("%Y-%m-%d %H:%M"),
            "env": extra, "result_copied": (out / "result" / "ledger").is_dir()}
    (out / "run.json").write_text(json.dumps(meta, indent=1))
    meta["said"] = said
    return meta


def stop_reason(repo: str, meta: dict) -> str | None:
    """Why the batch must stop after this run (queue.py's rules), or None. Clears or moves the run first."""
    out = out_dir(repo)
    said = pq.run_text(out) + meta.get("said", "")
    if pq.DOCKER_DOWN.search(said):
        shutil.rmtree(out, ignore_errors=True)
        return "Docker is not running"
    if pq.MONEY.search(said):
        shutil.rmtree(out, ignore_errors=True)
        return "out of credit on the API route (the run was cleared and will run again)"
    if pq.LIMIT.search(said):
        limited = HERE / "out-limited"
        limited.mkdir(exist_ok=True)
        shutil.move(str(out), str(limited / f"{out.name}-{int(time.time())}"))
        return "usage limit (the run moved to out-limited/ and will run again)"
    return None


class Placeholders(dict):
    """Stands in for ~/.claude/.env in a dry run: every key reads as <KEY>."""

    def __missing__(self, key):
        return f"<{key}>"

    def get(self, key, default=None):
        return self[key]


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--dry-run"]
    dry = len(args) != len(sys.argv[1:])
    if not args:
        sys.exit(__doc__)
    extras = {c["repo"]: c.get("env", {}) for c in candidates()}
    repos = pending() if args == ["--all"] else args
    if dry:
        for repo in repos:
            print(f"# {repo}" + (f"  (env {extras[repo]})" if extras.get(repo) else ""))
            print(shlex.join(command(repo, Placeholders(), extras.get(repo, {}))))
        return
    env = ppt.env_file()
    if os.environ.get("CLAUDE_VIA") == "api":
        if not (env.get("CLAUDE_RUN_API_KEY") and env.get("CLAUDE_RUN_BASE_URL")):
            sys.exit("CLAUDE_RUN_API_KEY or CLAUDE_RUN_BASE_URL missing from ~/.claude/.env")
    elif not env.get("CLAUDE_CODE_OAUTH_TOKEN"):
        sys.exit("CLAUDE_CODE_OAUTH_TOKEN missing from ~/.claude/.env (run `claude setup-token`)")
    for repo in repos:
        meta = run(repo, env, extras.get(repo, {}))
        print(f"{meta['finished']} {repo}: {meta['status']} in {meta['seconds']}s"
              + ("" if meta["result_copied"] else " (no result copied)"), flush=True)
        why = stop_reason(repo, meta)
        if why:
            print(f"stopping after {repo}: {why}", flush=True)
            sys.exit(2)


if __name__ == "__main__":
    main()
