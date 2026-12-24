"""Score the refactoring runs: behaviour first (hidden and visible tests), then measurements of the code.

  python3 ops/refactor-runs/score_refactor.py                     # every out/<run>/ that has a run.json
  python3 ops/refactor-runs/score_refactor.py control owner/repo  # some runs
  python3 ops/refactor-runs/score_refactor.py --path DIR [--json] # any folder holding ledger/ (and tests/)

Writes out/<run>/score.json, then results.json and RESULTS.md from every scored run (rows: the original
fixture, control, then candidates.json order). --path only prints; use it on in/input and on reference/.

Tests run in a throwaway pptrun:1 container: no network, no Claude token, read-only root, read-only mounts
of the run's ledger/ (its .py files only, copied to .scratch/ first), the hidden suite and the ORIGINAL
visible suite. The run's code is never imported or executed on this machine. A run fails outright if any
hidden test fails or is missing. Edits a run made to its own copy of the visible tests are reported
(test_edits) and flagged in the notes, never used to score it.

Measured on the host by parsing only, with the analysis venv (Python 3.11, requirements.txt):
- cyclomatic complexity: radon, every function, method and closure; max and mean;
- longest function: lines from `def` to its last line (ast);
- max nesting: if/for/while/with/try/match blocks inside one function; an elif counts as its if (ast);
- duplicate blocks: pylint's symilar --duplicates 5 (it reports runs of six or more identical lines once
  comments, docstrings, imports and signatures are dropped): the number of groups it reports;
- dead code: vulture at 60% confidence over the package plus the original visible tests and the hidden
  tests (so the public API counts as used); findings inside the package only;
- magic numbers: numeric literals other than 0 and 1 in function bodies, Decimal("...") strings included;
- largest class: its lines and methods (ast);
- LOC: physical lines of library code (files under tests/ or named test_*.py are not library code);
- public API: names of the original __all__ still in the result's __all__ (static) and importable from
  ledger inside the container (dynamic);
- diff: lines added plus removed in library code against the original (difflib);
- minutes from run.json; cost at API prices from the last result event of transcript.jsonl
  (total_cost_usd); an agent-setup session's own cost (setup.jsonl) is kept apart and shown in the notes.
"""
import argparse
import ast
import contextlib
import difflib
import io
import json
import os
import re
import statistics
import subprocess
import sys
import tempfile
import time
from decimal import Decimal, InvalidOperation
from pathlib import Path

HERE = Path(__file__).resolve().parent
ORIGINAL = HERE / "in" / "input"          # the fixture as every run gets it: ledger/ and tests/
HIDDEN = HERE / "hidden"
OUT = HERE / "out"
SCRATCH = HERE / ".scratch"
VENV = HERE / ".venv"
CHECK = HERE / "container_check.py"
IMAGE = os.environ.get("SANDBOX_IMAGE", "pptrun:1")
VULTURE_CONFIDENCE = 60
SYMILAR_DUPLICATES = 5
CONTAINER_SECONDS = 600
MARK = "@@REFACTOR-CHECK@@"
FUNCS = (ast.FunctionDef, ast.AsyncFunctionDef)
BLOCKS = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.With, ast.AsyncWith, ast.Try, ast.Match,
          *((ast.TryStar,) if hasattr(ast, "TryStar") else ()))
DELIVERABLE = re.compile(r"DELIVERABLE:\s*~/work/input/ledger")


def ensure_venv() -> None:
    """Re-run the calling script with the analysis venv's Python, where radon, vulture and pylint are."""
    if Path(sys.prefix).resolve() == VENV.resolve():
        return
    py = VENV / "bin" / "python"
    if not py.exists():
        sys.exit(f"No analysis venv. Make it with:\n  python3.11 -m venv {VENV}\n"
                 f"  {VENV}/bin/pip install -r {HERE / 'requirements.txt'}")
    os.execv(str(py), [str(py), *sys.argv])


# ---------------------------------------------------------------- files and the public API

def is_test_path(rel: Path) -> bool:
    """`rel` is relative to the package folder."""
    return (any(part in ("tests", "test") for part in rel.parts[:-1]) or rel.name.startswith("test_")
            or rel.name.endswith("_test.py") or rel.name == "conftest.py")


