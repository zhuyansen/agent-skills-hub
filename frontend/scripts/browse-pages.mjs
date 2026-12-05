/**
 * The A–Z directory: plain pages that link every indexable /skill/ and /audit/ page, so each
 * one is two clicks from the footer of any static page (Eli Schwartz, Product-Led SEO,
 * pp. 129–130, on HTML sitemaps). Category pages list only their first 100 repos, and the
 * sitemaps leave out most skill pages on purpose (generate-sitemap.mjs), so without this a page
 * that is neither popular nor new had no link from anywhere.
 *
 * Layout: /browse/ lists the letters of both sections with their counts; each letter has pages
 * of at most PAGE_SIZE links at /browse/<section>/<letter>/ and /browse/<section>/<letter>/<n>/.
 * Every page carries the shared static header and the compact footer, so a visitor who lands
 * on one can tell which site it is and get to the rest of it.
 * Pure functions here; generate-browse-pages.mjs reads dist/ and writes the files.
 *
 * Test: node --test scripts/browse-pages.test.mjs
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { SITE, analyticsTags, biAttrs, buildCompactFooter, buildStaticHeader, esc } from "./shared-utils.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const BROWSE_EXPLORER = JSON.parse(
  readFileSync(join(__dirname, "../src/data/browseExplorer.json"), "utf-8"),
);

export const BROWSE_PATH = "/browse/";
export const PAGE_SIZE = 500;

export const SECTIONS = {
  skills: {
    base: "/skill/",
    en: "Skill pages", zh: "技能页",
    introEn: "Every indexed skill and MCP server page on Agent Skills Hub, sorted by owner/repo.",
    introZh: "Agent Skills Hub 所有可被索引的技能和 MCP 服务器页面，按 owner/repo 排序。",
  },
  audits: {
    base: "/audit/",
    en: "Security audits", zh: "安全审计",
    introEn: "Every security audit page on Agent Skills Hub, sorted by owner/repo.",
    introZh: "Agent Skills Hub 所有安全审计页面，按 owner/repo 排序。",
  },
};

/** "a"…"z" by the first character of owner/repo, "0-9" for a digit, "other" for anything else. */
export function letterOf(name) {
  const ch = String(name || "").charAt(0).toLowerCase();
  if (ch >= "a" && ch <= "z") return ch;
  return ch >= "0" && ch <= "9" ? "0-9" : "other";
}

const LETTER_ORDER = ["0-9", ..."abcdefghijklmnopqrstuvwxyz", "other"];
const byName = (a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), "en") || a.localeCompare(b);

/** Path of page `n` (1-based) of a letter. */
export function pagePath(section, letter, n) {
  return `${BROWSE_PATH}${section}/${letter}/${n > 1 ? `${n}/` : ""}`;
}

/**
 * Names (owner/repo, or owner/repo/sub) -> one entry per page to write:
 * { section, letter, n, of, start, path, names }; `start` is the number of its first link.
 */
export function paginate(section, names, size = PAGE_SIZE) {
  const groups = new Map();
  for (const name of [...names].sort(byName)) {
    const letter = letterOf(name);
    if (!groups.has(letter)) groups.set(letter, []);
    groups.get(letter).push(name);
  }
  const pages = [];
  for (const letter of LETTER_ORDER.filter((l) => groups.has(l))) {
    const list = groups.get(letter);
    const of = Math.ceil(list.length / size);
    for (let n = 1; n <= of; n++) {
      const start = (n - 1) * size;
      pages.push({ section, letter, n, of, start: start + 1, path: pagePath(section, letter, n), names: list.slice(start, start + size) });
    }
  }
  return pages;
}

/** letter -> link count, in display order. */
export function letterCounts(pages) {
  const counts = new Map();
  for (const p of pages) counts.set(p.letter, (counts.get(p.letter) || 0) + p.names.length);
  return counts;
}

const THEME_INIT = `<script>(function(){try{if(localStorage.getItem('theme')!=='light')document.documentElement.classList.add('dark')}catch(e){}})();</script>`;

