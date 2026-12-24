# Refactoring test: design (2026-12-23; built and run 12-24, results in RESULTS.md)

Why: /best/refactoring/ had 21,072 Google impressions in the 91 days before the December drop, the most of any /best/ page without a test. It is a keyword-matched list (refactor, restructur, clean code, optimize, modernize, migration), and on 12-23 six of its ten entries were not refactoring tools: a Mac cleaner, a prompt optimizer, a multi-agent framework, a code-to-Rust converter, a skill optimizer and an architecture template. Jason, 12-23: 「b先测展示超1000的」. The page is frozen until 2027-01-01 (GIGALinks) and is not in the GitHub companion-repo test, so the result can go on the page on 2027-01-02.

How it ran: 2026-12-24 05:43 to 06:13 UTC (run.json times are this Mac's New York clock), strictly serial, Claude Code on Claude Opus 5.5 (the image's `opus` alias). Jason asked on 12-24 whether the test could use our own Claude CLI instead of the paid API (「b 可以我们t3的claude cli做吗」); the stored subscription token (CLAUDE_CODE_OAUTH_TOKEN, refused with 403 on 11-18) worked again, so every run used it and no API money was spent. The Cost column is Claude Code's own figure at API prices. The earlier plan here priced the runs on FlatRouter at $6–35.

## The task

One fixture, the same for every run, built by `make_fixture.py` from `fixture_lib.py`, `fixture_visible.py` and `fixture_hidden.py` (plain text; `--check` rebuilds and names any file that changed):

- `in/input/ledger/`: an order and invoice ledger for a small tea shop, Python 3.11, standard library only, 549 lines in 8 modules. The public API is `__all__` in `ledger/__init__.py` (16 names: `ShopLedger`, the record types, `quote`, `to_money`, `import_orders_csv`, `sales_report`, `render_sales_report` and five exception types).
- Planted problems, with line ranges and the measurement each should move, in `truth.json`: a long function (`import_orders_csv`, 86 lines, five jobs, CC 39); the same SKU/quantity/price validation in three places (`quote`, `ShopLedger.place_order`, `import_orders_csv`), where the importer's copy strips spaces around the SKU on purpose and the other two refuse a padded SKU; nesting six deep (`sales_report`); magic numbers (29 literals, 30 days in five places, 999 and 10000 in all three validation copies, 5 meaning two things); a god class (`ShopLedger`, 199 lines: customers, stock, orders, payments, payment terms, reminder emails, invoice text, CSV export, audit trail); two dead functions (`reports._month_key`, `ShopLedger._rebuild_stock_from_orders`).
- Behaviours careless refactoring breaks, all pinned by the hidden suite and listed in `truth.json` "behaviours": ROUND_HALF_UP rounding (not round()), inclusive thresholds (500.00 bulk, 75.00 free shipping after discounts, 999 and 10000.00 limits, member from the sixth order), overdue only after 30 full days, the importer-only SKU trimming, stable ordering (ties by id), callers' lists not mutated, all-or-nothing stock, exact invoice / reminder / report / audit / CSV text, exact exception types.
- `in/input/tests/`: the visible suite, 44 unittest tests (`cd ~/work/input && python3 -m unittest discover`). It covers the main paths and none of the behaviours above.
- `hidden/`: the hidden suite, 34 tests, outside `in/`, so never in the sandbox. It imports only names from `__all__`.

Prompts: `in/prompt.txt` (tool runs), `in/control_prompt.txt` (control), `in/setup_prompt.txt` (agent setup for CLIs and MCP servers). They say: refactor `~/work/input/ledger` for maintainability without changing behaviour, keep every `__all__` name importable with the same behaviour, work in place and stay stdlib-only, use the tool the way its README describes, run the visible tests, do not edit, delete or skip tests, ask nothing, stop and say why if the tool cannot be used, and end with `DELIVERABLE: ~/work/input/ledger`.

## Validation (`validate.py`, output in VALIDATION.md)

Both suites pass on the original (44/44, 34/34). Twenty careless refactors (round() for quantize, `>=` to `>`, validators merged either way, the bool check dropped, ties unbroken, inputs mutated, exception types changed, text reworded, stock taken line by line, ...) each pass the visible suite and fail the hidden one. Two controls (dead code deleted; private names renamed) pass both, so the hidden suite does not depend on private names. A reference refactor written by hand (`reference/ledger`, never in `in/`) passes both and moves every measurement: max CC 39 → 9, longest function 86 → 23, nesting 6 → 3, duplicate blocks 2 → 0, dead code 2 → 0, magic numbers 29 → 0, largest class 199 → 112 lines.

## Scoring (`score_refactor.py`)

Behaviour first, then the code. No model judges anything; every column is a measurement.