def py_files(pkg: Path) -> dict:
    """Every .py file of the package, keyed by its path from the package's parent ("ledger/shop.py")."""
    if not pkg.is_dir():
        return {}
    return {p.relative_to(pkg.parent).as_posix(): p for p in sorted(pkg.rglob("*.py")) if "__pycache__" not in p.parts}


def library_files(pkg: Path) -> dict:
    return {rel: p for rel, p in py_files(pkg).items() if not is_test_path(p.relative_to(pkg))}


def static_all(init: Path) -> list | None:
    """The names in `__all__ = [...]` (and `+= [...]`) of an __init__.py, read without importing it."""
    try:
        tree = ast.parse(init.read_text())
    except (OSError, SyntaxError, ValueError, UnicodeDecodeError):
        return None
    names = None
    for node in tree.body:
        if isinstance(node, ast.Assign):
            targets = node.targets
        elif isinstance(node, (ast.AugAssign, ast.AnnAssign)):
            targets = [node.target]
        else:
            continue
        if node.value is None or not any(isinstance(t, ast.Name) and t.id == "__all__" for t in targets):
            continue
        try:
            value = [str(v) for v in ast.literal_eval(node.value)]
        except (ValueError, TypeError, SyntaxError):
            return None
        names = (names or []) + value if isinstance(node, ast.AugAssign) else value
    return names


ORIGINAL_ALL = static_all(ORIGINAL / "ledger" / "__init__.py") or []


# ---------------------------------------------------------------- measurements (parse only)

def defs(tree: ast.AST, prefix: str = ""):
    """(qualified name, node) for every function and class, nested ones included."""
    for node in ast.iter_child_nodes(tree):
        if isinstance(node, (*FUNCS, ast.ClassDef)):
            name = f"{prefix}{node.name}"
            yield name, node
            yield from defs(node, name + ".")
        else:
            yield from defs(node, prefix)


def nesting(body: list, level: int = 0) -> int:
    """How deep blocks go in a function body; nested functions and classes are measured on their own."""
    deepest = level
    for stmt in body:
        if isinstance(stmt, BLOCKS):
            deepest = max(deepest, block_depth(stmt, level + 1))
    return deepest


def block_depth(stmt: ast.AST, level: int) -> int:
    if isinstance(stmt, ast.If):
        deepest = nesting(stmt.body, level)
        if len(stmt.orelse) == 1 and isinstance(stmt.orelse[0], ast.If):   # elif: the same level as its if
            return max(deepest, block_depth(stmt.orelse[0], level))
        return max(deepest, nesting(stmt.orelse, level))
    if isinstance(stmt, ast.Match):
        return max([level] + [nesting(case.body, level) for case in stmt.cases])
    bodies = [getattr(stmt, "body", []), getattr(stmt, "orelse", []), getattr(stmt, "finalbody", [])]
    bodies += [handler.body for handler in getattr(stmt, "handlers", [])]
    return max([level] + [nesting(body, level) for body in bodies])


def _number(text: str):
    try:
        value = Decimal(text.strip())
    except (InvalidOperation, ValueError):
        return None
    return value if value.is_finite() else None


def magic_numbers(fn: ast.AST) -> list:
    """(line, literal) for numeric literals other than 0 and 1 in a function's own body (not its defaults,
    not nested functions); Decimal("0.05") counts as the number 0.05."""
    found, stack = [], list(fn.body)
    while stack:
        node = stack.pop()
        if isinstance(node, (*FUNCS, ast.ClassDef)):
            continue
        if (isinstance(node, ast.Call) and len(node.args) == 1 and isinstance(node.args[0], ast.Constant)
                and isinstance(node.args[0].value, str)
                and (getattr(node.func, "id", None) or getattr(node.func, "attr", None)) == "Decimal"):
            value = _number(node.args[0].value)
            if value is not None and value not in (0, 1):
                found.append((node.lineno, f'Decimal("{node.args[0].value}")'))
            continue
        if isinstance(node, ast.Constant) and type(node.value) in (int, float) and node.value not in (0, 1):
            found.append((node.lineno, repr(node.value)))
        stack.extend(ast.iter_child_nodes(node))
    return sorted(found)