const TONE_BG = {
  rose: ["rgba(244,63,94,.12)", "#e11d48"],
  amber: ["rgba(245,158,11,.14)", "#d97706"],
  sky: ["rgba(14,165,233,.13)", "#0284c7"],
  violet: ["rgba(139,92,246,.13)", "#7c3aed"],
  indigo: ["rgba(99,102,241,.13)", "#4f46e5"],
  emerald: ["rgba(16,185,129,.13)", "#059669"],
  teal: ["rgba(20,184,166,.13)", "#0d9488"],
  orange: ["rgba(249,115,22,.13)", "#ea580c"],
};

const ICON_PATHS = {
  video: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/>`,
  slides: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 5h16a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zm4 14l4-3 4 3"/>`,
  browser: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm0 3h18"/>`,
  shield: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 3l7 4v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V7l7-4z"/>`,
  book: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 6.5a8.5 8.5 0 00-7-2v12a8.5 8.5 0 017 2m0-12a8.5 8.5 0 017-2v12a8.5 8.5 0 00-7 2m0-12v12"/>`,
  code: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/>`,
  sparkle: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zm6 12l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9L18 15z"/>`,
  chart: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 19h16M7 16V9m5 7V5m5 11v-4"/>`,
  creator: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 10l4-2v8l-4-2M5 17h8a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2z"/>`,
  founder: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M13 10V3L4 14h7v7l9-11h-7z"/>`,
  designer: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15.232 5.232l3.536 3.536M4 20h4.5L19 9.5 14.5 5 4 15.5V20z"/>`,
  researcher: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z"/>`,
  megaphone: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"/>`,
  cpu: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"/>`,
  film: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z"/>`,
  image: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>`,
  cube: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/>`,
  pen: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/>`,
  terminal: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>`,
  bolt: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M13 10V3L4 14h7v7l9-11h-7z"/>`,
  plug: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 3v5m6-5v5M7 8h10v3a5 5 0 01-10 0V8zm5 8v5"/>`,
  wrench: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M14.7 6.3a4 4 0 00-5.4 5.4l-5.3 5.3a1.5 1.5 0 002.1 2.1l5.3-5.3a4 4 0 005.4-5.4l-2.2 2.2-2.1-2.1 2.2-2.2z"/>`,
  layers: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>`,
  grid: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 5a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm9 0a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1h-5a1 1 0 01-1-1V5zM4 14a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H5a1 1 0 01-1-1v-5zm9 0a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1h-5a1 1 0 01-1-1v-5z"/>`,
};

function iconSvg(name, tone) {
  const [bg, fg] = TONE_BG[tone] || TONE_BG.indigo;
  const path = ICON_PATHS[name] || ICON_PATHS.sparkle;
  return `<span class="bx-ico" style="background:${bg};color:${fg}" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor">${path}</svg></span>`;
}

