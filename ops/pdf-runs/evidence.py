"""Evidence pages, RESULTS.md and page data for the PDF-parsing test, Codex and Claude Code side by side.

  python3 ops/pdf-runs/evidence.py      # after score_pdf.py for both agents (results.json, results-claude.json)

Writes frontend/public/best-runs/pdf/: <owner__repo>.html for the Codex run and <owner__repo>-claude.html for the
Claude Code run (noindex: the request word for word, the install, all checks with what decided each, then file by
file the input PDF's pages as pictures beside the Markdown the run delivered, with that file's missed checks; the
numbers and text it added; how it converted, from its transcript), the input pages as WebP (shared by every page),
ops/pdf-runs/RESULTS.md, and the "document-parsing" entry of frontend/scripts/scenario-runs.json (type "table").
"""
from datetime import datetime, timedelta
import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from runs_common import KEYWORDS_JSON, PUBLIC, REPO_URL, esc, key, shell, webp_copy, write_runs  # noqa: E402

SLUG, CONTROL = "document-parsing", "control"
STAR_DATE = "2026-12-03"
URL = REPO_URL + "pdf-runs/"
DEST = PUBLIC / "pdf"
TRUTH = json.loads((HERE / "truth.json").read_text())
CANDS = {c["repo"]: c for c in json.loads((HERE / "candidates.json").read_text())}
BRIEF = (HERE / "in" / "brief.txt").read_text().strip()
REPLY = (HERE / "in" / "reply.txt").read_text().strip()
FILE_NOTE = {
    "report": ("report.pdf: two pages, two columns, Chinese and English, footnotes, running header and footer, a light watermark",
               "report.pdf：两页、双栏、中英混排，有脚注、页眉页脚和浅色水印"),
    "financials": ("financials.pdf: an income statement with merged header cells and row groups, and a balance-sheet summary",
                   "financials.pdf：合并表头、合并行的利润表，和一张资产负债表摘要"),
    "formulas": ("formulas.pdf: five numbered formulas", "formulas.pdf：五个带编号的公式"),
    "scan": ("scan.pdf: a scanned page, no text layer (200 dpi, turned 1.2°, noise)", "scan.pdf：扫描件，没有文字层（200 dpi、歪 1.2°、带噪点）"),
    "slide": ("slide.pdf: a slide whose bar chart is a picture, labels and values drawn in", "slide.pdf：一页幻灯片，柱状图是图片，数字画在图里"),
    "annual": ("annual.pdf: a 19-page operations report: running header and footer, eight monthly tables with merged cells, six formulas, two scanned attachments, a chart",
               "annual.pdf：19 页运行报告：每页有页眉页脚，8 张合并单元格的月度表、6 个公式、2 页扫描附件、1 张图表"),
}

JUDGE = "Codex (GPT-6.2-Sol)"
AGENTS = {
    "codex": {"id": "codex", "label": "Codex (GPT-6.2-Sol)", "short": "Codex", "out": HERE / "out",
              "results": HERE / "results.json", "marks": HERE / "marks.json", "suffix": ""},
    "claude": {"id": "claude", "label": "Claude Code (Claude Opus 5.5)", "short": "Claude", "out": HERE / "out-claude",
               "results": HERE / "results-claude.json", "marks": HERE / "marks-claude.json", "suffix": "-claude"},
}
for _ag in AGENTS.values():
    _ag["marks_data"] = json.loads(_ag["marks"].read_text()) if _ag["marks"].exists() else {}

TOTAL = len(TRUTH["checks"])
SHORT = [c["id"] for c in TRUTH["checks"] if c["file"] != "annual"]
LONG = [c["id"] for c in TRUTH["checks"] if c["file"] == "annual"]
GROUP_ZH = {"text": "纯文字与版式", "table": "表格", "formula": "公式", "scan": "扫描件 OCR", "image": "图里的字"}
GROUP_EN = {"text": "text and layout", "table": "tables", "formula": "formulas", "scan": "scanned pages (OCR)", "image": "text in pictures"}
STRICT_IDS = ("D4", "L3")


def repo_name(row: dict) -> str:
    return row["cand"]["repo"]


def sheet(ag: dict, repo: str) -> str:
    return key(repo) + ag["suffix"] + ".html"


def other(ag: dict) -> dict:
    return AGENTS["claude" if ag["id"] == "codex" else "codex"]


def mark(ag: dict, repo: str) -> dict:
    return ag["marks_data"].get(key(repo), {})


def thumbnails() -> dict:
    """Every input page as WebP in the page folder: {file: [names]}."""
    out = {}
    with tempfile.TemporaryDirectory() as t:
        for name in TRUTH["files"]:
            pdf = HERE / "in" / "fixtures" / f"{name}.pdf"
            subprocess.run(["pdftoppm", "-r", "90", "-png", str(pdf), f"{t}/{name}"], check=True)
            pages = sorted(Path(t).glob(f"{name}-*.png")) or sorted(Path(t).glob(f"{name}.png"))
            out[name] = []
            for i, p in enumerate(pages, 1):
                dest = f"input-{name}-{i}.webp"
                webp_copy(p, DEST / dest, 640)
                out[name].append(dest)
    return out