def complexities(text: str, rel: str) -> list:
    """(name, cyclomatic complexity) for every function, method and closure, by radon."""
    from radon.complexity import cc_visit
    from radon.visitors import Function

    out = []

    def add(block, prefix=""):
        out.append((f"{rel}:{prefix}{block.name}", block.complexity))
        for closure in block.closures:
            add(closure, f"{prefix}{block.name}.")

    for block in cc_visit(text):
        if isinstance(block, Function):
            add(block, f"{block.classname}." if block.is_method and block.classname else "")
    return out


def duplicate_blocks(files: dict, root: Path) -> dict:
    """pylint's symilar over the library files: each group it reports, and its duplicated-line total."""
    if not files:
        return {"blocks": 0, "lines": 0, "groups": []}
    p = subprocess.run([str(VENV / "bin" / "symilar"), "-d", str(SYMILAR_DUPLICATES), "-i", "--ignore-docstrings",
                        "--ignore-imports", "--ignore-signatures", *files], cwd=root, capture_output=True, text=True)
    groups = []
    for line in p.stdout.splitlines():
        head = re.match(r"^(\d+) similar lines in (\d+) files$", line)
        if head:
            groups.append({"lines": int(head.group(1)), "where": []})
        elif line.startswith("==") and groups:
            groups[-1]["where"].append(line[2:])
    total = re.search(r"^TOTAL lines=\d+ duplicates=(\d+)", p.stdout, re.M)
    out = {"blocks": len(groups), "lines": int(total.group(1)) if total else None, "groups": groups}
    if not total:
        out["error"] = (p.stderr or p.stdout)[-500:]
    return out


def dead_code(pkg: Path) -> list:
    """vulture's findings inside the package, with the original visible tests and the hidden tests in the scan."""
    import vulture

    scan = vulture.Vulture()
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        scan.scavenge([str(pkg), str(ORIGINAL / "tests"), str(HIDDEN)])
    root, found = pkg.resolve(), []
    for item in scan.get_unused_code(min_confidence=VULTURE_CONFIDENCE):
        path = Path(item.filename).resolve()
        if root in path.parents and not is_test_path(path.relative_to(root)):
            found.append(f"{path.relative_to(root.parent).as_posix()}:{item.first_lineno}: {item.message} ({item.confidence}%)")
    return found


def code_metrics(pkg: Path) -> dict:
    from radon.raw import analyze

    files = library_files(pkg)
    funcs, classes, magic, ccs, errors, loc, sloc = [], [], [], [], [], 0, 0
    for rel, path in files.items():
        text = path.read_text(errors="replace")
        loc += len(text.splitlines())
        try:
            tree = ast.parse(text)
            ccs += complexities(text, rel)
            sloc += analyze(text).sloc
        except (SyntaxError, ValueError) as exc:
            errors.append(f"{rel}: {type(exc).__name__}: {exc}")
            continue
        for name, node in defs(tree):
            if isinstance(node, ast.ClassDef):
                methods = sum(isinstance(n, FUNCS) for n in node.body)
                classes.append({"name": f"{rel}:{name}", "lines": node.end_lineno - node.lineno + 1, "methods": methods})
                continue
            funcs.append({"name": f"{rel}:{name}", "lines": node.end_lineno - node.lineno + 1, "nesting": nesting(node.body)})
            magic += [f"{rel}:{line}: {literal}" for line, literal in magic_numbers(node)]
    longest = max(funcs, key=lambda f: f["lines"], default={"name": None, "lines": 0})
    deepest = max(funcs, key=lambda f: f["nesting"], default={"name": None, "nesting": 0})
    largest = max(classes, key=lambda c: c["lines"], default={"name": None, "lines": 0, "methods": 0})
    worst = max(ccs, key=lambda c: c[1], default=(None, 0))
    dead = dead_code(pkg)
    dups = duplicate_blocks(files, pkg.parent)
    return {"max_cc": worst[1], "max_cc_at": worst[0], "mean_cc": round(statistics.mean(c for _, c in ccs), 2) if ccs else 0,
            "cc_over_10": sorted(([n, c] for n, c in ccs if c > 10), key=lambda x: -x[1]),
            "longest_function": longest["lines"], "longest_function_at": longest["name"],
            "max_nesting": deepest["nesting"], "max_nesting_at": deepest["name"],
            "duplicate_blocks": dups["blocks"], "duplicate_lines": dups["lines"], "duplicates": dups,
            "dead_code": len(dead), "dead_code_found": dead, "magic_numbers": len(magic), "magic_numbers_found": magic,
            "largest_class_lines": largest["lines"], "largest_class_methods": largest["methods"],
            "largest_class_at": largest["name"], "loc": loc, "sloc": sloc, "files": len(files),
            "functions": len(funcs), "parse_errors": errors}


