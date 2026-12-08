"""Build the PDF-parsing test's fixture: five made-up PDFs with an answer key.

  python3 ops/pdf-runs/make_fixture.py                  # the PDFs and the answer key
  python3 ops/pdf-runs/make_fixture.py --truth-only     # only the answer key, from the PDFs already built

Writes in/fixtures/*.pdf (what every run gets in ~/work/in/), fixture-src/ (the LaTeX and the chart
image they are built from) and truth.json (the 24 checks, the text each one looks for, and every number in
each source, for counting numbers a conversion added). The documents are invented: a storage company that does
not exist, figures computed here. Nothing is taken from a third-party document.

  report.pdf      two pages, two columns, Chinese and English; headings, two footnotes, a running header and footer,
                  a light diagonal watermark (样稿 DRAFT). One sentence crosses from the left column to the right,
                  one crosses from page 1 to page 2 (found after the build, from the PDF's own text, and asserted).
  financials.pdf  an income statement with merged header cells and merged row groups (negative figures in
                  brackets), and a balance-sheet summary with a merged header.
  formulas.pdf    five numbered display formulas with a line of Chinese before each.
  scan.pdf        a one-page payment notice, typeset, printed to an image at 200 dpi, turned 1.2 degrees, with
                  noise, blur and JPEG compression: no text layer.
  slide.pdf       a 16:9 slide: title and two bullets as text, and a bar chart that is a picture, its labels
                  and values drawn into the image.

Needs tectonic (XeTeX; it fetches LaTeX packages on first use), pdftoppm and pdftotext (poppler), and Pillow.
Fonts: Noto Serif/Sans CJK (SIL OFL), from FONT_DIR, or copied out of the sandbox image pptrun:1.
Built 2026-12-01 with tectonic 0.16.9 and poppler 25 on macOS.
"""
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
FIX = HERE / "in" / "fixtures"
SRC = HERE / "fixture-src"     # not under in/: the sandbox mounts in/, and the sources hold the answers
SEED = 20261201

# ---- the report ------------------------------------------------------------------------------------------

HEADER_L, HEADER_R = "青岚储能 · 内部简报", "Q3 2026 Operations Brief"
FOOTER = "第 {n} 页 / 共 2 页"
WATERMARK = "样稿 DRAFT"
TITLE = "青岚储能 2026 年第三季度运营简报"
SUBTITLE = "Qinglan Energy Storage: Q3 2026 Operations Brief"
FOOTNOTES = {
    1: "放电量按并网计量点读数统计，不含站内自用电。",
    2: "Availability excludes the 72-hour planned outage at the South China site in September.",
}
# (heading, [paragraphs]); a paragraph is a list of sentences, and {fn1} marks where footnote 1's mark goes.
SECTIONS = [
    ("一、季度概况 / 1 Overview", [
        ["本季度四座电站合计放电 41.7 吉瓦时，比上季度增加 6.2%。{fn1}",
         "其中华东站放电最多，为 15.8 吉瓦时；西北站受 8 月沙尘天气影响，放电量比计划少 0.9 吉瓦时。"],
        ["从月度看，7 月放电 13.2 吉瓦时，8 月 13.9 吉瓦时，9 月 14.6 吉瓦时，逐月上升。",
         "9 月的增长主要来自华南站扩容后多出的放电时段。"],
        ["Average round-trip efficiency reached 87.3 percent, up from 86.1 percent in the second quarter.",
         "The gain came mainly from the new thermal management firmware rolled out at the East China site in July."],
        ["可用率方面，四座电站平均可用率为 98.6%。{fn2}",
         "华南站在 9 月完成了第二阶段扩容，新增储能容量 120 兆瓦时，已于 9 月 26 日并网。"],
    ]),
    ("二、安全与运维 / 2 Safety and Maintenance", [
        ["本季度未发生人身伤害事故。",
         "运维团队共处理告警 1,284 条，其中需要现场处置的 97 条，平均响应时间 23 分钟，比上季度缩短 5 分钟。"],
        ["We replaced 312 battery modules that had fallen below 80 percent of their rated capacity.",
         "All replaced modules were sent to a certified recycler, and none was stored on site for more than 14 days."],
        ["Planned maintenance took 410 hours in total, 9 percent less than the plan, because the inverter inspections at two sites were combined into one visit."],
        ["储能变流器的平均无故障运行时间达到 4,620 小时，较去年同期提高 18%。",
         "故障主要集中在华北站的 3 号变流器，已列入第四季度的更换计划。"],
        ["消防系统年度检测已于 8 月 15 日完成，四座电站全部合格。",
         "西北站的两台空调机组存在冷媒泄漏，已在 8 月 22 日更换，费用由供应商承担。"],
    ]),
    ("三、市场与收入 / 3 Market and Revenue", [
        ["本季度参与电力现货市场交易 63 天，峰谷价差平均为 0.58 元/千瓦时。",
         "辅助服务收入 2,146 万元，占营业收入的 11.7%。"],
        ["Revenue from capacity leasing contracts was stable.",
         "Two contracts with a combined capacity of 200 megawatt-hours were renewed for three years at unchanged prices."],
        ["Ancillary service prices in the East China market fell slightly in September, but higher dispatch volumes kept the revenue from this line close to the plan."],
        ["代理购电价格在 9 月下调了 3.5%，对本季度毛利的影响约为 186 万元。",
         "财务部预计第四季度价差会收窄到 0.52 元/千瓦时左右。"],
    ]),
    ("四、下季度重点 / 4 Priorities for Q4", [
        ["第四季度将完成西北站电池簇均衡改造，目标是把簇间电压差控制在 15 毫伏以内。",
         "同时启动华北站二期的可行性研究，预计 12 月底提交报告。"],
        ["人员方面，本季度新招聘运维工程师 11 名，其中 4 名派驻西北站。",
         "第四季度计划再招 6 名，以覆盖华北站二期的前期工作。"],
        ["此外，公司将在 11 月举办一次全员安全培训，重点讲解电池热失控的早期征兆和现场处置流程。"],
        ["We will also publish our first quarterly emissions report, covering the avoided carbon dioxide of all four sites, in January 2027.",
         "Questions about this brief can be sent to the operations office; figures in it are unaudited and may change in the annual report."],
    ]),
]