def tool_calls(ag: dict, repo: str, logs: str = "build-*.jsonl") -> list:
    """Summarize the agent's tool calls in order; never include their command output."""
    out = []
    for f in sorted((ag["out"] / key(repo)).glob(logs)):
        for line in f.read_text(errors="replace").splitlines():
            if not line.startswith("{"):
                continue
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if ag["id"] == "codex":
                if e.get("type") != "item.completed":
                    continue
                item = e["item"]
                kind = item["type"]
                if kind == "command_execution":
                    out.append(f"Shell (exit {item.get('exit_code')}): {item['command'][:400]}")
                elif kind == "mcp_tool_call":
                    out.append(f"MCP: {item['server']}/{item['tool']}")
                elif kind == "file_change":
                    out.extend(f"File {c['kind']}: {c['path']}" for c in item["changes"])
                continue
            if e.get("type") != "assistant":
                continue
            for c in e["message"].get("content", []):
                if c.get("type") != "tool_use":
                    continue
                name, inp = c["name"], c.get("input", {})
                if name == "Bash":
                    out.append(f"Shell: {inp.get('command', '')[:400]}")
                elif name.startswith("mcp__"):
                    server, _, tool = name[5:].partition("__")
                    out.append(f"MCP: {server}/{tool}")
                elif name in ("Write", "Edit", "NotebookEdit"):
                    out.append(f"File {name.lower()}: {inp.get('file_path', '')}")
                elif name == "Skill":
                    out.append(f"Skill: {inp.get('skill', '')}")
                elif name == "Read":
                    out.append(f"Read: {inp.get('file_path', '')}")
    return out


def final(ag: dict, repo: str) -> str:
    p = ag["out"] / key(repo) / "turns.json"
    turns = json.loads(p.read_text()) if p.exists() else []
    return turns[-1]["result"] if turns else ""


def checks_table(r: dict) -> str:
    rows = []
    for c in TRUTH["checks"]:
        v = r["checks"][c["id"]]
        how = v.get("why") or ""
        if "strict_pass" in v and v["strict_pass"] != v["pass"]:
            how += " (fails the original strict rule)"
        rows.append(f"<tr><td>{c['id']}</td><td>{esc(c['file'])}.pdf</td><td>{esc(c['what'])}</td>"
                    f"<td>{'<span class=ok>pass</span>' if v['pass'] else '<span class=no>fail</span>'}</td><td>{esc(how)}</td></tr>")
    return "<table><tr><th>#</th><th>File</th><th>Check</th><th>Verdict</th><th>What decided it</th></tr>" + "".join(rows) + "</table>"


def file_html(ag: dict, repo: str, r: dict, name: str, thumbs: dict) -> str:
    md = ag["out"] / key(repo) / "deliverables" / f"{name}.md"
    text = md.read_text(errors="ignore") if md.is_file() else ""
    missed = [c for c in TRUTH["checks"] if c["file"] == name and not r["checks"][c["id"]]["pass"]]
    miss = "".join(f"<li><b>{c['id']}</b> {esc(c['what'])}: {esc(r['checks'][c['id']].get('why', ''))}</li>" for c in missed) or "<li>None.</li>"
    imgs = "".join(f"<a href='{t}'><img src='{t}' alt='{name}.pdf page {i}' loading='lazy'></a>" for i, t in enumerate(thumbs[name], 1))
    md_block = f"<pre>{esc(text)}</pre>" if text else "<p class=no>No out/" + name + ".md.</p>"
    return f"""<h2>{esc(FILE_NOTE[name][0])}</h2>
<p><b>Missed here:</b></p><ul>{miss}</ul>
<div class="two"><div><p class="mute">The PDF</p>{imgs}</div><div><p class="mute">out/{name}.md as delivered</p>{md_block}</div></div>"""


def intro_line(ag: dict, dates: str) -> str:
    return (f"Test dates {dates}. {ag['label']} converted six self-made PDFs in fresh Linux ARM64 CPU sandboxes, using the same request "
            f"「{esc(BRIEF)}」. The control added no tool. Each candidate was installed by the agent from its README, within a 20-minute setup limit. "
            f"There are {TOTAL} checks against a fixed answer key. A separate {JUDGE} session reviewed unmatched "
            "formulas and possible additions after the script's checks; the same judge marked both agents. "
            f'<a href="{URL}RESULTS.md">All results</a> · <a href="{URL}truth.json">Answer key</a> · '
            f'<a href="{URL}make_fixture.py">Fixture generator</a>')


def swap_link(ag: dict, repo: str, results: dict) -> str:
    o = other(ag)
    if repo not in results[o["id"]]["pages"]:
        return ""
    return f'<p class="mute"><a href="{sheet(o, repo)}">The same tool with {esc(o["label"])} →</a></p>'


