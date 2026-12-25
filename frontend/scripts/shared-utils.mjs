/**
 * Shared utilities for build-time page generators.
 * Used by: generate-skill-pages.mjs, generate-scenario-pages.mjs
 */

import { HOW_WE_GRADE_PATH, RULE_COUNT } from "../src/lib/howWeGradeMeta.mjs";
import { isFeaturedRepo } from "./featured-repos.mjs";
import { withoutCloneCampaigns } from "./clone-campaigns.mjs";
import { withAuditDate } from "./audit-meta.mjs";
import { cacheWriter, cachedRows, readCached } from "./build-cache.mjs";

export const SUPABASE_URL = "https://vknzzecmzsfmohglpfgm.supabase.co";
export const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZrbnp6ZWNtenNmbW9oZ2xwZmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI4MDQ3MzIsImV4cCI6MjA4ODM4MDczMn0.zFAGZH-lDcL-GwyMkR-9sSV8pJToVzomsJ_fuXZIoDo";
export const SITE = "https://agentskillshub.top";

export const CATEGORY_LABELS = {
  "mcp-server": "MCP Server",
  "claude-skill": "Claude Skill",
  "codex-skill": "Codex Skill",
  "agent-tool": "Agent Tool",
  "ai-skill": "AI Skill",
  "llm-plugin": "LLM Plugin",
  "youmind-plugin": "YouMind Plugin",
  "education": "Education",
  uncategorized: "AI Tool",
};

/** Chinese badge text; product names (Claude Skill, Codex Skill) stay as-is,
 *  the rest follows the wording the SPA uses. */
export const CATEGORY_LABELS_ZH = {
  "mcp-server": "MCP 服务器",
  "claude-skill": "Claude Skill",
  "codex-skill": "Codex Skill",
  "agent-tool": "Agent 工具",
  "ai-skill": "AI Skill",
  "llm-plugin": "LLM 插件",
  "youmind-plugin": "YouMind 插件",
  "education": "教育",
  uncategorized: "AI 工具",
};

