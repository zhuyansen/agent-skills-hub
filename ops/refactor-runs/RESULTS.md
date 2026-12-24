# Refactoring test

Scored 2026-12-24. One fixture (in/input/ledger, make_fixture.py), the same prompt for every tool; 34 hidden tests decide pass or fail, then the code is measured (score_refactor.py). ✗ = at least one hidden test fails, so the refactor changed behaviour.

| Tool | ★ | Hidden tests | Visible tests | Max CC (mean) | Longest function | Max nesting | Duplicate blocks | Dead code | Magic numbers | Largest class | LOC | API | Diff | Min | Cost (API prices) | Notes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Original fixture (before) | - | 34/34 | 44/44 | 39 (5.3) | 86 | 6 | 2 | 2 | 29 | 199 (19 methods) | 549 | 16/16 | 0 | - | - | the fixture as given |
| Control: Claude Code, no tool | - | 34/34 | 44/44 | 9 (3.0) | 28 | 3 | 0 | 0 | 4 | 195 (21 methods) | 625 | 16/16 | +261 −185 | 1.9 | $0.56 | control: nothing installed |
| ciembor/agent-rules-books | 3472 | 34/34 | 44/44 | 11 (3.0) | 40 | 3 | 0 | 0 | 4 | 168 (22 methods) | 646 | 16/16 | +267 −170 | 2.8 | $0.87 | skills: a-philosophy-of-software-design, clean-architecture, clean-code, code-co |
| codemod/codemod | 1145 | 34/34 | 44/44 | 11 (3.6) | 36 | 3 | 0 | 1 | 5 | 192 (19 methods) | 607 | 16/16 | +152 −94 | 5.5 | $1.59 | +$0.21 setup session; agent-setup |
| EL4CTEO/shrink-anything | 647 | 34/34 | 44/44 | 39 (5.5) | 86 | 6 | 2 | 0 | 29 | 190 (18 methods) | 535 | 16/16 | +0 −14 | 1.4 | $0.25 | skills: shrink-anything |
| tt-a1i/simplify-codebase | 534 | 34/34 | 44/44 | 31 (4.7) | 79 | 6 | 0 | 0 | 20 | 182 (18 methods) | 521 | 16/16 | +29 −57 | 1.2 | $0.48 | skills: simplify-codebase |
| saurabhkumar8112/cyclomatic-complexity-skill | 436 | 34/34 | 44/44 | 6 (2.6) | 25 | 3 | 0 | 2 | 6 | 200 (22 methods) | 688 | 16/16 | +262 −123 | 1.9 | $0.56 | skills: cyclomatic-complexity |
| jlevy/repren | 375 | 34/34 | 44/44 | 31 (4.8) | 78 | 6 | 0 | 0 | 14 | 182 (18 methods) | 541 | 16/16 | +47 −55 | 1.9 | $0.54 | +$0.16 setup session; agent-setup |
| Zhen-Bo/smell-check | 242 | 34/34 | 44/44 | 9 (3.2) | 29 | 3 | 0 | 0 | 5 | 193 (21 methods) | 611 | 16/16 | +227 −165 | 2.9 | $0.93 | skills: smell-check |
| wbern/agent-instructions | 169 | 34/34 | 44/44 | 12 (3.2) | 25 | 3 | 0 | 0 | 1 | 197 (22 methods) | 632 | 16/16 | +240 −157 | 3.1 | $0.92 | +$0.12 setup session; agent-setup |
| INDXDev/jevlint | 156 | 34/34 | 44/44 | 9 (3.2) | 25 | 3 | 0 | 2 | 9 | 198 (22 methods) | 628 | 16/16 | +189 −110 | 2.6 | $0.76 | skills: jevlint |
| nathankim0/clean-architecture-skills | 122 | 34/34 | 44/44 | 9 (3.0) | 31 | 3 | 0 | 0 | 5 | 195 (22 methods) | 622 | 16/16 | +205 −132 | 2.3 | $0.71 | skills: clean-architecture, kent-beck-style |
| LeonardNJU/code-humanizer | 117 | 34/34 | 44/44 | 31 (4.5) | 83 | 3 | 0 | 0 | 16 | 183 (18 methods) | 536 | 16/16 | +63 −76 | 1.9 | $0.71 | skills: code-humanizer |

Notes:

- control: Besides the tests, it compared about 1,000 random operations against the original code.
- ciembor/agent-rules-books: It used the book skill for Fowler's Refactoring and compared about 16,000 calls against the original. The only run that made the big class noticeably smaller (199 to 168 lines).
- codemod/codemod: It scaffolded a codemod with `codemod init`, wrote ast-grep steps for the Python files, dry-ran them and then ran them. The slowest and most expensive run.
- EL4CTEO/shrink-anything: A dead-code remover. Its scan found the two unused private helpers and deleted them once the tests passed, and it changed nothing else, by design. The npm package's prebuilt binary needs glibc 2.39 (the sandbox has 2.36), so it was built from source with cargo.
- tt-a1i/simplify-codebase: Change mode on the whole package: it merged the three line checks, reused the rounding helper and deleted the dead code. It left the importer function long (79 lines).
- saurabhkumar8112/cyclomatic-complexity-skill: It measured with radon and fixed the worst functions first: import_orders_csv went from 39 to 1. It left the two dead helpers in place.
- jlevy/repren: A regex search-and-replace tool, with a dry run before each change. The shared line check was written by hand, and repren replaced the three copies with it. It left the importer function long (78 lines).
- Zhen-Bo/smell-check: Audit only: its README says it never edits code, so the agent fixed the six problems it reported. The agent chose the lenient level the tool picks for code this size.
- wbern/agent-instructions: Its /refactor command is instructions, not a program. The agent also recorded 116 outputs before and after and compared them byte for byte.
- INDXDev/jevlint: Built from source (it was not installed). The agent ran `jevlint audit` and `jevlint prompt` and made the changes itself, as its skill says (no `jevlint fix` inside an agent session).
- nathankim0/clean-architecture-skills: It used the kent-beck-style skill (small steps, tests after each) and compared 3,000 random scenarios against the original.
- LeonardNJU/code-humanizer: It scanned, then fixed one pattern at a time: merged the line checks and the rounding, named the overdue rule and flattened the report loop. It left the importer function long (83 lines).