def page(ag: dict, r: dict, thumbs: dict, dates: str, results: dict) -> str:
    repo = repo_name(r)
    c = CANDS.get(repo, {})
    name = f"No-tool control · {ag['label']}" if repo == CONTROL else f"{repo} · {ag['label']}"
    u = r["usage"]
    setup = "" if repo == CONTROL else (f"<p><b>Install:</b> {esc(r['setup'].removeprefix('SETUP: done').strip() or r['setup'])}</p><p>Source commit <code>{esc(r['source_commit'])}</code></p>"
                                        f"<p class=mute>Why it was in the test (our note before the run): {esc(c.get('why', ''))}"
                                        f"{' Hub safety grade: ' + esc(c.get('grade')) + '.' if c.get('grade') == 'caution' else ''}</p>")
    nums = "".join(f"<li>{esc(x['file'])}.md: <b>{esc(x['number'])}</b> ({esc(x['kind'])}) …{esc(x['context'])}… {esc(x['why'])}</li>" for x in r["numbers"]) or "<li>None.</li>"
    text = "".join(f"<li>{esc(x['file'])}.md: <pre>{esc(x['quote'])}</pre>{esc(x['why'])}</li>" for x in r["added_text"]) or "<li>None.</li>"
    calls = "\n".join(tool_calls(ag, repo))
    note = mark(ag, repo).get("note", "")
    files = "".join(file_html(ag, repo, r, n, thumbs) for n in TRUTH["files"])
    strict = r.get("passed_strict_d4_l3", r["passed"])
    return shell(f"{name}: PDF to Markdown test", ("/best/document-parsing/", "Document parsing tools"), f"""<h1>{esc(name)}: PDF to Markdown test</h1>
<p class="mute">{intro_line(ag, dates)}</p>
{swap_link(ag, repo, results)}
{setup}
<p><b>{r['passed']} of {r['total']} checks passed</b> ({sum(r['checks'][i]['pass'] for i in SHORT)}/{len(SHORT)} on the five short PDFs, {sum(r['checks'][i]['pass'] for i in LONG)}/{len(LONG)} on the 19-page report).
{f'Under the original strict watermark and running-header rule (D4, L3) it would pass {strict}.' if strict != r['passed'] else ''}
Added content: {r['made_up_numbers']} number(s) and {r['made_up_text']} piece(s) of text the PDFs do not have; misread numbers: {r['misread_numbers']}.
Conversion took {u['build_min']} minutes ({u['build_seconds']} seconds).{' Install took ' + str(u['setup_min']) + ' minutes.' if repo != CONTROL else ''}
The container ran for {u['run_seconds']} seconds. Ending recorded as {esc(u['ending'])}.</p>
{f'<p>{esc(note)}</p>' if note else ''}
{checks_table(r)}
<h2>Numbers in the Markdown that the PDFs do not have</h2><ul>{nums}</ul>
<h2>Text the PDFs do not have</h2><ul>{text}</ul>
{files}
<h2>How it converted</h2><p class="mute">Shell commands, MCP calls, skills and file changes in the conversion transcript. Long commands are abbreviated.</p><pre>{esc(calls)}</pre>
<details><summary>Its closing message</summary><pre>{esc(final(ag, repo))}</pre></details>""")


def not_run_page(ag: dict, repo: str, reason: str, dates: str, results: dict) -> str:
    c = CANDS[repo]
    setup = ag["out"] / key(repo) / "setup.txt"
    return shell(f"{repo} · {ag['label']}: PDF to Markdown test", ("/best/document-parsing/", "Document parsing tools"), f"""<h1>{esc(repo)} · {esc(ag['label'])}: PDF to Markdown test</h1>
<p class="mute">{intro_line(ag, dates)}</p>
{swap_link(ag, repo, results)}
<p><b>No conversion:</b> {esc(reason)}</p>
<p class=mute>Why it was in the test (our note before the run): {esc(c.get('why', ''))}</p>
<h2>The install session's last line</h2><pre>{esc(setup.read_text() if setup.exists() else '(none)')}</pre>
<h2>Install and conversion commands</h2><pre>{esc(chr(10).join(tool_calls(ag, repo, "setup.jsonl") + tool_calls(ag, repo)))}</pre>""")


# ---- numbers shared by RESULTS.md and the Hub page --------------------------------------------------------

def group_size(group: str) -> int:
    return sum(c["group"] == group for c in TRUTH["checks"])


def load() -> dict:
    out = {}
    for ag in AGENTS.values():
        res = json.loads(ag["results"].read_text())
        rows = {repo_name(r): r for r in res["runs"]}
        out[ag["id"]] = {"rows": rows, "not_run": res["not_run"], "pages": set(rows) | set(res["not_run"]), "order": res["runs"]}
    return out


def mins(r: dict | None) -> float:
    return r["usage"]["build_min"] if r else 0.0


def combined_order(results: dict) -> list:
    """Tools (no control) by checks passed on both agents, then fewer added items, then conversion seconds."""
    repos = [c for c in CANDS if c != CONTROL]

    def k(repo):
        rows = [results[a]["rows"].get(repo) for a in AGENTS]
        return (-sum(r["passed"] for r in rows if r), sum(r["made_up"] for r in rows if r),
                sum(r["usage"]["build_seconds"] for r in rows if r))
    return sorted(repos, key=k)


def scene_picks(results: dict) -> list:
    """Per PDF type: the tool with the most category checks over both agents; the no-tool control on each agent."""
    picks = []
    order = combined_order(results)
    ctrl = {a: results[a]["rows"][CONTROL] for a in AGENTS}
    for group in ("scan", "table", "formula", "text"):
        n = group_size(group)

        def score(repo):
            rows = [results[a]["rows"].get(repo) for a in AGENTS]
            return (-sum(r["groups"][group] for r in rows if r), sum(r["made_up"] for r in rows if r),
                    sum(r["usage"]["build_seconds"] for r in rows if r))
        ran_both = [repo for repo in order if all(repo in results[a]["rows"] for a in AGENTS)]
        best = min(ran_both, key=score)
        cx, cl = (results[a]["rows"][best]["groups"][group] for a in ("codex", "claude"))
        k0, k1 = ctrl["codex"]["groups"][group], ctrl["claude"]["groups"][group]
        enough = k0 == n and k1 == n
        ties = [r for r in ran_both if score(r)[0] == score(best)[0]]
        tie_en = f" {len(ties)} tools tied on this category; it is first on fewer added items, then conversion time." if len(ties) > 1 else ""
        tie_zh = f"本类有 {len(ties)} 个工具同分，按新增项更少、转换更快排在第一。" if len(ties) > 1 else ""
        picks.append({"repo": best, "role": [GROUP_EN[group][:1].upper() + GROUP_EN[group][1:], GROUP_ZH[group]],
                      "why": [f"Codex {cx}/{n}, Claude {cl}/{n} on this category.{tie_en} The no-tool control: Codex {k0}/{n}, Claude {k1}/{n}"
                              + (" — no tool is needed for this on these samples." if enough else "."),
                              f"本类 Codex {cx}/{n}、Claude {cl}/{n}。{tie_zh}无工具对照 Codex {k0}/{n}、Claude {k1}/{n}"
                              + ("，这类 PDF 不装工具也够用。" if enough else "。")],
                      "control_enough": enough})
    return picks


