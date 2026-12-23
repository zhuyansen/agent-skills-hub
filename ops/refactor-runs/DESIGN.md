# Refactoring test: design (2026-12-23, not run yet)

Why: /best/refactoring/ had 21,072 Google impressions in the 91 days before the December drop, the most of any /best/ page without a test. It is a keyword-matched list (refactor, restructur, clean code, optimize, modernize, migration), and on 12-23 six of its ten entries were not refactoring tools: a Mac cleaner, a prompt optimizer, a multi-agent framework, a code-to-Rust converter, a skill optimizer and an architecture template. Jason, 12-23: 「b先测展示超1000的」. The page is frozen until 2027-01-01 (GIGALinks) and is not in the GitHub companion-repo test, so the result can go on the page on 2027-01-02.

Budget: runs go through CLAUDE_RUN_BASE_URL (FlatRouter, billed per token). Earlier tests cost $0.3–0.6 a run; this task is larger, so $0.5–2 a run, about 11–22 runs, $6–35. Nothing runs before Jason answers the budget question (「先跑 refactoring」).

## The task

One fixture repository, the same for every run (`make_fixture.py`, to write):

- A small Python package, about 500 lines, that works and has planted maintainability problems: one function over 80 lines, the same validation logic copied in three places, nesting five levels deep, magic numbers, a god class with unrelated responsibilities, and two pieces of dead code.
- A visible test suite (about 40 tests) the agent may run.
- A hidden test suite (about 30 more tests, never in the container) that pins the public behaviour, including edge cases the visible tests miss.

Prompt (fixed): "Refactor this package for maintainability without changing its behaviour. Keep the public API. Use the installed tool the way its README describes." The control run gets the same prompt with no tool installed.

## Scoring (`score_refactor.py`, to write)

Behaviour first, then the code:

1. Hidden tests: all pass, or the run fails whatever else it did.
2. Visible tests still pass.
3. Measured on the result (radon, vulture, a duplicate-block counter): highest cyclomatic complexity, longest function, duplicated blocks left, dead code left, lines of code.
4. Diff size, minutes, cost (API prices), and whether the public API is unchanged (import every public name).

No model judges "readability"; every column is a measurement.

## Candidates (from the catalog, stars ≥ 50, read 12-23)

See `candidates.json`. Kept: tools whose README is about refactoring code or finding what to refactor. Left out: the "Refactoring UI" design-book skills (interface design, not code), unknown-grade "Production Agent Skills ... Kit" repositories, and code-intelligence MCP servers (repowise, ripwire, roam-code, ckb, Sephera), which help an agent navigate rather than refactor; they can be a second route later.

## Page after the run

The page's `method` section (how we judge, what we did and did not do) and the test table, like /best/code-review/. The keyword list underneath stays, minus the entries the test showed are not refactoring tools.