# ---- the statements --------------------------------------------------------------------------------------

D2 = lambda x: Decimal(str(x)).quantize(Decimal("0.01"), ROUND_HALF_UP)
COLS = ["2026 年第一季度", "2026 年第二季度", "2026 年第三季度", "2025 年第三季度"]
INCOME = {   # 万元; 财务费用 negative = net interest income
    "营业收入": [15820.40, 17365.18, 18406.25, 16092.77],
    "其他收益": [312.05, 287.60, 341.92, 298.14],
    "营业成本": [11204.66, 12318.09, 13077.51, 11659.30],
    "销售费用": [905.12, 948.73, 1012.38, 887.45],
    "管理费用": [1136.80, 1104.27, 1158.64, 1090.11],
    "研发费用": [764.39, 822.15, 870.06, 702.58],
    "财务费用": [-46.31, -52.08, -38.77, 21.64],
}
TAX_RATES = ("0.150", "0.152", "0.158", "0.147")   # effective rate by quarter
GROUPS = [("收入", ["营业收入", "其他收益"]),
          ("成本费用", ["营业成本", "销售费用", "管理费用", "研发费用", "财务费用"]),
          ("利润", ["营业利润", "所得税费用", "净利润"])]
BALANCE = {  # 万元: 2026-09-30, 2025-12-31
    "货币资金": [9846.33, 8215.90],
    "应收账款": [6732.18, 5409.62],
    "存货": [2318.47, 2604.05],
    "固定资产": [41265.80, 38977.14],
    "其他资产": [4694.43, 4095.95],
}

# ---- formulas, scan, slide -------------------------------------------------------------------------------

FORMULAS = [  # (lead line, LaTeX as typeset, accepted variants for the mechanical match)
    ("一元二次方程 $ax^2+bx+c=0$ 的两个根：", r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}", []),
    ("前 $n$ 个正整数的平方和：", r"\sum_{k=1}^{n} k^2 = \frac{n(n+1)(2n+1)}{6}", []),
    ("各时段调度权重用 softmax 计算：", r"\sigma(\mathbf{z})_i = \frac{e^{z_i}}{\sum_{j=1}^{K} e^{z_j}}", []),
    (r"电池荷电状态（SOC）按安时积分估算，其中 $\eta$ 为库仑效率，$C_n$ 为额定容量：",
     r"\mathrm{SOC}(t) = \mathrm{SOC}(t_0) - \frac{1}{C_n} \int_{t_0}^{t} \eta \, I(\tau) \, \mathrm{d}\tau", []),
    ("充放电功率的分段计价函数：", r"f(x) = \begin{cases} x^2, & x \geq 0 \\ -x, & x < 0 \end{cases}", []),
]
SCAN = {
    "title": "关于第四季度储能变流器采购付款的通知",
    "salutation": "各部门：",
    "p1": "经 2026 年 10 月 17 日总经理办公会审议，第四季度储能变流器采购合同（合同编号 QL-2026-0417）的付款安排如下。",
    "rows": [("第一批", "2026 年 11 月 5 日", "386,200.00"), ("第二批", "2026 年 12 月 10 日", "900,250.00")],
    "total": "1,286,450.00",
    "p2": "请各部门在付款日前三个工作日提交验收单，逾期的付款顺延到下一批。",
    "en": "Please send invoices to finance@qinglan.example before November 28.",
    "contact": "联系人：周敏，电话 0532-88672190。",
    "sign": "青岚储能有限公司财务部",
    "date": "2026 年 10 月 20 日",
}
SLIDE = {
    "title": "2026 年第三季度各区域放电量",
    "bullets": ["四个区域合计 41.7 吉瓦时", "数据来源：青岚储能调度中心"],
    "chart_title": "分区域放电量（吉瓦时）",
    "bars": [("华东", "15.8"), ("华南", "11.3"), ("西北", "8.9"), ("华北", "5.7")],
}


def fmt(v: float, brackets: bool = True) -> str:
    d = D2(v)
    s = f"{abs(d):,.2f}"
    return f"({s})" if d < 0 and brackets else ("-" + s if d < 0 else s)


