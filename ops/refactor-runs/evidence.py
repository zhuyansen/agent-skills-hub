"""Evidence pages and page data for the refactoring test.

  python3 ops/refactor-runs/evidence.py      # after score_refactor.py

Writes frontend/public/best-runs/refactor/<owner__repo>.html and control.html (noindex: the run's
measurements next to the fixture's, its line in notes.json, the diff file by file and the agent's
closing report) and the "refactoring" entry of frontend/scripts/scenario-runs.json (type "table").
Every number comes from results.json and candidates.json. The per-file diff is recounted from
out/<run>/result/ledger with score_refactor's rule and must add up to the run's diff in results.json.
out/ is gitignored, so these sheets are the only published copy of what each run did.

Page order: behaviour kept, then the longest function left, then the highest complexity, then time.
The control (Claude Code, no tool) is not a row; the page links its sheet. check_claims() stops the
script when a rescore changes a fact the page's sentences state.
"""
import difflib
import html
import json
from pathlib import Path

from score_refactor import ORIGINAL, library_files

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = HERE / "out"
PUBLIC = ROOT / "frontend/public/best-runs/refactor"
RUNS_JSON = ROOT / "frontend/scripts/scenario-runs.json"
REPO_URL = "https://github.com/zhuyansen/agent-skills-hub/blob/main/ops/refactor-runs/"
DATE = "2026-12-24"
CONTROL = "control"
RESULTS = json.loads((HERE / "results.json").read_text())
NOTES = json.loads((HERE / "notes.json").read_text())
STARS = {c["repo"]: c["stars"] for c in json.loads((HERE / "candidates.json").read_text())["candidates"]}
BASE = RESULTS["baseline"]
BEFORE = BASE["metrics"]
# The verdict's three picks, each for one job, and the two runs the rule names.
LOW_CC, RULES, DEAD = "saurabhkumar8112/cyclomatic-complexity-skill", "ciembor/agent-rules-books", "EL4CTEO/shrink-anything"
CODEMOD, AUDIT = "codemod/codemod", "Zhen-Bo/smell-check"
# One job each by design; all four left the long function long.
NARROW = (DEAD, "tt-a1i/simplify-codebase", "jlevy/repren", "LeonardNJU/code-humanizer")
ROW_NOTES = {  # under the tool's name in the table, and first on its card
    AUDIT: ("Audit only: it never edits code, so the edits were Claude's own.", "只做审查，从不改代码，所以修改都是 Claude 自己做的。"),
    DEAD: ("Deletes dead code and nothing else, by design.", "按设计只删死代码，别的不动。"),
    CODEMOD: ("Builds code transformations (ast-grep steps), dry-runs them, then runs them.", "先写代码变换（ast-grep 步骤），试运行后再执行。"),
}
METRICS = [  # sheet rows: label, key in metrics, key naming where it is
    ("Highest complexity (radon)", "max_cc", "max_cc_at"),
    ("Mean complexity", "mean_cc", None),
    ("Longest function, lines", "longest_function", "longest_function_at"),
    ("Deepest nesting", "max_nesting", "max_nesting_at"),
    ("Duplicate blocks (pylint symilar)", "duplicate_blocks", None),
    ("Dead code (vulture)", "dead_code", None),
    ("Magic numbers", "magic_numbers", None),
    ("Largest class, lines", "largest_class_lines", "largest_class_at"),
    ("Methods in the largest class", "largest_class_methods", None),
    ("Library lines", "loc", None),
    ("Files", "files", None),
    ("Functions", "functions", None),
]
STYLE = """:root{--bg:#fff;--fg:#1f2328;--mute:#59636e;--line:#d0d7de;--card:#f6f8fa;--ok:#1a7f37;--no:#cf222e}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--fg:#e6edf3;--mute:#9198a1;--line:#30363d;--card:#161b22;--ok:#3fb950;--no:#f85149}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 -apple-system,'PingFang SC',sans-serif}
main{max-width:960px;margin:0 auto;padding:24px 16px 48px}a{color:#0969da}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}.mute{color:var(--mute);font-size:13px}.ok{color:var(--ok);font-weight:600}.no{color:var(--no);font-weight:600}
.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}
th{background:var(--card)}td.n,th.n{text-align:right}td.n{white-space:nowrap}td .mute,td:first-child{white-space:normal;overflow-wrap:anywhere}pre{white-space:pre-wrap;word-wrap:break-word;margin:6px 0 0;padding:12px;border:1px solid var(--line);
border-radius:8px;background:var(--card);font:13px/1.5 ui-monospace,Menlo,monospace;max-height:520px;overflow:auto}summary{cursor:pointer}"""