const EXPLORER_CSS = `
  .bx-wrap{display:grid;grid-template-columns:196px minmax(0,1fr);gap:14px;margin:20px 0 36px;align-items:stretch}
  .bx-rail{background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:10px;display:flex;flex-direction:column;gap:4px;min-width:0}
  .bx-tab{display:flex;align-items:center;justify-content:space-between;width:100%;padding:12px 14px;border:0;border-radius:999px;background:transparent;color:var(--muted);font:600 14px/1.2 inherit;cursor:pointer;text-align:left;transition:background .15s,color .15s,box-shadow .15s}
  .bx-tab:hover{color:var(--fg);background:var(--tab-hover)}
  .bx-tab[aria-selected="true"]{background:var(--card);color:var(--fg);box-shadow:0 2px 8px rgba(15,23,42,.08);border:1px solid var(--border)}
  .bx-tab svg{opacity:.55;flex-shrink:0}
  .bx-tab[aria-selected="true"] svg{opacity:1}
  .bx-stage{background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:16px;display:flex;flex-direction:column;justify-content:space-between;gap:14px;min-width:0}
  .bx-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .bx-grid[hidden]{display:none}
  .bx-card{display:flex;align-items:center;gap:12px;padding:11px 14px;border-radius:14px;background:var(--card);border:1px solid var(--border);text-decoration:none;color:var(--fg);transition:border-color .15s,transform .15s,box-shadow .15s}
  .bx-card:hover{border-color:var(--link);transform:translateY(-1px);box-shadow:0 4px 12px rgba(79,70,229,.08)}
  .bx-ico{width:38px;height:38px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
  .bx-card-body{min-width:0;flex:1}
  .bx-card-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .bx-card-title{font-size:14px;font-weight:650;color:var(--fg);line-height:1.25}
  .bx-badge{font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:999px;background:rgba(79,70,229,.12);color:var(--link)}
  .bx-card-desc{display:block;font-size:12px;color:var(--muted);margin-top:2px;line-height:1.4;overflow-wrap:anywhere}
  .bx-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:4px}
  .bx-sublink{font-size:13px;font-weight:600;color:var(--link);text-decoration:none}
  .bx-sublink:hover{text-decoration:underline}
  .bx-cta{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:999px;background:var(--cta-bg);color:var(--cta-fg);font-size:13.5px;font-weight:700;text-decoration:none;transition:opacity .15s}
  .bx-cta:hover{opacity:.9}
  @media (max-width:720px){.bx-wrap{grid-template-columns:minmax(0,1fr)}.bx-rail{flex-direction:row;overflow-x:auto;padding:6px}.bx-tab{white-space:nowrap;width:auto;flex:1 0 auto;justify-content:center;padding:9px 8px;font-size:13px}.bx-tab svg{display:none}.bx-grid{grid-template-columns:minmax(0,1fr)}.bx-foot{flex-direction:column-reverse;align-items:stretch;text-align:center}.bx-cta{justify-content:center}}
`;

const EXPLORER_SCRIPT = `<script>(function(){
  var root=document.getElementById('browse-explorer');
  if(!root)return;
  var tabs=[].slice.call(root.querySelectorAll('[role="tab"]'));
  var panels=[].slice.call(root.querySelectorAll('[role="tabpanel"]'));
  function activate(id){
    tabs.forEach(function(t){var on=t.getAttribute('data-tab')===id;t.setAttribute('aria-selected',on?'true':'false');t.tabIndex=on?0:-1});
    panels.forEach(function(p){p.hidden=p.getAttribute('data-panel')!==id});
  }
  tabs.forEach(function(t){t.addEventListener('click',function(){activate(t.getAttribute('data-tab'))})});
  var q=new URLSearchParams(location.search).get('tab');
  if(q&&tabs.some(function(t){return t.getAttribute('data-tab')===q}))activate(q);
})();</script>`;

function explorerHtml(defaultTab = "role") {
  const tabsHtml = BROWSE_EXPLORER.tabs
    .map((tab) => {
      const selected = tab.id === defaultTab;
      return `<button type="button" role="tab" class="bx-tab" data-tab="${esc(tab.id)}" aria-selected="${selected ? "true" : "false"}" aria-controls="bx-panel-${esc(tab.id)}" tabindex="${selected ? "0" : "-1"}">
          <span ${biAttrs(tab.labelEn, tab.labelZh)}>${esc(tab.labelEn)}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M9 5l7 7-7 7"/></svg>
        </button>`;
    })
    .join("\n        ");

  const panelsHtml = BROWSE_EXPLORER.tabs
    .map((tab) => {
      const hidden = tab.id === defaultTab ? "" : " hidden";
      const cards = tab.items
        .map((item) => {
          const badge = item.badgeEn
            ? `<span class="bx-badge" ${biAttrs(item.badgeEn, item.badgeZh || item.badgeEn)}>${esc(item.badgeEn)}</span>`
            : "";
          return `<a href="${esc(item.href)}" class="bx-card">
            ${iconSvg(item.icon, item.tone)}
            <span class="bx-card-body">
              <span class="bx-card-top"><span class="bx-card-title" ${biAttrs(item.titleEn, item.titleZh)}>${esc(item.titleEn)}</span>${badge}</span>
              <span class="bx-card-desc" ${biAttrs(item.descEn, item.descZh)}>${esc(item.descEn)}</span>
            </span>
          </a>`;
        })
        .join("\n          ");
      return `<div id="bx-panel-${esc(tab.id)}" role="tabpanel" data-panel="${esc(tab.id)}" class="bx-grid"${hidden}>
          ${cards}
        </div>`;
    })
    .join("\n        ");

  return `    <section id="browse-explorer" class="bx-wrap" aria-label="Explore Agent Skills">
      <div class="bx-rail" role="tablist" aria-label="Browse dimensions">
        ${tabsHtml}
      </div>
      <div class="bx-stage">
        ${panelsHtml}
        <div class="bx-foot">
          <a href="/for/" class="bx-sublink" ${biAttrs("View all 4 verified Role Stacks →", "查看全部 4 套角色工作流套装 →")}>View all 4 verified Role Stacks →</a>
          <a href="#skills" class="bx-cta" ${biAttrs("Browse all Skills →", "按字母浏览全部 Skills →")}>Browse all Skills →</a>
        </div>
      </div>
    </section>`;
}

