/**
 * Curated Role Workflow Stack pages (/for/ and /for/<role>/).
 *
 * Unlike /best/<scenario>/ (which compares competing tools for one single task),
 * each /for/<role>/ page combines 5 complementary, verified-SAFE skills across
 * a role's end-to-end workflow — linking out to each skill page and to the
 * corresponding /best/<scenario>/ deep comparison guide.
 *
 * Pure data + HTML builders live here; generate-role-pages.mjs enriches live
 * star counts from Supabase and writes dist/for/index.html + dist/for/<slug>/index.html.
 *
 * Test: node --test scripts/role-stacks.test.mjs
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import {
  SITE,
  analyticsTags,
  biAttrs,
  buildCompactFooter,
  buildStaticHeader,
  esc,
  starsK,
  trustBlock,
} from "./shared-utils.mjs";

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const readJson = (name) => JSON.parse(readFileSync(join(SCRIPTS_DIR, name), "utf-8"));

/** slug -> { en, zh } titles of the /best/ guides, so related links read as titles, not URL paths. */
const GUIDE_TITLES = (() => {
  const zh = readJson("scenario-zh.json");
  return new Map(readJson("scenario-keywords.json").map((sc) => [sc.slug, { en: sc.title, zh: zh[sc.slug]?.t || sc.title }]));
})();

/** A related-guide tag: the guide's own title in the page's language, falling back to its path. */
export function guideTag(slug) {
  const title = GUIDE_TITLES.get(slug);
  const href = `/best/${esc(slug)}/`;
  if (!title) return `<a href="${href}" class="bp-related-tag">${href}</a>`;
  return `<a href="${href}" class="bp-related-tag" ${biAttrs(title.en, title.zh)}>${esc(title.en)}</a>`;
}

const spanBi = (en, zh) => `<span ${biAttrs(en, zh)}>${esc(en)}</span>`;

export const FOR_PATH = "/for/";
export const ROLE_STACKS_MODIFIED = "2026-12-05";

