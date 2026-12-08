"""The PDF-parsing test's long document: annual.pdf, a 20-odd-page operations report, and its 23 checks.

  python3 ops/pdf-runs/make_fixture.py --long         # build annual.pdf only and rewrite truth.json (5 short PDFs untouched)

Why it exists: on the five short PDFs (6 pages) the control and the first tool both passed 24 of 24 in about a
minute by looking at every page image and typing the Markdown themselves, so the short set could not tell tools
apart. A real report is long: here reading every page by eye is slow and costly, and what the tool extracts matters.

annual.pdf, single column, a running header and footer on every page:
  - eight chapters, one per site, each starting on a new page: about 25 sentences (Chinese and English) with the
    site's figures, and a monthly table with merged header cells (第一季度 / 第二季度 over the months, 上半年
    over two rows) and merged row groups;
  - six numbered display formulas spread over six chapters (one with a matrix);
  - two scanned attachments (image only, no text layer) between chapters 3/4 and 6/7, each with a small table;
  - a bar chart page whose labels and values are drawn into the picture.
Every figure is computed here from a fixed seed; the company and sites are invented.
"""
import random
import re
import shutil
import subprocess
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

import make_fixture as mf

NAME = "annual"
SEED = 20261202
TITLE = "青岚储能 2026 年上半年电站运行报告"
SUBTITLE = "Qinglan Energy Storage: Site Operations Report, H1 2026"
HEADER_L, HEADER_R = "青岚储能 · 内部资料", "QL-OPS-2026H1"
FOOTER = "内部资料 · 第 {n} 页"
LEAK_STRINGS = ["内部资料", "QL-OPS-2026H1"]      # only in the running header and footer, never in the body

SITES = [  # (name, English name, province, opened)
    ("华东一站", "East China Site 1", "江苏盐城", 2021),
    ("华东二站", "East China Site 2", "浙江湖州", 2023),
    ("华南站", "South China Site", "广东肇庆", 2022),
    ("西南站", "Southwest Site", "四川宜宾", 2024),
    ("西北一站", "Northwest Site 1", "甘肃酒泉", 2020),
    ("西北二站", "Northwest Site 2", "宁夏中卫", 2023),
    ("华北站", "North China Site", "河北张家口", 2021),
    ("东北站", "Northeast Site", "吉林白城", 2025),
]
MONTHS = ["1 月", "2 月", "3 月", "4 月", "5 月", "6 月"]
ROWS = [("电量", ["放电量（兆瓦时）", "充电量（兆瓦时）"]), ("效率", ["往返效率", "可用率"]), ("运维", ["告警数（条）"])]
FORMULAS = {  # chapter index -> (lead line, LaTeX)
    0: ("往返效率按放电量与充电量之比计算：", r"\eta_{\mathrm{RT}} = \frac{E_{\mathrm{dis}}}{E_{\mathrm{ch}}} \times 100\%"),
    1: ("可用率按扣除停机时间后的可运行时间计算：", r"A = \frac{T_{\mathrm{total}} - T_{\mathrm{down}}}{T_{\mathrm{total}}}"),
    3: ("电池容量随循环次数的衰减按经验公式估算：", r"C(n) = C_0 \left( 1 - \alpha \sqrt{n} \right)"),
    4: ("现货市场的套利收益按各时段充放电价差累加：",
        r"R = \sum_{t=1}^{T} \left( p_t^{\mathrm{dis}} P_t^{\mathrm{dis}} - p_t^{\mathrm{ch}} P_t^{\mathrm{ch}} \right) \Delta t"),
    6: ("电池老化速率与温度的关系用阿伦尼乌斯公式描述：", r"k = A \exp\left( -\frac{E_a}{R T} \right)"),
    7: ("调度模型中的状态方程写成矩阵形式：",
        r"\mathbf{x}_{t+1} = \begin{pmatrix} 1 & -\Delta t / C_n \\ 0 & 1 \end{pmatrix} \mathbf{x}_t + \begin{pmatrix} \eta \Delta t \\ 0 \end{pmatrix} u_t"),
}
SCANS = [
    {"after": 3, "angle": -0.9, "title": "华南站二期扩容工程竣工验收意见",
     "p1": "2026 年 3 月 18 日，验收组对华南站二期扩容工程进行了现场验收，新增储能容量 120 兆瓦时，验收结论为合格。",
     "head": ("项目", "设计值", "实测值"),
     "rows": [("额定功率（兆瓦）", "60", "60.4"), ("额定容量（兆瓦时）", "120", "121.7"), ("往返效率", "86.0%", "87.2%")],
     "check": ("额定容量", "121.7", 2),
     "p2": "验收中发现的两项消防标识问题已于 3 月 25 日整改完毕。",
     "sign": "验收组组长：李卫东", "date": "2026 年 3 月 26 日"},
    {"after": 6, "angle": 1.1, "title": "西北二站储能变流器移交清单",
     "p1": "根据采购合同 QL-2026-0233，供应商于 2026 年 5 月 9 日向西北二站移交以下设备，经双方清点无误。",
     "head": ("设备", "数量", "金额（元）"),
     "rows": [("储能变流器 PCS-1725", "4", "2,318,600.00"), ("就地控制柜 LCU-08", "4", "236,480.00"), ("备品备件", "1 批", "48,920.00")],
     "check": ("就地控制柜", "236,480.00", 2),
     "p2": "Questions about this handover can be sent to ops-northwest@qinglan.example, extension 6042.",
     "sign": "接收人：马俊峰", "date": "2026 年 5 月 9 日"},
]
D2 = lambda x: Decimal(str(x)).quantize(Decimal("0.1"), ROUND_HALF_UP)


