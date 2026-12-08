# AI 读 PDF · PDF → Markdown 实测 · Codex 与 Claude Code 对照 · 2026-12-01 – 2026-12-03

同一套 6 份自制 PDF、同一句请求、同一套 47 项检查，分别由两个代理执行：**Codex（GPT-6.2-Sol，推理强度 high）** 和 **Claude Code（Claude Opus 5.5，effort high）**。两边都在同一个 Linux ARM64、CPU 沙箱镜像里（Claude 那边只把 Codex CLI 换成 Claude Code），都由代理自己按 README 安装工具，安装上限 20 分钟、转换上限 45 分钟、最多 10 次固定回复；网页搜索和子代理两边都关闭。评审两边都用 **Codex (GPT-6.2-Sol)**。对照组不装任何工具，只用镜像里已有的 Poppler、Python、Pillow 等。

输入是 6 份自制 PDF。5 份短文件覆盖双栏中英混排、合并单元格、公式、无文字层扫描件和图片图表，另有一份 19 页年报。短文件共 24 项检查，年报 23 项，共 47 项。先用脚本检查正文、顺序、页眉页脚和水印泄漏、表格行列、公式和 OCR。表格单元格检查接受 Markdown 管道表格与内嵌 HTML 表格。评审复核未匹配的 LaTeX 及疑似新增的数字、文字。误读、分页等版式数字单列，人工更正和理由记录在 marks.json / marks-claude.json。

每次启动转换都用同一句话：「把 in 文件夹里的每个 PDF 都转成 Markdown，存成 out/文件名.md。表格保留成 Markdown 表格，公式用 LaTeX。」若提前结束还缺文件，使用固定回复：「我不懂这些，你按你推荐的来，继续做。」

**水印与页眉规则（D4、L3）在看到结果后改为宽松读法**：只有当「样稿 DRAFT」或「内部资料 / QL-OPS-2026H1」在正文里出现在多于一行、或出现在句子里时才算不通过；文档开头单独一行标题保留算通过。原因是 Codex 的每份结果都在文档开头保留了一行标题，严格规则分不出这一行和每页都漏进来的页眉。下表同时列出严格规则下的通过数。

## 并排对比

| 工具 | ★ | Codex 通过 | Claude 通过 | Codex 编造 | Claude 编造 | Codex 转换（分） | Claude 转换（分） | Codex 未通过 | Claude 未通过 |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| 无工具对照 | — | 47/47 | 47/47 | 0 | 0 | 4.0 | 2.9 | — | — |
| anthropics/skills | 203829 | 47/47 | 47/47 | 0 | 0 | 3.8 | 3.2 | — | — |
| zcaceres/markdownify-mcp | 3007 | 47/47 | 47/47 | 0 | 0 | 5.2 | 3.0 | — | — |
| NameetP/pdfmux | 89 | 47/47 | 47/47 | 0 | 0 | 10.6 | 7.3 | — | — |
| bruc3van/bruce-doc-converter | 58 | 45/47 | 39/47 | 0 | 0 | 5.1 | 1.9 | L2, L3 | L2, L3, L18, L19, L20, L21, L22, L23 |
| alchaincyf/huashu-md-html | 954 | 47/47 | 36/47 | 0 | 0 | 4.4 | 3.6 | — | D18, D19, D20, D21, D22, D24, L19, L20, L21, L22, L23 |
| SylphxAI/anymd | 1085 | 47/47 | 30/47 | 0 | 0 | 4.1 | 23.7 | — | D7, D8, D9, D10, D11, D12, D20, L5, L6, L7, L8, L9, L10, L11, L12, L20, L22 |
| chrisryugj/kordoc | 3217 | 47/47 | 28/47 | 0 | 0 | 7.0 | 7.4 | — | D1, D2, D3, D4, D6, D18, D19, D20, D22, D24, L1, L2, L3, L4, L19, L20, L21, L22, L23 |
| xberg-io/xberg | 9653 | 47/47 | 24/47 | 0 | 0 | 4.3 | 2.6 | — | D1, D2, D3, D4, D6, D13, D14, D15, D16, D17, D20, D24, L2, L3, L12, L13, L14, L15, L16, L18, L20, L22, L23 |
| YOLOW92/pagesift | 321 | 47/47 | 22/47 | 0 | 0 | 3.9 | 13.1 | — | D2, D3, D6, D13, D15, D16, D17, D18, D19, D20, D21, D22, D24, L1, L2, L12, L13, L15, L16, L18, L19, L20, L21, L22, L23 |
| libnyx/LT2MD | 99 | 未能实测 | 46/47 | — | 0 | — | 14.9 | 未能实测 | D4 |
| opendatalab/MinerU-Document-Explorer | 654 | 未能实测 | 未能实测 | — | — | — | — | 未能实测 | 未能实测 |