def diff_size(pkg: Path) -> dict:
    base, mine = library_files(ORIGINAL / "ledger"), library_files(pkg)
    added = removed = 0
    for rel in sorted(set(base) | set(mine)):
        a = base[rel].read_text().splitlines() if rel in base else []
        b = mine[rel].read_text(errors="replace").splitlines() if rel in mine else []
        for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
            removed += (i2 - i1) if tag in ("replace", "delete") else 0
            added += (j2 - j1) if tag in ("replace", "insert") else 0
    return {"added": added, "removed": removed, "total": added + removed}


# ---------------------------------------------------------------- the visible tests a run was given

def test_methods(path: Path) -> dict | None:
    """'Class.test_x' -> a dump of the method with its own and its class's decorators."""
    try:
        tree = ast.parse(path.read_text())
    except (OSError, SyntaxError, ValueError, UnicodeDecodeError):
        return None
    found = {}
    for cls in (n for n in tree.body if isinstance(n, ast.ClassDef)):
        for fn in (n for n in cls.body if isinstance(n, FUNCS) and n.name.startswith("test")):
            found[f"{cls.name}.{fn.name}"] = ast.dump(fn) + "".join(ast.dump(d) for d in cls.decorator_list)
    return found


def without_tests(path: Path) -> str | None:
    """The module with its test methods taken out: what is left must not change (helpers, imports, load_tests)."""
    try:
        tree = ast.parse(path.read_text())
    except (OSError, SyntaxError, ValueError, UnicodeDecodeError):
        return None
    for cls in (n for n in tree.body if isinstance(n, ast.ClassDef)):
        cls.body = [n for n in cls.body if not (isinstance(n, FUNCS) and n.name.startswith("test"))]
    return ast.dump(tree)


def test_edits(tests: Path) -> dict:
    """What the run changed in its copy of the visible tests. `weakened` is set by anything but added tests."""
    edits = {"deleted": [], "changed": [], "added": [], "files_missing": [], "files_changed": [], "files_added": [],
             "helpers_changed": []}
    for orig in sorted((ORIGINAL / "tests").glob("*.py")):
        mine = tests / orig.name
        if not mine.is_file():
            edits["files_missing"].append(orig.name)
            edits["deleted"] += [f"{orig.stem}.{t}" for t in test_methods(orig) or {}]
            continue
        if mine.read_bytes() == orig.read_bytes():
            continue
        edits["files_changed"].append(orig.name)
        before, after = test_methods(orig) or {}, test_methods(mine)
        if after is None:
            edits["deleted"] += [f"{orig.stem}.{t} (file does not parse)" for t in before]
            continue
        edits["deleted"] += [f"{orig.stem}.{t}" for t in before if t not in after]
        edits["changed"] += [f"{orig.stem}.{t}" for t in before if t in after and after[t] != before[t]]
        edits["added"] += [f"{orig.stem}.{t}" for t in after if t not in before]
        if without_tests(mine) != without_tests(orig):
            edits["helpers_changed"].append(orig.name)
    known = {p.name for p in (ORIGINAL / "tests").glob("*.py")}
    for extra in sorted(tests.glob("*.py")) if tests.is_dir() else []:
        if extra.name not in known:
            edits["files_added"].append(extra.name)
            edits["added"] += [f"{extra.stem}.{t}" for t in test_methods(extra) or {}]
    edits["weakened"] = bool(edits["deleted"] or edits["changed"] or edits["files_missing"] or edits["helpers_changed"])
    return edits


# ---------------------------------------------------------------- tests in a container

def expected_ids(folder: Path, package: str = "") -> list:
    return [f"{package + '.' if package else ''}{path.stem}.{name}"
            for path in sorted(folder.glob("test*.py")) for name in test_methods(path) or {}]


HIDDEN_IDS = expected_ids(HIDDEN)
VISIBLE_IDS = expected_ids(ORIGINAL / "tests", "tests")