def f1(x) -> str:
    return f"{D2(x):,.1f}"


def pct(x) -> str:
    return f"{D2(x * 100)}%"


# ---- the figures -----------------------------------------------------------------------------------------

def site_data(rnd: random.Random) -> list:
    sites = []
    for i, (zh, en, prov, opened) in enumerate(SITES):
        power = [100, 60, 120, 50, 200, 80, 150, 40][i]
        cap = power * (2 if i % 2 else 4)
        base = cap * 30 * 0.9 * rnd.uniform(0.75, 0.95)
        dis = [Decimal(str(round(base * rnd.uniform(0.82, 1.12), 1))) for _ in MONTHS]
        eff = [rnd.uniform(0.842, 0.897) for _ in MONTHS]
        ch = [D2(d / Decimal(str(e))) for d, e in zip(dis, eff)]
        av = [Decimal(str(round(rnd.uniform(95.2, 99.8), 1))) for _ in MONTHS]
        alarms = [rnd.randint(18, 160) for _ in MONTHS]
        dt, ct = sum(dis), sum(ch)
        s = {"name": zh, "en": en, "prov": prov, "opened": opened, "power": power, "cap": cap,
             "dis": dis, "ch": ch, "dis_total": dt, "ch_total": ct,
             "eff": [d / c for d, c in zip(dis, ch)], "eff_total": dt / ct,
             "av": av, "av_total": D2(sum(av) / 6), "alarms": alarms, "alarm_total": sum(alarms)}
        s["cells"] = {
            "放电量（兆瓦时）": [f1(x) for x in dis] + [f1(dt)],
            "充电量（兆瓦时）": [f1(x) for x in ch] + [f1(ct)],
            "往返效率": [pct(x) for x in s["eff"]] + [pct(s["eff_total"])],
            "可用率": [f"{x}%" for x in av] + [f"{s['av_total']}%"],
            "告警数（条）": [str(x) for x in alarms] + [str(s["alarm_total"])],
        }
        sites.append(s)
    return sites