export function esc(s) {
  if (!s) return "";
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function starsK(n) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/* ── Bilingual (zh/en) helpers for full-static SEO pages ──────────────────────
 * Static pages can't use the React i18n runtime, so they ship BOTH languages in
 * `data-en` / `data-zh` attributes and the header's toggle script swaps
 * `textContent`. Default visible text = English (html starts lang="en"). */

/** Attribute pair to drop onto an element whose inner text is the English copy:
 *  `<h2 ${biAttrs("Comparison", "对比")}>Comparison</h2>` */
export function biAttrs(en, zh) {
  return `data-en="${esc(en)}" data-zh="${esc(zh)}"`;
}

/** Self-contained bilingual element. `biSpan("Home", "首页")` →
 *  `<span data-en="Home" data-zh="首页">Home</span>`. Pass `tag`/`attrs` for
 *  headings, links, buttons, etc. */
export function biSpan(en, zh, { tag = "span", attrs = "" } = {}) {
  const a = attrs ? attrs + " " : "";
  return `<${tag} ${a}${biAttrs(en, zh)}>${esc(en)}</${tag}>`;
}

const ICON_GITHUB = `<svg style="width:16px;height:16px" fill="currentColor" viewBox="0 0 24 24"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>`;
const ICON_X = `<svg style="width:14px;height:14px" fill="currentColor" viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`;
const ICON_MOON = `<svg id="theme-icon-light" style="width:16px;height:16px" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>`;
const ICON_SUN = `<svg id="theme-icon-dark" style="width:16px;height:16px;display:none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>`;

/* Saved theme + language for full-static pages. It runs right after the header,
 * BEFORE the rest of the body is parsed, so the text swap has to run again on
 * DOMContentLoaded. Without that the page recorded "zh" (button showed EN) while
 * every node below the header stayed English, and the first click on the toggle
 * switched to English — Chinese took two clicks (reported 2026-09-27). */
const PREFS_SCRIPT = `<script>
    (function(){
      var root=document.documentElement;
      function saved(k){try{return localStorage.getItem(k)}catch(e){return null}}
      function store(k,v){try{localStorage.setItem(k,v)}catch(e){}}
      function show(id,on){var el=document.getElementById(id);if(el)el.style.display=on?'block':'none'}
      function applyTheme(dark){root.classList.toggle('dark',dark);show('theme-icon-light',!dark);show('theme-icon-dark',dark)}
      function currentLang(){return root.lang==='zh-CN'?'zh':'en'}
      function applyLang(l){
        root.lang=l==='zh'?'zh-CN':'en';
        var b=document.getElementById('lang-toggle');
        if(b)b.textContent=l==='zh'?'EN':'中文';
        document.querySelectorAll('[data-zh]').forEach(function(el){
          var v=el.getAttribute(l==='zh'?'data-zh':'data-en');
          if(v!==null)el.textContent=v;
        });
      }
      window.__bpToggleTheme=function(){var d=!root.classList.contains('dark');store('theme',d?'dark':'light');applyTheme(d)};
      // A page with a Chinese twin (/best/<slug>/zh/, hreflang links in the head) has a
      // fixed language per URL: the twin always shows Chinese, and the toggle goes to the
      // other URL instead of swapping text in place (2026-10-14).
      function twin(l){var e=document.querySelector('link[rel="alternate"][hreflang="'+l+'"]');return e?e.href:null}
      var pageZh=root.lang==='zh-CN';
      window.__bpToggleLang=function(){var l=currentLang()==='zh'?'en':'zh';store('lang',l);var t=twin(l);if(t&&t!==location.href.split('#')[0]){location.href=t;return}applyLang(l)};
      applyTheme(saved('theme')!=='light');
      var s=saved('lang');
      applyLang(pageZh&&twin('en')?'zh':(s==='zh'||s==='en'?s:(navigator.language&&navigator.language.toLowerCase().indexOf('zh')===0?'zh':'en')));
      document.addEventListener('DOMContentLoaded',function(){applyLang(currentLang())});
    })();
  </script>`;

function navLink(href, en, zh, isActive) {
  const cls = `bp-nav-link${isActive ? " bp-nav-link--active" : ""}`;
  return `<a href="${href}" class="${cls}" ${biAttrs(en, zh)}>${en}</a>`;
}

/* Phones hide the label (.bp-nav-label in best-pages.css); aria-label keeps the
 * link named when only the icon shows. */
function externalNavLink(href, icon, label) {
  return `<a href="${href}" target="_blank" rel="noopener noreferrer" class="bp-nav-link" aria-label="${label}" style="display:flex;align-items:center;gap:4px">
          ${icon}
          <span class="bp-nav-label">${label}</span>
        </a>`;
}

/** Shared bilingual page chrome (header + dark-mode + language toggle + the
 *  saved-prefs script). Every full-static generator uses this one copy, so the
 *  language button behaves the same on every page.
 *  `active` ∈ {"home","best","compare",null} highlights the matching nav link;
 *  `compare` / `x` add the Compare and X links that some sections show. */
export function buildStaticHeader({ active = null, compare = false, x = false } = {}) {
  const links = [
    navLink("/", "Home", "首页", active === "home"),
    compare ? navLink("/compare/", "Compare", "对比", active === "compare") : "",
    navLink("/best/", "Best Tools", "最佳工具", active === "best"),
    externalNavLink("https://github.com/ZhuYansen/agent-skills-hub", ICON_GITHUB, "GitHub"),
    x ? externalNavLink("https://x.com/GoSailGlobal", ICON_X, "X") : "",
  ].filter(Boolean);
  return `<header id="site-header" class="bp-header">
    <div class="bp-header-inner">
      <a href="/" style="display:flex;align-items:center;gap:8px;text-decoration:none">
        <img src="/favicon.svg" alt="" width="24" height="24" style="width:24px;height:24px" />
        <span class="bp-brand">Agent Skills Hub</span>
      </a>
      <nav class="bp-nav-links">
        ${links.join("\n        ")}
        <span style="color:var(--bp-border);font-size:16px">|</span>
        <button id="theme-toggle" onclick="window.__bpToggleTheme()" class="bp-icon-btn" title="Toggle dark mode" style="display:flex;align-items:center">
          ${ICON_MOON}
          ${ICON_SUN}
        </button>
        <button id="lang-toggle" onclick="window.__bpToggleLang()" class="bp-icon-btn" style="font-size:12px;font-weight:600">中文</button>
      </nav>
    </div>
  </header>
  ${PREFS_SCRIPT}`;
}

/** Compact footer for standalone static pages (/for/, /browse/): section links and the
 *  operator line. It reads the --bp-* tokens, so the page must link best-pages.css. */
export function buildCompactFooter(year = new Date().getFullYear()) {
  const link = (href, en, zh) => `<a href="${href}" style="color:var(--bp-text-secondary);text-decoration:none" ${biAttrs(en, zh)}>${en}</a>`;
  return `<footer style="margin-top:48px;padding:24px 0;border-top:1px solid var(--bp-border);text-align:center;font-size:13px;color:var(--bp-text-secondary)">
      <div style="display:flex;justify-content:center;gap:16px;flex-wrap:wrap;margin-bottom:8px">
        ${link("/browse/", "Browse Explorer", "多维探索")}
        ${link("/for/", "Role Stacks", "角色套装")}
        ${link("/best/", "Best Tools", "最佳工具")}
        ${link("/compare/", "Comparisons", "对比")}
        ${link("/how-we-grade/", "Security Grading", "安全评级")}
        ${link("/about/", "About", "关于")}
        <a href="https://github.com/ZhuYansen/agent-skills-hub" style="color:var(--bp-text-secondary);text-decoration:none">GitHub</a>
      </div>
      <p style="margin:0">&copy; ${year} Agent Skills Hub, operated by GoSailGlobal LLC. Open-source project.</p>
    </footer>`;
}

export function formatDate(iso) {
  if (!iso) return "";
  return iso.split("T")[0];
}

/** Strip Markdown syntax → plain text (no external deps) */
export function stripMarkdown(md) {
  if (!md) return "";
  return md
    .replace(/```[\s\S]*?```/g, "")            // fenced code blocks
    .replace(/`[^`\n]+`/g, "")                 // inline code
    .replace(/^#{1,6}\s+/gm, "")               // headings
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "")    // images
    .replace(/\[([^\]]*)\]\([^)]+\)/g, "$1")   // links → text
    .replace(/^\s*[-*+]\s+/gm, "")             // unordered list markers
    .replace(/^\s*\d+\.\s+/gm, "")             // ordered list markers
    .replace(/\|[^\n]*\|/g, "")                // table rows
    .replace(/<[^>]+>/g, "")                    // HTML tags
    .replace(/-{3,}/g, "")                      // horizontal rules
    .replace(/[*_~`>]/g, "")                    // bold/italic/strike markers
    .replace(/\n{2,}/g, " ")                    // collapse newlines
    .replace(/\s+/g, " ")                       // normalize whitespace
    .trim();
}