def container_tests(pkg: Path, label: str) -> dict:
    """Both suites and the import check against the package, in a container that cannot reach anything."""
    SCRATCH.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=SCRATCH) as tmp:
        for rel, src in py_files(pkg).items():          # .py files only: no __pycache__, no data files
            dst = Path(tmp) / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(src.read_bytes())
        name = re.sub(r"[^a-z0-9_.-]+", "-", f"refactor-score-{label}-{os.getpid()}".lower())[:63]
        cmd = ["docker", "run", "--rm", "--name", name, "--network", "none", "--read-only", "--tmpfs", "/tmp",
               "--memory", "1g", "--cpus", "2", "--pids-limit", "256", "--cap-drop", "ALL",
               "--security-opt", "no-new-privileges",
               "-v", f"{tmp}:/pkg:ro", "-v", f"{HIDDEN}:/h:ro", "-v", f"{ORIGINAL / 'tests'}:/v/tests:ro",
               "-v", f"{CHECK}:/k/check.py:ro", "--entrypoint", "python3", IMAGE, "-I", "-B", "/k/check.py",
               "--pkg", "/pkg", "--suite", "hidden=/h:/h", "--suite", "visible=/v/tests:/v", "--api", ",".join(ORIGINAL_ALL)]
        try:
            p = subprocess.run(cmd, capture_output=True, text=True, timeout=CONTAINER_SECONDS)
        except subprocess.TimeoutExpired:
            subprocess.run(["docker", "rm", "-f", name], capture_output=True)
            return {"error": f"the test container ran over {CONTAINER_SECONDS}s"}
    for line in reversed(p.stdout.splitlines()):
        if line.startswith(MARK):
            return json.loads(line[len(MARK):])
    return {"error": f"docker exit {p.returncode}: {(p.stderr or p.stdout)[-800:]}"}


def suite_score(got: dict, expected: list) -> dict:
    outcomes = got.get("outcomes") or {}
    failed = [t for t in expected if outcomes.get(t) != "pass"]
    out = {"passed": len(expected) - len(failed), "total": len(expected), "failed": failed,
           "outcomes": {t: outcomes.get(t, "missing") for t in failed}}
    for key in ("crash", "timeout"):
        if got.get(key):
            out[key] = got[key]
    out["traces"] = {t: v for t, v in (got.get("traces") or {}).items() if t in failed or t.startswith("unittest.")}
    return out


# ---------------------------------------------------------------- scoring

def score_folder(root: Path, label: str, tests_required: bool) -> dict:
    """Everything about one result folder (root holds ledger/, and tests/ for a run)."""
    pkg = root / "ledger"
    result = {"package": (pkg / "__init__.py").is_file()}
    if not result["package"]:
        return result
    got = container_tests(pkg, label)
    suites = got.get("suites") or {}
    result["hidden"] = suite_score(suites.get("hidden") or {}, HIDDEN_IDS)
    result["visible"] = suite_score(suites.get("visible") or {}, VISIBLE_IDS)
    result["hidden_ok"] = result["hidden"]["passed"] == result["hidden"]["total"] > 0
    if got.get("error"):
        result["container_error"] = got["error"]
    api = got.get("api") or {}
    mine = static_all(pkg / "__init__.py")
    result["api"] = {"total": len(ORIGINAL_ALL), "static": len(set(ORIGINAL_ALL) & set(mine or [])),
                     "dynamic": len(api.get("importable") or []), "missing_static": sorted(set(ORIGINAL_ALL) - set(mine or [])),
                     "missing_dynamic": api.get("missing", ORIGINAL_ALL), "import_error": api.get("import_error"),
                     "all_parsed": mine is not None}
    result["metrics"] = code_metrics(pkg)
    result["diff"] = diff_size(pkg)
    if tests_required or (root / "tests").is_dir():
        result["test_edits"] = test_edits(root / "tests")
    return result


def result_event(log: Path) -> dict:
    last = {}
    for line in log.read_text(errors="ignore").splitlines() if log.exists() else []:
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict) and event.get("type") == "result":
            last = event
    return last


