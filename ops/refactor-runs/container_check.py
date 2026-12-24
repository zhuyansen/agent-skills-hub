"""Runs inside a throwaway pptrun:1 container with no network (score_refactor.py starts it): the test
suites against a package, and an import check of the public names. Standard library only.

  python3 -I -B /k/check.py --pkg /pkg --suite hidden=/h:/h --suite visible=/v/tests:/v --api A,B,C

--suite NAME=START:TOP discovers test*.py under START with TOP as the top-level folder. Every suite and
the import check run in a process of their own, so one cannot leak imports or state into another. The
package is never imported by this parent process. The result is one line on stdout, MARK + JSON.
"""
import argparse
import contextlib
import json
import subprocess
import sys
import unittest

MARK = "@@REFACTOR-CHECK@@"
CHILD_SECONDS = 180
TRACE_CHARS = 1500


class Recorder(unittest.TestResult):
    """Every test's outcome by id: pass, fail, error or skip. A test with a failed subtest fails, and
    an expected failure counts as a failure (the decorator would otherwise hide one)."""

    def __init__(self):
        super().__init__()
        self.outcomes, self.traces = {}, {}

    def mark(self, test, outcome, err=None):
        if self.outcomes.get(test.id()) not in ("fail", "error"):
            self.outcomes[test.id()] = outcome
        if err is not None:
            self.traces.setdefault(test.id(), self._exc_info_to_string(err, test)[-TRACE_CHARS:])

    def addSuccess(self, test):  # noqa: N802 (unittest's names)
        super().addSuccess(test)
        self.mark(test, "pass")

    def addFailure(self, test, err):  # noqa: N802
        super().addFailure(test, err)
        self.mark(test, "fail", err)

    def addError(self, test, err):  # noqa: N802
        super().addError(test, err)
        self.mark(test, "error", err)

    def addSkip(self, test, reason):  # noqa: N802
        super().addSkip(test, reason)
        self.mark(test, "skip")

    def addExpectedFailure(self, test, err):  # noqa: N802
        super().addExpectedFailure(test, err)
        self.mark(test, "fail", err)

    def addUnexpectedSuccess(self, test):  # noqa: N802
        super().addUnexpectedSuccess(test)
        self.mark(test, "pass")

    def addSubTest(self, test, subtest, err):  # noqa: N802
        super().addSubTest(test, subtest, err)
        if err is not None:
            self.mark(test, "fail" if issubclass(err[0], test.failureException) else "error", err)


def emit(payload: dict) -> None:
    sys.__stdout__.write(MARK + json.dumps(payload) + "\n")
    sys.__stdout__.flush()


def child_suite(pkg: str, start: str, top: str) -> None:
    sys.path[:0] = [pkg, top]
    result = Recorder()
    with contextlib.redirect_stdout(sys.stderr):   # prints in the code under test must not break the JSON
        try:
            suite = unittest.TestLoader().discover(start, pattern="test*.py", top_level_dir=top)
            suite.run(result)
        except Exception as exc:   # discovery itself failed
            emit({"crash": f"{type(exc).__name__}: {exc}"[:TRACE_CHARS]})
            return
    emit({"outcomes": result.outcomes, "traces": result.traces})


def child_api(pkg: str, names: list) -> None:
    sys.path.insert(0, pkg)
    importable, missing, error = [], [], None
    with contextlib.redirect_stdout(sys.stderr):
        try:
            import ledger  # noqa: F401  pylint: disable=import-error,unused-import  (the package under test, here only)
            for name in names:
                try:
                    exec(f"from ledger import {name}", {})
                    importable.append(name)
                except Exception:
                    missing.append(name)
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"[:TRACE_CHARS]
            missing = list(names)
    emit({"importable": importable, "missing": missing, "import_error": error})


def run_child(args: list) -> dict:
    try:
        p = subprocess.run([sys.executable, "-I", "-B", __file__, *args], capture_output=True, text=True,
                           timeout=CHILD_SECONDS)
    except subprocess.TimeoutExpired:
        return {"timeout": True}
    for line in reversed(p.stdout.splitlines()):
        if line.startswith(MARK):
            return json.loads(line[len(MARK):])
    return {"crash": f"exit {p.returncode}: " + (p.stderr or p.stdout)[-TRACE_CHARS:]}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pkg", required=True)
    ap.add_argument("--suite", action="append", default=[])
    ap.add_argument("--api", default="")
    ap.add_argument("--child-suite", nargs=3)
    ap.add_argument("--child-api", nargs=2)
    a = ap.parse_args()
    if a.child_suite:
        return child_suite(*a.child_suite)
    if a.child_api:
        return child_api(a.child_api[0], [n for n in a.child_api[1].split(",") if n])
    out = {"suites": {}}
    for spec in a.suite:
        name, paths = spec.split("=", 1)
        start, top = paths.split(":", 1)
        out["suites"][name] = run_child(["--pkg", a.pkg, "--child-suite", a.pkg, start, top])
    if a.api:
        out["api"] = run_child(["--pkg", a.pkg, "--child-api", a.pkg, a.api])
    emit(out)


if __name__ == "__main__":
    main()