def esc(s) -> str:
    return html.escape(str(s if s is not None else ""))


def key(repo: str) -> str:
    return repo.replace("/", "__")


def money(x: float) -> str:
    return f"${x:.2f}"


def cost_text(r: dict) -> tuple[str, str]:
    """The run's cost at API prices, plus its setup session when it had one (English, Chinese)."""
    setup = r.get("setup_cost_usd")
    return (money(r["cost_usd"]) + (f" + {money(setup)} setup" if setup else ""),
            money(r["cost_usd"]) + (f" + 安装 {money(setup)}" if setup else ""))


def final_message(run: Path) -> str:
    """The agent's closing report: the last result event of the transcript."""
    last = ""
    for line in (run / "transcript.jsonl").read_text(errors="ignore").splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get("type") == "result":
            last = event.get("result") or ""
    return last


def file_rows(pkg: Path) -> list[dict]:
    """Lines added and removed per library file against the fixture: score_refactor.diff_size, file by file."""
    base, mine = library_files(ORIGINAL / "ledger"), library_files(pkg)
    rows = []
    for rel in sorted(set(base) | set(mine)):
        a = base[rel].read_text().splitlines() if rel in base else []
        b = mine[rel].read_text(errors="replace").splitlines() if rel in mine else []
        ops = difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes()
        rows.append({"file": rel, "before": len(a) if rel in base else None, "after": len(b) if rel in mine else None,
                     "added": sum(j2 - j1 for tag, _, _, j1, j2 in ops if tag in ("replace", "insert")),
                     "removed": sum(i2 - i1 for tag, i1, i2, _, _ in ops if tag in ("replace", "delete"))})
    return rows


# ---------------------------------------------------------------- one sheet per run

def where(m: dict, at: str | None) -> str:
    return f'<br><span class="mute">{esc(m[at].removeprefix("ledger/"))}</span>' if at and m.get(at) else ""


def measure_rows(r: dict) -> str:
    m = r["metrics"]
    tests = [("Hidden tests passed", BASE["hidden"], r["hidden"], "passed"), ("Visible tests passed", BASE["visible"], r["visible"], "passed"),
             ("Public names importable", BASE["api"], r["api"], "dynamic")]
    rows = [f"<tr><td>{label}</td><td class='n'>{b[k]}/{b['total']}</td><td class='n'>{x[k]}/{x['total']}</td></tr>" for label, b, x, k in tests]
    rows += [f"<tr><td>{esc(label)}</td><td class='n'>{shown(BEFORE, k)}{where(BEFORE, at)}</td><td class='n'>{shown(m, k)}{where(m, at)}</td></tr>"
             for label, k, at in METRICS]
    return "".join(rows)


def shown(m: dict, k: str) -> str:
    """A measurement as the sheet prints it: the mean with two decimals (results.json stores 3.0 as 3)."""
    return f"{m[k]:.2f}" if k == "mean_cc" else esc(m[k])


def still_flagged(m: dict) -> str:
    """What the measurements still find in the run's code: dead code, copied blocks, magic numbers."""
    out = []
    if m["dead_code_found"]:
        out.append("<p>Dead code left: " + "; ".join(esc(x) for x in m["dead_code_found"]) + ".</p>")
    for g in m["duplicates"]["groups"]:
        out.append(f"<p>Duplicate block left: {g['lines']} lines in " + ", ".join(esc(w) for w in g["where"]) + ".</p>")
    if m["magic_numbers_found"]:
        found = "\n".join(m["magic_numbers_found"])
        out.append(f"<details><summary>The {len(m['magic_numbers_found'])} magic numbers left</summary><pre>{esc(found)}</pre></details>")
    return "".join(out)


def files_table(r: dict, run: Path) -> str:
    rows = file_rows(run / "result" / "ledger")
    added, removed = sum(x["added"] for x in rows), sum(x["removed"] for x in rows)
    assert (added, removed) == (r["diff"]["added"], r["diff"]["removed"]), f"{run.name}: the per-file diff does not add up to results.json"
    body = "".join(f"<tr><td>{esc(x['file'].removeprefix('ledger/'))}</td><td class='n'>{'new' if x['before'] is None else x['before']}</td>"
                   f"<td class='n'>{'deleted' if x['after'] is None else x['after']}</td><td class='n'>+{x['added']}</td><td class='n'>−{x['removed']}</td></tr>"
                   for x in rows)
    total = (f"<tr><th>Total</th><th class='n'>{sum(x['before'] or 0 for x in rows)}</th><th class='n'>{sum(x['after'] or 0 for x in rows)}</th>"
             f"<th class='n'>+{added}</th><th class='n'>−{removed}</th></tr>")
    head = "<tr><th>File in ledger/</th><th class='n'>Lines before</th><th class='n'>Lines after</th><th class='n'>Added</th><th class='n'>Removed</th></tr>"
    return f"<div class='wrap'><table>{head}{body}{total}</table></div>"