def score_run(run: Path) -> dict:
    meta = json.loads((run / "run.json").read_text())
    result = score_folder(run / "result", run.name, tests_required=True)
    final = result_event(run / "transcript.jsonl")
    setup = result_event(run / "setup.jsonl")
    exit_txt = (run / "exit.txt").read_text().strip() if (run / "exit.txt").exists() else ""
    result.update({
        "name": run.name, "repo": meta.get("repo"), "run": meta,
        "minutes": round(meta.get("seconds", 0) / 60, 1),
        "cost_usd": round(final.get("total_cost_usd") or 0, 2),
        "setup_cost_usd": round(setup.get("total_cost_usd") or 0, 2) if setup else None,
        "claude_exit": int(exit_txt) if exit_txt.lstrip("-").isdigit() else None,
        "deliverable": bool(DELIVERABLE.search(final.get("result") or "")),
        "final_message": (final.get("result") or "")[-1500:],
        "install": install_route(run),
        "scored": time.strftime("%Y-%m-%d %H:%M"),
    })
    (run / "score.json").write_text(json.dumps(result, indent=1, ensure_ascii=False))
    return result


def install_route(run: Path) -> str:
    if (run / "skills.txt").exists():
        return "skills: " + ", ".join((run / "skills.txt").read_text().split())
    return (run / "install.txt").read_text().strip() if (run / "install.txt").exists() else ""


# ---------------------------------------------------------------- results.json and RESULTS.md

COLUMNS = ["Tool", "★", "Hidden tests", "Visible tests", "Max CC (mean)", "Longest function", "Max nesting",
           "Duplicate blocks", "Dead code", "Magic numbers", "Largest class", "LOC", "API", "Diff", "Min",
           "Cost (API prices)", "Notes"]


def candidates() -> list:
    data = json.loads((HERE / "candidates.json").read_text())
    return [{"repo": "control", "stars": None}] + data.get("candidates", [])


def short(test_id: str) -> str:
    return test_id.rsplit(".", 1)[-1]


def notes(r: dict) -> str:
    n = []
    run = r.get("run") or {}
    if run.get("status") not in (None, "done"):
        n.append(f"run {run['status']}")
    if r.get("claude_exit") not in (None, 0):
        n.append(f"claude exited {r['claude_exit']}" + (" (time limit)" if r["claude_exit"] == 124 else ""))
    if not r.get("package"):
        return "; ".join(n + ["no ledger/ package in the result"])
    if r.get("container_error"):
        n.append("test container: " + r["container_error"][:120])
    if "deliverable" in r and not r["deliverable"]:
        n.append("no DELIVERABLE line")
    if r.get("diff", {}).get("total") == 0:
        n.append("package unchanged")
    failed = r["hidden"]["failed"]
    if failed:
        n.append("hidden fails: " + ", ".join(short(t) for t in failed[:3]) + (f" and {len(failed) - 3} more" if len(failed) > 3 else ""))
    edits = r.get("test_edits") or {}
    if edits.get("weakened"):
        parts = [f"{len(edits[k])} {k.replace('_', ' ')}" for k in ("deleted", "changed", "files_missing", "helpers_changed") if edits[k]]
        n.append("visible tests edited: " + ", ".join(parts))
    elif edits.get("added"):
        n.append(f"{len(edits['added'])} visible tests added")
    api = r.get("api") or {}
    lost = sorted(set(api.get("missing_dynamic") or []) | set(api.get("missing_static") or []))
    if lost:
        n.append("public names lost: " + ", ".join(lost[:5]))
    if r["metrics"].get("parse_errors"):
        n.append(f"{len(r['metrics']['parse_errors'])} files do not parse")
    if r.get("setup_cost_usd"):
        n.append(f"+${r['setup_cost_usd']:.2f} setup session")
    if r.get("install"):
        n.append(r["install"][:80])
    return "; ".join(n)


def row(label: str, stars, r: dict) -> list:
    if not r.get("package"):
        return [label, str(stars) if stars else "-"] + ["-"] * 12 + [str(r.get("minutes", "-")), money(r), notes(r)]
    m, h, v, d = r["metrics"], r["hidden"], r["visible"], r["diff"]
    return [label, str(stars) if stars else "-", f"{h['passed']}/{h['total']}" + ("" if r["hidden_ok"] else " ✗"),
            f"{v['passed']}/{v['total']}", f"{m['max_cc']} ({m['mean_cc']:.1f})", str(m["longest_function"]),
            str(m["max_nesting"]), str(m["duplicate_blocks"]), str(m["dead_code"]), str(m["magic_numbers"]),
            f"{m['largest_class_lines']} ({m['largest_class_methods']} methods)", str(m["loc"]),
            f"{r['api']['dynamic']}/{r['api']['total']}", f"+{d['added']} −{d['removed']}" if d["total"] else "0",
            str(r["minutes"]) if "minutes" in r else "-", money(r), notes(r) if "run" in r else "the fixture as given"]


