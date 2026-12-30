/**
 * Build-time /audit/{owner}/{repo}/ pages — the "is X safe?" pSEO moat.
 *
 * Only AgentSkillsHub can answer "is <skill> safe to install" at scale (117K
 * scanned, security-graded). Each page is a focused audit answer: grade,
 * plain-English verdict, red flags, quality score, check-before-install list —
 * distinct framing from the /skill/ detail page (which is about WHAT the skill
 * is; this is about WHETHER to trust it). No FAQPage JSON-LD since 2026-10-18:
 * Google stopped showing FAQ results on 2026-05-07.
 *
 * PURE STATIC (no SPA bundle): the app has no /audit/ route, so hydrating
 * would client-redirect to / and Google would treat the page as a soft
 * redirect. Links route humans to /analyzer (live scan) and /skill/ (detail).
 *
 * Scope: graded (non-unknown) skills with stars >= MIN_STARS_FOR_AUDIT.
 * Un-audited skills get no page — a page whose answer is "nobody knows" is
 * thin content; the long tail is served by the live /analyzer instead.
 *
 * Since 2026-12-23 (Jason) one page per repository: an audit URL whose
 * repository has a /skill/ page is a redirect to it, which shows the same
 * verdict. 4,705 repositories had both pages, a doorway-like pair on thin
 * pages; the "distinct framing" above did not survive the December drop.
 * Only reports without a /skill/ page are still written in full.
 *
 * Run: node scripts/generate-audit-pages.mjs  (after vite build)
 */

import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import {
  SITE, CATEGORY_LABELS, esc, starsK, formatDate, parseJsonArray,
  fetchAllSkills,
  analyticsTags,
  hasAuditPage, FLAGGED_GRADES, MIN_STARS_FOR_AUDIT, POPULAR_STARS_FOR_AUDIT,
} from "./shared-utils.mjs";
import { HOW_WE_GRADE_PATH, RULE_COUNT } from "../src/lib/howWeGradeMeta.mjs";
import { TITLE_MAX_WIDTH, displayWidth } from "../src/lib/skillMeta.mjs";
import {
  AUDIT_MANIFEST, auditDescription, auditTitle, oldNameSection, sharedRepoNames, splitReports,
} from "./audit-meta.mjs";
import { fetchSkillRedirects, redirectStubHtml, stubsToWrite } from "./skill-redirects.mjs";
import { displayName } from "../src/lib/repoBrand.mjs";
import { browseFooter } from "./related-links-html.mjs";

const GRADES = {
  safe: {
    label: "SAFE",
    color: "#16a34a",
    darkColor: "#34d399",
    bg: "#f0fdf4",
    darkBg: "rgba(16,185,129,0.12)",
    icon: "✓",
    verdictEn:
      "Reviewed, no blocking issues found — reasonable for general use. Still confirm credential handling before production use.",
    verdictZh:
      "已审查，未发现阻断性问题 —— 一般使用没问题。上生产前仍需确认凭证的处理方式。",
    answerEn: (name) =>
      `Yes — ${name} passed AgentSkillsHub's rule-based security scan with no dangerous patterns detected. As with any third-party skill, confirm what credentials it requests before production use.`,
  },
  caution: {
    label: "CAUTION",
    color: "#d97706",
    darkColor: "#fbbf24",
    bg: "#fffbeb",
    darkBg: "rgba(245,158,11,0.12)",
    icon: "⚠",
    verdictEn:
      "Has caution flags — fine for personal trials; review credentials and maintainer before brand or production use.",
    verdictZh:
      "存在需注意的信号 —— 个人尝试可以；接入品牌或生产环境前，请先核查凭证与维护者。",
    answerEn: (name) =>
      `Use with caution — ${name} triggered warning flags in AgentSkillsHub's security scan. It may be fine for personal trials, but review its credential handling and maintainer before brand or production use.`,
  },
  unsafe: {
    label: "UNSAFE",
    color: "#dc2626",
    darkColor: "#f87171",
    bg: "#fef2f2",
    darkBg: "rgba(239,68,68,0.12)",
    icon: "✕",
    verdictEn:
      "Flagged unsafe — do NOT run against real credentials or production data.",
    verdictZh: "被标记为不安全 —— 不要用真实凭证或生产数据运行它。",
    answerEn: (name) =>
      `No — ${name} was flagged UNSAFE by AgentSkillsHub's security scan. Do not run it against real credentials or production data.`,
  },
  reject: {
    label: "REJECT",
    color: "#b91c1c",
    darkColor: "#f87171",
    bg: "#fef2f2",
    darkBg: "rgba(239,68,68,0.12)",
    icon: "⛔",
    verdictEn: "Rejected — known serious problems. Avoid.",
    verdictZh: "已拒绝 —— 存在已知严重问题，请避开。",
    answerEn: (name) =>
      `No — ${name} is REJECTED by AgentSkillsHub: known serious security problems. Avoid it.`,
  },
};