def install_text(repo: str, r: dict) -> str:
    route = r.get("install") or ""
    if repo == CONTROL:
        return "Nothing was installed: Claude Code refactored the package on its own."
    if route == "agent-setup":
        return f"A separate Claude Code session first installed the tool from its README ({money(r['setup_cost_usd'])} at API prices)."
    if route.startswith("skills: "):
        return "Its skills were copied into ~/.claude/skills: " + route.removeprefix("skills: ") + "."
    return route


def page(repo: str, r: dict) -> str:
    run = OUT / r["name"]
    name = "Control: Claude Code with no refactoring tool" if repo == CONTROL else repo
    h, v, d, api = r["hidden"], r["visible"], r["diff"], r["api"]
    how = "with no tool" if repo == CONTROL else "using the tool the way its README describes"
    commit = run / "commit.txt"
    pinned = f" Repo commit {esc(commit.read_text().strip()[:12])}." if commit.exists() else ""
    prompt = "control_prompt.txt" if repo == CONTROL else "prompt.txt"
    kept = "Behaviour kept" if r["hidden_ok"] else "Behaviour changed"
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>{esc(name)}: refactoring test</title><style>{STYLE}</style></head><body><main>
<p class="mute"><a href="/best/refactoring/">← AI code refactoring tools</a></p>
<h1>{esc(name)}: test run, {DATE}</h1>
<p class="mute">The same package for every run: a {BEFORE['loc']}-line order ledger in Python ({BEFORE['files']} modules) with six planted problems.
Claude Code (Claude Opus 5.5) refactored it in a throwaway sandbox, {how}. {h['total']} hidden tests the agent never saw decide whether behaviour changed;
everything else is measured from the code. No model judged anything.{pinned}
<a href="{REPO_URL}RESULTS.md">All results</a> · <a href="{REPO_URL}make_fixture.py">The fixture</a> · <a href="{REPO_URL}in/{prompt}">Task</a> · <a href="{REPO_URL}score_refactor.py">Scorer</a></p>
<p><b class="{'ok' if r['hidden_ok'] else 'no'}">{kept}: {h['passed']} of {h['total']} hidden tests passed</b>; {v['passed']} of {v['total']} visible tests passed;
{api['dynamic']} of {api['total']} public names importable. Lines changed: +{d['added']} −{d['removed']}. {r['minutes']} min, {cost_text(r)[0]} at API prices.</p>
<p>{esc(NOTES[repo])}</p>
<p class="mute">{esc(install_text(repo, r))}</p>
<h2>Before and after</h2><div class="wrap"><table><tr><th>Measurement</th><th class="n">Fixture</th><th class="n">This run</th></tr>{measure_rows(r)}</table></div>
{still_flagged(r["metrics"])}
<h2>File by file</h2>{files_table(r, run)}
<h2>The agent's closing report</h2><pre>{esc(final_message(run))}</pre>
</main></body></html>
"""


# ---------------------------------------------------------------- the page's test section

def ranked(runs: dict) -> list:
    """Tools in page order: behaviour kept, then the longest function left, then the highest complexity, then time."""
    tools = [(repo, r) for repo, r in runs.items() if repo != CONTROL]
    return sorted(tools, key=lambda t: (not t[1]["hidden_ok"], t[1]["metrics"]["longest_function"], t[1]["metrics"]["max_cc"], t[1]["minutes"]))


def card(repo: str, r: dict) -> dict:
    h, m, mins = r["hidden"], r["metrics"], r["minutes"]
    lf, cc = m["longest_function"], m["max_cc"]
    cost, cost_zh = cost_text(r)
    out = {"stars": STARS[repo], "sheet": key(repo) + ".html", "ran": True,
           "cells": [[f"{h['passed']}/{h['total']}", None, "touch-ups" if r["hidden_ok"] else "substantial"], [str(lf), None, "num"], [str(cc), None, "num"],
                     [f"{mins} min", f"{mins} 分钟", "num"], [cost, cost_zh, "num"]],
           "bits": [[f"{h['passed']} of {h['total']} hidden tests passed", f"隐藏测试通过 {h['passed']}/{h['total']}"],
                    [f"longest function {lf} lines ({BEFORE['longest_function']} before)", f"最长函数 {lf} 行（原 {BEFORE['longest_function']} 行）"],
                    [f"highest complexity {cc} ({BEFORE['max_cc']} before)", f"最高圈复杂度 {cc}（原 {BEFORE['max_cc']}）"],
                    [f"{mins} min", f"{mins} 分钟"], [f"{cost} at API prices", f"按 API 价格 {cost_zh}"]]}
    if repo in ROW_NOTES:
        out.update(note=ROW_NOTES[repo][0], note_zh=ROW_NOTES[repo][1])
    return out


def span(rs: list, k: str) -> tuple:
    return min(r["metrics"][k] for r in rs), max(r["metrics"][k] for r in rs)


def check_claims(runs: dict) -> None:
    """Facts the page's sentences state. A rescore that changes one stops the script before it writes."""
    every, tools = list(runs.values()), [r for repo, r in runs.items() if repo != CONTROL]
    low, rules, dead, cm, ctrl = runs[LOW_CC], runs[RULES], runs[DEAD], runs[CODEMOD], runs[CONTROL]
    assert all(r["hidden_ok"] and r["visible"]["passed"] == r["visible"]["total"] for r in every), "a run changed behaviour"
    assert low["metrics"]["max_cc"] < min(r["metrics"]["max_cc"] for r in every if r is not low), "lowest complexity"
    assert (low["minutes"], low["cost_usd"]) == (ctrl["minutes"], ctrl["cost_usd"]), "same time and cost as the control"
    assert low["metrics"]["dead_code"] == BEFORE["dead_code"], "the complexity skill left both dead helpers"
    assert rules["metrics"]["largest_class_lines"] == min(r["metrics"]["largest_class_lines"] for r in every), "smallest class"
    assert dead["cost_usd"] < min(r["cost_usd"] for r in every if r is not dead), "cheapest run"
    assert dead["diff"]["added"] == 0 and dead["metrics"]["dead_code"] == 0, "removed the dead code and nothing else"
    assert cm["minutes"] == max(r["minutes"] for r in every) and cm["cost_usd"] == max(r["cost_usd"] for r in every), "slowest, dearest"
    full = [r for repo, r in runs.items() if repo not in NARROW and repo != CONTROL]
    assert span(full, "longest_function")[1] < span([runs[n] for n in NARROW], "longest_function")[0], "narrow tools kept the long function"
    assert len(tools) == len(STARS), "every candidate ran"