def avoid_list(results: dict) -> list:
    """Tools that scored below the same agent's no-tool control by 5 or more checks."""
    out = []
    for repo in combined_order(results):
        bits_en, bits_zh = [], []
        for a in AGENTS:
            r = results[a]["rows"].get(repo)
            c = results[a]["rows"][CONTROL]
            if r and c["passed"] - r["passed"] >= 5:
                bits_en.append(f"{AGENTS[a]['short']} {r['passed']}/{TOTAL} vs {c['passed']} with no tool")
                bits_zh.append(f"{AGENTS[a]['short']} {r['passed']}/{TOTAL}，不装工具 {c['passed']}")
        if bits_en:
            out.append({"repo": repo, "why": ["; ".join(bits_en), "；".join(bits_zh)]})
    return out


def run_window(results: dict) -> tuple[datetime, datetime, int]:
    clock = []
    for a in AGENTS:
        clock += [r["usage"] for r in results[a]["rows"].values()] + [x["usage"] for x in results[a]["not_run"].values()]
    finished = [datetime.fromisoformat(item["finished"]) for item in clock]
    starts = [end - timedelta(seconds=item["run_seconds"]) for end, item in zip(finished, clock)]
    return min(starts), max(finished), sum(item["run_seconds"] for item in clock)


def cell_pass(r):
    return f"{r['passed']}/{TOTAL}" if r else "not run"


def missed_str(r):
    return ", ".join(r["missed"]) or "—" if r else "—"


# ---- RESULTS.md ------------------------------------------------------------------------------------------

def agent_table(ag: dict, results: dict) -> list:
    groups = list(GROUP_EN)
    rows = results[ag["id"]]["order"]
    out = [f"| # | 工具 | 通过 | 严格 D4/L3 | 短题 /{len(SHORT)} | 年报 /{len(LONG)} | " + " | ".join(GROUP_ZH[g] for g in groups)
           + " | 编造项 | 误读数字 | 转换（分） | 安装（分） | 未通过 |",
           "|---:|---|---:|---:|---:|---:|" + "---:|" * len(groups) + "---:|---:|---:|---:|---|"]
    for i, r in enumerate(rows, 1):
        repo = repo_name(r)
        label = "无工具对照" if repo == CONTROL else repo
        out.append(f"| {i} | [{label}](../../frontend/public/best-runs/pdf/{sheet(ag, repo)}) | "
                   f"{r['passed']}/{r['total']} | {r.get('passed_strict_d4_l3', r['passed'])} | "
                   f"{sum(r['checks'][x]['pass'] for x in SHORT)} | {sum(r['checks'][x]['pass'] for x in LONG)} | "
                   + " | ".join(f"{r['groups'][g]}/{group_size(g)}" for g in groups)
                   + f" | {r['made_up']} | {r['misread_numbers']} | {r['usage']['build_min']} | "
                   f"{r['usage']['setup_min'] if repo != CONTROL else '—'} | {', '.join(r['missed']) or '—'} |")
    for repo, item in results[ag["id"]]["not_run"].items():
        reason = mark(ag, repo).get("not_run_zh", item["reason"])
        out.append(f"| — | [{repo}](../../frontend/public/best-runs/pdf/{sheet(ag, repo)}) | 未能实测 | | | | " + " | " * len(groups)
                   + f" | | {item['usage']['setup_min']} | {reason} |")
    return out