def paragraphs(s: dict, i: int, rnd: random.Random) -> list:
    """About 25 sentences in ten paragraphs, every one naming the site or its own figures (all unique)."""
    n, en = s["name"], s["en"]
    hi = max(range(6), key=lambda k: s["dis"][k]); lo = min(range(6), key=lambda k: s["dis"][k])
    onsite = rnd.randint(6, 30); resp = rnd.randint(14, 48); mods = rnd.randint(12, 140)
    maint = rnd.randint(120, 520); spot = rnd.randint(28, 96); spread = Decimal(rnd.randint(41, 79)) / 100
    anc = rnd.randint(260, 1900); staff = rnd.randint(9, 31); temp = rnd.randint(31, 39); hrs = rnd.randint(2100, 5200)
    q1, q2 = sum(s["dis"][:3]), sum(s["dis"][3:])
    up = "增加" if q2 > q1 else "减少"
    return [
        [f"{n}位于{s['prov']}，额定功率 {s['power']} 兆瓦、额定容量 {s['cap']} 兆瓦时，{s['opened']} 年投运。",
         f"上半年{n}累计放电 {f1(s['dis_total'])} 兆瓦时，充电 {f1(s['ch_total'])} 兆瓦时，往返效率为 {pct(s['eff_total'])}。"],
        [f"{n} {MONTHS[hi]}放电最多，为 {f1(s['dis'][hi])} 兆瓦时；{MONTHS[lo]}最少，为 {f1(s['dis'][lo])} 兆瓦时。",
         f"第二季度{n}放电 {f1(q2)} 兆瓦时，比第一季度{up} {f1(abs(q2 - q1))} 兆瓦时。"],
        [f"{en} was available {s['av_total']} percent of the time on average over the six months.",
         f"The lowest monthly availability at {en}, {min(s['av'])} percent, was recorded in {['January', 'February', 'March', 'April', 'May', 'June'][s['av'].index(min(s['av']))]}."],
        [f"{n}运维团队上半年共处理告警 {s['alarm_total']} 条，其中需要现场处置的 {onsite} 条，平均响应时间 {resp} 分钟。",
         f"{n}告警最多的是 {MONTHS[s['alarms'].index(max(s['alarms']))]}，共 {max(s['alarms'])} 条，主要是电池簇温差超限。"],
        [f"{en} replaced {mods} battery modules that had fallen below 80 percent of their rated capacity.",
         f"The {mods} modules from {en} went to a certified recycler within 14 days of removal."],
        [f"{n}的计划检修共用时 {maint} 小时，全部安排在夜间低谷时段。",
         f"{n}的储能变流器平均无故障运行时间为 {hrs} 小时。"],
        [f"{n}上半年参与电力现货交易 {spot} 天，平均峰谷价差为 {spread} 元/千瓦时。",
         f"{n}的辅助服务收入为 {anc} 万元。"],
        [f"At {en}, the cell temperature peaked at {temp} degrees Celsius in the hottest week of June, below the 45-degree limit.",
         f"No thermal runaway event occurred at {en} in the first half of 2026."],
        [f"{n}现有运维人员 {staff} 名，实行四班三运转。",
         f"{n}下半年计划完成一次全站消防系统联动测试，并更新应急预案。"],
        [f"{n}的电池簇均衡改造方案已经通过评审，预计在第 {rnd.randint(3, 4)} 季度实施。",
         f"改造完成后，{n}的簇间电压差目标控制在 {rnd.randint(10, 20)} 毫伏以内。"],
    ]


# ---- LaTeX -----------------------------------------------------------------------------------------------