export const ROLE_STACKS = [
  {
    slug: "content-creator",
    titleEn: "Best Claude Code & Codex Skills for Content Creators (2026)",
    titleZh: "2026 内容创作者必装 Claude Code & Codex 技能套装",
    shortEn: "Content Creator",
    shortZh: "内容创作者",
    taglineEn: "De-slop copy, generate editorial visuals, edit Remotion videos & build decks in one verified stack.",
    taglineZh: "一套经过安全审计的组合：去 AI 味写稿、生成配图、剪辑 Remotion 视频、做 PPT 与全网分发。",
    descriptionEn: "A 5-stage verified-SAFE Claude Code & Codex skill stack for content creators: Humanizer, Scenario Labs, HyperFrames + Remotion, Guizang PPT, and Last30Days.",
    blufEn: "Instead of installing 20 overlapping creator plugins, start with 5 complementary SAFE-graded skills that cover the entire publishing pipeline — from de-slopping prose to rendering video, slide decks, and trend research.",
    blufZh: "不必装一堆功能重叠的插件：这套 5 步组合全部通过 SAFE 安全扫描，直接覆盖写稿去 AI 味、配图、视频剪辑、PPT 生成到热点选题分发完整链路。",
    tone: "#10b981",
    steps: [
      {
        stageEn: "1. De-slop & Polish Copy",
        stageZh: "1. 去 AI 味与文案润色",
        repo: "blader/humanizer",
        fallbackStars: 76879,
        grade: "safe",
        whyEn: "Strips detectable AI clichés, inflated phrasing, and formulaic transitions from articles, scripts, and newsletters.",
        whyZh: "清除文章、视频脚本和 Newsletter 中的典型 AI 腔、空洞修饰与机械过渡。",
        guideSlug: "anti-slop",
        guideLabelEn: "Compare all Anti-Slop & Humanizer skills",
        guideLabelZh: "对比全部去 AI 味写作技能",
      },
      {
        stageEn: "2. Editorial Illustrations & Assets",
        stageZh: "2. 正文配图与视觉资产",
        repo: "helloianneo/ian-xiaohei-illustrations",
        fallbackStars: 13367,
        grade: "safe",
        whyEn: "Produces consistent 16:9 editorial illustrations with clean white backgrounds and sharp accent callouts for articles and thumbnails.",
        whyZh: "稳定输出风格统一的 16:9 白底手绘正文配图与封面图，适合公众号、博客和推文。",
        guideSlug: "image-generation",
        guideLabelEn: "Compare all Image Generation skills",
        guideLabelZh: "对比全部 AI 配图与生图技能",
      },
      {
        stageEn: "3. Footage Editing & Motion Video",
        stageZh: "3. 真人剪辑与代码动效视频",
        repo: "heygen-com/hyperframes",
        fallbackStars: 95844,
        grade: "safe",
        whyEn: "Edits real talking-head footage with HTML/CSS overlays and animations directly from Claude Code or Codex.",
        whyZh: "直接用 HTML/CSS 浮层与动画剪辑真人口播视频，一套流程跑通成片导出。",
        guideSlug: "claude-video-skills",
        guideLabelEn: "Compare all Claude Video & Remotion skills",
        guideLabelZh: "对比全部视频剪辑与 Remotion 技能",
      },
      {
        stageEn: "4. Editable HTML & PPTX Slide Decks",
        stageZh: "4. 高颜值演示文稿与 PPT",
        repo: "op7418/guizang-ppt-skill",
        fallbackStars: 30883,
        grade: "safe",
        whyEn: "Turns outlines or blog posts into polished, editable slide decks with structured visual hierarchy instead of walls of bullets.",
        whyZh: "把提纲或长文直接转成排版克制、可编辑的演示文稿，告别堆砌要点列表。",
        guideSlug: "ppt-presentation",
        guideLabelEn: "Compare all PPT & Slide skills",
        guideLabelZh: "对比全部 PPT 生成技能",
      },
      {
        stageEn: "5. Trend Research & Multi-Channel Reach",
        stageZh: "5. 热点选题与跨平台研究",
        repo: "mvanhorn/last30days-skill",
        fallbackStars: 80449,
        grade: "safe",
        whyEn: "Scans the last 30 days of live social conversations across X, Reddit, and Hacker News to surface high-signal angles before drafting.",
        whyZh: "在动笔前自动扫描近 30 天 X、Reddit、HN 热门讨论，直接提炼高共鸣选题角度。",
        guideSlug: "content-syndication",
        guideLabelEn: "Compare all Content Syndication skills",
        guideLabelZh: "对比全部内容分发与热点技能",
      },
    ],
    extraGuides: ["remotion-skills", "animation-skills", "content-writing"],
    faqs: [
      {
        qEn: "Which Claude Code skill should a content creator install first?",
        qZh: "内容创作者最应该先装哪一个 Claude Code Skill？",
        aEn: "Start with blader/humanizer for every draft you publish, then add heygen-com/hyperframes (or remotion-dev/skills for code-driven motion) if you produce video, or op7418/guizang-ppt-skill if you ship slide decks.",
        aZh: "文字创作者建议先装 blader/humanizer 把关每一篇成稿；做视频优先补 heygen-com/hyperframes（或 remotion-dev/skills）；做课件/演讲优先补 op7418/guizang-ppt-skill。",
      },
      {
        qEn: "Do these creator skills work in both Claude Code and OpenAI Codex?",
        qZh: "这套创作者技能在 Claude Code 和 OpenAI Codex 里都能用吗？",
        aEn: "Yes. All five repositories ship standard SKILL.md / CLI workflows that run in Claude Code and Codex CLI without vendor lock-in.",
        aZh: "可以。这 5 个仓库均采用开放的 SKILL.md 或 CLI 形态，Claude Code、Codex CLI 和 OpenClaw 均可直接使用。",
      },
      {
        qEn: "Are all 5 skills security-audited?",
        qZh: "这 5 个技能都经过安全审计了吗？",
        aEn: "Yes. Every repository in this stack carries a SAFE grade under our 44-rule SlowMist-based static security scan (zero credential harvesting or curl | sh backdoors detected).",
        aZh: "是的，套装内 5 个仓库均通过了基于慢雾分类法的 44 条静态安全规则扫描，评级为 SAFE。",
      },
    ],
  },
  {
    slug: "indie-hacker",
    titleEn: "Best Claude Code Skills for Indie Hackers & Founders (2026)",
    titleZh: "2026 独立开发者 / 创业者必装 Claude Code 技能套装",
    shortEn: "Founder & Indie Hacker",
    shortZh: "创业者 / 独立开发者",
    taglineEn: "Ship your MVP faster, eliminate generic AI UI, automate E2E QA, and capture organic search traffic.",
    taglineZh: "一人全栈闭环：高效开发迭代、消除 AI 模板脸、浏览器 E2E 回归测试、技术 SEO 与上线宣发。",
    descriptionEn: "A 5-stage verified-SAFE Claude Code & Codex skill stack for solo founders and indie hackers: 100x Engineer, Taste Skill, Playwright MCP, Claude SEO, and Agent-Reach.",
    blufEn: "Solo founders lose weeks bouncing between coding, ugly landing pages, broken deploys, and zero distribution. This 5-skill SAFE stack covers engineering execution, art direction, live browser QA, technical SEO, and launch distribution.",
    blufZh: "独立开发者最容易卡在「写完代码但页面很丑、上线后出 Bug、发完没人看」。这 5 个 SAFE 技能把工程执行、前端审美、自动化测试、技术 SEO 和全网获客串成一条闭环。",
    tone: "#f59e0b",
    steps: [
      {
        stageEn: "1. Disciplined Feature & MVP Shipping",
        stageZh: "1. 高杠杆工程执行与迭代",
        repo: "DeadInternetStudios/100x-engineer-skill",
        fallbackStars: 4257,
        grade: "safe",
        whyEn: "Enforces structured planning, tight diffs, and verification discipline so Claude Code ships production features without sprawling rewrites.",
        whyZh: "约束规划节奏、最小改动与自检验证，让 Claude Code 稳定交付生产级功能而不是乱改一通。",
        guideSlug: "vibe-coding",
        guideLabelEn: "Compare all Vibe Coding & Shipping skills",
        guideLabelZh: "对比全部 Vibe Coding 开发技能",
      },
      {
        stageEn: "2. Anti-Slop Landing Page & UI Taste",
        stageZh: "2. 摆脱 AI 模板脸的界面审美",
        repo: "Leonxlnx/taste-skill",
        fallbackStars: 125607,
        grade: "safe",
        whyEn: "Injects concrete art direction, typography hierarchy, and spacing discipline so landing pages convert like a funded startup.",
        whyZh: "直接注入字体层级、配色克制和留白规范，让落地页不再一眼看出默认 AI 紫蓝模板味。",
        guideSlug: "ai-design",
        guideLabelEn: "Compare all Frontend & UI Design skills",
        guideLabelZh: "对比全部前端与 UI 设计技能",
      },
      {
        stageEn: "3. Real Browser E2E & Signup QA",
        stageZh: "3. 真浏览器 E2E 与转化漏斗测试",
        repo: "microsoft/playwright-mcp",
        fallbackStars: 40460,
        grade: "safe",
        whyEn: "Lets your agent click through auth, checkout, and onboarding flows in real Chromium via accessibility snapshots before every release.",
        whyZh: "发版前让 Agent 通过无障碍树在真实 Chromium 中走一遍登录、付费和核心流程，提前拦住线上故障。",
        guideSlug: "browser-automation",
        guideLabelEn: "Compare Playwright MCP vs browser-use vs Stagehand",
        guideLabelZh: "对比 Playwright MCP、browser-use 与 Stagehand",
      },
      {
        stageEn: "4. Technical SEO & AI Search Growth",
        stageZh: "4. 技术 SEO 与 AI 搜索增长",
        repo: "AgriciDaniel/claude-seo",
        fallbackStars: 33700,
        grade: "safe",
        whyEn: "Bundles 29 SEO sub-skills for schema markup, meta hygiene, internal link audits, and GEO optimization inside your codebase.",
        whyZh: "内置 29 个 SEO 子技能，直接在代码仓库里做 Schema、Meta 体检、内链优化与 GEO 改造。",
        guideSlug: "seo-tools",
        guideLabelEn: "Compare all SEO MCP Servers & skills",
        guideLabelZh: "对比全部 SEO MCP 与增长技能",
      },
      {
        stageEn: "5. Launch Research & Distribution",
        stageZh: "5. 上线调研与跨平台传播",
        repo: "Panniantong/Agent-Reach",
        fallbackStars: 117191,
        grade: "safe",
        whyEn: "Gives your agent structured read/search access across X, Reddit, YouTube, and web channels to monitor launches and user feedback.",
        whyZh: "让 Agent 具备跨 X、Reddit、YouTube 等平台的检索与阅读能力，辅助上线监测与竞品追踪。",
        guideSlug: "content-syndication",
        guideLabelEn: "Compare all Distribution & Reach skills",
        guideLabelZh: "对比全部内容分发与社媒工具",
      },
    ],
    extraGuides: ["ppt-presentation", "code-review", "claude-code-hooks"],
    faqs: [
      {
        qEn: "How many skills should a solo founder install at once?",
        qZh: "独立开发者一次装几个 Skill 最合适？",
        aEn: "Keep your active stack to 4–5 non-overlapping skills. Too many skills bloat system context and cause conflicting instructions; this stack assigns exactly one SAFE skill per stage (ship, design, QA, SEO, distribution).",
        aZh: "建议控制在 4–5 个职责不重叠的 Skill。装太多会挤占上下文并引发指令冲突；本套装每个环节只配 1 个 SAFE 技能。",
      },
      {
        qEn: "Should I pick Playwright MCP or browser-use for startup QA?",
        qZh: "做产品回归测试该选 Playwright MCP 还是 browser-use？",
        aEn: "Use microsoft/playwright-mcp for deterministic CI/release QA because it reads the DOM accessibility tree without vision token burn; switch to browser-use only when automating unknown third-party web UIs.",
        aZh: "自家产品发版回归优先选 microsoft/playwright-mcp，基于无障碍树定位稳定且省 Token；需要操控陌生第三方网站时再选 browser-use。",
      },
      {
        qEn: "Does AgriciDaniel/claude-seo require paid API keys?",
        qZh: "AgriciDaniel/claude-seo 需要付费 API Key 吗？",
        aEn: "No. Its core technical SEO audits, schema checks, and on-page analysis run locally against your files and live URLs with zero mandatory paid API.",
        aZh: "不需要。核心的代码库 SEO 体检、Schema 检查和页面分析可直接在本地运行，无强制付费门槛。",
      },
    ],
  },
  {
    slug: "designer",
    titleEn: "Best Claude Code Skills for Frontend & UI Designers (2026)",
    titleZh: "2026 前端与 UI 设计师必装 Claude Code 技能套装",
    shortEn: "Frontend & UI Designer",
    shortZh: "前端与 UI 设计师",
    taglineEn: "Pair art direction, Figma context, GSAP motion, code de-slopping, and live visual QA in one design stack.",
    taglineZh: "打通审美规范、Figma 上下文读取、GSAP 动效、代码去 AI 味与真实浏览器视觉验收。",
    descriptionEn: "A 5-stage verified-SAFE Claude Code & Codex skill stack for frontend and UI designers: Taste Skill, Open Design + Figma MCP, GSAP Skills, Unslop, and Playwright MCP.",
    blufEn: "AI coding agents default to generic cards, flat gradients, and stiff transitions. This 5-skill SAFE stack gives Claude Code and Codex real taste rules, Figma tokens, GSAP choreography, layout de-slopping, and live screenshot verification.",
    blufZh: "默认状态下的 AI 写前端总爱堆砌紫色渐变和僵硬卡片。这套 5 步 SAFE 组合把艺术指导规范、Figma 设计稿上下文、GSAP 动效、视觉去噪与浏览器截图验收一次配齐。",
    tone: "#f43f5e",
    steps: [
      {
        stageEn: "1. Art Direction & Visual Taste Rules",
        stageZh: "1. 视觉审美与排版指导",
        repo: "Leonxlnx/taste-skill",
        fallbackStars: 125607,
        grade: "safe",
        whyEn: "Sets high-craft defaults for grids, typographic scale, color restraint, and component rhythm before the first line of JSX is written.",
        whyZh: "在写第一行 JSX 前先定好栅格、字阶、色彩克制和组件节奏，直接拉高视觉上限。",
        guideSlug: "anti-slop",
        guideLabelEn: "Compare all Taste & Anti-Slop skills",
        guideLabelZh: "对比全部审美与去 AI 味技能",
      },
      {
        stageEn: "2. Collaborative Design & Figma Context",
        stageZh: "2. 设计稿上下文与 Figma 联动",
        repo: "GLips/Figma-Context-MCP",
        fallbackStars: 16304,
        grade: "safe",
        whyEn: "Feeds structured Figma frame layouts, spacing tokens, and typography directly into Claude Code or Cursor for faithful 1:1 implementation.",
        whyZh: "将 Figma 图层结构、间距 Token 和字体直接喂给 Claude Code 或 Cursor，实现高保真还原。",
        guideSlug: "ai-design",
        guideLabelEn: "Compare all Claude Design & Figma skills",
        guideLabelZh: "对比全部 Claude Design 与 Figma 技能",
      },
      {
        stageEn: "3. Production Web Motion & Choreography",
        stageZh: "3. 生产级 Web 动效编排",
        repo: "greensock/gsap-skills",
        fallbackStars: 19542,
        grade: "safe",
        whyEn: "Official GSAP skills teaching agents scroll triggers, timelines, easing curves, and GPU-safe animations instead of janky CSS.",
        whyZh: "GSAP 官方出品的 AI 技能包，教会 Agent 正确使用时间轴、滚动触发和缓动曲线，告别生硬过渡。",
        guideSlug: "animation-skills",
        guideLabelEn: "Compare all Animation & Motion skills",
        guideLabelZh: "对比全部动画与动效技能",
      },
      {
        stageEn: "4. Strip AI Slop from Existing UI & Code",
        stageZh: "4. 清理存量界面与代码里的 AI 味",
        repo: "heydamir/unslop",
        fallbackStars: 26184,
        grade: "safe",
        whyEn: "Audits existing components and copy to remove redundant badges, filler borders, generic hero tropes, and over-engineered abstractions.",
        whyZh: "专门扫描并清理现有页面和代码里的冗余徽章、无效边框、套话文案和过度抽象。",
        guideSlug: "anti-slop",
        guideLabelEn: "See full Anti-Slop benchmark & alternatives",
        guideLabelZh: "查看去 AI 味完整对比与替代方案",
      },
      {
        stageEn: "5. Responsive Screenshot & Visual QA",
        stageZh: "5. 多端截图与交互视觉验收",
        repo: "microsoft/playwright-mcp",
        fallbackStars: 40460,
        grade: "safe",
        whyEn: "Inspects rendered desktop/mobile viewports, dark mode contrast, and interactive states in real Chromium right after edits.",
        whyZh: "改完代码立刻在真实浏览器检查桌面/移动端布局、暗黑模式对比度与交互状态。",
        guideSlug: "browser-automation",
        guideLabelEn: "Compare all Browser QA & Automation skills",
        guideLabelZh: "对比全部浏览器视觉 QA 技能",
      },
    ],
    extraGuides: ["3d-mcp", "image-generation", "remotion-skills"],
    faqs: [
      {
        qEn: "What is the difference between Leonxlnx/taste-skill and heydamir/unslop?",
        qZh: "Leonxlnx/taste-skill 和 heydamir/unslop 有什么区别？",
        aEn: "Use taste-skill upfront when designing new screens from scratch (art direction and layout systems); use unslop as a cleanup pass on existing PRs and generated UI to strip visual and code clutter.",
        aZh: "新建页面时前置使用 taste-skill 定调视觉系统；对已有页面或 PR 做精简去噪时用 unslop 做清理，两者正好前后配合。",
      },
      {
        qEn: "Do I need Figma Enterprise to use GLips/Figma-Context-MCP?",
        qZh: "使用 GLips/Figma-Context-MCP 需要 Figma 企业版吗？",
        aEn: "No. A standard Figma personal access token works with any file you have view access to. If you want a local-first AI design workspace without Figma, check nexu-io/open-design in our /best/ai-design/ guide.",
        aZh: "不需要，普通 Figma 个人 Access Token 即可读取你有查看权限的设计稿；如果不依赖 Figma，也可以在 /best/ai-design/ 里看本地优先的 nexu-io/open-design。",
      },
      {
        qEn: "What if I also build 3D scenes or Spline/Blender assets?",
        qZh: "如果我还需要做 3D 场景或 Blender 资产呢？",
        aEn: "Add a 3D MCP server from our /best/3d-mcp/ guide (Blender, Unity, and Godot MCP integrations) alongside GSAP for interactive WebGL and motion landing pages.",
        aZh: "可以搭配 /best/3d-mcp/ 里的 Blender / Unity / Godot MCP 工具，与 GSAP 一起构建交互式 3D 页面。",
      },
    ],
  },
  {
    slug: "researcher",
    titleEn: "Best Claude Code Skills for Researchers & Obsidian (2026)",
    titleZh: "2026 研究者与知识工作者必装 Claude Code 技能套装",
    shortEn: "Researcher & Knowledge Worker",
    shortZh: "研究者 / 知识工作者",
    taglineEn: "Ingest PDFs, YouTube talks, and web sources straight into a structured Obsidian second brain.",
    taglineZh: "打通文献与视频摄入、PDF 转 Markdown、Obsidian 双向链接知识库与全网深度检索。",
    descriptionEn: "A 5-stage verified-SAFE Claude Code & Codex skill stack for researchers: Summarize, Anthropic Skills (PDF/DOCX), Obsidian Skills, Claude-Obsidian, and Agent-Reach.",
    blufEn: "Research breaks down when PDFs, videos, bookmarks, and notes stay trapped in separate tabs. This 5-skill SAFE stack turns Claude Code into a local-first research pipeline that ingests any format directly into clean, linked Obsidian Markdown.",
    blufZh: "做调研最头疼的是论文 PDF、视频讲座、网页书签和笔记散落各处。这 5 个 SAFE 技能把 Claude Code 变成一套本地优先的研究流水线，直接沉淀进结构化的 Obsidian 知识库。",
    tone: "#14b8a6",
    steps: [
      {
        stageEn: "1. URL, YouTube & Podcast Digest",
        stageZh: "1. 网页、YouTube 与播客一键提炼",
        repo: "steipete/summarize",
        fallbackStars: 6898,
        grade: "safe",
        whyEn: "Points at any article URL, YouTube lecture, podcast, or local recording and extracts timestamped transcripts and clean structured summaries.",
        whyZh: "输入任意文章链接、YouTube 讲座或播客，快速输出带时间戳的转写与结构化摘要。",
        guideSlug: "summarization",
        guideLabelEn: "Compare all Summarization skills",
        guideLabelZh: "对比全部内容摘要技能",
      },
      {
        stageEn: "2. High-Accuracy PDF & Document Parsing",
        stageZh: "2. 高精度 PDF 与文档解析",
        repo: "anthropics/skills",
        fallbackStars: 204402,
        grade: "safe",
        whyEn: "Anthropic's official document skills (PDF, DOCX, XLSX, PPTX) extract tables, citations, and structured sections cleanly into Markdown.",
        whyZh: "Anthropic 官方文档技能集（PDF/DOCX/XLSX/PPTX），稳定抽取论文表格、引文与章节结构。",
        guideSlug: "document-parsing",
        guideLabelEn: "Compare all Document & PDF Parsing skills",
        guideLabelZh: "对比全部 PDF 与文档解析技能",
      },
      {
        stageEn: "3. Obsidian Vault Syntax & Canvas Fluency",
        stageZh: "3. Obsidian 原生语法与 Canvas 规范",
        repo: "obsidianmd/obsidian-skills",
        fallbackStars: 54013,
        grade: "safe",
        whyEn: "Official Obsidian skills so your agent writes valid wikilinks, YAML frontmatter, callouts, Bases, and JSON Canvas without breaking your vault.",
        whyZh: "Obsidian 官方技能，确保 Agent 严格遵守双链、Frontmatter、Callout、Bases 与 Canvas 规范。",
        guideSlug: "obsidian-second-brain",
        guideLabelEn: "Compare all Obsidian & Second Brain tools",
        guideLabelZh: "对比全部 Obsidian 第二大脑技能",
      },
      {
        stageEn: "4. Self-Organizing Second Brain Workflow",
        stageZh: "4. 知识库自动归档与关联",
        repo: "AgriciDaniel/claude-obsidian",
        fallbackStars: 16935,
        grade: "safe",
        whyEn: "Automates note tagging, cross-linking, daily synthesis, and topic indexing inside your local Obsidian vault using Claude Code.",
        whyZh: "在本地 Obsidian 仓库中自动完成标签归类、跨笔记关联、每日复盘与主题索引。",
        guideSlug: "obsidian-second-brain",
        guideLabelEn: "See full Obsidian MCP vs Plugin comparison",
        guideLabelZh: "查看 Obsidian MCP 与插件完整对比",
      },
      {
        stageEn: "5. Live Web & Community Source Discovery",
        stageZh: "5. 全网一手信源检索",
        repo: "Panniantong/Agent-Reach",
        fallbackStars: 117191,
        grade: "safe",
        whyEn: "Pulls live web pages, GitHub discussions, Reddit threads, and social posts so literature reviews include up-to-date field evidence.",
        whyZh: "实时抓取网页、GitHub 讨论与社区一手资料，让调研报告始终覆盖最新进展。",
        guideSlug: "knowledge-base",
        guideLabelEn: "Compare all LLM Wiki & Knowledge Base tools",
        guideLabelZh: "对比全部 LLM Wiki 与知识库工具",
      },
    ],
    extraGuides: ["ppt-presentation", "anti-slop", "local-llm"],
    faqs: [
      {
        qEn: "Does this researcher stack keep all notes local in plain Markdown?",
        qZh: "这套研究者工作流的所有笔记都保存在本地纯 Markdown 里吗？",
        aEn: "Yes. obsidianmd/obsidian-skills and AgriciDaniel/claude-obsidian operate directly on your local folder of plain .md files with zero proprietary database lock-in.",
        aZh: "是的。obsidianmd/obsidian-skills 与 AgriciDaniel/claude-obsidian 直接读写你本地的纯 .md 文件目录，没有任何私有云锁定。",
      },
      {
        qEn: "Can I use Claude Code inside the Obsidian app itself?",
        qZh: "可以直接在 Obsidian 软件里面调用 Claude Code 吗？",
        aEn: "Yes — if you prefer an embedded sidebar inside Obsidian rather than running Claude Code from your terminal, pair obsidian-skills with YishenTu/claudian (covered in /best/obsidian-second-brain/).",
        aZh: "可以。如果你更习惯在 Obsidian 侧边栏直接对话，而不是在终端运行，可以搭配 /best/obsidian-second-brain/ 里收录的 YishenTu/claudian 插件。",
      },
      {
        qEn: "What about converting arbitrary web pages or Office files to Markdown?",
        qZh: "除了 PDF，其他网页或 Office 文件怎么转 Markdown？",
        aEn: "Pair anthropics/skills with zcaceres/markdownify-mcp (see /best/document-parsing/) for one-command conversion from web pages, audio, PPTX, and spreadsheets into Markdown.",
        aZh: "可以在 /best/document-parsing/ 中加装 zcaceres/markdownify-mcp，一条命令将网页、音频、PPTX 和表格统一转成 Markdown。",
      },
    ],
  },
];