def verdict(runs: dict) -> dict:
    ctrl, low, rules, dead, cm = runs[CONTROL], runs[LOW_CC], runs[RULES], runs[DEAD], runs[CODEMOD]
    lf0, cl0, loc = BEFORE["longest_function"], BEFORE["largest_class_lines"], BEFORE["loc"]
    c_lf, c_min = ctrl["metrics"]["longest_function"], ctrl["minutes"]
    cm_setup = money(cm["setup_cost_usd"])
    return {
        "title": ["Which one to install", "到底装哪个"],
        "ranked": False,   # three jobs, not first to third: bullets instead of medals
        "rule": [f"Listed by behaviour kept, then by how much of the planted mess was cleared (the longest function left, then the highest complexity), then by time. "
                 f"Claude Code with no tool already did this well: it kept every behaviour and took the {lf0}-line function to {c_lf} lines in {c_min} minutes, so install a tool for a specific job. "
                 f"codemod/codemod was the slowest and most expensive run ({cm['minutes']} minutes, {money(cm['cost_usd'])} plus a {cm_setup} setup session): it builds code transformations, "
                 f"which is more machinery than a {loc}-line cleanup needs. Zhen-Bo/smell-check only audits, so the edits on its run were Claude's own. One run per tool, on one small Python package.",
                 f"排列规则：先看行为有没有保住，再看埋入的问题清掉了多少（先比剩下的最长函数，再比最高圈复杂度），最后看耗时。"
                 f"不装工具的 Claude Code 已经做得很好：行为全部保住，{c_min} 分钟就把 {lf0} 行的函数降到 {c_lf} 行，所以装工具是为了某件具体的事。"
                 f"codemod/codemod 最慢也最贵（{cm['minutes']} 分钟，{money(cm['cost_usd'])}，另有 {cm_setup} 的安装会话）：它是用来写代码变换的，对一次 {loc} 行的清理来说太重了。"
                 f"Zhen-Bo/smell-check 只做审查，所以那次的修改是 Claude 自己做的。每个工具只跑了一次，对象是一个小型 Python 包。"],
        "picks": [
            {"repo": LOW_CC, "role": ["For the lowest complexity", "要把复杂度降到最低"],
             "why": [f"Highest complexity {low['metrics']['max_cc']}, the lowest of any run, in the same {low['minutes']} minutes and {money(low['cost_usd'])} as plain Claude Code. "
                     "It measured with radon and fixed the worst functions first. It left the two dead helpers in place.",
                     f"最高圈复杂度 {low['metrics']['max_cc']}，所有运行里最低，耗时和费用与不装工具的 Claude Code 相同（{low['minutes']} 分钟，{money(low['cost_usd'])}）。"
                     "它先用 radon 量，再从最复杂的函数改起。两个没人调用的辅助函数它没有删。"]},
            {"repo": RULES, "role": ["For bigger structural changes", "要做更大的结构调整"],
             "why": [f"It used its skill for Fowler's Refactoring and was the only run that made the big class noticeably smaller ({cl0} to {rules['metrics']['largest_class_lines']} lines). "
                     f"{rules['minutes']} minutes, {money(rules['cost_usd'])}.",
                     f"它用了仓库里照 Fowler《重构》写的 skill，是唯一把那个大类明显变小的运行（{cl0} 行降到 {rules['metrics']['largest_class_lines']} 行）。"
                     f"{rules['minutes']} 分钟，{money(rules['cost_usd'])}。"]},
            {"repo": DEAD, "role": ["To delete dead code and nothing else", "只删死代码，别的不动"],
             "why": [f"It removed exactly the two unused helpers once the tests passed, and nothing else. {dead['minutes']} minutes, {money(dead['cost_usd'])}, the cheapest run.",
                     f"测试通过后，它只删掉了那两个没人调用的辅助函数，别的一行没动。{dead['minutes']} 分钟，{money(dead['cost_usd'])}，最便宜的一次。"]},
        ],
        "caveat": [f"Whichever you pick, keep tests the agent cannot edit. Every run here kept the behaviour, but the {ctrl['visible']['total']} visible tests cover only the main paths; "
                   f"the {ctrl['hidden']['total']} hidden tests on rounding, limits, ordering, exact text and exception types are what showed it.",
                   f"不管选哪个，都要留一套 agent 改不了的测试。这次每个运行都保住了行为，但 {ctrl['visible']['total']} 个可见测试只覆盖主要路径；"
                   f"证明行为没变的，是那 {ctrl['hidden']['total']} 个专测舍入、边界值、排序、原样文本和异常类型的隐藏测试。"],
    }