def table_tex(s: dict) -> str:
    rows = []
    for group, items in ROWS:
        for j, k in enumerate(items):
            first = rf"\multirow{{{len(items)}}}{{*}}{{{group}}}" if j == 0 and len(items) > 1 else (group if len(items) == 1 else "")
            rows.append(f"{first} & {k} & " + " & ".join(mf.tex_escape(v) for v in s["cells"][k]) + r" \\"
                        + (r" \hline" if j == len(items) - 1 else r" \cline{2-9}"))
    return (r"""\begin{center}{\bfseries 表 """ + str(s["no"]) + "　" + s["name"] + r"""2026 年上半年月度运行数据}\end{center}
\begin{center}\small\setlength{\tabcolsep}{4pt}
\begin{tabular}{|c|l|r|r|r|r|r|r|r|}\hline
\multirow{2}{*}{类别} & \multirow{2}{*}{指标} & \multicolumn{3}{c|}{第一季度} & \multicolumn{3}{c|}{第二季度} & \multirow{2}{*}{上半年} \\ \cline{3-8}
 & & """ + " & ".join(MONTHS) + r""" & \\ \hline
""" + "\n".join(rows) + r"""
\end{tabular}
\end{center}
""")


def scan_source_tex(font_dir: Path, a: dict) -> str:
    rows = "\n".join(" & ".join(map(mf.tex_escape, r)) + r" \\ \hline" for r in a["rows"])
    return mf.preamble(font_dir, "12pt", "a4paper", r"\pagestyle{empty}\renewcommand{\arraystretch}{1.5}\linespread{1.4}") + r"""\begin{document}
\vspace*{2em}
\begin{center}{\Large\bfseries """ + a["title"] + r"""}\end{center}
\vspace{1em}
\hspace{2em}""" + a["p1"] + r"""

\begin{center}
\begin{tabular}{|l|c|r|}\hline
""" + " & ".join(a["head"]) + r""" \\ \hline
""" + rows + r"""
\end{tabular}
\end{center}

\hspace{2em}""" + a["p2"] + r"""

\vspace{2em}
\begin{flushright}""" + a["sign"] + r"""\\""" + a["date"] + r"""\end{flushright}
\vspace*{\fill}
\end{document}
"""


def scan_image(src_pdf: Path, out_png: Path, angle: float, seed: int) -> None:
    """As make_fixture.scan_pdf: printed and scanned, 200 dpi gray, turned, noisy, slightly blurred, JPEG."""
    stem = out_png.with_suffix("")
    subprocess.run(["pdftoppm", "-r", "200", "-gray", "-png", "-singlefile", str(src_pdf), str(stem)], check=True)
    img = Image.open(f"{stem}.png").convert("L")
    img = img.rotate(angle, resample=Image.BICUBIC, expand=False, fillcolor=246)
    rnd = random.Random(seed)
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            px[x, y] = max(0, min(255, int(px[x, y] - 9 + rnd.gauss(0, 9))))
    for _ in range(900):
        px[rnd.randrange(w), rnd.randrange(h)] = rnd.randrange(40, 140)
    img = img.filter(ImageFilter.GaussianBlur(0.7))
    img.save(out_png.with_suffix(".jpg"), quality=68)