export function combinedInstallSnippet(role) {
  const lines = [
    `# ${role.shortEn} Starter Stack (${role.steps.length} verified SAFE skills)`,
    ...role.steps.flatMap((s, i) => [
      "",
      `# ${i + 1}. ${s.stageEn.replace(/^\d+\.\s*/, "")}`,
      `git clone https://github.com/${s.repo}.git ~/.claude/skills/${s.repo.split("/")[1]}`,
    ]),
  ];
  return lines.join("\n");
}

const ROLE_ICONS = {
  "content-creator": `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 10l4-2v8l-4-2M5 17h8a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2z"/>`,
  "indie-hacker": `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M13 10V3L4 14h7v7l9-11h-7z"/>`,
  designer: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15.232 5.232l3.536 3.536M4 20h4.5L19 9.5 14.5 5 4 15.5V20z"/>`,
  researcher: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z"/>`,
};

function roleIcon(slug, tone) {
  const path = ROLE_ICONS[slug] || ROLE_ICONS["indie-hacker"];
  return `<span class="rs-icon" style="background:${tone}1a;color:${tone};border:1px solid ${tone}33" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor">${path}</svg></span>`;
}

const ROLE_EXTRA_CSS = `<style>
  *,*::before,*::after{box-sizing:border-box}
  body.bp-body{background:var(--bp-bg);color:var(--bp-text);font-family:var(--bp-font);-webkit-font-smoothing:antialiased}
  .rs-main{max-width:940px;margin:0 auto;padding:24px 20px 56px}
  .rs-main .bp-breadcrumb span{color:var(--bp-text-secondary)}
  .rs-hero{position:relative;padding:30px 28px 26px;border-radius:16px;border:1px solid var(--bp-border);background:var(--bp-card-bg);margin:16px 0 28px;overflow:hidden}
  html.dark .rs-hero{background:linear-gradient(180deg,rgba(126,128,245,.07) 0%,var(--bp-card-bg) 72%)}
  .rs-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;background:var(--bp-badge-purple-bg);color:var(--bp-badge-purple-text);border:1px solid var(--bp-border-accent);margin-bottom:14px}
  .rs-pill--tone{background:color-mix(in srgb,var(--rs-tone) 9%,transparent);border-color:color-mix(in srgb,var(--rs-tone) 32%,transparent);color:color-mix(in srgb,var(--rs-tone) 55%,#000)}
  html.dark .rs-pill--tone{color:color-mix(in srgb,var(--rs-tone) 80%,#fff)}
  .rs-hero-top{display:flex;align-items:center;gap:12px;margin-bottom:14px}
  .rs-hero-top .rs-pill{margin:0;min-width:0}
  .rs-hero h1{font-size:clamp(26px,3.6vw,34px);line-height:1.2;letter-spacing:-0.02em;margin:0 0 12px;color:var(--bp-text)}
  .rs-hero p{font-size:15.5px;line-height:1.65;color:var(--bp-text-secondary);margin:0;max-width:740px}
  .rs-hero code,.rs-inline-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;padding:2px 6px;border-radius:6px;background:var(--bp-bg-alt);border:1px solid var(--bp-border);color:var(--bp-text)}
  .rs-section-title{font-size:19px;font-weight:700;letter-spacing:-0.01em;color:var(--bp-text);margin:0 0 14px}
  .rs-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:0 0 28px}
  .rs-hub-card{display:flex;flex-direction:column;justify-content:space-between;gap:16px;padding:22px;border-radius:16px;border:1px solid var(--bp-border);background:var(--bp-card-bg);text-decoration:none;color:var(--bp-text);transition:border-color .16s,transform .16s,box-shadow .16s}
  .rs-hub-card:hover{border-color:var(--bp-link);transform:translateY(-2px);box-shadow:0 10px 28px rgba(79,70,229,.12)}
  html.dark .rs-hub-card:hover{box-shadow:0 10px 28px rgba(0,0,0,.45)}
  .rs-hub-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}
  .rs-hub-head{display:flex;align-items:center;gap:12px}
  .rs-icon{width:40px;height:40px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
  .rs-hub-title{font-size:18px;font-weight:700;line-height:1.25;margin:0;color:var(--bp-text)}
  .rs-hub-card:hover .rs-hub-title{color:var(--bp-link)}
  .rs-hub-meta{display:flex;align-items:center;gap:8px;margin-top:3px;font-size:12px;color:var(--bp-text-secondary)}
  .rs-hub-desc{font-size:14px;line-height:1.6;color:var(--bp-text-secondary);margin:0}
  .rs-pills{display:flex;flex-wrap:wrap;gap:6px}
  .rs-repo-pill{font-size:11.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:3px 8px;border-radius:6px;background:var(--bp-bg-alt);border:1px solid var(--bp-border);color:var(--bp-text-secondary)}
  html.dark .rs-repo-pill{background:#0b0f1c;border-color:#262b3d;color:#cbd5e1}
  .rs-hub-cta{display:flex;align-items:center;justify-content:space-between;padding-top:12px;border-top:1px solid var(--bp-border);font-size:13px;font-weight:600;color:var(--bp-link)}
  .rs-pipeline{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:0 0 28px}
  .rs-pipe-step{padding:14px 13px;border-radius:12px;border:1px solid var(--bp-border);background:var(--bp-card-bg);display:flex;flex-direction:column;gap:5px;text-decoration:none;color:var(--bp-text);transition:border-color .15s,transform .15s}
  .rs-pipe-step:hover{border-color:var(--bp-link);transform:translateY(-1px)}
  .rs-pipe-num{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--bp-link)}
  .rs-pipe-name{font-size:13.5px;font-weight:700;line-height:1.35;color:var(--bp-text)}
  .rs-pipe-repo{font-size:11.5px;color:var(--bp-text-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .rs-step-card{padding:20px 22px;border-radius:14px;border:1px solid var(--bp-border);background:var(--bp-card-bg);margin-bottom:14px}
  .rs-step-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px}
  .rs-stage{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--bp-link)}
  .rs-badges{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .rs-safe{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;background:var(--bp-badge-green-bg);color:#047857}
  html.dark .rs-safe{color:var(--bp-badge-green-text)}
  .rs-stars{font-size:12px;font-weight:600;color:var(--bp-text-secondary);font-variant-numeric:tabular-nums}
  .rs-repo-link{font-size:19px;font-weight:700;color:var(--bp-text);text-decoration:none}
  .rs-repo-link:hover{color:var(--bp-link)}
  .rs-why{margin:8px 0 14px;font-size:14.5px;line-height:1.65;color:var(--bp-text-secondary)}
  .rs-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px}
  .rs-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:9px;font-size:13px;font-weight:600;text-decoration:none;border:1px solid var(--bp-border);color:var(--bp-text);background:var(--bp-bg-alt);transition:border-color .15s,color .15s,background .15s}
  .rs-btn:hover{border-color:var(--bp-link);color:var(--bp-link)}
  .rs-btn--primary{background:var(--bp-btn-bg);border-color:var(--bp-btn-bg);color:var(--bp-btn-text)}
  .rs-btn--primary:hover{opacity:.92;color:var(--bp-btn-text)}
  .rs-code-box{position:relative;border-radius:12px;border:1px solid var(--bp-border);background:var(--bp-code-bg);color:var(--bp-code-text);padding:16px 76px 16px 18px;overflow-x:auto;font-size:12.5px;line-height:1.7;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .rs-copy-btn{position:absolute;top:10px;right:10px;padding:5px 11px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:rgba(30,41,59,0.92);color:#f8fafc;font-size:12px;font-weight:600;cursor:pointer}
  .rs-copy-btn:hover{background:#4f46e5;border-color:#4f46e5}
  .rs-faq{border:1px solid var(--bp-border);border-radius:12px;background:var(--bp-card-bg);padding:16px 18px;margin-bottom:10px}
  .rs-faq summary{font-weight:700;font-size:15px;color:var(--bp-text);cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px}
  .rs-faq summary::after{content:"+";font-size:18px;font-weight:500;color:var(--bp-text-muted);line-height:1}
  .rs-faq[open] summary::after{content:"−"}
  .rs-faq p{margin:10px 0 0;font-size:14px;line-height:1.65;color:var(--bp-text-secondary)}
  .rs-center-cta{display:flex;justify-content:center;margin:8px 0 8px}
  @media (max-width:760px){.rs-grid{grid-template-columns:1fr}.rs-pipeline{grid-template-columns:1fr 1fr}.rs-hero{padding:22px 18px}}
</style>`;