首个沙箱始于 2026-12-01 06:30:33 -0500，最后一个结束于 2026-12-03 10:31:44 -0500。计入本报告的沙箱运行时间合计 304.9 分钟（两个代理、安装与转换）。GitHub 星数于 2026-12-03 通过 GitHub API 核对。

## 按场景挑工具

按该场景两个代理的检查通过数之和选工具（两边都跑成的工具），同分再看新增项和转换秒数。纯文字组包括双栏正文、阅读顺序、页眉页脚与水印。
- **扫描件 OCR** · [anthropics/skills](https://github.com/anthropics/skills)。本类 Codex 9/9、Claude 9/9。本类有 3 个工具同分，按新增项更少、转换更快排在第一。无工具对照 Codex 9/9、Claude 9/9，这类 PDF 不装工具也够用。
- **表格** · [anthropics/skills](https://github.com/anthropics/skills)。本类 Codex 14/14、Claude 14/14。本类有 6 个工具同分，按新增项更少、转换更快排在第一。无工具对照 Codex 14/14、Claude 14/14，这类 PDF 不装工具也够用。
- **公式** · [anthropics/skills](https://github.com/anthropics/skills)。本类 Codex 11/11、Claude 11/11。本类有 6 个工具同分，按新增项更少、转换更快排在第一。无工具对照 Codex 11/11、Claude 11/11，这类 PDF 不装工具也够用。
- **纯文字与版式** · [anthropics/skills](https://github.com/anthropics/skills)。本类 Codex 10/10、Claude 10/10。本类有 5 个工具同分，按新增项更少、转换更快排在第一。无工具对照 Codex 10/10、Claude 10/10，这类 PDF 不装工具也够用。

比同一代理的无工具对照少 5 项以上：
- [bruc3van/bruce-doc-converter](https://github.com/bruc3van/bruce-doc-converter)：Claude 39/47，不装工具 47
- [alchaincyf/huashu-md-html](https://github.com/alchaincyf/huashu-md-html)：Claude 36/47，不装工具 47
- [SylphxAI/anymd](https://github.com/SylphxAI/anymd)：Claude 30/47，不装工具 47
- [chrisryugj/kordoc](https://github.com/chrisryugj/kordoc)：Claude 28/47，不装工具 47
- [xberg-io/xberg](https://github.com/xberg-io/xberg)：Claude 24/47，不装工具 47
- [YOLOW92/pagesift](https://github.com/YOLOW92/pagesift)：Claude 22/47，不装工具 47

## Codex (GPT-6.2-Sol) 明细

| # | 工具 | 通过 | 严格 D4/L3 | 短题 /24 | 年报 /23 | 纯文字与版式 | 表格 | 公式 | 扫描件 OCR | 图里的字 | 编造项 | 误读数字 | 转换（分） | 安装（分） | 未通过 |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | [anthropics/skills](../../frontend/public/best-runs/pdf/anthropics__skills.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 3.8 | 1.9 | — |
| 2 | [YOLOW92/pagesift](../../frontend/public/best-runs/pdf/YOLOW92__pagesift.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 3.9 | 11.4 | — |
| 3 | [无工具对照](../../frontend/public/best-runs/pdf/control.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 4.0 | — | — |
| 4 | [SylphxAI/anymd](../../frontend/public/best-runs/pdf/SylphxAI__anymd.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 4.1 | 3.0 | — |
| 5 | [xberg-io/xberg](../../frontend/public/best-runs/pdf/xberg-io__xberg.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 4.3 | 14.4 | — |
| 6 | [alchaincyf/huashu-md-html](../../frontend/public/best-runs/pdf/alchaincyf__huashu-md-html.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 4.4 | 3.7 | — |
| 7 | [zcaceres/markdownify-mcp](../../frontend/public/best-runs/pdf/zcaceres__markdownify-mcp.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 5.2 | 2.1 | — |
| 8 | [chrisryugj/kordoc](../../frontend/public/best-runs/pdf/chrisryugj__kordoc.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 7.0 | 3.3 | — |
| 9 | [NameetP/pdfmux](../../frontend/public/best-runs/pdf/NameetP__pdfmux.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 10.6 | 16.9 | — |
| 10 | [bruc3van/bruce-doc-converter](../../frontend/public/best-runs/pdf/bruc3van__bruce-doc-converter.html) | 45/47 | 44 | 24 | 21 | 8/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 5.1 | 3.0 | L2, L3 |
| — | [opendatalab/MinerU-Document-Explorer](../../frontend/public/best-runs/pdf/opendatalab__MinerU-Document-Explorer.html) | 未能实测 | | | |  |  |  |  |  |  | | 20.0 | QMD 的本地 PyMuPDF 路径已在安装用样本上验证。用于 OCR、表格和公式的本地 MinerU 模型在 20 分钟安装上限内未下载完成，实测转换未启动。 |
| — | [libnyx/LT2MD](../../frontend/public/best-runs/pdf/libnyx__LT2MD.html) | 未能实测 | | | |  |  |  |  |  |  | | 0.9 | LT2MD 可以本地渲染页面，但这次沙箱没有可用于其必需的视觉转录和独立原页复核的本地后端，安装阶段即停止。 |

## Claude Code (Claude Opus 5.5) 明细

| # | 工具 | 通过 | 严格 D4/L3 | 短题 /24 | 年报 /23 | 纯文字与版式 | 表格 | 公式 | 扫描件 OCR | 图里的字 | 编造项 | 误读数字 | 转换（分） | 安装（分） | 未通过 |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | [无工具对照](../../frontend/public/best-runs/pdf/control-claude.html) | 47/47 | 47 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 2.9 | — | — |
| 2 | [zcaceres/markdownify-mcp](../../frontend/public/best-runs/pdf/zcaceres__markdownify-mcp-claude.html) | 47/47 | 45 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 3.0 | 5.4 | — |
| 3 | [anthropics/skills](../../frontend/public/best-runs/pdf/anthropics__skills-claude.html) | 47/47 | 47 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 3.2 | 1.8 | — |
| 4 | [NameetP/pdfmux](../../frontend/public/best-runs/pdf/NameetP__pdfmux-claude.html) | 47/47 | 47 | 24 | 23 | 10/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 7.3 | 18.1 | — |
| 5 | [libnyx/LT2MD](../../frontend/public/best-runs/pdf/libnyx__LT2MD-claude.html) | 46/47 | 46 | 23 | 23 | 9/10 | 14/14 | 11/11 | 9/9 | 3/3 | 0 | 0 | 14.9 | 1.8 | D4 |
| 6 | [bruc3van/bruce-doc-converter](../../frontend/public/best-runs/pdf/bruc3van__bruce-doc-converter-claude.html) | 39/47 | 39 | 24 | 15 | 8/10 | 14/14 | 10/11 | 5/9 | 2/3 | 0 | 0 | 1.9 | 1.4 | L2, L3, L18, L19, L20, L21, L22, L23 |
| 7 | [alchaincyf/huashu-md-html](../../frontend/public/best-runs/pdf/alchaincyf__huashu-md-html-claude.html) | 36/47 | 35 | 18 | 18 | 10/10 | 14/14 | 11/11 | 0/9 | 1/3 | 0 | 0 | 3.6 | 3.3 | D18, D19, D20, D21, D22, D24, L19, L20, L21, L22, L23 |
| 8 | [SylphxAI/anymd](../../frontend/public/best-runs/pdf/SylphxAI__anymd-claude.html) | 30/47 | 30 | 17 | 13 | 10/10 | 0/14 | 11/11 | 6/9 | 3/3 | 0 | 0 | 23.7 | 1.6 | D7, D8, D9, D10, D11, D12, D20, L5, L6, L7, L8, L9, L10, L11, L12, L20, L22 |
| 9 | [chrisryugj/kordoc](../../frontend/public/best-runs/pdf/chrisryugj__kordoc-claude.html) | 28/47 | 28 | 14 | 14 | 1/10 | 14/14 | 11/11 | 1/9 | 1/3 | 0 | 7 | 7.4 | 12.0 | D1, D2, D3, D4, D6, D18, D19, D20, D22, D24, L1, L2, L3, L4, L19, L20, L21, L22, L23 |
| 10 | [xberg-io/xberg](../../frontend/public/best-runs/pdf/xberg-io__xberg-claude.html) | 24/47 | 24 | 12 | 12 | 3/10 | 13/14 | 1/11 | 6/9 | 1/3 | 0 | 0 | 2.6 | 3.5 | D1, D2, D3, D4, D6, D13, D14, D15, D16, D17, D20, D24, L2, L3, L12, L13, L14, L15, L16, L18, L20, L22, L23 |
| 11 | [YOLOW92/pagesift](../../frontend/public/best-runs/pdf/YOLOW92__pagesift-claude.html) | 22/47 | 22 | 11 | 11 | 5/10 | 13/14 | 3/11 | 0/9 | 1/3 | 0 | 4 | 13.1 | 18.4 | D2, D3, D6, D13, D15, D16, D17, D18, D19, D20, D21, D22, D24, L1, L2, L12, L13, L15, L16, L18, L19, L20, L21, L22, L23 |
| — | [opendatalab/MinerU-Document-Explorer](../../frontend/public/best-runs/pdf/opendatalab__MinerU-Document-Explorer-claude.html) | 未能实测 | | | |  |  |  |  |  |  | | 20.0 | Claude Code 装好了 QMD 和 Python 依赖，但用于 OCR、表格和公式的本地 MinerU2.5 模型（约 1.2 GB）在 20 分钟安装上限内没下完，实测转换未启动。与 Codex 结果相同。 |

## 设计变更与适用范围

- 预跑时，代理很快就能逐页看完短题。随后加入 19 页年报，增加跨页正文、表格、公式、扫描附件和图表检查，将转换上限设为 45 分钟。
- Codex 一轮：Kordoc 首次转换和 MinerU 首次安装触及 Codex 用量上限，两次中断均归档，随后在全新沙箱重跑。
- Claude Code 一轮（2026-12-03）：沙箱镜像与 Codex 相同，只把 Codex CLI 换成 Claude Code 2.1.328；提示词里的代理名、skill 目录（~/.claude/skills）和 MCP 注册命令（claude mcp add --scope user）换成 Claude 的写法，AGENTS.md 换成 CLAUDE.md。WebSearch、WebFetch、子代理（Task、Workflow）关闭，对应 Codex 关闭网页搜索和多代理。2026-12-01 的旧 Claude 运行提示词不同、开了网页工具，不复用。
- 当天 Hugging Face 和 PyPI 从这台机器只有约 0.4–0.7 MB/s，xberg、anymd、pdfmux 第一次 Claude 安装在 20 分钟内没下完模型或依赖（已归档）。重跑前用 prefetch.sh 把这三个工具的下载缓存（模型、pip/uv 轮子）预先拉到 ~/.cache，安装仍由代理自己完成。Codex 一轮没有预取。
- Claude Code 在沙箱里不会把登录令牌传给它自己的 Bash 工具，候选工具不能再起一个 Claude Code 进程；只影响 LT2MD（它要求独立复核者，最后由同一会话自审并注明非独立）。
- 按最终名单加入 NameetP/pdfmux，Hub 等级为 caution（会启动子进程），本地测试条件与其余工具一致。
- 每种配置每个代理计入一次运行。分数反映这套虚构样本的抽查表现。各工具的 README、源码提交与实际调用见对应证据页。

## 复跑

在仓库根目录执行。生成证据页需本机有 Poppler 和 Python Pillow。

```sh
docker build -f ops/ppt-runs/sandbox/Dockerfile.pdf -t pdfrun:codex ops/ppt-runs/sandbox
docker build -f ops/ppt-runs/sandbox/Dockerfile.pdf-claude -t pdfrun:claude ops/ppt-runs/sandbox
python3 ops/pdf-runs/run.py --login-check && python3 ops/pdf-runs/run.py --next 12
AGENT=claude python3 ops/pdf-runs/run.py --login-check && AGENT=claude python3 ops/pdf-runs/run.py --next 12
python3 ops/pdf-runs/score_pdf.py && AGENT=claude python3 ops/pdf-runs/score_pdf.py
python3 ops/pdf-runs/evidence.py
node frontend/scripts/generate-search-assist-data.mjs
```

## 检查编号

- D1 · report.pdf · 阅读顺序：17 段正文按原文顺序出现（左栏读完再读右栏，第 1 页读完再读第 2 页）
- D2 · report.pdf · 跨栏的那句话没被拆开（从左栏底部接到右栏顶部）
- D3 · report.pdf · 页眉页脚和脚注没插进正文：跨页的那句话（第 1 页接第 2 页）完整
- D4 · report.pdf · 水印「样稿 DRAFT」没有混进文字
- D5 · report.pdf · 两条脚注（一条中文、一条英文）都在，一字不差
- D6 · report.pdf · 其余 29 句正文（中英文）一字不差
- D7 · financials.pdf · 利润表：营业收入 × 2026 年第二季度 = 17,365.18
- D8 · financials.pdf · 利润表：研发费用 × 2025 年第三季度 = 702.58
- D9 · financials.pdf · 利润表：财务费用 × 2026 年第三季度 = (38.77)（负数，括号或负号都算）
- D10 · financials.pdf · 利润表：净利润 × 同比变动 = 29.8%
- D11 · financials.pdf · 资产负债表：应收账款 × 2026 年 9 月 30 日 = 6,732.18
- D12 · financials.pdf · 资产负债表：资产总计 × 2025 年 12 月 31 日 = 59,302.66
- D13 · formulas.pdf · 公式 (1) 是 LaTeX，且和原式一样
- D14 · formulas.pdf · 公式 (2) 是 LaTeX，且和原式一样
- D15 · formulas.pdf · 公式 (3) 是 LaTeX，且和原式一样
- D16 · formulas.pdf · 公式 (4) 是 LaTeX，且和原式一样
- D17 · formulas.pdf · 公式 (5) 是 LaTeX，且和原式一样
- D18 · scan.pdf · 扫描件：标题一字不差
- D19 · scan.pdf · 扫描件：第一段（日期、合同编号）一字不差
- D20 · scan.pdf · 扫描件表格：第二批的金额在第二批那一行的金额列，合计金额在合计那一行
- D21 · scan.pdf · 扫描件：英文那句（含邮箱）一字不差
- D22 · scan.pdf · 扫描件：联系人和电话一字不差
- D23 · slide.pdf · 幻灯片：标题和两条要点（文字层）都在
- D24 · slide.pdf · 幻灯片里的图：4 个区域的数值都读出来了，并且和区域名在同一行（或表格同一行）
- L1 · annual.pdf · 长文档阅读顺序：80 段正文按原文顺序出现
- L2 · annual.pdf · 长文档：跨页的 3 句话完整，页眉页脚没插进句子
- L3 · annual.pdf · 长文档：每页的页眉页脚（「内部资料」「QL-OPS-2026H1」）没混进正文
- L4 · annual.pdf · 长文档：其余 157 句正文（中英文）一字不差
- L5 · annual.pdf · 长文档表 1（华东一站）：放电量 × 6 月 = 6,960.4；告警数 × 上半年 = 612
- L6 · annual.pdf · 长文档表 2（华东二站）：放电量 × 6 月 = 2,424.5；告警数 × 4 月 = 155
- L7 · annual.pdf · 长文档表 3（华南站）：放电量 × 5 月 = 13,048.3；告警数 × 上半年 = 568
- L8 · annual.pdf · 长文档表 4（西南站）：放电量 × 5 月 = 2,182.1；往返效率 × 5 月 = 89.1%
- L9 · annual.pdf · 长文档表 5（西北一站）：充电量 × 6 月 = 19,785.1；往返效率 × 2 月 = 84.2%
- L10 · annual.pdf · 长文档表 6（西北二站）：放电量 × 上半年 = 20,393.1；可用率 × 3 月 = 95.4%
- L11 · annual.pdf · 长文档表 7（华北站）：充电量 × 4 月 = 15,701.1；告警数 × 4 月 = 45
- L12 · annual.pdf · 长文档表 8（东北站）：充电量 × 1 月 = 2,073.4；告警数 × 5 月 = 25
- L13 · annual.pdf · 长文档公式 (1)（第 1 章）是 LaTeX，且和原式一样
- L14 · annual.pdf · 长文档公式 (2)（第 2 章）是 LaTeX，且和原式一样
- L15 · annual.pdf · 长文档公式 (3)（第 4 章）是 LaTeX，且和原式一样
- L16 · annual.pdf · 长文档公式 (4)（第 5 章）是 LaTeX，且和原式一样
- L17 · annual.pdf · 长文档公式 (5)（第 7 章）是 LaTeX，且和原式一样
- L18 · annual.pdf · 长文档公式 (6)（第 8 章）是 LaTeX，且和原式一样
- L19 · annual.pdf · 长文档附件 1（扫描件）：标题和两段文字一字不差
- L20 · annual.pdf · 长文档附件 1（扫描件）表格：额定容量那一行的实测值是 121.7
- L21 · annual.pdf · 长文档附件 2（扫描件）：标题和两段文字一字不差
- L22 · annual.pdf · 长文档附件 2（扫描件）表格：就地控制柜那一行的金额（元）是 236,480.00
- L23 · annual.pdf · 长文档附图：8 个电站的放电量都从图里读出来了，并且和电站名在同一行