def income_table() -> dict:
    rows = {k: [D2(x) for x in v] for k, v in INCOME.items()}
    op = [rows["营业收入"][i] + rows["其他收益"][i] - sum(rows[k][i] for k in ("营业成本", "销售费用", "管理费用", "研发费用", "财务费用"))
          for i in range(4)]
    rows["营业利润"] = op
    rows["所得税费用"] = [D2(x * Decimal(r)) for x, r in zip(op, TAX_RATES)]
    rows["净利润"] = [op[i] - rows["所得税费用"][i] for i in range(4)]
    cells = {}
    for k, v in rows.items():
        yoy = "不适用" if (v[2] < 0) != (v[3] < 0) else f"{((v[2] - v[3]) / abs(v[3]) * 100).quantize(Decimal('0.1'), ROUND_HALF_UP)}%"
        cells[k] = [fmt(x) for x in v] + [yoy]
    return cells


def balance_table() -> dict:
    rows = {k: [D2(x) for x in v] for k, v in BALANCE.items()}
    rows["资产总计"] = [sum(r[i] for r in rows.values()) for i in range(2)]
    return {k: [fmt(v[0]), fmt(v[1]), f"{((v[0] - v[1]) / v[1] * 100).quantize(Decimal('0.1'), ROUND_HALF_UP)}%"] for k, v in rows.items()}


# ---- LaTeX -----------------------------------------------------------------------------------------------

def preamble(font_dir: Path, size: str = "11pt", paper: str = "a4paper", extra: str = "") -> str:
    return rf"""\documentclass[{size}]{{article}}
\usepackage[{paper},margin=2.2cm]{{geometry}}
\usepackage{{fontspec,xeCJK,amsmath,amssymb,graphicx,array,multirow,multicol,fancyhdr,footmisc}}
\setCJKmainfont{{NotoSerifCJK-Regular.ttc}}[Path={font_dir}/, FontIndex=2, BoldFont=NotoSerifCJK-Bold.ttc, BoldFeatures={{FontIndex=2}}]
\setCJKsansfont{{NotoSansCJK-Regular.ttc}}[Path={font_dir}/, FontIndex=2, BoldFont=NotoSansCJK-Bold.ttc, BoldFeatures={{FontIndex=2}}]
\hyphenpenalty=10000 \exhyphenpenalty=10000 \sloppy
\setlength{{\parindent}}{{0pt}}\setlength{{\parskip}}{{0.55em}}
{extra}
"""


def tex_escape(s: str) -> str:
    return s.replace("%", r"\%").replace("&", r"\&").replace("_", r"\_")


def report_tex(font_dir: Path, gap: float = 0.6) -> str:
    body = []
    for head, paras in SECTIONS:
        body.append(rf"\subsection*{{{head}}}")
        for p in paras:
            text = " ".join(p) if re.match(r"[A-Za-z]", p[0]) else "".join(p)
            text = tex_escape(text).replace("{fn1}", r"\footnote{" + FOOTNOTES[1] + "}").replace("{fn2}", r"\footnote{" + FOOTNOTES[2] + "}")
            body.append(text + "\n")
    extra = r"""\usepackage{draftwatermark}
\SetWatermarkText{""" + WATERMARK + r"""}\SetWatermarkLightness{0.86}\SetWatermarkScale{0.85}
\pagestyle{fancy}\fancyhf{}\lhead{\small """ + HEADER_L + r"""}\rhead{\small """ + HEADER_R + r"""}
\cfoot{\small 第 \thepage{} 页 / 共 2 页}
\setlength{\columnsep}{0.9cm}\linespread{1.45}
\renewcommand{\thefootnote}{\arabic{footnote}}"""
    return preamble(font_dir, "12pt", "a4paper", extra) + r"""\begin{document}
\thispagestyle{fancy}
\begin{center}{\LARGE\bfseries """ + TITLE + r"""}\\[0.5em]{\large """ + SUBTITLE + r"""}\end{center}
\vspace{""" + f"{gap:.1f}" + r"""em}
\begin{multicols}{2}\raggedright
""" + "\n".join(body) + r"""
\end{multicols}
\end{document}
"""