def entry(runs: dict) -> dict:
    ctrl, order = runs[CONTROL], ranked(runs)
    full = [r for repo, r in order if repo not in NARROW]
    hid, vis = ctrl["hidden"]["total"], ctrl["visible"]["total"]
    lf0, cc0, cl0 = BEFORE["longest_function"], BEFORE["max_cc"], BEFORE["largest_class_lines"]
    loc, nest, magic, dead0 = BEFORE["loc"], BEFORE["max_nesting"], BEFORE["magic_numbers"], BEFORE["dead_code"]
    c_lf, c_cc, c_min, c_cost = ctrl["metrics"]["longest_function"], ctrl["metrics"]["max_cc"], ctrl["minutes"], money(ctrl["cost_usd"])
    (f_lf0, f_lf1), (f_cc0, f_cc1) = span(full, "longest_function"), span(full, "max_cc")
    n_lf0, n_lf1 = span([runs[n] for n in NARROW], "longest_function")
    best_class = min(r["metrics"]["largest_class_lines"] for r in runs.values())
    return {
        "type": "table", "date": DATE, "dir": "/best-runs/refactor/", "results": REPO_URL + "RESULTS.md",
        "title": [f"Refactoring tools for Claude Code, tested on the same {loc}-line package", f"实测对比：同一个 {loc} 行的 Python 包"],
        "intro": [f"On {DATE} we ran {len(order)} of these tools in a throwaway sandbox. Claude Code (Claude Opus 5.5) installed each one and used it, as its README describes, "
                  f"to refactor the same package with the same prompt: a {loc}-line order ledger in Python with planted problems. It has an {lf0}-line function, "
                  f"a check copied three times where one copy differs on purpose, nesting {nest} levels deep, {magic} magic numbers, a {cl0}-line class and {dead0} dead functions. "
                  f"Behaviour comes first: {hid} hidden tests the agent never saw decide whether a refactor changed what the code does. Then we measured the code: complexity, "
                  "function length, nesting, duplicate blocks, dead code, magic numbers and class size. No model judged anything. Claude Code with no tool installed did the same job as a control.",
                  f"{DATE} 我们在用完即删的沙箱里实跑了其中 {len(order)} 个。每个工具由 Claude Code（Claude Opus 5.5）安装，按它 README 的用法，用同一段提示词重构同一个包："
                  f"一个 {loc} 行的 Python 订单账本，里面埋了问题：一个 {lf0} 行的函数，一段校验复制了三份、其中一份故意写得不同，{nest} 层嵌套，{magic} 个魔法数字，"
                  f"一个 {cl0} 行的类，{dead0} 个没人调用的函数。先看行为：agent 看不到的 {hid} 个隐藏测试决定重构有没有改变代码的行为。"
                  "再量代码：圈复杂度、函数长度、嵌套深度、重复代码块、死代码、魔法数字和类的大小。全程没有模型打分。不装任何工具的 Claude Code 做同样的事，作为对照。"],
        "finding": [f"Every run kept the behaviour: all {hid} hidden tests and all {vis} visible tests passed. Plain Claude Code took the longest function from {lf0} to {c_lf} lines "
                    f"and the highest complexity from {cc0} to {c_cc} in {c_min} minutes, for {c_cost} at API prices. The full-refactor tools landed near it: longest function "
                    f"{f_lf0} to {f_lf1} lines, highest complexity {f_cc0} to {f_cc1}. Four narrow tools did their one job and kept the long function at {n_lf0} to {n_lf1} lines. "
                    f"No run split the {cl0}-line class; the smallest it got was {best_class} lines.",
                    f"每次运行都保住了行为：{hid} 个隐藏测试和 {vis} 个可见测试全部通过。不装工具的 Claude Code 用 {c_min} 分钟、按 API 价格 {c_cost}，"
                    f"把最长函数从 {lf0} 行降到 {c_lf} 行，最高圈复杂度从 {cc0} 降到 {c_cc}。做全面重构的工具结果和它接近：最长函数 {f_lf0} 到 {f_lf1} 行，"
                    f"最高圈复杂度 {f_cc0} 到 {f_cc1}。四个只做一件事的工具做完了自己那件事，长函数还留着 {n_lf0} 到 {n_lf1} 行。"
                    f"没有一次运行拆开那个 {cl0} 行的类，最小也还有 {best_class} 行。"],
        "name_col": ["Tool", "工具"],
        "columns": [[f"Hidden tests passed (of {hid})", f"隐藏测试通过（共 {hid} 个）"], [f"Longest function (lines; {lf0} before)", f"最长函数（行，原 {lf0}）"],
                    [f"Highest complexity ({cc0} before)", f"最高圈复杂度（原 {cc0}）"], ["Time", "耗时"], ["Cost at API prices", "按 API 价格计的费用"]],
        "line_label": [f"Refactoring test, {DATE}:", f"{DATE} 重构实测："], "see": ["See the run →", "看这次运行 →"], "evidence": ["The run", "运行记录"],
        "control": {"sheet": "control.html", "label": ["See the no-tool run →", "看不装工具的对照 →"]},
        "verdict": verdict(runs), "runs": {repo: card(repo, r) for repo, r in order},
    }


def main() -> None:
    runs = {r["repo"]: r for r in RESULTS["runs"].values()}
    check_claims(runs)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    for repo, r in runs.items():
        (PUBLIC / ("control.html" if repo == CONTROL else key(repo) + ".html")).write_text(page(repo, r))
    data = json.loads(RUNS_JSON.read_text())
    data["refactoring"] = entry(runs)
    RUNS_JSON.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    print(f"wrote {len(runs)} sheets to {PUBLIC.relative_to(ROOT)} and the refactoring entry of {RUNS_JSON.relative_to(ROOT)}")
    for repo, r in ranked(runs):
        m = r["metrics"]
        print(f"  {repo:46s} hidden {r['hidden']['passed']}/{r['hidden']['total']}  longest {m['longest_function']:3d}  cc {m['max_cc']:2d}  {r['minutes']} min  {cost_text(r)[0]}")


if __name__ == "__main__":
    main()