/** Human-readable red-flag names (scanner emits snake_case identifiers). */

/** Internal creator-page link when the static page exists (author pages are
 *  generated first in the build chain); falls back to GitHub. Un-orphans
 *  /author/ + /organization/ pages — Ahrefs 2026-07-11 found them link-less. */
function creatorLinkHtml(author) {
  const name = esc(author);
  if (existsSync(`dist/organization/${author}/index.html`))
    return `<a href="/organization/${name}/" style="color:var(--link,#4f46e5);text-decoration:none">${name}</a>`;
  if (existsSync(`dist/author/${author}/index.html`))
    return `<a href="/author/${name}/" style="color:var(--link,#4f46e5);text-decoration:none">${name}</a>`;
  return `<a href="https://github.com/${name}" style="color:var(--link,#4f46e5);text-decoration:none">${name}</a>`;
}

function flagLabel(f) {
  return String(f).replace(/[_-]+/g, " ");
}

function pageHtml(skill, title) {
  const {
    repo_full_name, repo_name, author_name, description, stars, category,
    language, license, last_commit_at, quality_score, security_grade,
  } = skill;
  const g = GRADES[security_grade];
  const catLabel = CATEGORY_LABELS[category] || category || "AI agent tool";
  const categoryUrl = category ? `/category/${category}/` : "/";
  const pageUrl = `${SITE}/audit/${repo_full_name}/`;
  const skillUrl = `${SITE}/skill/${repo_full_name}/`;
  const analyzerUrl = `/analyzer/?repo=${encodeURIComponent(`https://github.com/${repo_full_name}`)}`;
  const flags = parseJsonArray(skill.security_flags);

  const metaDesc = auditDescription(skill, g.label, flags.length);

  const breadcrumbLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE },
      { "@type": "ListItem", position: 2, name: catLabel, item: `${SITE}${categoryUrl}` },
      { "@type": "ListItem", position: 3, name: repo_full_name, item: pageUrl },
    ],
  }, null, 2);

  const flagsHtml = flags.length
    ? `<h2 style="font-size:18px;margin:24px 0 8px">Red flags detected (${flags.length})</h2>
      <ul style="line-height:1.8;color:var(--body,#475569);padding-left:20px">
        ${flags.map((f) => `<li>\u{1F6A9} <code>${esc(flagLabel(f))}</code></li>`).join("\n        ")}
      </ul>`
    : `<p style="color:var(--body,#475569);line-height:1.6">No dangerous patterns were detected: no credential exfiltration, no obfuscated downloads, no sandbox-escape attempts, no prompt-injection markers.</p>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="robots" content="noindex, follow" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="referrer" content="strict-origin-when-cross-origin" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(metaDesc)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(metaDesc)}" />
  <meta property="og:type" content="article" />
  <meta property="og:url" content="${esc(pageUrl)}" />
  <meta property="og:site_name" content="Agent Skills Hub" />
  <meta property="og:image" content="${SITE}/og-image.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@agentskillshub" />
  <link rel="canonical" href="${esc(pageUrl)}" />
  <script type="application/ld+json">
${breadcrumbLd}
  </script>
${analyticsTags()}
  <style>:root{--bg:#fff;--fg:#1e293b;--heading:#334155;--body:#475569;--muted:#64748b;--subtle:#94a3b8;--border:#e2e8f0;--btn-border:#cbd5e1;--link:#4f46e5;--g-bg:${g.bg};--g-color:${g.color}}html.dark{--bg:#0a0e1a;--fg:#f1f5f9;--heading:#e2e8f0;--body:#cbd5e1;--muted:#9ca3af;--subtle:#6b7280;--border:#1f2230;--btn-border:#334155;--link:#818cf8;--g-bg:${g.darkBg};--g-color:${g.darkColor}}body{margin:0;font-family:system-ui,-apple-system,sans-serif;color:var(--fg);background:var(--bg)}code{background:rgba(148,163,184,0.14);padding:1px 5px;border-radius:4px}</style>
  <script>(function(){try{if(localStorage.getItem('theme')!=='light')document.documentElement.classList.add('dark')}catch(e){}})();</script>
</head>
<body>
  <div style="max-width:760px;margin:0 auto;padding:32px 20px">
    <nav style="font-size:13px;color:var(--muted,#64748b);margin-bottom:20px">
      <a href="/" style="color:var(--link,#4f46e5);text-decoration:none">Home</a>
      <span style="margin:0 6px">&gt;</span>
      <a href="${esc(categoryUrl)}" style="color:var(--link,#4f46e5);text-decoration:none">${esc(catLabel)}</a>
      <span style="margin:0 6px">&gt;</span>
      <span>${esc(repo_full_name)}</span>
    </nav>

    <h1 style="font-size:26px;margin:0 0 6px">Is ${esc(displayName(repo_full_name, repo_name))} safe to install?</h1>
    <p style="color:var(--muted,#64748b);margin:0 0 20px">
      Security audit of <a href="https://github.com/${esc(repo_full_name)}" rel="noopener" style="color:var(--link,#4f46e5);text-decoration:none">${esc(repo_full_name)}</a>
      &middot; ${esc(catLabel)} by ${creatorLinkHtml(author_name)} &middot; ★ ${starsK(stars)}
    </p>

    <!-- Verdict card -->
    <div style="border:1px solid ${g.color}44;background:var(--g-bg,${g.bg});border-radius:12px;padding:20px;margin-bottom:24px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
        <span style="background:${g.color};color:#fff;font-weight:700;font-size:14px;padding:4px 14px;border-radius:999px">${g.icon} ${g.label}</span>
        <span style="font-size:13px;color:var(--muted,#64748b)">Basic audit &middot; rule-based scan &middot; ${RULE_COUNT} published rules</span>
      </div>
      <p style="margin:0;line-height:1.6;color:var(--heading,#334155);font-size:15px"><strong>${g.answerEn(esc(repo_name))}</strong></p>
    </div>

    ${description ? `<p style="line-height:1.6;color:var(--body,#475569)"><strong>What it is:</strong> ${esc(description)}</p>` : ""}

    ${flagsHtml}

    <h2 style="font-size:18px;margin:24px 0 8px">Audit summary</h2>
    <table style="border-collapse:collapse;width:100%;font-size:14px">
      <tbody>
        <tr><td style="padding:6px 12px 6px 0;color:var(--muted,#64748b)">Security grade</td><td style="padding:6px 0;font-weight:600;color:var(--g-color,${g.color})">${g.icon} ${g.label}</td></tr>
        <tr><td style="padding:6px 12px 6px 0;color:var(--muted,#64748b)">Quality score</td><td style="padding:6px 0">${Math.round(quality_score || 0)}/100</td></tr>
        <tr><td style="padding:6px 12px 6px 0;color:var(--muted,#64748b)">GitHub stars</td><td style="padding:6px 0">${starsK(stars)}</td></tr>
        ${language ? `<tr><td style="padding:6px 12px 6px 0;color:var(--muted,#64748b)">Language</td><td style="padding:6px 0">${esc(language)}</td></tr>` : ""}
        ${license ? `<tr><td style="padding:6px 12px 6px 0;color:var(--muted,#64748b)">License</td><td style="padding:6px 0">${esc(license)}</td></tr>` : ""}
        ${last_commit_at ? `<tr><td style="padding:6px 12px 6px 0;color:var(--muted,#64748b)">Last updated</td><td style="padding:6px 0"><time datetime="${last_commit_at}">${formatDate(last_commit_at)}</time></td></tr>` : ""}
      </tbody>
    </table>

    <h2 style="font-size:18px;margin:24px 0 8px">Check before you install</h2>
    <ul style="line-height:1.8;color:var(--body,#475569);padding-left:20px">
      <li>What credentials does it ask for, and where are they stored?</li>
      <li>Is the maintainer identifiable and the repo actively maintained?</li>
      <li>Read the install scripts and network calls before trusting it.</li>
    </ul>

    <div style="display:flex;flex-wrap:wrap;gap:12px;margin:28px 0">
      <a href="${analyzerUrl}" style="background:#4f46e5;color:#fff;text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:600;font-size:14px">Run a live scan →</a>
      <a href="${skillUrl}" style="border:1px solid var(--btn-border,#cbd5e1);color:var(--heading,#334155);text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:600;font-size:14px">Full details &amp; install</a>
      <a href="/enterprise/" style="border:1px solid var(--btn-border,#cbd5e1);color:var(--heading,#334155);text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:600;font-size:14px">5-dimension deep audit</a>
    </div>
    <p style="font-size:13px;margin:4px 0 0"><a href="${esc(categoryUrl)}" style="color:var(--link,#4f46e5);text-decoration:none">Browse all ${esc(catLabel)} skills &rarr;</a></p>
    <p style="font-size:12px;color:var(--subtle,#94a3b8);line-height:1.6;border-top:1px solid var(--border,#e2e8f0);padding-top:16px;margin-top:28px">
      This is AgentSkillsHub's free basic audit: an automated rule-based scan with <a href="${HOW_WE_GRADE_PATH}" style="color:var(--muted,#94a3b8)">${RULE_COUNT} published
      rules</a> built on SlowMist's agent-security taxonomy (credential theft, obfuscated payloads, privilege escalation, covert instructions to the agent, and more),
      applied the same way to every open-source AI agent skill and MCP server we grade. It reads the README, not the code; stars and other repository data refresh every 8 hours, and every grade is redone when the rules change. A ${g.label} grade is a scan
      result, not a guarantee &mdash; deep 5-dimension audits (code &middot; credentials &middot; vendor &middot;
      supply-chain &middot; operational) are available for <a href="/enterprise/" style="color:var(--link,#4f46e5)">enterprise</a>.
      ${skill.readme_fetched_at ? `README read: <time datetime="${skill.readme_fetched_at}">${formatDate(skill.readme_fetched_at)}</time>. ` : ""}${skill.security_scanned_at ? `Last checked: <time datetime="${skill.security_scanned_at}">${formatDate(skill.security_scanned_at)}</time>.` : ""}
    </p>
    ${browseFooter(["Every skill page, A–Z", "Every security audit, A–Z"], ";border-top:0;padding-top:0;margin-top:8px")}
  </div>
</body>
</html>`;
}