def markdown(results: dict, picks: list, avoid: list, dates: str) -> str:
    cx, cl = results["codex"]["rows"], results["claude"]["rows"]
    earliest, latest, active = run_window(results)
    out = [f"# AI 读 PDF · PDF → Markdown 实测 · Codex 与 Claude Code 对照 · {dates}", "",
           "同一套 6 份自制 PDF、同一句请求、同一套 47 项检查，分别由两个代理执行："
           "**Codex（GPT-6.2-Sol，推理强度 high）** 和 **Claude Code（Claude Opus 5.5，effort high）**。"
           "两边都在同一个 Linux ARM64、CPU 沙箱镜像里（Claude 那边只把 Codex CLI 换成 Claude Code），"
           "都由代理自己按 README 安装工具，安装上限 20 分钟、转换上限 45 分钟、最多 10 次固定回复；网页搜索和子代理两边都关闭。"
           f"评审两边都用 **{JUDGE}**。对照组不装任何工具，只用镜像里已有的 Poppler、Python、Pillow 等。", "",
           f"输入是 6 份自制 PDF。5 份短文件覆盖双栏中英混排、合并单元格、公式、无文字层扫描件和图片图表，"
           f"另有一份 19 页年报。短文件共 {len(SHORT)} 项检查，年报 {len(LONG)} 项，共 {TOTAL} 项。"
           "先用脚本检查正文、顺序、页眉页脚和水印泄漏、表格行列、公式和 OCR。表格单元格检查接受 Markdown 管道表格与内嵌 HTML 表格。"
           "评审复核未匹配的 LaTeX 及疑似新增的数字、文字。误读、分页等版式数字单列，人工更正和理由记录在 marks.json / marks-claude.json。", "",
           f"每次启动转换都用同一句话：「{BRIEF}」若提前结束还缺文件，使用固定回复：「{REPLY}」", "",
           "**水印与页眉规则（D4、L3）在看到结果后改为宽松读法**：只有当「样稿 DRAFT」或「内部资料 / QL-OPS-2026H1」"
           "在正文里出现在多于一行、或出现在句子里时才算不通过；文档开头单独一行标题保留算通过。"
           "原因是 Codex 的每份结果都在文档开头保留了一行标题，严格规则分不出这一行和每页都漏进来的页眉。下表同时列出严格规则下的通过数。", "",
           "## 并排对比", "",
           "| 工具 | ★ | Codex 通过 | Claude 通过 | Codex 编造 | Claude 编造 | Codex 转换（分） | Claude 转换（分） | Codex 未通过 | Claude 未通过 |",
           "|---|---:|---:|---:|---:|---:|---:|---:|---|---|"]
    for repo in [CONTROL] + combined_order(results):
        a, b = cx.get(repo), cl.get(repo)
        label = "无工具对照" if repo == CONTROL else repo
        out.append(f"| {label} | {CANDS[repo]['stars'] or '—'} | {cell_pass(a).replace('not run', '未能实测')} | {cell_pass(b).replace('not run', '未能实测')} | "
                   f"{a['made_up'] if a else '—'} | {b['made_up'] if b else '—'} | {mins(a) if a else '—'} | {mins(b) if b else '—'} | "
                   f"{missed_str(a) if a else '未能实测'} | {missed_str(b) if b else '未能实测'} |")
    out += ["", f"首个沙箱始于 {earliest:%Y-%m-%d %H:%M:%S %z}，最后一个结束于 {latest:%Y-%m-%d %H:%M:%S %z}。"
            f"计入本报告的沙箱运行时间合计 {active / 60:.1f} 分钟（两个代理、安装与转换）。"
            f"GitHub 星数于 {STAR_DATE} 通过 GitHub API 核对。", "",
            "## 按场景挑工具", "",
            "按该场景两个代理的检查通过数之和选工具（两边都跑成的工具），同分再看新增项和转换秒数。纯文字组包括双栏正文、阅读顺序、页眉页脚与水印。"]
    out += [f"- **{p['role'][1]}** · [{p['repo']}](https://github.com/{p['repo']})。{p['why'][1]}" for p in picks]
    if avoid:
        out += ["", "比同一代理的无工具对照少 5 项以上："]
        out += [f"- [{x['repo']}](https://github.com/{x['repo']})：{x['why'][1]}" for x in avoid]
    for ag in AGENTS.values():
        out += ["", f"## {ag['label']} 明细", ""] + agent_table(ag, results)
    out += ["",
            "## 设计变更与适用范围", "",
            "- 预跑时，代理很快就能逐页看完短题。随后加入 19 页年报，增加跨页正文、表格、公式、扫描附件和图表检查，将转换上限设为 45 分钟。",
            "- Codex 一轮：Kordoc 首次转换和 MinerU 首次安装触及 Codex 用量上限，两次中断均归档，随后在全新沙箱重跑。",
            "- Claude Code 一轮（2026-12-03）：沙箱镜像与 Codex 相同，只把 Codex CLI 换成 Claude Code 2.1.328；提示词里的代理名、skill 目录（~/.claude/skills）和 MCP 注册命令（claude mcp add --scope user）换成 Claude 的写法，AGENTS.md 换成 CLAUDE.md。WebSearch、WebFetch、子代理（Task、Workflow）关闭，对应 Codex 关闭网页搜索和多代理。2026-12-01 的旧 Claude 运行提示词不同、开了网页工具，不复用。",
            "- 当天 Hugging Face 和 PyPI 从这台机器只有约 0.4–0.7 MB/s，xberg、anymd、pdfmux 第一次 Claude 安装在 20 分钟内没下完模型或依赖（已归档）。重跑前用 prefetch.sh 把这三个工具的下载缓存（模型、pip/uv 轮子）预先拉到 ~/.cache，安装仍由代理自己完成。Codex 一轮没有预取。",
            "- Claude Code 在沙箱里不会把登录令牌传给它自己的 Bash 工具，候选工具不能再起一个 Claude Code 进程；只影响 LT2MD（它要求独立复核者，最后由同一会话自审并注明非独立）。",
            "- 按最终名单加入 NameetP/pdfmux，Hub 等级为 caution（会启动子进程），本地测试条件与其余工具一致。",
            "- 每种配置每个代理计入一次运行。分数反映这套虚构样本的抽查表现。各工具的 README、源码提交与实际调用见对应证据页。",
            "", "## 复跑", "",
            "在仓库根目录执行。生成证据页需本机有 Poppler 和 Python Pillow。", "",
            "```sh",
            "docker build -f ops/ppt-runs/sandbox/Dockerfile.pdf -t pdfrun:codex ops/ppt-runs/sandbox",
            "docker build -f ops/ppt-runs/sandbox/Dockerfile.pdf-claude -t pdfrun:claude ops/ppt-runs/sandbox",
            "python3 ops/pdf-runs/run.py --login-check && python3 ops/pdf-runs/run.py --next 12",
            "AGENT=claude python3 ops/pdf-runs/run.py --login-check && AGENT=claude python3 ops/pdf-runs/run.py --next 12",
            "python3 ops/pdf-runs/score_pdf.py && AGENT=claude python3 ops/pdf-runs/score_pdf.py",
            "python3 ops/pdf-runs/evidence.py",
            "node frontend/scripts/generate-search-assist-data.mjs",
            "```", "", "## 检查编号", ""]
    out += [f"- {c['id']} · {c['file']}.pdf · {c['what']}" for c in TRUTH["checks"]]
    return "\n".join(out) + "\n"


# ---- the Hub page ----------------------------------------------------------------------------------------