function shell({ title, description, path, prev, next, body, extraStyle = "", extraScript = "" }) {
  const url = `${SITE}${path}`;
  const rel = (name, p) => (p ? `\n  <link rel="${name}" href="${SITE}${p}" />` : "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${esc(url)}" />${rel("prev", prev)}${rel("next", next)}
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:site_name" content="Agent Skills Hub" />
${analyticsTags()}
  <link rel="stylesheet" href="/best-pages.css" />
  <style>:root{--bg:#fff;--fg:#1e293b;--muted:#64748b;--subtle:#94a3b8;--link:#4f46e5;--surface:#f4f4f0;--card:#ffffff;--border:#e5e7eb;--tab-hover:rgba(15,23,42,.04);--cta-bg:#4f46e5;--cta-fg:#ffffff}html.dark{--bg:#0a0e1a;--fg:#e2e8f0;--muted:#9ca3af;--subtle:#6b7280;--link:#818cf8;--surface:#111827;--card:#182133;--border:#263147;--tab-hover:rgba(255,255,255,.05);--cta-bg:#6366f1;--cta-fg:#ffffff}body{margin:0;font-family:system-ui,-apple-system,sans-serif;color:var(--fg);background:var(--bg)}${extraStyle}</style>
  ${THEME_INIT}
</head>
<body>
  ${buildStaticHeader({ active: null, compare: true })}
  <main style="max-width:920px;margin:0 auto;padding:24px 20px 32px">
${body}
    ${buildCompactFooter()}
  </main>
  ${extraScript}
</body>
</html>`;
}

const A = "color:var(--link,#4f46e5);text-decoration:none";
const label = (en, zh) => `<span ${biAttrs(en, zh)}>${esc(en)}</span>`;

function lettersNav(pages, current = null) {
  const first = pages.filter((p) => p.n === 1);
  return first.map((p) => (p.letter === current
    ? `<strong style="padding:2px 6px">${p.letter.toUpperCase()}</strong>`
    : `<a href="${p.path}" style="${A};padding:2px 6px">${p.letter.toUpperCase()}</a>`)).join(" ");
}

const linkCount = (pages) => pages.reduce((sum, p) => sum + p.names.length, 0);

/** One section of the hub: its letters, each with the number of links under it. */
function hubSection(key, pages) {
  const s = SECTIONS[key];
  const rows = [...letterCounts(pages)].map(([letter, count]) =>
    `<li style="margin:3px 0"><a href="${pagePath(key, letter, 1)}" style="${A}">${letter.toUpperCase()}</a> <span style="color:var(--muted,#64748b)">(${count.toLocaleString("en-US")})</span></li>`);
  return `    <section id="${key}" style="margin:28px 0">
      <h2 style="font-size:20px;margin:0 0 6px">${label(s.en, s.zh)} <span style="color:var(--muted,#64748b);font-weight:400">(${linkCount(pages).toLocaleString("en-US")})</span></h2>
      <p style="color:var(--muted,#64748b);margin:0 0 10px;font-size:14px" ${biAttrs(s.introEn, s.introZh)}>${esc(s.introEn)}</p>
      <ul style="columns:4 140px;padding-left:18px;margin:0;font-size:15px">
        ${rows.join("\n        ")}
      </ul>
    </section>`;
}

/** The /browse/ hub. `sections` = { skills: pages[], audits: pages[] }. */
export function hubHtml(sections) {
  const count = linkCount(sections.skills) + linkCount(sections.audits);
  const intro = ["Explore verified Claude Code, Codex & MCP skills by use case, role, output, or agent — or jump straight into the full A–Z directory below.", "按场景、角色、交付物或 Agent 4 维度发现安全审计过的技能，或直接浏览下方全站 A–Z 目录。"];
  return shell({
    title: "Browse Skills by Role, Use Case, Output & A–Z | Agent Skills Hub",
    description: `Explore verified AI agent skills by use case, role stack, output, or agent — plus every indexed skill page and security audit A–Z (${count.toLocaleString("en-US")} pages).`,
    path: BROWSE_PATH,
    extraStyle: EXPLORER_CSS,
    extraScript: EXPLORER_SCRIPT,
    body: `    <nav style="font-size:13px;color:var(--muted,#64748b);margin-bottom:16px"><a href="/" style="${A}">${label("Home", "首页")}</a> &gt; ${label("Browse", "分类与字母浏览")}</nav>
    <h1 style="font-size:28px;margin:0 0 8px">${label("Browse Agent Skills", "多维探索 Agent Skills")}</h1>
    <p style="color:var(--muted,#64748b);margin:0" ${biAttrs(...intro)}>${esc(intro[0])}</p>
${explorerHtml("role")}
${hubSection("skills", sections.skills)}
${hubSection("audits", sections.audits)}`,
  });
}

function pagerHtml(prev, next) {
  return [
    prev ? `<a href="${prev}" style="${A}" rel="prev">&larr; ${label("Previous", "上一页")}</a>` : "",
    next ? `<a href="${next}" style="${A}" rel="next">${label("Next", "下一页")} &rarr;</a>` : "",
  ].filter(Boolean).join(" &middot; ");
}

/** One listing page. `all` = every page of the section (for the letter bar and prev/next). */
export function listHtml(page, all) {
  const s = SECTIONS[page.section];
  const L = page.letter.toUpperCase();
  const idx = all.indexOf(page);
  const prev = idx > 0 ? all[idx - 1].path : null;
  const next = idx < all.length - 1 ? all[idx + 1].path : null;
  const part = page.of > 1 ? `, page ${page.n} of ${page.of}` : "";
  const partZh = page.of > 1 ? `，第 ${page.n}/${page.of} 页` : "";
  const items = page.names.map((name) => `<li><a href="${s.base}${esc(name)}/" style="${A}">${esc(name)}</a></li>`);
  return shell({
    title: `${s.en} ${L}${part} | Agent Skills Hub`,
    description: `${s.en} on Agent Skills Hub starting with ${L}${part}: ${page.names.length} links, A–Z.`,
    path: page.path,
    prev,
    next,
    body: `    <nav style="font-size:13px;color:var(--muted,#64748b);margin-bottom:16px"><a href="/" style="${A}">${label("Home", "首页")}</a> &gt; <a href="${BROWSE_PATH}#${page.section}" style="${A}">${label("Browse A–Z", "按字母浏览")}</a> &gt; ${label(s.en, s.zh)} &gt; ${L}</nav>
    <h1 style="font-size:26px;margin:0 0 8px"><span ${biAttrs(`${s.en}: ${L}${part}`, `${s.zh}：${L}${partZh}`)}>${esc(`${s.en}: ${L}${part}`)}</span></h1>
    <p style="font-size:14px;margin:0 0 16px">${lettersNav(all, page.letter)}</p>
    <ol start="${page.start}" style="columns:2 320px;padding-left:44px;line-height:1.8;font-size:14px;margin:0">
      ${items.join("\n      ")}
    </ol>
    <p style="margin:20px 0 0;font-size:14px">${pagerHtml(prev, next)}</p>`,
  });
}