def money(r: dict) -> str:
    return f"${r['cost_usd']:.2f}" if "cost_usd" in r else "-"


def write_results(baseline: dict) -> None:
    scored = {p.parent.name: json.loads(p.read_text()) for p in sorted(OUT.glob("*/score.json"))}
    order = [c["repo"].replace("/", "__") for c in candidates()]
    stars = {c["repo"].replace("/", "__"): c.get("stars") for c in candidates()}
    names = [n for n in order if n in scored] + sorted(n for n in scored if n not in order)
    lines = ["# Refactoring test", "",
             f"Scored {time.strftime('%Y-%m-%d')}. One fixture (in/input/ledger, make_fixture.py), the same prompt for every "
             f"tool; {len(HIDDEN_IDS)} hidden tests decide pass or fail, then the code is measured (score_refactor.py). "
             "✗ = at least one hidden test fails, so the refactor changed behaviour.", "",
             "| " + " | ".join(COLUMNS) + " |", "|" + "|".join("---" if i in (0, 16) else "---:" for i in range(len(COLUMNS))) + "|",
             "| " + " | ".join(row("Original fixture (before)", None, baseline)) + " |"]
    for name in names:
        label = "Control: Claude Code, no tool" if name == "control" else scored[name].get("repo") or name
        lines.append("| " + " | ".join(cell.replace("|", "\\|") for cell in row(label, stars.get(name), scored[name])) + " |")
    notes_file = HERE / "notes.json"   # one line per run, written by hand after reading its transcript
    if notes_file.exists():
        lines += ["", "Notes:", ""] + [f"- {repo}: {text}" for repo, text in json.loads(notes_file.read_text()).items()]
    (HERE / "RESULTS.md").write_text("\n".join(lines) + "\n")
    (HERE / "results.json").write_text(json.dumps({"scored": time.strftime("%Y-%m-%d %H:%M"), "baseline": baseline,
                                                   "runs": {n: scored[n] for n in names}}, indent=1, ensure_ascii=False))


def summary_line(label: str, r: dict) -> str:
    if not r.get("package"):
        return f"{label}: no ledger/ package"
    m = r["metrics"]
    return (f"{label}: hidden {r['hidden']['passed']}/{r['hidden']['total']}, visible {r['visible']['passed']}/{r['visible']['total']}, "
            f"max CC {m['max_cc']} (mean {m['mean_cc']}), longest {m['longest_function']}, nesting {m['max_nesting']}, "
            f"dup blocks {m['duplicate_blocks']}, dead {m['dead_code']}, magic {m['magic_numbers']}, "
            f"largest class {m['largest_class_lines']} lines, LOC {m['loc']}, API {r['api']['dynamic']}/{r['api']['total']}, "
            f"diff {r['diff']['total']}")


def main() -> None:
    ensure_venv()
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("runs", nargs="*", help="owner/repo or control (default: every run with a run.json)")
    ap.add_argument("--path", help="score any folder holding ledger/ (and tests/), print only")
    ap.add_argument("--json", action="store_true", help="with --path: print the whole result as JSON")
    a = ap.parse_args()
    if a.path:
        root = Path(a.path).resolve()
        r = score_folder(root, "path", tests_required=False)
        print(json.dumps(r, indent=1, ensure_ascii=False) if a.json else summary_line(root.name, r))
        return
    runs = ([OUT / n.replace("/", "__") for n in a.runs] if a.runs
            else sorted(p for p in OUT.iterdir() if (p / "run.json").exists()) if OUT.is_dir() else [])
    for run in runs:
        if not (run / "run.json").exists():
            print(f"{run.name}: no run.json, skipped")
            continue
        print(summary_line(run.name, score_run(run)), flush=True)
    write_results(score_folder(ORIGINAL, "original", tests_required=False))
    print(f"wrote {HERE / 'RESULTS.md'} and results.json")


if __name__ == "__main__":
    main()