const COPY_SCRIPT = `<script>
(function(){
  document.addEventListener('click',function(e){
    var b=e.target.closest('[data-copy-target]');
    if(!b)return;
    var el=document.getElementById(b.getAttribute('data-copy-target'));
    if(!el)return;
    navigator.clipboard&&navigator.clipboard.writeText(el.textContent||'').then(function(){
      var prev=b.textContent;
      b.textContent=document.documentElement.lang==='zh-CN'?'已复制':'Copied!';
      setTimeout(function(){b.textContent=prev},1600);
    });
  });
})();
</script>`;

/** Render one /for/<role>/ workflow stack page. `liveStats` maps lower(repo) -> { stars, security_grade }. */
export function rolePageHtml(role, liveStats = new Map()) {
  const path = `${FOR_PATH}${role.slug}/`;
  const url = `${SITE}${path}`;
  const year = new Date().getUTCFullYear();
  const snippet = combinedInstallSnippet(role);

  const enrichedSteps = role.steps.map((step) => {
    const live = liveStats.get(step.repo.toLowerCase());
    return {
      ...step,
      stars: live?.stars ?? step.fallbackStars,
      grade: (live?.security_grade || step.grade || "safe").toLowerCase(),
    };
  });

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: role.titleEn,
        description: role.descriptionEn,
        url,
        dateModified: ROLE_STACKS_MODIFIED,
        isPartOf: { "@type": "WebSite", name: "Agent Skills Hub", url: SITE },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "Browse by Role", item: `${SITE}${FOR_PATH}` },
          { "@type": "ListItem", position: 3, name: role.shortEn, item: url },
        ],
      },
      {
        "@type": "ItemList",
        name: `${role.shortEn} Starter Stack`,
        numberOfItems: enrichedSteps.length,
        itemListElement: enrichedSteps.map((s, idx) => ({
          "@type": "ListItem",
          position: idx + 1,
          name: s.repo,
          url: `${SITE}/skill/${s.repo}/`,
          description: s.whyEn,
        })),
      },
      {
        "@type": "FAQPage",
        mainEntity: role.faqs.map((f) => ({
          "@type": "Question",
          name: f.qEn,
          acceptedAnswer: { "@type": "Answer", text: f.aEn },
        })),
      },
    ],
  };

  const pipelineHtml = enrichedSteps
    .map(
      (s, i) => `<a href="#step-${i + 1}" class="rs-pipe-step">
        <span class="rs-pipe-num">Step ${i + 1}</span>
        <span class="rs-pipe-name" ${biAttrs(s.stageEn.replace(/^\d+\.\s*/, ""), s.stageZh.replace(/^\d+\.\s*/, ""))}>${esc(s.stageEn.replace(/^\d+\.\s*/, ""))}</span>
        <span class="rs-pipe-repo">${esc(s.repo.split("/")[1])}</span>
      </a>`,
    )
    .join("\n      ");

  const stepsHtml = enrichedSteps
    .map((s, i) => {
      const safeLabel = s.grade === "safe" ? "SAFE" : s.grade.toUpperCase();
      return `<article id="step-${i + 1}" class="rs-step-card">
        <div class="rs-step-head">
          <span class="rs-stage" ${biAttrs(s.stageEn, s.stageZh)}>${esc(s.stageEn)}</span>
          <div class="rs-badges">
            <span class="rs-safe">&#10003; ${esc(safeLabel)}</span>
            <span class="rs-stars">&#9733; ${esc(starsK(s.stars))}</span>
          </div>
        </div>
        <h3 style="margin:0"><a href="/skill/${esc(s.repo)}/" class="rs-repo-link">${esc(s.repo)}</a></h3>
        <p class="rs-why" ${biAttrs(s.whyEn, s.whyZh)}>${esc(s.whyEn)}</p>
        <div class="rs-actions">
          <a href="/skill/${esc(s.repo)}/" class="rs-btn rs-btn--primary" ${biAttrs("1-Click Install & Audit →", "一键安装与安全审计 →")}>1-Click Install &amp; Audit →</a>
          <a href="/best/${esc(s.guideSlug)}/" class="rs-btn" ${biAttrs(`${s.guideLabelEn} →`, `${s.guideLabelZh} →`)}>${esc(s.guideLabelEn)} →</a>
        </div>
      </article>`;
    })
    .join("\n      ");

  const otherRoles = ROLE_STACKS.filter((r) => r.slug !== role.slug)
    .map(
      (r) => `<a href="${FOR_PATH}${esc(r.slug)}/" class="bp-related-tag" ${biAttrs(`For ${r.shortEn}`, `${r.shortZh}套装`)}>For ${esc(r.shortEn)}</a>`,
    )
    .join("\n        ");

  const deepGuides = [...new Set([...role.steps.map((s) => s.guideSlug), ...role.extraGuides])]
    .map(guideTag)
    .join("\n        ");

  const faqsHtml = role.faqs
    .map(
      (f, idx) => `<details class="rs-faq"${idx === 0 ? " open" : ""}>
        <summary ${biAttrs(f.qEn, f.qZh)}>${esc(f.qEn)}</summary>
        <p ${biAttrs(f.aEn, f.aZh)}>${esc(f.aEn)}</p>
      </details>`,
    )
    .join("\n      ");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(role.titleEn)} | Agent Skills Hub</title>
  <meta name="description" content="${esc(role.descriptionEn)}" />
  <link rel="canonical" href="${esc(url)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(role.titleEn)}" />
  <meta property="og:description" content="${esc(role.descriptionEn)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:site_name" content="Agent Skills Hub" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(role.titleEn)}" />
  <meta name="twitter:description" content="${esc(role.descriptionEn)}" />
  <link rel="stylesheet" href="/best-pages.css" />
  ${ROLE_EXTRA_CSS}
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
${analyticsTags()}
</head>
<body class="bp-body">
  ${buildStaticHeader({ active: null, compare: true })}
  <main class="rs-main">
    <nav class="bp-breadcrumb" aria-label="Breadcrumb" style="padding-top:0;margin-bottom:4px">
      <a href="/" ${biAttrs("Home", "首页")}>Home</a>
      &rsaquo; <a href="/browse/?tab=role" ${biAttrs("Browse by Role", "按角色浏览")}>Browse by Role</a>
      &rsaquo; <a href="${FOR_PATH}" ${biAttrs("Role Stacks", "角色套装")}>Role Stacks</a>
      &rsaquo; ${spanBi(role.shortEn, role.shortZh)}
    </nav>

    <section class="rs-hero">
      <div class="rs-hero-top">
        ${roleIcon(role.slug, role.tone)}
        <div class="rs-pill rs-pill--tone" style="--rs-tone:${role.tone}" ${biAttrs(`Verified SAFE Workflow Stack · Updated ${ROLE_STACKS_MODIFIED}`, `SAFE 安全认证工作流套装 · 更新于 ${ROLE_STACKS_MODIFIED}`)}>Verified SAFE Workflow Stack · Updated ${ROLE_STACKS_MODIFIED}</div>
      </div>
      <h1 ${biAttrs(role.titleEn, role.titleZh)}>${esc(role.titleEn)}</h1>
      <p ${biAttrs(role.blufEn, role.blufZh)}>${esc(role.blufEn)}</p>
    </section>

    <section aria-labelledby="pipeline-heading">
      <h2 id="pipeline-heading" class="rs-section-title" ${biAttrs("End-to-End 5-Stage Workflow", "5 步端到端工作流")}>End-to-End 5-Stage Workflow</h2>
      <div class="rs-pipeline">
      ${pipelineHtml}
      </div>
    </section>

    <section aria-labelledby="stack-heading" style="margin-top:8px">
      <h2 id="stack-heading" class="rs-section-title" ${biAttrs("The 5-Skill Starter Pack (1 SAFE Pick per Stage)", "5 个核心技能明细（每步 1 个 SAFE 首选）")}>The 5-Skill Starter Pack (1 SAFE Pick per Stage)</h2>
      ${stepsHtml}
    </section>

    <section aria-labelledby="install-heading" style="margin-top:28px">
      <h2 id="install-heading" class="rs-section-title" ${biAttrs("Install the Full Stack in 30 Seconds", "30 秒一键安装整套技能")}>Install the Full Stack in 30 Seconds</h2>
      <p style="font-size:14px;color:var(--bp-text-secondary);margin:0 0 12px" ${biAttrs("Clone all 5 SAFE-graded skills into ~/.claude/skills/ (also works with Codex CLI & OpenClaw):", "将全部 5 个 SAFE 评级技能克隆到 ~/.claude/skills/（同样兼容 Codex CLI 与 OpenClaw）：")}>Clone all 5 SAFE-graded skills into <code class="rs-inline-code">~/.claude/skills/</code> (also works with Codex CLI &amp; OpenClaw):</p>
      <div class="rs-code-box">
        <button type="button" class="rs-copy-btn" data-copy-target="stack-install-cmd" ${biAttrs("Copy", "复制")}>Copy</button>
        <pre id="stack-install-cmd" style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere">${esc(snippet)}</pre>
      </div>
    </section>

    <section aria-labelledby="faq-heading" style="margin-top:32px">
      <h2 id="faq-heading" class="rs-section-title" ${biAttrs("Frequently Asked Questions", "常见问题")}>Frequently Asked Questions</h2>
      ${faqsHtml}
    </section>

    <section style="margin-top:32px">
      <h2 class="rs-section-title" style="font-size:17px" ${biAttrs("Dive Deeper into Single-Task /best/ Benchmarks", "按单点场景查看完整 /best/ 评测榜单")}>Dive Deeper into Single-Task /best/ Benchmarks</h2>
      <div class="bp-related">
        ${deepGuides}
      </div>
    </section>

    <section style="margin-top:24px">
      <h2 class="rs-section-title" style="font-size:17px" ${biAttrs("Explore Other Role Stacks", "查看其他角色套装")}>Explore Other Role Stacks</h2>
      <div class="bp-related">
        ${otherRoles}
        <a href="/browse/" class="bp-related-tag" ${biAttrs("Browse by use case, role, output & agent", "按场景、角色、交付物、Agent 浏览")}>Browse by use case, role, output &amp; agent</a>
      </div>
    </section>

    ${trustBlock("en")}
    ${buildCompactFooter(year)}
  </main>
  ${COPY_SCRIPT}