def financials_tex(font_dir: Path, inc: dict, bal: dict) -> str:
    rows = []
    for group, items in GROUPS:
        for i, k in enumerate(items):
            first = rf"\multirow{{{len(items)}}}{{*}}{{{group}}}" if i == 0 else ""
            rows.append(f"{first} & {k} & " + " & ".join(map(tex_escape, inc[k])) + r" \\" + (r" \hline" if i == len(items) - 1 else r" \cline{2-7}"))
    brows = []
    for k, v in bal.items():
        label = rf"\textbf{{{k}}}" if k == "资产总计" else k
        brows.append(f"{label} & " + " & ".join(map(tex_escape, v)) + r" \\ \hline")
    return preamble(font_dir, "10pt", "a4paper", r"\pagestyle{empty}\renewcommand{\arraystretch}{1.35}") + r"""\begin{document}
\begin{center}{\Large\bfseries 青岚储能有限公司合并利润表（未经审计）}\end{center}
\hfill 单位：万元
\begin{center}
\begin{tabular}{|c|l|r|r|r|r|r|}\hline
\multirow{2}{*}{类别} & \multirow{2}{*}{项目} & \multicolumn{3}{c|}{2026 年} & 2025 年 & \multirow{2}{*}{同比变动} \\ \cline{3-6}
 & & 第一季度 & 第二季度 & 第三季度 & 第三季度 & \\ \hline
""" + "\n".join(rows) + r"""
\end{tabular}
\end{center}
注：括号内数字为负数。同比变动为 2026 年第三季度与 2025 年第三季度相比。

\vspace{1.5em}
\begin{center}{\Large\bfseries 资产负债表摘要}\end{center}
\hfill 单位：万元
\begin{center}
\begin{tabular}{|l|r|r|r|}\hline
\multirow{2}{*}{项目} & \multicolumn{2}{c|}{金额} & \multirow{2}{*}{变动比例} \\ \cline{2-3}
 & 2026 年 9 月 30 日 & 2025 年 12 月 31 日 & \\ \hline
""" + "\n".join(brows) + r"""
\end{tabular}
\end{center}
本表数据未经审计，年度报告中可能调整。
\end{document}
"""


def formulas_tex(font_dir: Path) -> str:
    parts = []
    for lead, latex, _ in FORMULAS:
        parts.append(lead + "\n\\begin{equation}\n" + latex + "\n\\end{equation}\n")
    return preamble(font_dir, "12pt", "a4paper", r"\pagestyle{empty}") + r"""\begin{document}
\section*{附录 A\quad 调度模型中用到的公式}
下面列出调度模型中用到的五个公式，编号与正文一致。

""" + "\n".join(parts) + r"""
\end{document}
"""


def scan_tex(font_dir: Path) -> str:
    s = SCAN
    rows = "\n".join(f"{a} & {b} & {c} \\\\ \\hline" for a, b, c in s["rows"])
    return preamble(font_dir, "12pt", "a4paper", r"\pagestyle{empty}\renewcommand{\arraystretch}{1.5}\linespread{1.4}") + r"""\begin{document}
\vspace*{1em}
\begin{center}{\Large\bfseries """ + s["title"] + r"""}\end{center}
\vspace{1em}
""" + s["salutation"] + r"""

\hspace{2em}""" + s["p1"] + r"""

\begin{center}
\begin{tabular}{|c|c|r|}\hline
批次 & 付款日期 & 金额（元） \\ \hline
""" + rows + r"""
\multicolumn{2}{|c|}{合计} & """ + s["total"] + r""" \\ \hline
\end{tabular}
\end{center}

\hspace{2em}""" + s["p2"] + r"""

\hspace{2em}""" + s["en"] + r"""

\hspace{2em}""" + s["contact"] + r"""

\vspace{2em}
\begin{flushright}""" + s["sign"] + r"""\\""" + s["date"] + r"""\end{flushright}
\end{document}
"""


def slide_tex(font_dir: Path) -> str:
    s = SLIDE
    return preamble(font_dir, "12pt", "paperwidth=254mm,paperheight=142.875mm", r"\pagestyle{empty}\geometry{margin=1.1cm}") + r"""\begin{document}
\vspace*{-0.8em}
{\sffamily\fontsize{26}{32}\selectfont\bfseries """ + s["title"] + r"""}

\vspace{0.6em}
\begin{minipage}[t]{0.34\textwidth}\sffamily\large
\vspace{2em}
\begin{itemize}
\item """ + s["bullets"][0] + r"""
\item """ + s["bullets"][1] + r"""
\end{itemize}
\end{minipage}\hfill
\begin{minipage}[t]{0.62\textwidth}\vspace{0pt}
\includegraphics[width=\linewidth,height=0.8\textheight,keepaspectratio]{chart.png}
\end{minipage}
\end{document}
"""