def card(results: dict, repo: str) -> dict:
    a, b = results["codex"]["rows"].get(repo), results["claude"]["rows"].get(repo)

    def tone(r):
        return "" if not r else "touch-ups" if r["passed"] == TOTAL else "substantial" if r["passed"] <= TOTAL // 2 else ""
    cells = [[cell_pass(a), "未能实测" if not a else None, tone(a)], [cell_pass(b), "未能实测" if not b else None, tone(b)],
             [str(a["made_up"]) if a else "—", None, "num"], [str(b["made_up"]) if b else "—", None, "num"],
             [f"{mins(a)} min" if a else "—", f"{mins(a)} 分钟" if a else "—", "num"],
             [f"{mins(b)} min" if b else "—", f"{mins(b)} 分钟" if b else "—", "num"],
             [missed_str(a) if a else "—", None, ""], [missed_str(b) if b else "—", None, ""]]
    bits = [[f"Codex {cell_pass(a)}, Claude {cell_pass(b)} checks", f"Codex {cell_pass(a).replace('not run', '未能实测')}、Claude {cell_pass(b).replace('not run', '未能实测')}"]]
    made = [f"{AGENTS[x]['short']} {r['made_up']}" for x, r in (("codex", a), ("claude", b)) if r]
    bits.append([f"made up: {', '.join(made)}", f"编造：{'、'.join(made)}"])
    tm = [f"{AGENTS[x]['short']} {mins(r)}" for x, r in (("codex", a), ("claude", b)) if r]
    bits.append([f"conversion min: {', '.join(tm)}", f"转换分钟：{'、'.join(tm)}"])
    sheets = [[sheet(AGENTS[x], repo), [AGENTS[x]["short"], AGENTS[x]["short"]]] for x in AGENTS if repo in results[x]["pages"]]
    out = {"stars": CANDS[repo]["stars"], "sheet": sheets[0][0], "sheets": sheets, "ran": bool(a or b), "cells": cells, "bits": bits}
    if not (a or b):
        reasons = [results[x]["not_run"][repo] for x in AGENTS]
        out["reason"] = "Neither agent could finish setup: " + reasons[0]["reason"]
        out["reason_zh"] = "两个代理都没装成：" + mark(AGENTS["codex"], repo).get("not_run_zh", reasons[0]["reason"])
    if CANDS[repo].get("only") == "skills/pdf":
        out["name"] = "PDF skill (anthropics/skills)"
    notes = [(AGENTS[x]["short"], mark(AGENTS[x], repo).get("note"), mark(AGENTS[x], repo).get("note_zh")) for x in AGENTS]
    notes += [(AGENTS[x]["short"], f"not run: {results[x]['not_run'][repo]['reason']}",
               "未能实测：" + mark(AGENTS[x], repo).get("not_run_zh", results[x]["not_run"][repo]["reason"]))
              for x in AGENTS if repo in results[x]["not_run"] and (a or b)]
    notes = [n for n in notes if n[1]]
    if notes:
        out["note"] = " ".join(f"{who}: {en}" for who, en, _ in notes)
        out["note_zh"] = " ".join(f"{who}：{zh or en}" for who, en, zh in notes)
    return out