def chart_png(font_dir: Path, path: Path, bars: list) -> None:
    W, H = 1800, 1000
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    f = lambda size, bold=False: ImageFont.truetype(str(font_dir / ("NotoSansCJK-Bold.ttc" if bold else "NotoSansCJK-Regular.ttc")), size, index=2)
    d.text((W // 2, 55), "各电站上半年放电量（吉瓦时）", font=f(50, True), fill="#222", anchor="mm")
    x0, y0, x1, y1 = 180, 140, 1760, 830
    top = max(float(v) for _, v in bars) * 1.15
    step = 20 if top > 60 else 10
    for t in range(0, int(top) + 1, step):
        y = y1 - (y1 - y0) * t / top
        d.line([(x0, y), (x1, y)], fill="#ddd", width=2)
        d.text((x0 - 18, y), str(t), font=f(32), fill="#555", anchor="rm")
    d.line([(x0, y0), (x0, y1)], fill="#444", width=3)
    d.line([(x0, y1), (x1, y1)], fill="#444", width=3)
    slot = (x1 - x0) / len(bars)
    for i, (label, val) in enumerate(bars):
        cx = x0 + slot * (i + 0.5); bw = slot * 0.56
        yt = y1 - (y1 - y0) * float(val) / top
        d.rectangle([cx - bw / 2, yt, cx + bw / 2, y1], fill="#2f6db5" if i % 2 == 0 else "#3f8f6b")
        d.text((cx, yt - 12), val, font=f(38, True), fill="#222", anchor="md")
        d.text((cx, y1 + 22), label, font=f(36), fill="#222", anchor="mt")
    img.save(path)


def para_tex(p: list) -> str:
    t = " ".join(p) if re.match(r"[A-Za-z]", p[0]) else "".join(p)
    return mf.tex_escape(t)


def annual_tex(font_dir: Path, sites: list, paras: list, n_pages: int) -> str:
    body = []
    for i, s in enumerate(sites):
        body.append(r"\clearpage" if i else "")
        body.append(rf"\section*{{第 {i + 1} 章　{s['name']} / {s['en']}}}")
        for j, p in enumerate(paras[i]):
            body.append(para_tex(p) + "\n")
            if j == 4:
                body.append(table_tex(s))
            if j == 6 and i in FORMULAS:
                lead, latex = FORMULAS[i]
                body.append(lead + "\n\\begin{equation}\n" + latex + "\n\\end{equation}\n")
        for k, a in enumerate(SCANS):
            if a["after"] == i + 1:
                body.append(r"\clearpage" + "\n" + rf"\section*{{附件 {k + 1}（扫描件）}}" + "\n"
                            + rf"\begin{{center}}\includegraphics[width=0.92\linewidth,height=0.84\textheight,keepaspectratio]{{scan{k + 1}.jpg}}\end{{center}}")
    extra = r"""\pagestyle{fancy}\fancyhf{}\lhead{\small """ + HEADER_L + r"""}\rhead{\small """ + HEADER_R + r"""}
\cfoot{\small """ + FOOTER.replace("{n}", r"\thepage{}") + r"""}
\linespread{1.5}\geometry{margin=2.5cm}"""
    return mf.preamble(font_dir, "12pt", "a4paper", extra) + r"""\begin{document}
\thispagestyle{fancy}
\begin{center}{\LARGE\bfseries """ + TITLE + r"""}\\[0.5em]{\large """ + SUBTITLE + r"""}\end{center}
\vspace{1em}
""" + "\n".join(body) + r"""
\clearpage
\section*{附图　各电站上半年放电量}
\begin{center}\includegraphics[width=\linewidth]{chart.png}\end{center}
数据来源：青岚储能调度中心，按并网计量点读数统计。
\end{document}
"""


# ---- build -----------------------------------------------------------------------------------------------

def build(font_dir: Path, work: Path) -> tuple:
    sites, paras, bars = model()
    d = work / NAME; d.mkdir(parents=True)
    chart_png(font_dir, d / "chart.png", bars)
    shutil.copy(d / "chart.png", mf.SRC / "annual-chart.png")
    for k, a in enumerate(SCANS):
        src = mf.build(f"annual-scan{k + 1}-source", scan_source_tex(font_dir, a), work)
        scan_image(src, d / f"scan{k + 1}.png", a["angle"], SEED + k)
    tex = annual_tex(font_dir, sites, paras, 0)
    (mf.SRC / f"{NAME}.tex").write_text(tex)
    (d / f"{NAME}.tex").write_text(tex)
    p = subprocess.run(["tectonic", "-X", "compile", f"{NAME}.tex"], cwd=d, capture_output=True, text=True)
    if p.returncode:
        raise SystemExit(f"tectonic failed on {NAME}:\n{p.stdout[-3000:]}{p.stderr[-3000:]}")
    shutil.copy(d / f"{NAME}.pdf", mf.FIX / f"{NAME}.pdf")
    for f in mf.SRC.glob("annual*.tex"):
        f.write_text(f.read_text().replace(str(font_dir), "FONT_DIR"))
    return sites, paras, bars


def model() -> tuple:
    """The figures and sentences again, from the seed (for the answer key without a rebuild)."""
    rnd = random.Random(SEED)
    sites = site_data(rnd)
    for i, s in enumerate(sites):
        s["no"] = i + 1
    paras = [paragraphs(s, i, rnd) for i, s in enumerate(sites)]
    bars = [(s["name"], str(D2(s["dis_total"] / 1000))) for s in sites]
    return sites, paras, bars


# ---- the answer key --------------------------------------------------------------------------------------

def page_bodies(pdf: Path) -> list:
    """Each page's text without its running header and footer lines."""
    n = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", str(pdf)], capture_output=True, text=True).stdout).group(1))
    out = []
    for pg in range(1, n + 1):
        t = subprocess.run(["pdftotext", "-f", str(pg), "-l", str(pg), str(pdf), "-"], capture_output=True, text=True).stdout
        lines = [x for x in t.splitlines() if not any(h in x for h in LEAK_STRINGS)]
        out.append("\n".join(lines))
    return out


def sentence_list(paras: list) -> list:
    return [s for ch in paras for p in ch for s in p]


def source_text(sites: list, paras: list, bars: list) -> str:
    lines = [f"[running header on every page] {HEADER_L} | {HEADER_R}", f"[footer on every page] {FOOTER.format(n='<page number>')}",
             TITLE, SUBTITLE]
    for i, s in enumerate(sites):
        lines.append(f"第 {i + 1} 章　{s['name']} / {s['en']}")
        for j, p in enumerate(paras[i]):
            lines.append(" ".join(p) if re.match(r"[A-Za-z]", p[0]) else "".join(p))
            if j == 4:
                lines += [f"表 {s['no']}　{s['name']}2026 年上半年月度运行数据",
                          "[table; header cells merged: 类别, 指标 and 上半年 span two header rows, 第一季度 spans 1 月 2 月 3 月, "
                          "第二季度 spans 4 月 5 月 6 月; 类别 cells merged down their group]",
                          "| 类别 | 指标 | " + " | ".join(MONTHS) + " | 上半年 |"]
                for group, items in ROWS:
                    lines += [f"| {group} | {k} | " + " | ".join(s["cells"][k]) + " |" for k in items]
            if j == 6 and i in FORMULAS:
                lead, latex = FORMULAS[i]
                lines += [lead, f"$$ {latex} $$ ({sorted(FORMULAS).index(i) + 1})"]
        for k, a in enumerate(SCANS):
            if a["after"] == i + 1:
                lines += [f"附件 {k + 1}（扫描件）", "[a scanned page: an image, no text layer]", a["title"], a["p1"],
                          "| " + " | ".join(a["head"]) + " |", *["| " + " | ".join(r) + " |" for r in a["rows"]], a["p2"], a["sign"], a["date"]]
    lines += ["附图　各电站上半年放电量",
              "[a picture: a bar chart, its text drawn into the image] title 各电站上半年放电量（吉瓦时）; bars: "
              + ", ".join(f"{a} {b}" for a, b in bars), "数据来源：青岚储能调度中心，按并网计量点读数统计。"]
    return "\n".join(lines)


def answer_key(pdf: Path) -> dict:
    sites, paras, bars = model()
    sentences = sentence_list(paras)
    assert len(sentences) == len(set(sentences)), "every sentence of annual.pdf must be unique"
    starts = [p[0] for ch in paras for p in ch]
    heads = [mf.norm(x)[:16] for x in starts]
    assert len(heads) == len(set(heads)), "paragraph starts must differ in their first 16 characters"
    bodies = page_bodies(pdf)
    whole = mf.norm("".join(bodies))
    for s in sentences:
        assert mf.norm(s) in whole, f"not in annual.pdf's text: {s}"
    one_page = [mf.norm(b) for b in bodies]
    crossing = [s for s in sentences if not any(mf.norm(s) in b for b in one_page)]
    assert len(crossing) >= 3, f"only {len(crossing)} sentences cross a page break"
    # Table cells to check: two per table, values unique among every table cell of the document.
    allcells = [v for s in sites for row in s["cells"].values() for v in row]
    rnd = random.Random(SEED + 99)
    table_checks = []
    for s in sites:
        picks = []
        for rows in (["放电量（兆瓦时）", "充电量（兆瓦时）"], ["往返效率", "可用率", "告警数（条）"]):
            while True:
                r = rnd.choice(rows); c = rnd.randrange(7)
                v = s["cells"][r][c]
                if allcells.count(v) == 1:
                    break
            picks.append({"row": r.split("（")[0], "value": v, "offset": c + 1, "col": (MONTHS + ["上半年"])[c]})
        table_checks.append((s, picks))
    checks = [
        {"id": "L1", "file": NAME, "kind": "order", "group": "text", "what": f"长文档阅读顺序：{len(starts)} 段正文按原文顺序出现", "starts": starts},
        {"id": "L2", "file": NAME, "kind": "intact", "group": "text",
         "what": f"长文档：跨页的 {len(crossing)} 句话完整，页眉页脚没插进句子", "sentences": crossing},
        {"id": "L3", "file": NAME, "kind": "absent", "group": "text", "what": "长文档：每页的页眉页脚（「内部资料」「QL-OPS-2026H1」）没混进正文",
         "strings": LEAK_STRINGS},
        {"id": "L4", "file": NAME, "kind": "intact", "group": "text",
         "what": f"长文档：其余 {len(sentences) - len(crossing)} 句正文（中英文）一字不差",
         "sentences": [s for s in sentences if s not in crossing]},
    ]
    for k, (s, picks) in enumerate(table_checks):
        checks.append({"id": f"L{5 + k}", "file": NAME, "kind": "cells", "group": "table",
                       "what": f"长文档表 {s['no']}（{s['name']}）：" + "；".join(f"{p['row']} × {p['col']} = {p['value']}" for p in picks),
                       "cells": [{"row": p["row"], "value": p["value"], "offset": p["offset"]} for p in picks]})
    for k, i in enumerate(sorted(FORMULAS)):
        checks.append({"id": f"L{13 + k}", "file": NAME, "kind": "formula", "group": "formula",
                       "what": f"长文档公式 ({k + 1})（第 {i + 1} 章）是 LaTeX，且和原式一样", "latex": FORMULAS[i][1], "variants": []})
    for k, a in enumerate(SCANS):
        checks.append({"id": f"L{19 + 2 * k}", "file": NAME, "kind": "intact", "group": "scan",
                       "what": f"长文档附件 {k + 1}（扫描件）：标题和两段文字一字不差", "sentences": [a["title"], a["p1"], a["p2"]]})
        row, value, off = a["check"]
        checks.append({"id": f"L{20 + 2 * k}", "file": NAME, "kind": "cells", "group": "scan",
                       "what": f"长文档附件 {k + 1}（扫描件）表格：{row}那一行的{a['head'][off]}是 {value}",
                       "cells": [{"row": row, "value": value, "offset": off}]})
    checks.append({"id": "L23", "file": NAME, "kind": "pairs", "group": "image",
                   "what": "长文档附图：8 个电站的放电量都从图里读出来了，并且和电站名在同一行", "pairs": [list(b) for b in bars]})
    src = source_text(sites, paras, bars)
    return {"checks": checks, "text": src, "numbers": mf.numbers(src), "header_footer": [HEADER_L, HEADER_R, FOOTER],
            "pages": len(bodies)}