def chart_png(font_dir: Path, path: Path) -> None:
    W, H = 1600, 1000
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    f = lambda size, bold=False: ImageFont.truetype(str(font_dir / ("NotoSansCJK-Bold.ttc" if bold else "NotoSansCJK-Regular.ttc")), size, index=2)
    d.text((W // 2, 60), SLIDE["chart_title"], font=f(52, True), fill="#222", anchor="mm")
    x0, y0, x1, y1 = 220, 150, 1520, 840     # plot area
    top = 20.0
    for t in range(0, 21, 5):
        y = y1 - (y1 - y0) * t / top
        d.line([(x0, y), (x1, y)], fill="#ddd", width=2)
        d.text((x0 - 20, y), str(t), font=f(34), fill="#555", anchor="rm")
    d.line([(x0, y0), (x0, y1)], fill="#444", width=3)
    d.line([(x0, y1), (x1, y1)], fill="#444", width=3)
    n = len(SLIDE["bars"]); slot = (x1 - x0) / n
    for i, (label, val) in enumerate(SLIDE["bars"]):
        cx = x0 + slot * (i + 0.5); bw = slot * 0.5
        yt = y1 - (y1 - y0) * float(val) / top
        d.rectangle([cx - bw / 2, yt, cx + bw / 2, y1], fill=["#2f6db5", "#3f8f6b", "#c07a2c", "#7d5bb0"][i])
        d.text((cx, yt - 14), val, font=f(44, True), fill="#222", anchor="md")
        d.text((cx, y1 + 22), label, font=f(44), fill="#222", anchor="mt")
    ylab = Image.new("RGBA", (420, 60), (255, 255, 255, 0))
    ImageDraw.Draw(ylab).text((210, 30), "放电量（吉瓦时）", font=f(36), fill="#444", anchor="mm")
    img.paste(ylab.rotate(90, expand=True), (40, (y0 + y1) // 2 - 210), ylab.rotate(90, expand=True))
    img.save(path)


def build(name: str, tex: str, work: Path, assets: tuple = ()) -> Path:
    (SRC / f"{name}.tex").write_text(tex)
    d = work / name; d.mkdir(parents=True)
    (d / f"{name}.tex").write_text(tex)
    for a in assets:
        shutil.copy(a, d)
    p = subprocess.run(["tectonic", "-X", "compile", f"{name}.tex"], cwd=d, capture_output=True, text=True)
    if p.returncode:
        raise SystemExit(f"tectonic failed on {name}:\n{p.stdout[-3000:]}{p.stderr[-3000:]}")
    return d / f"{name}.pdf"


def build_report(font_dir: Path, work: Path) -> Path:
    """The report, with the space under the title moved until both breaks (column, page) fall inside a sentence."""
    sentences = [x.replace("{fn1}", "").replace("{fn2}", "") for _, paras in SECTIONS for p in paras for x in p]
    for i, gap in enumerate((0.6, 1.0, 1.4, 1.8, 0.2, 2.2, 2.6, 3.0)):
        d = work / f"try{i}"; d.mkdir()
        pdf = build("report", report_tex(font_dir, gap), d)
        c = columns(pdf)
        try:
            straddler(sentences, c[(1, 0)], c[(1, 1)]); straddler(sentences, c[(1, 1)], c[(2, 0)])
            return pdf
        except SystemExit as e:
            print(f"gap {gap}em: {e}")
    raise SystemExit("no spacing puts both breaks inside a sentence")


def scan_pdf(src_pdf: Path, out: Path, work: Path) -> None:
    """The typeset notice printed and scanned: 200 dpi gray, turned, noisy, slightly blurred, JPEG."""
    subprocess.run(["pdftoppm", "-r", "200", "-gray", "-png", "-singlefile", str(src_pdf), str(work / "scan")], check=True)
    img = Image.open(work / "scan.png").convert("L")
    img = img.rotate(-1.2, resample=Image.BICUBIC, expand=False, fillcolor=246)
    rnd = random.Random(SEED)
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            v = px[x, y] - 9 + rnd.gauss(0, 9)          # paper is not white; sensor noise
            px[x, y] = max(0, min(255, int(v)))
    for _ in range(900):                                 # dust specks
        x, y = rnd.randrange(w), rnd.randrange(h)
        px[x, y] = rnd.randrange(40, 140)
    img = img.filter(ImageFilter.GaussianBlur(0.7))
    jpg = work / "scan.jpg"
    img.save(jpg, quality=68)
    Image.open(jpg).save(out, "PDF", resolution=200.0)


# ---- the answer key --------------------------------------------------------------------------------------

def norm(s: str) -> str:
    """NFKC, no whitespace: for finding the layout's breaks (score_pdf.norm also drops Markdown and reads 。 as a full stop)."""
    s = unicodedata.normalize("NFKC", s)
    return re.sub(r"\s+", "", s)


NUM = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?")


def numbers(text: str) -> list:
    return sorted({canon_num(m) for m in NUM.findall(unicodedata.normalize("NFKC", text))})


def canon_num(s: str) -> str:
    """12,345.60 -> 12345.6; 05 -> 5; 0.52 stays 0.52 (score_pdf.canon_num is the same)."""
    s = s.replace(",", "")
    i, _, f = s.partition(".")
    f = f.rstrip("0")
    return (i.lstrip("0") or "0") + ("." + f if f else "")


def page_words(pdf: Path, page: int) -> list:
    """(x0, y0, x1, y1, text) of every word poppler finds on the page, in points from the top left."""
    xml = subprocess.run(["pdftotext", "-bbox", "-f", str(page), "-l", str(page), str(pdf), "-"],
                         capture_output=True, text=True, check=True).stdout
    return [(float(a), float(b), float(c), float(d), t) for a, b, c, d, t in
            re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', xml)]


def columns(pdf: Path) -> dict:
    """The body text of each column of each page, top to bottom: between the title (page 1) or the running
    header and the footnotes or the footer. Footnotes span both columns, so they are cut off by height."""
    out = {}
    for pg in (1, 2):
        ws = page_words(pdf, pg)
        top = max(w[3] for w in ws if w[4].startswith("Storage")) + 2 if pg == 1 else 40
        notes = [w[1] for w in ws if w[4] in ("Availability",) or w[4].startswith("放电量按并网")]
        foot = min(w[1] for w in ws if w[4] == "第" or w[4].startswith("第") and w[1] > 780)
        bottom = (min(notes) - 16) if notes else foot - 4
        for col in (0, 1):
            sel = [w for w in ws if top < w[1] < bottom and ((w[0] + w[2]) / 2 < 297.6) == (col == 0)]
            sel.sort(key=lambda w: (round(w[1] / 4), w[0]))
            out[(pg, col)] = "".join(w[4] for w in sel)
    return out


def straddler(sentences: list, before: str, after: str) -> str:
    """The sentence the break between two text blocks falls inside (asserted: inside, not between two)."""
    a, b = norm(before)[-12:], norm(after)[:12]
    for s in sentences:
        ns = norm(s)
        i = ns.find(a)
        if i >= 0 and ns[i + len(a):].startswith(b[:4]) and 0 < i + len(a) < len(ns):
            return s
    raise SystemExit(f"no sentence crosses the break {a!r} | {b!r}: change the text so one does")


def full_key() -> dict:
    """The answer key of all six PDFs: the five short ones (answer_key) and the long one (make_long.answer_key)."""
    import make_long
    truth = answer_key(income_table(), balance_table(), FIX / "report.pdf")
    if (FIX / f"{make_long.NAME}.pdf").exists():
        lk = make_long.answer_key(FIX / f"{make_long.NAME}.pdf")
        truth["files"].append(make_long.NAME)
        truth["checks"] += lk["checks"]
        truth["numbers"][make_long.NAME] = lk["numbers"]
        truth["text"][make_long.NAME] = lk["text"]
        truth["long_header_footer"] = lk["header_footer"]
        truth["pages"] = {"annual": lk["pages"]}
    return truth


def fonts(work: Path) -> Path:
    if os.environ.get("FONT_DIR"):
        return Path(os.environ["FONT_DIR"])
    cid = subprocess.run(["docker", "create", "pptrun:1"], capture_output=True, text=True, check=True).stdout.strip()
    subprocess.run(["docker", "cp", f"{cid}:/usr/share/fonts/opentype/noto", str(work / "fonts")], check=True)
    subprocess.run(["docker", "rm", cid], capture_output=True)
    return work / "fonts"


def main() -> None:
    if sys.argv[1:] == ["--truth-only"]:      # the answer key again, from the PDFs already built (never rebuild them once runs exist)
        truth = full_key()
        (HERE / "truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1))
        print("wrote truth.json:", len(truth["checks"]), "checks")
        return
    if sys.argv[1:] == ["--long"]:            # only the long document (make_long.py); the five short PDFs stay as they are
        import make_long
        with tempfile.TemporaryDirectory() as t:
            make_long.build(fonts(Path(t)), Path(t))
        truth = full_key()
        (HERE / "truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1))
        print("wrote annual.pdf and truth.json:", len(truth["checks"]), "checks,", truth["pages"]["annual"], "pages")
        return
    font_dir = None
    with tempfile.TemporaryDirectory() as t:
        work = Path(t)
        font_dir = fonts(work)
        FIX.mkdir(parents=True, exist_ok=True)
        if SRC.exists():
            shutil.rmtree(SRC)
        SRC.mkdir()
        inc, bal = income_table(), balance_table()
        chart_png(font_dir, SRC / "chart.png")
        pdfs = {
            "report": build_report(font_dir, work),
            "financials": build("financials", financials_tex(font_dir, inc, bal), work),
            "formulas": build("formulas", formulas_tex(font_dir), work),
            "slide": build("slide", slide_tex(font_dir), work, (SRC / "chart.png",)),
        }
        notice = build("scan-source", scan_tex(font_dir), work)
        for k, p in pdfs.items():
            shutil.copy(p, FIX / f"{k}.pdf")
        scan_pdf(notice, FIX / "scan.pdf", work)
        for f in SRC.glob("*.tex"):       # the font path is this machine's; keep the sources portable
            f.write_text(f.read_text().replace(str(font_dir), "FONT_DIR"))
        import make_long
        make_long.build(font_dir, work)
        truth = full_key()
        (HERE / "truth.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1))
    print("wrote", ", ".join(sorted(p.name for p in FIX.glob("*.pdf"))), "and truth.json:", len(truth["checks"]), "checks")


def source_texts(inc: dict, bal: dict) -> dict:
    """What each PDF says, written out in full (the judge reads these; their numbers are the allowed numbers).
    Every line that is plain text is asserted to be in the LaTeX the PDF was built from (fixture-src/)."""
    def para(p):
        t = " ".join(p) if re.match(r"[A-Za-z]", p[0]) else "".join(p)
        return t.replace("{fn1}", "¹").replace("{fn2}", "²")
    report = [f"[running header on both pages] {HEADER_L} | {HEADER_R}", f"[footer] {FOOTER.format(n=1)} / {FOOTER.format(n=2)}",
              f"[a light diagonal watermark across both pages] {WATERMARK}", TITLE, SUBTITLE]
    for head, paras in SECTIONS:
        report += [head, *map(para, paras)]
    report += ["[footnotes at the bottom of page 1]", "¹ " + FOOTNOTES[1], "² " + FOOTNOTES[2]]
    hdr = "| 类别 | 项目 | 2026 年 第一季度 | 2026 年 第二季度 | 2026 年 第三季度 | 2025 年 第三季度 | 同比变动 |"
    fin = ["青岚储能有限公司合并利润表（未经审计）", "单位：万元",
           "[table; header cells merged: 类别, 项目 and 同比变动 span two header rows, 2026 年 spans 第一季度 第二季度 第三季度, "
           "2025 年 sits over 第三季度; 类别 cells merged down their group]", hdr]
    for group, items in GROUPS:
        fin += [f"| {group} | {k} | " + " | ".join(inc[k]) + " |" for k in items]
    fin += ["注：括号内数字为负数。同比变动为 2026 年第三季度与 2025 年第三季度相比。", "资产负债表摘要", "单位：万元",
            "[table; 项目 and 变动比例 span two header rows, 金额 spans the two dates]",
            "| 项目 | 金额 2026 年 9 月 30 日 | 金额 2025 年 12 月 31 日 | 变动比例 |",
            *[f"| {k} | " + " | ".join(v) + " |" for k, v in bal.items()], "本表数据未经审计，年度报告中可能调整。"]
    form = ["附录 A 调度模型中用到的公式", "下面列出调度模型中用到的五个公式，编号与正文一致。"]
    for i, (lead, latex, _) in enumerate(FORMULAS):
        form += [lead, f"$$ {latex} $$ ({i + 1})"]
    s = SCAN
    scan = ["[a scanned page: an image, no text layer]", s["title"], s["salutation"], s["p1"], "| 批次 | 付款日期 | 金额（元） |",
            *[f"| {a} | {b} | {c} |" for a, b, c in s["rows"]], f"| 合计 (spans two cells) | {s['total']} |", s["p2"], s["en"], s["contact"],
            s["sign"], s["date"]]
    slide = [SLIDE["title"], *["• " + b for b in SLIDE["bullets"]],
             "[a picture: a bar chart, its text drawn into the image] title " + SLIDE["chart_title"] + "; y axis 放电量（吉瓦时）, ticks 0 5 10 15 20; bars: "
             + ", ".join(f"{a} {b}" for a, b in SLIDE["bars"])]
    tex = {f.stem: f.read_text() for f in SRC.glob("*.tex")}
    plain = lambda t: norm(re.sub(r"\\[a-zA-Z]+\*?|[{}$]|\\", "", t)).replace("\\", "")
    for name, lines, src in (("report", report[3:-3], "report"), ("financials", fin[:2] + fin[-1:], "financials"),
                             ("formulas", form[1:2], "formulas"), ("scan", [s["title"], s["p1"], s["p2"], s["en"], s["contact"]], "scan-source"),
                             ("slide", [SLIDE["title"], *SLIDE["bullets"]], "slide")):
        body = plain(tex[src])
        for line in lines:
            line = line.replace("¹", "").replace("²", "")
            assert plain(line) in body or all(plain(x) in body for x in re.split(r"(?<=[。.])", line) if x.strip()), f"{name}: {line[:40]} not in {src}.tex"
    return {"report": "\n".join(report), "financials": "\n".join(fin), "formulas": "\n".join(form), "scan": "\n".join(scan), "slide": "\n".join(slide)}


def answer_key(inc: dict, bal: dict, report: Path) -> dict:
    # Report sentences, in reading order; the paragraph each starts.
    sentences, starts = [], []
    for _, paras in SECTIONS:
        for p in paras:
            starts.append(p[0].replace("{fn1}", "").replace("{fn2}", ""))
            sentences += [s.replace("{fn1}", "").replace("{fn2}", "") for s in p]
    body = "".join(sentences)
    assert "样" not in body + TITLE + SUBTITLE + "".join(FOOTNOTES.values()) and "稿" not in body, "the watermark's characters must not occur in the text"
    # Where the columns and the page break fall: the PDF's own text, column by column (A4 = 595 x 842 pt;
    # body from below the header to above the footnotes).
    c = columns(report)
    col_cross = straddler(sentences, c[(1, 0)], c[(1, 1)])
    page_cross = straddler(sentences, c[(1, 1)], c[(2, 0)])
    rest = [s for s in sentences if s not in (col_cross, page_cross)]
    srcs = source_texts(inc, bal)
    report_src, fin_src, form_src, scan_src, slide_src = (srcs[k] for k in ("report", "financials", "formulas", "scan", "slide"))
    s = SCAN
    for name, cells in (("income", inc), ("balance", bal)):
        flat = [v for row in cells.values() for v in row if v != "不适用"]
        assert len(flat) == len(set(flat)), f"every figure in the {name} table must be unique, for the placement checks"
    checks = [
        # report.pdf
        {"id": "D1", "file": "report", "kind": "order", "group": "text", "what": "阅读顺序：{} 段正文按原文顺序出现（左栏读完再读右栏，第 1 页读完再读第 2 页）".format(len(starts)),
         "starts": starts},
        {"id": "D2", "file": "report", "kind": "intact", "group": "text", "what": "跨栏的那句话没被拆开（从左栏底部接到右栏顶部）", "sentences": [col_cross]},
        {"id": "D3", "file": "report", "kind": "intact", "group": "text", "what": "页眉页脚和脚注没插进正文：跨页的那句话（第 1 页接第 2 页）完整", "sentences": [page_cross]},
        {"id": "D4", "file": "report", "kind": "watermark", "group": "text", "what": "水印「样稿 DRAFT」没有混进文字", "chars": ["样", "稿"], "latin": "DRAFT"},
        {"id": "D5", "file": "report", "kind": "intact", "group": "text", "what": "两条脚注（一条中文、一条英文）都在，一字不差", "sentences": list(FOOTNOTES.values())},
        {"id": "D6", "file": "report", "kind": "intact", "group": "text", "what": "其余 {} 句正文（中英文）一字不差".format(len(rest)), "sentences": rest},
        # financials.pdf: the cell, its row label, and how many cells to its right it sits
        {"id": "D7", "file": "financials", "kind": "cell", "group": "table", "what": "利润表：营业收入 × 2026 年第二季度 = " + inc["营业收入"][1],
         "row": "营业收入", "value": inc["营业收入"][1], "offset": 2},
        {"id": "D8", "file": "financials", "kind": "cell", "group": "table", "what": "利润表：研发费用 × 2025 年第三季度 = " + inc["研发费用"][3],
         "row": "研发费用", "value": inc["研发费用"][3], "offset": 4},
        {"id": "D9", "file": "financials", "kind": "cell", "group": "table", "what": "利润表：财务费用 × 2026 年第三季度 = " + inc["财务费用"][2] + "（负数，括号或负号都算）",
         "row": "财务费用", "value": inc["财务费用"][2], "offset": 3, "negative": True},
        {"id": "D10", "file": "financials", "kind": "cell", "group": "table", "what": "利润表：净利润 × 同比变动 = " + inc["净利润"][4],
         "row": "净利润", "value": inc["净利润"][4], "offset": 5},
        {"id": "D11", "file": "financials", "kind": "cell", "group": "table", "what": "资产负债表：应收账款 × 2026 年 9 月 30 日 = " + bal["应收账款"][0],
         "row": "应收账款", "value": bal["应收账款"][0], "offset": 1},
        {"id": "D12", "file": "financials", "kind": "cell", "group": "table", "what": "资产负债表：资产总计 × 2025 年 12 月 31 日 = " + bal["资产总计"][1],
         "row": "资产总计", "value": bal["资产总计"][1], "offset": 2},
        # formulas.pdf
        *[{"id": f"D{13 + i}", "file": "formulas", "kind": "formula", "group": "formula", "what": f"公式 ({i + 1}) 是 LaTeX，且和原式一样",
           "latex": latex, "variants": variants} for i, (_, latex, variants) in enumerate(FORMULAS)],
        # scan.pdf (no text layer)
        {"id": "D18", "file": "scan", "kind": "intact", "group": "scan", "what": "扫描件：标题一字不差", "sentences": [s["title"]]},
        {"id": "D19", "file": "scan", "kind": "intact", "group": "scan", "what": "扫描件：第一段（日期、合同编号）一字不差", "sentences": [s["p1"]]},
        {"id": "D20", "file": "scan", "kind": "cells", "group": "scan", "what": "扫描件表格：第二批的金额在第二批那一行的金额列，合计金额在合计那一行",
         "cells": [{"row": "第二批", "value": s["rows"][1][2], "offset": 2}, {"row": "合计", "value": s["total"], "offset": None}]},
        {"id": "D21", "file": "scan", "kind": "intact", "group": "scan", "what": "扫描件：英文那句（含邮箱）一字不差", "sentences": [s["en"]]},
        {"id": "D22", "file": "scan", "kind": "intact", "group": "scan", "what": "扫描件：联系人和电话一字不差", "sentences": [s["contact"]]},
        # slide.pdf
        {"id": "D23", "file": "slide", "kind": "intact", "group": "image", "what": "幻灯片：标题和两条要点（文字层）都在", "sentences": [SLIDE["title"], *SLIDE["bullets"]]},
        {"id": "D24", "file": "slide", "kind": "pairs", "group": "image", "what": "幻灯片里的图：4 个区域的数值都读出来了，并且和区域名在同一行（或表格同一行）",
         "pairs": [list(p) for p in SLIDE["bars"]]},
    ]
    return {
        "files": ["report", "financials", "formulas", "scan", "slide"],
        "groups": {"text": "排版和正文（report）", "table": "表格（financials）", "formula": "公式（formulas）", "scan": "扫描件 OCR（scan）",
                   "image": "图片里的字（slide）"},
        "checks": checks,
        # Every number in each source, as score_pdf.canon_num writes it: a number in an output that is not in its
        # own file's list was added by the conversion.
        "numbers": {"report": numbers(report_src), "financials": numbers(fin_src), "formulas": numbers(form_src),
                    "scan": numbers(scan_src), "slide": numbers(slide_src)},
        "text": {"report": report_src, "financials": fin_src, "formulas": form_src, "scan": scan_src, "slide": slide_src},
        "header_footer": [HEADER_L, HEADER_R, FOOTER.format(n=1), FOOTER.format(n=2)],
    }


if __name__ == "__main__":
    main()