/** Truncate text to ~maxLen chars at word/sentence boundary */
export function truncate(text, maxLen = 600) {
  if (!text || text.length <= maxLen) return text || "";
  const sub = text.slice(0, maxLen);
  const sentEnd = sub.lastIndexOf(". ");
  if (sentEnd > maxLen * 0.5) return sub.slice(0, sentEnd + 1);
  const wordEnd = sub.lastIndexOf(" ");
  return wordEnd > 0 ? sub.slice(0, wordEnd) + "..." : sub + "...";
}

export function parseJsonArray(s) {
  if (!s) return [];
  try {
    const arr = JSON.parse(s);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

/**
 * Analytics snippet for hand-built static templates.
 *
 * 2026-07-29: an audit of every generated page type found GA missing from the
 * ones that build their own <head> instead of borrowing index.html's asset
 * tags — including /best/ scenario pages, which earn 73% of all site clicks
 * (315 of 434 in 28 days). Those sessions were invisible in GA entirely: no
 * pageviews, no conversion events. The GA-vs-Plausible gap we had been
 * writing off as bot noise was substantially this.
 *
 * Every static template must emit this. Keep the property ID in sync with
 * index.html.
 */
export const GA_MEASUREMENT_ID = "G-0F5GCX6MCV";

// Microsoft Clarity (session recordings + heatmaps). 2026-08-03: analyticsTags()
// shipped GA+Plausible but not Clarity, so /author/ pages stayed invisible to
// the UX-friction dashboard — the same "half a source of truth" mistake as
// scar #27, one layer down. All three tools now live here, together.
const CLARITY_SNIPPET = `<script type="text/javascript">(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window, document, "clarity", "script", "wh16g932g8");</script>`;

// Trust / methodology block — the E-E-A-T signal Google's rater guidelines
// (§3.4, p27) tell evaluators to look for on pages that make trust claims:
// "what the website says about itself", "what others say" (independent
// research), and "who is responsible". The Lowest-quality criterion (p30) is a
// page requiring trust that has NO information about who is responsible or how
// a claim was reached. Every skill and security-scenario page makes a security
// claim; before this, the methodology behind that claim lived only on /about/.
//
// Wording is lifted verbatim from index.html / /about/ so the claim is
// identical everywhere — one source of truth, no drift. Bilingual via the
// data-en/data-zh toggle every static page already ships.
export function trustBlock(lang = "en") {
  const b = (en, zh) => `data-en="${esc(en)}" data-zh="${esc(zh)}"`;
  // The visible text: English as written below, or the Chinese of the same pair (a /skill/
  // page for a repo that describes itself in Chinese, skill-page-copy.mjs).
  const t = (en, zh) => (lang === "zh" ? esc(zh) : en);
  return `<section style="margin:28px 0;padding:16px 18px;border:1px solid var(--bp-border,#e2e8f0);background:var(--bp-bg-alt,#f8fafc);border-radius:12px;font-size:13px;line-height:1.65;color:var(--bp-text-slate,#475569)">
    <h2 style="font-size:14px;color:var(--bp-text-dark,#334155);margin:0 0 8px" ${b("How this security grade is produced", "这个安全评级是怎么来的")}>${t("How this security grade is produced", "这个安全评级是怎么来的")}</h2>
    <p style="margin:0 0 8px" ${b(
      `Grades come from a rule-based scan built on the SlowMist agent-security taxonomy: ${RULE_COUNT} published rules, covering credential harvesting, data exfiltration, curl | sh installers and more. It is a first-layer scan, not a manual audit — we say so rather than overstate it.`,
      `评级来自基于 SlowMist agent 安全分类法的规则扫描：${RULE_COUNT} 条公开规则，覆盖凭证窃取、数据外泄、curl | sh 安装等。它是第一层扫描，不是人工审计 — 我们如实说明，不夸大。`,
    )}>${t(`Grades come from a rule-based scan built on the SlowMist agent-security taxonomy: ${RULE_COUNT} published rules, covering credential harvesting, data exfiltration, curl | sh installers and more. It is a first-layer scan, not a manual audit — we say so rather than overstate it.`,
      `评级来自基于 SlowMist agent 安全分类法的规则扫描：${RULE_COUNT} 条公开规则，覆盖凭证窃取、数据外泄、curl | sh 安装等。它是第一层扫描，不是人工审计 — 我们如实说明，不夸大。`)}</p>
    <p style="margin:0 0 8px" ${b(
      "The scale of the problem is documented independently: Liu et al. (2026), in a study of 31,132 agent skills, report that 26.1% contain security vulnerabilities. Our own full-catalog census is published as a citable open dataset.",
      "问题规模有独立研究佐证：Liu et al. (2026) 对 31,132 个 agent skill 的研究发现，26.1% 含有安全漏洞。我们自己的全目录普查已作为可引用的开放数据集发布。",
    )}>${t("The scale of the problem is documented independently: Liu et al. (2026), in a study of 31,132 agent skills, report that 26.1% contain security vulnerabilities. Our own full-catalog census is published as a citable open dataset.",
      "问题规模有独立研究佐证：Liu et al. (2026) 对 31,132 个 agent skill 的研究发现，26.1% 含有安全漏洞。我们自己的全目录普查已作为可引用的开放数据集发布。")}</p>
    <p style="margin:0" ${b("Sources & who's responsible:", "信源与负责人：")}>${t("Sources &amp; who's responsible:", "信源与负责人：")}</p>
    <ul style="margin:6px 0 0;padding-left:18px">
      <li><a href="https://github.com/slowmist/Knowledge-Base" rel="noopener" style="color:var(--bp-link,#4f46e5)">${t("SlowMist agent-security taxonomy", "慢雾（SlowMist）agent 安全分类法")}</a></li>
      <li><a href="https://arxiv.org/abs/2601.10338" rel="noopener" style="color:var(--bp-link,#4f46e5)">Liu et al., An Empirical Study of Agent Skill Security (2026)</a></li>
      <li><a href="https://doi.org/10.5281/zenodo.21292799" rel="noopener" style="color:var(--bp-link,#4f46e5)">${t("Our census dataset (DOI 10.5281/zenodo.21292799)", "我们的普查数据集（DOI 10.5281/zenodo.21292799）")}</a> · <a href="https://huggingface.co/datasets/jasonzhuyansen/agent-skills-security-grades" rel="noopener" style="color:var(--bp-link,#4f46e5)">${t("Hugging Face mirror", "Hugging Face 镜像")}</a></li>
      <li><a href="${HOW_WE_GRADE_PATH}" style="color:var(--bp-link,#4f46e5)" ${b(`How we grade: all ${RULE_COUNT} rules, the source tiers and known limits`, `评级方法：全部 ${RULE_COUNT} 条规则、来源分档和已知局限`)}>${t(`How we grade: all ${RULE_COUNT} rules, the source tiers and known limits`, `评级方法：全部 ${RULE_COUNT} 条规则、来源分档和已知局限`)}</a></li>
      <li><a href="/about/" style="color:var(--bp-link,#4f46e5)" ${b("Full methodology & the person behind Agent Skills Hub", "完整方法论与 Agent Skills Hub 背后的人")}>${t("Full methodology &amp; who runs this", "完整方法论与 Agent Skills Hub 背后的人")}</a></li>
    </ul>
  </section>`;
}


export function analyticsTags() {
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${GA_MEASUREMENT_ID}', { send_page_view: true });
  </script>
  ${CLARITY_SNIPPET}
  <script defer src="/ph.js"></script>`;
}

export function extractAssetTags(html) {
  const scriptTags = [];
  const linkTags = [];
  for (const m of html.matchAll(/<script[^>]+src="[^"]*"[^>]*><\/script>/g)) {
    scriptTags.push(m[0]);
  }
  // MEASUREMENT BUG FIX (2026-07-28): the loop above only matches scripts WITH
  // src, so index.html's inline gtag bootstrap (which DEFINES window.gtag) was
  // never copied into static shells. Static pages loaded gtag/js but gtag()
  // stayed undefined → trackEvent() no-op'd → every custom conversion event
  // was silently dropped for sessions entering via a static page (i.e. all
  // organic search landings). Carry the inline GA bootstrap over too.
  // 2026-08-03: also carry the Clarity bootstrap. Borrowing-type generators
  // (skill/comparison) previously relied on their own hardcoded copy; once
  // analyticsTags() became the single source, those copies were removed, so
  // this matcher must cover every inline analytics script — not just gtag.
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g)) {
    if (/\bgtag\s*\(|clarity\.ms/.test(m[0])) scriptTags.push(m[0]);
  }
  for (const m of html.matchAll(/<link[^>]+>/g)) {
    const tag = m[0];
    if (tag.includes("modulepreload") || tag.includes("stylesheet")) {
      linkTags.push(tag);
    }
  }
  return { scriptTags, linkTags };
}

// index.html carries the HOMEPAGE's pre-hydration copy inside #root, fenced by
// these markers. Generators that clone index.html as their shell must swap that
// copy for their own — otherwise the page paints homepage content (including
// the homepage <h1>) until React mounts and replaces it. Clarity measured what
// that costs on 2026-08-05: /author/asgeirtj/ took 26 dead clicks and 7 rage
// clicks in one session, from someone clicking homepage tiles that hydration
// had already swapped out. It also duplicated the homepage <h1> and body across
// every generated author page.
const SHELL_START = "<!--SHELL-CONTENT-START-->";
const SHELL_END = "<!--SHELL-CONTENT-END-->";

/** Swap the homepage placeholder inside #root for this page's own content. */
export function replaceShellContent(html, content) {
  const from = html.indexOf(SHELL_START);
  const to = html.indexOf(SHELL_END);
  // Throw rather than fall back to appending: a silent fallback would leave the
  // homepage copy in place and look like it worked, which is the exact failure
  // mode this function exists to end.
  if (from === -1 || to === -1 || to < from) {
    throw new Error(
      `shell markers missing from index.html — expected ${SHELL_START} … ${SHELL_END}`,
    );
  }
  return html.slice(0, from + SHELL_START.length) + "\n" + content + "\n      " +
    html.slice(to);
}

/** Decide if a page should be indexed */
export function shouldIndex(skill) {
  if (skill.stars >= 50) return true;
  return false;
}

/**
 * Category pages with fewer entries than this are emitted noindex, follow and
 * left out of the sitemaps. Until 2026-12-23 it was 10: a 1-entry category is a
 * thin list page (OpenSEO audit 2026-11-18: /category/education/ at 125 words).
 * Since 2026-12-23 (Jason) no category qualifies: 82% of a category page is other
 * repositories' descriptions, and category pages had 10 Google clicks in the 91
 * days before the December drop. Set it back to a number to index them again.
 */
export const MIN_CATEGORY_INDEX = Infinity;

/** Minimum stars to generate a static page at all */
export const MIN_STARS_FOR_PAGE = 50;

/** Original candidate floor. Sub-skills and the frozen home lists still use it.
 * Repository pages must also pass the B2 rule in skill-index.mjs. */
export const MIN_STARS_TO_INDEX = 500;

export const isHomeListCandidate = (skill) =>
  shouldIndex(skill) && (skill.stars >= MIN_STARS_TO_INDEX || isFeaturedRepo(skill.repo_full_name));

// Audit pages (generate-audit-pages.mjs)
// ── Eligibility (tightened 2026-07-28 on 28-day GSC evidence) ──────────────
// 8,638 audit pages earned 0 clicks and 1 impression in 28 days, while 85
// /best/ pages earned 315 clicks. They were also 73% of the sitemap (8,638 /
// 11,769) — pure crawl-budget drag, and the likeliest cause of the 305
// "crawled, not indexed" + 422 "discovered, not indexed" backlog.
//
// Root cause is Information Gain, not volume: an audit page for an obscure
// 50-star repo that is SAFE with no flags is ~438 words of pure template —
// exactly what Google's 2026-03 "scaled content abuse" policy targets
// (which no longer distinguishes AI-generated from hand-made).
//
// So a page must now EARN its existence one of two ways:
//   1. Real audience — stars >= 500, where "is X safe?" is a query people
//      actually type; or
//   2. Real story — any flagged grade (caution/unsafe/reject) at stars >= 50,
//      where the page carries findings that exist nowhere else.
// 8,638 → ~2,891 pages (-67%). The long tail stays served by live /analyzer.
export const MIN_STARS_FOR_AUDIT = 50; // floor for the flagged path
export const POPULAR_STARS_FOR_AUDIT = 500; // "is X safe?" has real query volume here
export const FLAGGED_GRADES = new Set(["caution", "unsafe", "reject"]);

// This report was in the Dec 17 withdrawal inventory but fell below 500★
// before the build. Keep its existing URL serving a report, like its peers.
const RETAINED_AUDITS = new Set(["orwa-mahmoud/nightshift"]);

function isAuditWorthy(skill) {
  const stars = skill.stars || 0;
  if (stars >= POPULAR_STARS_FOR_AUDIT) return true;
  return stars >= MIN_STARS_FOR_AUDIT &&
    (FLAGGED_GRADES.has(skill.security_grade) || RETAINED_AUDITS.has(skill.repo_full_name.toLowerCase()));
}

const AUDIT_GRADES = new Set(["safe", ...FLAGGED_GRADES]);

/** Whether generate-audit-pages.mjs writes /audit/{repo}/ for this skill. Every
 *  page that links to an audit page must ask this first, or it links to a 404. */
export function hasAuditPage(skill) {
  return AUDIT_GRADES.has(skill.security_grade) &&
    Boolean(skill.repo_full_name?.includes("/")) &&
    isAuditWorthy(skill);
}


/** Repos that scenario pages admit under the 50-star floor. Stars say little
 *  about a repo from last week, so a page can admit one on what its README
 *  shows instead: `match.admit_reviewed`, written from the review in
 *  ops/jev-review/scenario_gate.py. An admitted repo also gets a skill page
 *  (the card links to it), noindex like every page under the floor.
 *  Returns a Set of lowercased `owner/repo`. */
export function admittedByReview(scenarios) {
  const names = scenarios.flatMap((s) => (s.match && s.match.admit_reviewed) || []);
  return new Set(names.map((n) => n.toLowerCase()));
}

/** Why a row does or doesn't have a grade (backend/app/services/readme_coverage.py):
 *  graded · pending (README fetched, graded at the next sync) · no_readme (GitHub has
 *  none, so it can't be graded) · not_fetched (queued for the backfill). */
export function gradeState(s) {
  if (s.security_grade && s.security_grade !== "unknown") return "graded";
  if ((s.readme_size || 0) > 0) return "pending";
  if (s.readme_fetched_at) return "no_readme";
  return "not_fetched";
}

/** Fetch all skills from Supabase (paginated) */
/**
 * Fetch all skills from Supabase with retry + threshold check.
 *
 * Why: 2026-05-04 and 2026-05-05 deploys silently shipped 0 scenarios
 * because Supabase returned a transient 500. Old code parsed the error
 * JSON, found `data.length === undefined`, broke out of the loop, and
 * returned an empty array. Sitemap then deployed with 0 URLs and all
 * /best/{slug}/ pages 404'd until manual redeploy.
 *
 * Fix: per-page retry (3x exponential backoff) + post-fetch threshold
 * check (skills.length >= MIN_EXPECTED_SKILLS). If fewer skills than
 * expected, throw → CI fails fast → no broken deploy.
 */
const MIN_EXPECTED_SKILLS = 5000;  // tighten as Hub grows; Hub is 70K+ as of 2026-05
// 6 retries with exponential backoff = up to ~63s of patience per page. The
// old 3 (~7s) gave up too soon when Supabase was briefly slow (e.g. warming
// after a restart, or autovacuum), failing the whole deploy on a transient
// 57014. Builds should ride out a slow DB, not abort.
const MAX_RETRIES = 8;

/** One page of rows: an array, or a throw after MAX_RETRIES tries. Never a partial answer. */
export async function fetchPageWithRetry(url, headers, attempt = 1) {
  try {
    // Per-request timeout: without it a silently-hung connection (observed on
    // slow local networks pulling all 22K rows) blocks the whole build forever
    // instead of falling into the retry path. 20s is generous vs the ~2s a
    // healthy 300-row page takes.
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}: ${(await res.text()).slice(0, 200)}`);
    }
    const data = await res.json();
    if (!Array.isArray(data)) {
      throw new Error(`Expected array, got: ${JSON.stringify(data).slice(0, 200)}`);
    }
    return data;
  } catch (err) {
    if (attempt >= MAX_RETRIES) {
      throw new Error(`fetchPage failed after ${MAX_RETRIES} attempts: ${err.message}`);
    }
    const waitMs = 1000 * Math.pow(2, attempt - 1); // 1s, 2s, 4s
    console.warn(`  ⚠ fetch attempt ${attempt} failed (${err.message.slice(0, 80)}); retrying in ${waitMs}ms...`);
    await new Promise((r) => setTimeout(r, waitMs));
    return fetchPageWithRetry(url, headers, attempt + 1);
  }
}