</body>
</html>`;
}

/** Render the /for/ hub page listing all 4 Role Workflow Stacks. */
export function roleHubHtml(liveStats = new Map()) {
  const url = `${SITE}${FOR_PATH}`;
  const year = new Date().getUTCFullYear();
  const titleEn = "Claude Code & Codex Skill Stacks by Role (2026)";
  const titleZh = "2026 按用户角色精选的 Claude Code & Codex 技能套装";
  const descEn = "Verified-SAFE 5-skill starter packs for Content Creators, Indie Hackers, Frontend Designers, and Researchers — ready to install in Claude Code and Codex.";

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: titleEn,
        description: descEn,
        url,
        dateModified: ROLE_STACKS_MODIFIED,
      },
      {
        "@type": "ItemList",
        name: "Role Workflow Stacks",
        numberOfItems: ROLE_STACKS.length,
        itemListElement: ROLE_STACKS.map((r, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: r.titleEn,
          url: `${SITE}${FOR_PATH}${r.slug}/`,
        })),
      },
    ],
  };

  const cardsHtml = ROLE_STACKS.map((r) => {
    const totalStars = r.steps.reduce((sum, s) => sum + (liveStats.get(s.repo.toLowerCase())?.stars ?? s.fallbackStars), 0);
    const stepPills = r.steps
      .map((s) => `<span class="rs-repo-pill">${esc(s.repo.split("/")[1])}</span>`)
      .join("\n        ");
    return `<a href="${FOR_PATH}${esc(r.slug)}/" class="rs-hub-card">
      <div>
        <div class="rs-hub-top">
          <div class="rs-hub-head">
            ${roleIcon(r.slug, r.tone)}
            <div>
              <h2 class="rs-hub-title" ${biAttrs(r.shortEn, r.shortZh)}>${esc(r.shortEn)}</h2>
              <div class="rs-hub-meta">
                <span class="rs-safe">&#10003; ${r.steps.length} SAFE</span>
                <span>&#9733; ${esc(starsK(totalStars))} combined</span>
              </div>
            </div>
          </div>
        </div>
        <p class="rs-hub-desc" ${biAttrs(r.taglineEn, r.taglineZh)}>${esc(r.taglineEn)}</p>
      </div>
      <div>
        <div class="rs-pills" style="margin-bottom:14px">
        ${stepPills}
        </div>
        <div class="rs-hub-cta">
          <span ${biAttrs("View 5-stage workflow & install block", "查看 5 步工作流与一键安装")}>View 5-stage workflow &amp; install block</span>
          <span aria-hidden="true">&rarr;</span>
        </div>
      </div>
    </a>`;
  }).join("\n      ");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(titleEn)} | Agent Skills Hub</title>
  <meta name="description" content="${esc(descEn)}" />
  <link rel="canonical" href="${esc(url)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(titleEn)}" />
  <meta property="og:description" content="${esc(descEn)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:site_name" content="Agent Skills Hub" />
  <link rel="stylesheet" href="/best-pages.css" />
  ${ROLE_EXTRA_CSS}
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
${analyticsTags()}
</head>
<body class="bp-body">
  ${buildStaticHeader({ active: null, compare: true })}
  <main class="rs-main">
    <nav class="bp-breadcrumb" aria-label="Breadcrumb" style="padding-top:0;margin-bottom:4px">
      <a href="/" ${biAttrs("Home", "首页")}>Home</a>
      &rsaquo; <a href="/browse/?tab=role" ${biAttrs("Browse", "浏览")}>Browse</a>
      &rsaquo; ${spanBi("Role Stacks", "角色套装")}
    </nav>

    <section class="rs-hero">
      <div class="rs-pill" ${biAttrs("Role Starter Packs · Zero Overlap", "角色一键套装 · 职责不重叠")}>Role Starter Packs · Zero Overlap</div>
      <h1 ${biAttrs(titleEn, titleZh)}>${esc(titleEn)}</h1>
      <p ${biAttrs("Each stack pairs 5 complementary, SAFE-audited skills across an end-to-end workflow — with a single copyable install block and links into our full /best/ benchmarks.", "每个套装把 5 个互补且通过 SAFE 安全审计的技能串成端到端工作流，附带一键安装命令，并直通对应 /best/ 深度评测榜。")}>Each stack pairs 5 complementary, SAFE-audited skills across an end-to-end workflow — with a single copyable install block and links into our full <code>/best/</code> benchmarks.</p>
    </section>

    <div class="rs-grid">
      ${cardsHtml}
    </div>

    <div class="rs-center-cta">
      <a href="/browse/" class="rs-btn rs-btn--primary" ${biAttrs("Browse by use case, role, output & agent →", "按场景、角色、交付物、Agent 浏览 →")}>Browse by use case, role, output &amp; agent →</a>
    </div>

    ${trustBlock("en")}
    ${buildCompactFooter(year)}
  </main>
</body>
</html>`;
}