async function main() {
  console.log("Generating /audit/ pages…");
  const skills = await fetchAllSkills();
  const graded = skills.filter(hasAuditPage);
  const flaggedCount = graded.filter((s) => FLAGGED_GRADES.has(s.security_grade)).length;
  console.log(
    `  ${graded.length} audit-worthy skills of ${skills.length} total ` +
      `(>=${POPULAR_STARS_FOR_AUDIT}★ or flagged/retained>=${MIN_STARS_FOR_AUDIT}★; ${flaggedCount} flagged)`,
  );

  // B2: keep the A–Z directory, stop the title experiment and the rotating links between
  // withdrawn reports. Exclude rename stubs. 12-23: a report whose repository has a /skill/
  // page (written earlier in the build) is a redirect to it (splitReports).
  const sharedNames = sharedRepoNames(graded);
  const distDir = "dist";
  const skillPage = (name) => join(distDir, "skill", ...name.split("/"), "index.html");
  const hasSkillPage = (name) => existsSync(skillPage(name));
  const auditDir = (name) => join(distDir, "audit", ...name.split("/"));
  const { merged, reports } = splitReports(graded, hasSkillPage);
  for (const skill of merged) {
    mkdirSync(auditDir(skill.repo_full_name), { recursive: true });
    writeFileSync(join(auditDir(skill.repo_full_name), "index.html"), redirectStubHtml(skill.repo_full_name, "skill"));
  }
  const titles = reports.map((s) => auditTitle(s, sharedNames));
  for (const [i, skill] of reports.entries()) {
    mkdirSync(auditDir(skill.repo_full_name), { recursive: true });
    writeFileSync(join(auditDir(skill.repo_full_name), "index.html"), pageHtml(skill, titles[i]));
  }
  writeFileSync(join(distDir, AUDIT_MANIFEST), JSON.stringify(reports.map((s) => s.repo_full_name)));
  const farmed = graded.length - merged.length - reports.length;
  console.log(`  ✓ ${merged.length} audit URLs → redirect to their /skill/ page; ${reports.length} reports kept (noindex, follow); ${farmed} star-farmed get none`);
  // A title only stays over the limit when the owner/repo alone does not fit.
  const tooLong = titles.filter((t) => displayWidth(t) > TITLE_MAX_WIDTH).length;
  const repeated = titles.length - new Set(titles.map((t) => t.toLowerCase())).size;
  console.log(`  titles: ${tooLong} over ${TITLE_MAX_WIDTH} characters, ${repeated} repeated`);

  // Old names of renamed repositories (skill-redirects.mjs). Their /skill/ URLs have had redirect
  // pages since 2026-11-01; their /audit/ URLs had none and answered 404. Search Console, 08-18
  // to 11-18: 185 audit URLs that no longer have a page drew 46 clicks and 2,182 impressions, most
  // of them old names (/audit/MCPBlender/blender-mcp/ alone: 430 impressions). An old name gets a
  // redirect page when its new name has an audit URL in this build, straight to the new name's
  // /skill/ page where there is one (oldNameSection), so that there is never a second hop.
  const auditPage = (name) => join(auditDir(name), "index.html");
  const redirects = await fetchSkillRedirects();
  const stubs = stubsToWrite(redirects, (name) => existsSync(auditPage(name)))
    .filter(([, to]) => existsSync(auditPage(to)));
  for (const [from, to] of stubs) {
    mkdirSync(auditDir(from), { recursive: true });
    writeFileSync(auditPage(from), redirectStubHtml(to, oldNameSection(to, hasSkillPage)));
  }
  console.log(`  ✓ ${stubs.length} audit redirect pages at old repository names (${redirects.length} redirects)`);
}

main().catch((err) => {
  console.error("generate-audit-pages failed:", err);
  process.exit(1);
});