const DB_HEADERS = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` };

// 300, not 1000: a 1000-row keyset page takes 3–8s when Supabase is slow
// (warming after a restart, autovacuum, load) — right at the ~8s anon
// statement_timeout, so pages intermittently 57014 and fail the deploy.
// 300 rows stays ~2s even on a degraded instance. More round-trips, but the
// build SURVIVES a slow DB instead of aborting. Keyset scan is O(limit) so
// smaller pages aren't meaningfully more total work.
export const CATALOG_PAGE = 300;

// What fetchAllSkills returns for each row, in this order.
// NOTE: readme_content is deliberately NOT fetched here. It's a large TOASTed
// column; pulling it for all 106K rows (especially after the README backfill
// raised coverage to ~100%) made every keyset page exceed Supabase's
// statement_timeout → 57014 → failed deploys. Generators that need readme
// pull only the bounded high-star subset via fetchReadmeMap(minStars).
const SKILL_FIELDS = [
  // repo_url is the authoritative GitHub link. It is USUALLY
  // https://github.com/<repo_full_name>, but not always: when a repo is
  // deleted or its canonical home moves, we retarget repo_url while keeping
  // repo_full_name frozen so the indexed /skill/<name>/ URL (and its search
  // equity) survives. Generators must render repo_url, never re-derive it.
  "id", "repo_full_name", "repo_url", "repo_status", "repo_name", "author_name", "author_avatar_url",
  "stars", "forks", "description", "category", "language", "score", "license",
  "last_commit_at", "created_at", "first_seen", "topics", "tags",
  "quality_score", "platforms", "star_momentum", "estimated_tokens",
  "open_issues", "total_commits", "security_grade", "security_flags",
  // When the grade was last computed, and the grader's last look since (049): the audit page's
  // "Audited:" date is the later of the two (withAuditDate).
  "security_scanned_at", "security_checks",
  // Why a row is ungraded (see gradeState below); the marker is written by the sync and the backfill.
  "readme_size", "readme_fetched_at",
];
// Read with the rest so one pass serves every generator: the creator pages (size_category,
// repo_size_kb) and the CLI search index (is_official).
const OTHER_CATALOG_FIELDS = ["size_category", "repo_size_kb", "is_official"];
const CATALOG_SELECT = [...SKILL_FIELDS, ...OTHER_CATALOG_FIELDS]
  .map((field) => (field === "security_checks" ? "security_checks(checked_at)" : field))
  .join(",");
const CATALOG_CACHE = "catalog";

/** `row` with only `fields`, in that order: what a query selecting just those fields returns. */
export function pickFields(row, fields) {
  const picked = {};
  for (const field of fields) picked[field] = row[field];
  return picked;
}

/**
 * Every catalog row, with every field any generator reads. Inside `npm run build` the first
 * caller reads the database and the later ones read what it saved (build-cache.mjs); a script
 * run on its own reads the database. `getPage(url, headers)` returns one page of rows and
 * throws when it cannot; `cacheDir` is for tests.
 *
 * Keyset pagination by primary key. Deep OFFSET (offset=77000&order=stars.desc)
 * forced Postgres to sort + skip ~77K rows on every page, exceeding Supabase's
 * statement_timeout → 57014 errors that blocked deploys. Ordering by the
 * indexed `id` PK turns each page into an O(limit) index range scan. No
 * consumer depends on fetch order — every generator re-sorts its own data.
 */
export async function catalogRows(getPage = fetchPageWithRetry, cacheDir = undefined) {
  const saved = await readCached(CATALOG_CACHE, cacheDir);
  if (saved) {
    console.log(`  ✓ catalog: ${saved.length} rows, read from the database earlier in this build`);
    return saved;
  }
  const rows = [];
  const save = cacheWriter(CATALOG_CACHE, cacheDir);
  for (let lastId = 0; ; ) {
    const url = `${SUPABASE_URL}/rest/v1/skills?select=${CATALOG_SELECT}&order=id.asc&id=gt.${lastId}&limit=${CATALOG_PAGE}`;
    const page = await getPage(url, DB_HEADERS);
    if (!Array.isArray(page)) {
      throw new Error(`catalog rows after id ${lastId}: expected an array, got ${JSON.stringify(page).slice(0, 160)}`);
    }
    for (const row of page) {
      rows.push(row);
      save.add(row);
    }
    await save.flush();
    if (page.length < CATALOG_PAGE) break;
    lastId = page[page.length - 1].id;
  }
  await save.done();
  return rows;
}

export async function fetchAllSkills() {
  const skills = (await catalogRows()).map((row) => withAuditDate(pickFields(row, SKILL_FIELDS)));

  // Threshold guard — fail fast in CI if Supabase returned suspiciously little
  if (skills.length < MIN_EXPECTED_SKILLS) {
    throw new Error(
      `fetchAllSkills returned only ${skills.length} skills (expected >= ${MIN_EXPECTED_SKILLS}). ` +
      `Likely Supabase transient failure. Refusing to deploy a broken sitemap. ` +
      `Re-run the workflow.`
    );
  }
  console.log(`  ✓ fetchAllSkills: ${skills.length} rows`);
  return withoutCloneCampaigns(skills);
}

/**
 * Fetch README excerpts (≤1500 chars) for skills with stars >= minStars.
 *
 * The heavy TOASTed readme_content column is kept OUT of fetchAllSkills so the
 * 106K-row catalog stays light. Only generators that render readme (skill +
 * scenario pages, both stars-gated) call this, and only for the bounded
 * high-star subset they actually display. Server-side stars + not-null filters
 * and a small page size keep each statement well under statement_timeout.
 *
 * Returns Map<id, readmeExcerpt>; `onFull(id, readme)` sees each full README. The third
 * argument is for tests: a stand-in for the page fetch and a cache directory.
 * Skills below the threshold (or without a
 * readme) are simply absent → callers degrade gracefully (no readme snippet).
 */
export async function fetchReadmeMap(minStars, onFull = null, { getPage = fetchPageWithRetry, cacheDir = undefined } = {}) {
  const map = new Map();
  const take = (id, readme) => {
    map.set(id, readme.slice(0, 1500));
    // The excerpt drops most of a README; a caller that needs something further
    // down (skill pages: the install command) reads the full text here.
    if (onFull) onFull(id, readme);
  };
  // Two generators ask for the same READMEs (skill pages, then scenario pages). Inside a build
  // the second one reads what the first saved (build-cache.mjs).
  const cache = `readmes-${minStars}`;
  const reused = await takeSavedReadmes(cache, take, cacheDir);
  if (!reused) {
    map.clear();
    await readReadmes(minStars, take, cacheWriter(cache, cacheDir), getPage);
  }
  console.log(`  ✓ fetchReadmeMap(stars>=${minStars}): ${map.size} readmes${reused ? ", read from the database earlier in this build" : ""}`);
  return map;
}

/** The READMEs this build saved under `cache`, handed to `take` a row at a time; false when there are none to use. */
async function takeSavedReadmes(cache, take, cacheDir) {
  const saved = cachedRows(cache, cacheDir);
  if (!saved) return false;
  try {
    for await (const row of saved) take(row.id, row.readme_content);
    return true;
  } catch (err) {
    console.warn(`  ⚠ saved READMEs unreadable (${err.message}); reading the database`);
    return false;
  }
}

/** Every README of a Repo with `minStars` stars or more, from the database, handed to `take` and to `save`. */
async function readReadmes(minStars, take, save, getPage) {
  const limit = 200; // readmes are large; small pages stay well under the timeout
  for (let lastId = 0; ; ) {
    const url =
      `${SUPABASE_URL}/rest/v1/skills?select=id,readme_content` +
      `&stars=gte.${minStars}&readme_content=not.is.null` +
      `&order=id.asc&id=gt.${lastId}&limit=${limit}`;
    const data = await getPage(url, DB_HEADERS);
    for (const row of data) {
      if (!row.readme_content) continue;
      take(row.id, row.readme_content);
      save.add({ id: row.id, readme_content: row.readme_content });
    }
    await save.flush();
    if (data.length < limit) break;
    lastId = data[data.length - 1].id;
  }
  await save.done();
}