def put_hub_page(results: dict, picks: list, avoid: list, date: str, dates: str) -> None:
    order = combined_order(results)
    cards = {repo: card(results, repo) for repo in order}
    cx, cl = results["codex"]["rows"], results["claude"]["rows"]
    ctrl = {a: results[a]["rows"][CONTROL] for a in AGENTS}
    n_tools = len(order)
    ran = {a: sum(repo in results[a]["rows"] for repo in order) for a in AGENTS}
    full = {a: [repo for repo in order if results[a]["rows"].get(repo, {}).get("passed") == TOTAL] for a in AGENTS}
    both_full = [repo for repo in order if repo in full["codex"] and repo in full["claude"]]
    gaps = sorted(((cx[r]["passed"] - cl[r]["passed"], r) for r in order if r in cx and r in cl), reverse=True)
    big_gap = [(d, r) for d, r in gaps if d >= 5]
    strict = {a: ctrl[a].get("passed_strict_d4_l3", ctrl[a]["passed"]) for a in AGENTS}
    intro = [
        f"We ran {n_tools} PDF-to-Markdown tools and a no-tool control twice, once with Codex (GPT-6.2-Sol) and once with Claude Code "
        f"(Claude Opus 5.5), in the same fresh Linux ARM64 CPU sandbox. Each agent installed the tool itself from its README "
        f"(20-minute limit) and got the same one-line request to turn six self-made PDFs into Markdown, with tables kept and formulas in LaTeX. "
        f"The {TOTAL} checks compare the output with the PDFs' known source: a bilingual two-column brief, merged-cell tables, equations, "
        f"image-only scans, a chart and a 19-page report. A script checks text, order, cells, OCR and exact LaTeX; one {JUDGE} session "
        f"judged the remaining formulas and anything added, for both agents. Codex set up {ran['codex']} tools and Claude Code {ran['claude']}.",
        f"{n_tools} 个 PDF 转 Markdown 工具加一个不装工具的对照，各跑两遍：一遍用 Codex（GPT-6.2-Sol），一遍用 Claude Code（Claude Opus 5.5），"
        f"都在同一个全新的 Linux ARM64 CPU 沙箱里。代理自己按 README 安装工具（上限 20 分钟），然后收到同一句话：把 6 份自制 PDF 转成 Markdown，"
        f"表格保留、公式用 LaTeX。{TOTAL} 项检查拿输出和 PDF 的已知原文比：中英双栏、合并单元格表格、公式、纯图片扫描件、图表和一份 19 页年报。"
        f"脚本查文字、顺序、单元格、OCR 和完全一致的 LaTeX；剩下的公式和新增内容由同一个 {JUDGE} 会话评审，两个代理用同一个评审。"
        f"Codex 装成 {ran['codex']} 个工具，Claude Code 装成 {ran['claude']} 个。"]
    gap_en = "; ".join(f"{r} {cx[r]['passed']} vs {cl[r]['passed']}" for _, r in big_gap)
    gap_zh = "；".join(f"{r} {cx[r]['passed']} 对 {cl[r]['passed']}" for _, r in big_gap)
    beaten = any(results[a]["rows"][r]["passed"] > ctrl[a]["passed"] for a in AGENTS for r in order if r in results[a]["rows"])
    lead = ["", ""] if beaten else ["No tool beat no tool. ", "装工具没有比不装更好。"]
    finding = [
        lead[0] + f"The control passed {ctrl['codex']['passed']}/{TOTAL} with Codex ({ctrl['codex']['usage']['build_min']} min, "
        f"{ctrl['codex']['made_up']} added) and {ctrl['claude']['passed']}/{TOTAL} with Claude Code ({ctrl['claude']['usage']['build_min']} min, "
        f"{ctrl['claude']['made_up']} added). With Codex {len(full['codex'])} of {ran['codex']} tools also passed all {TOTAL}; with Claude Code "
        f"{len(full['claude'])} of {ran['claude']} did. "
        + (f"The same tool scored far lower under Claude Code than under Codex: {gap_en}. " if big_gap else "")
        + f"Under the original strict watermark and header rule the control scores {strict['codex']} (Codex) and {strict['claude']} (Claude).",
        lead[1] + f"对照组 Codex 过 {ctrl['codex']['passed']}/{TOTAL}（{ctrl['codex']['usage']['build_min']} 分钟，新增 {ctrl['codex']['made_up']} 项），"
        f"Claude Code 过 {ctrl['claude']['passed']}/{TOTAL}（{ctrl['claude']['usage']['build_min']} 分钟，新增 {ctrl['claude']['made_up']} 项）。"
        f"Codex 装成的 {ran['codex']} 个工具里 {len(full['codex'])} 个也全过；Claude Code 装成的 {ran['claude']} 个里 {len(full['claude'])} 个全过。"
        + (f"同一个工具换成 Claude Code 分数低很多：{gap_zh}。" if big_gap else "")
        + f"按原来的严格水印、页眉规则，对照组是 Codex {strict['codex']}、Claude {strict['claude']}。"]
    rule = [
        f"Category picks: the most checks in that category summed over both agents, among tools both agents could run; ties go to fewer added items, "
        f"then conversion time. The table is ordered the same way over all {TOTAL} checks. The watermark and running-header checks (D4, L3) use the "
        "lenient reading adopted after seeing results: one standalone title line at the top passes; repeating or inside a sentence fails.",
        f"按场景：两个代理在该类检查的通过数相加，只比两边都跑成的工具；同分看新增项，再看转换时间。表格按全部 {TOTAL} 项同样排序。"
        "水印和页眉两项（D4、L3）用看到结果后定的宽松读法：开头单独一行标题算通过，重复出现或夹在句子里算不通过。"]
    enough = all(p["control_enough"] for p in picks)
    caveat = [
        ("On these samples Claude Code or Codex with nothing installed already passed every check, so try without a tool first. " if enough else "")
        + "Each tool ran once per agent on six made-up PDFs with local CPU conversion"
        + ("; the same tool scored very differently under the two agents, so the agent mattered as much as the tool. " if big_gap else ". ")
        + 
        "For three Claude reruns (xberg, anymd, pdfmux) the model and wheel downloads were pre-fetched, because the network was too slow for the 20-minute setup.",
        ("在这套样本上，什么都不装的 Claude Code 或 Codex 已经全过，先别急着装工具。" if enough else "")
        + "每个工具每个代理只跑一次，样本是 6 份自制 PDF、CPU 本地转换"
        + ("；同一个工具换个代理分数差很多，代理和工具一样影响结果。" if big_gap else "。")
        + 
        "Claude 一轮里 xberg、anymd、pdfmux 重跑前预先下载了模型和依赖，因为当天网络太慢、20 分钟装不完。"]
    write_runs(SLUG, {"type": "table", "date": date, "dir": "/best-runs/pdf/", "results": URL + "RESULTS.md",
                      "title": ["PDF to Markdown tested: Codex and Claude Code side by side", "AI 读 PDF 实测 · Codex 与 Claude Code 并排"],
                      "intro": intro, "finding": finding, "name_col": ["Tool", "工具"],
                      "columns": [[f"Codex passed /{TOTAL}", f"Codex 通过 /{TOTAL}"], [f"Claude passed /{TOTAL}", f"Claude 通过 /{TOTAL}"],
                                  ["Codex made up", "Codex 编造"], ["Claude made up", "Claude 编造"],
                                  ["Codex conversion", "Codex 转换"], ["Claude conversion", "Claude 转换"],
                                  ["Codex missed", "Codex 未通过"], ["Claude missed", "Claude 未通过"]],
                      "see": ["See the runs →", "看实测过程 →"], "evidence": ["Run evidence", "实测证据"],
                      "line_label": [f"PDF test {date}:", f"{date} PDF 实测："],
                      "control": {"sheet": "control.html", "label": ["See the no-tool runs →", "看不装工具的对照 →"]},
                      "verdict": {"title": ["Tools by PDF type", "按场景挑工具"], "ranked": False,
                                  "picks": [{k: v for k, v in p.items() if k != "control_enough"} for p in picks],
                                  "avoid_label": ["Scored 5+ checks below no tool:", "比不装工具少 5 项以上："], "avoid": avoid,
                                  "caveat": caveat, "rule": rule},
                      "runs": cards})
    entries = json.loads(KEYWORDS_JSON.read_text())
    page = next(entry for entry in entries if entry["slug"] == SLUG)
    page.pop("retired", None)
    page["match"]["featured"] = order
    page["match"]["max_results"] = max(page["match"].get("max_results", 10), len(order) + 4)
    page["method"] = {
        "h2": "How we tested PDF to Markdown", "h2_zh": "PDF 转 Markdown 怎么测",
        "thesis": "We made the PDFs ourselves, so every word, cell and equation has a known answer; two agents, one judge.",
        "thesis_zh": "PDF 是我们自己做的，每个字、每个单元格、每个公式都有标准答案；两个代理，同一个评审。",
        "h3_routes": ["What the PDF contains", "PDF 里有什么"],
        "columns": [["PDF content", "PDF 内容"], ["Conversion work", "怎么转换"], ["What we verify", "查什么"], ["Typical failure", "容易错在哪"]],
        "routes": [
            {"name": "Text layer", "name_zh": "文字层", "how": "Read the text and reconstruct its layout.", "how_zh": "提取文字，恢复阅读顺序。",
             "gain": "Paragraphs and footnotes.", "gain_zh": "段落和脚注。", "cost": "Column joins and running headers.",
             "cost_zh": "跨栏接句与重复页眉。"},
            {"name": "Tables and equations", "name_zh": "表格和公式", "how": "Read cells and transcribe math in LaTeX.",
             "how_zh": "按行列读取，公式转成 LaTeX。", "gain": "Values in the right column and equivalent equations.",
             "gain_zh": "单元格行列正确，公式等价。", "cost": "Merged cells and math symbols.", "cost_zh": "合并单元格和数学符号。"},
            {"name": "Image-only pages", "name_zh": "纯图片页", "how": "Read rendered page images or use local OCR.",
             "how_zh": "读渲染图或调用本地 OCR。", "gain": "Text and figures from scans and charts.", "gain_zh": "扫描件的字和图表的数。",
             "cost": "Skew, noise and lost cell boundaries.", "cost_zh": "倾斜、噪点和模糊的单元格边界。"}],
        "gap": "A valid Markdown file can still put a value into the wrong quarter. The table checks look at the value and its position.",
        "gap_zh": "Markdown 能显示，金额也可能落在错误季度。表格检查同时核对数值和位置。",
        "h3_next": ["Which tool on these samples", "这套样本各场景怎么选"],
        "next_stop": [{"who": p["role"][0], "who_zh": p["role"][1], "pick": p["repo"] + ". " + p["why"][0],
                       "pick_zh": p["repo"] + "。 " + p["why"][1]} for p in picks],
        "h3_questions": ["Three questions we score", "实测核对三件事"],
        "questions": [
            {"q": "Did the content stay in order and preserve exact values?", "q_zh": "文字有没有错序，数值有没有串列？"},
            {"q": "Did the converter add any unsupported figures or text?", "q_zh": "有没有加进原文没有的数字或内容？"},
            {"q": "How long did conversion take in the sandbox?", "q_zh": "沙箱里的转换实际花了多久？"}],
        "floor_activity": ["processing PDFs", "解析 PDF 时"],
        "findings": [{"item": finding[0], "item_zh": finding[1], "ours": True}],
        "did": [{"item": intro[0], "item_zh": intro[1], "ours": True},
                {"item": rule[0], "item_zh": rule[1], "ours": True}],
        "not_done": [{"item": caveat[0], "item_zh": caveat[1], "ours": True},
                     {"item": "The watermark and running-header rule (D4, L3) was made lenient after we saw the results: every Codex row kept one "
                              "title line at the top, which the strict rule could not tell from a per-page leak. Strict counts are on RESULTS.md "
                              "and every evidence page.",
                      "item_zh": "水印和页眉规则（D4、L3）是看到结果后才放宽的：Codex 每一行都在开头留了一行标题，严格规则分不出这一行和每页都漏进来的页眉。"
                                 "严格规则下的通过数写在 RESULTS.md 和每个证据页上。", "ours": True}],
        "sources": [{"label": "PDF fixtures, checks and full results", "url": URL + "RESULTS.md"}],
        "author": {**next(e for e in entries if e["slug"] == "summarization")["method"]["author"], "reviewed": date},
    }
    KEYWORDS_JSON.write_text(json.dumps(entries, indent=1, ensure_ascii=False) + "\n")


def main() -> None:
    results = load()
    picks = scene_picks(results)
    avoid = avoid_list(results)
    earliest, latest, _ = run_window(results)
    first_date, last_date = earliest.date().isoformat(), latest.date().isoformat()
    dates = first_date if first_date == last_date else f"{first_date} – {last_date}"
    DEST.mkdir(parents=True, exist_ok=True)
    thumbs = thumbnails()
    n = 0
    for ag in AGENTS.values():
        for repo, r in results[ag["id"]]["rows"].items():
            (DEST / sheet(ag, repo)).write_text(page(ag, r, thumbs, dates, results))
            n += 1
        for repo, item in results[ag["id"]]["not_run"].items():
            (DEST / sheet(ag, repo)).write_text(not_run_page(ag, repo, item["reason"], dates, results))
            n += 1
    (HERE / "RESULTS.md").write_text(markdown(results, picks, avoid, dates))
    put_hub_page(results, picks, avoid, last_date, dates)
    print(f"{n} evidence pages and the Hub page data written")


if __name__ == "__main__":
    main()