1. Tests run in a throwaway pptrun:1 container with `--network none`, no Claude token, a read-only root and read-only mounts (`container_check.py`, stdlib only). It gets the run's `ledger/` (`.py` files only, copied to `.scratch/`), the hidden suite and the original visible suite; each suite runs in its own process. The run's code is never imported or executed on the host.
2. Hidden tests: a run fails outright if any of the 34 fails or is missing. Visible tests: the original 44, so edits to the run's own copy cannot help it. Edits the run made to the visible tests (deleted or changed tests, changed helpers, missing files) are flagged in the notes.
3. On the host, parse only, with the venv in `.venv` (`python3.11 -m venv ops/refactor-runs/.venv && ops/refactor-runs/.venv/bin/pip install -r ops/refactor-runs/requirements.txt`; radon 6.0.1, vulture 2.16, pylint 4.2.1): max and mean cyclomatic complexity (radon); longest function (ast); max nesting (ast); duplicate blocks (pylint's `symilar --duplicates 5`, which reports runs of six or more identical lines after dropping comments, docstrings, imports and signatures: the number of groups); dead code (vulture at 60% over the package plus the original visible and the hidden tests, findings inside the package); magic numbers (numeric literals other than 0 and 1 in function bodies, `Decimal("...")` included); largest class (lines and methods); library LOC; public names (static: original `__all__` names still in the result's `__all__`; dynamic: importable inside the container).
4. Run data: diff (lines added plus removed in library code, difflib), minutes (run.json), cost at API prices (last result event of transcript.jsonl, `total_cost_usd`). An agent-setup session's own cost (setup.jsonl) is kept apart and shown in the notes.

Output: `out/<run>/score.json`, `results.json` and `RESULTS.md` (the original fixture as the first row, then control, then candidates.json order). `score_refactor.py --path DIR` scores any folder that holds `ledger/` and only prints (used on `in/input` and `reference`).

## Running (`run.py`)

`python3 ops/refactor-runs/run.py --all` (control first, then candidates.json; finished runs skipped), or named runs, as with ppt-runs. `--dry-run` prints the docker commands with secrets as `<NAMES>` and reads nothing. Strictly serial. Settings come from ops/ppt-runs/run.py (imported with RUNS_DIR set to this folder): put `CLAUDE_VIA=api` in front for the per-token route. NO_RENDER=1 and RUN_MINUTES=30 are fixed in run.py. The container runs the unchanged run_one.sh, then copies `~/work/input` to `/out/result` (run_one.sh alone copies only `~/work/output`). Use run.py, not ops/ppt-runs/queue.py, which calls ppt-runs/run.py and would skip that copy; run.py stops the batch on the same signals queue.py uses (Docker down, out of credit, usage limit). Then `python3 ops/refactor-runs/score_refactor.py`. Before the first paid run, `python3 ops/refactor-runs/smoke_wrapper.py` checks the wrapper and the scorer end to end with a stub `claude`, no network and no token (it passed on 12-24).

Install routes, set per candidate in candidates.json ("env", applied to that run only), checked against each repo's file tree on 12-23:

- `codemod/codemod`, `jlevy/repren`: CLIs whose repos also hold their contributors' own SKILL.md files, so `FORCE_SETUP=1`: an agent session installs them from the README with in/setup_prompt.txt instead of copying those folders.
- `wbern/agent-instructions`: `FORCE_SETUP=1`; its slash commands come from its own installer, and copying would clash (two `tdd/SKILL.md`).
- `INDXDev/jevlint`: `TEXT_PROXY=1`. It runs without a key (built-in model) but can use an OpenAI-compatible provider. Like the review test, a run with TEXT_PROXY needs IMAGE_API_BASE_URL and IMAGE_API_KEY in ~/.claude/.env: run_one.sh starts the adapter (image_proxy.py, OPENAI_BASE_URL=http://127.0.0.1:8787/v1, OPENAI_API_KEY=sk-sandbox-proxy) only when IMAGE_API_KEY is set, and TEXT_PROXY gives it FlatRouter as the text model behind any model name.
- The rest: the default route (SKILL.md folders copied into ~/.claude/skills; a plugin copied if there is none).

## Changed from the plan, or worth a second look

- Test counts: 44 visible and 34 hidden (planned about 40 and 30).
- Extra measurements so that each planted problem has a number: max nesting, magic numbers, largest class. The table has 17 columns.
- Only `ledger/` is scored; anything an agent puts elsewhere in `~/work/input` is ignored.
- A facade keeps every public method, so the god-class fix shows in the class's lines, not its method count (the reference: 199 → 112 lines, 19 → 20 methods).
- `ciembor/agent-rules-books` installs all of its book skills on the default route (about fifteen). `SKILL_DIR=refactoring` would install only its Refactoring skill. Left at the default, as a user installing the repo would get.
- The setup prompt does not claim the sandbox has no Anthropic key, as the review test's did: with CLAUDE_VIA=api the container holds one for Claude Code. It tells the tool to use the sandbox's OpenAI-compatible endpoint and no other key.
- The hidden suite is in this repository. Fine for this run; a rerun months later could meet a model that has read it.

## Candidates (from the catalog, stars ≥ 50, read 12-23)

See `candidates.json`. Kept: tools whose README is about refactoring code or finding what to refactor. Left out: the "Refactoring UI" design-book skills (interface design, not code), unknown-grade "Production Agent Skills ... Kit" repositories, and code-intelligence MCP servers (repowise, ripwire, roam-code, ckb, Sephera), which help an agent navigate rather than refactor; they can be a second route later.

## Page after the run

The page's `method` section (how we judge, what we did and did not do) and the test table, like /best/code-review/. The keyword list underneath stays, minus the entries the test showed are not refactoring tools.
