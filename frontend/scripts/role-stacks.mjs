/**
 * Curated Role Workflow Stack pages (/for/ and /for/<role>/).
 *
 * Unlike /best/<scenario>/ (which compares competing tools for one single task),
 * each /for/<role>/ page combines 5 complementary, verified-SAFE skills across
 * a role's end-to-end workflow — linking out to each skill page and to the
 * corresponding /best/<scenario>/ deep comparison guide.
 *
 * The HTML builders live here and the stacks themselves in role-stacks-data.mjs;
 * generate-role-pages.mjs enriches live star counts from Supabase and writes
 * dist/for/index.html + dist/for/<slug>/index.html.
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
import { FOR_PATH, ROLE_STACKS, ROLE_STACKS_MODIFIED } from "./role-stacks-data.mjs";

export { FOR_PATH, ROLE_STACKS, ROLE_STACKS_MODIFIED };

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
