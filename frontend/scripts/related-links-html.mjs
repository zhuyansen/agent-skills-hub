/**
 * HTML for the recently-added and random link blocks (related-links.mjs picks them) and for the
 * line under a static page that links the A–Z directory (generate-browse-pages.mjs).
 */
import { esc, starsK } from "./shared-utils.mjs";
import { displayName } from "../src/lib/repoBrand.mjs";
import { BROWSE_PATH } from "./browse-pages.mjs";

const LINK = "color:var(--link,#4f46e5);text-decoration:none";
const MUTED = "color:var(--subtle,#94a3b8);font-size:13px";

function skillItem(s) {
  return `
          <li style="margin:4px 0"><a href="/skill/${esc(s.repo_full_name)}/" style="${LINK}">${esc(displayName(s.repo_full_name, s.repo_name))}</a> <span style="${MUTED}">⭐ ${starsK(s.stars)}</span></li>`;
}

// Heading and list only: until 12-24 each block opened with a sentence that read the same on
// every page ("The newest pages in this category on Agent Skills Hub:").
function section(title, items) {
  return `<section style="margin-top:20px">
        <h2 style="font-size:18px;color:var(--fg,#1e293b);margin-bottom:8px">${title}</h2>
        <ul style="list-style:none;padding:0">${items.map(skillItem).join("")}
        </ul>
      </section>`;
}

/** The two blocks on a /skill/ page, in the page's language (`c` is skillCopy(lang)). */
export function skillLinkBlocks({ recent, random }, c, catText) {
  return [
    recent.length ? section(c.recentTitle(catText), recent) : "",
    random.length ? section(c.randomTitle, random) : "",
  ].filter(Boolean).join("\n      ");
}

/** The line under a static page that links the A–Z directory. `labels` = [skills, audits]. */
export function browseFooter([skills, audits], style = "") {
  const nav = [
    `<a href="${BROWSE_PATH}#skills" style="${LINK}">${skills}</a>`,
    `<a href="${BROWSE_PATH}#audits" style="${LINK}">${audits}</a>`,
    `<a href="/compare/" style="${LINK}">Comparisons</a>`,
    `<a href="/best/browser-automation/" style="${LINK}">Browser Automation</a>`,
    `<a href="/best/cli-tools/" style="${LINK}">CLI Tools</a>`,
    `<a href="/best/refactoring/" style="${LINK}">Refactoring</a>`,
    `<a href="/enterprise/" style="${LINK}">Enterprise</a>`,
    `<a href="/contact/" style="${LINK}">Contact</a>`,
  ].join(" &middot; ");
  return `<p style="margin:24px 0 0;padding-top:12px;border-top:1px solid var(--border,#e2e8f0);font-size:13px;line-height:1.8;color:var(--muted,#64748b)${style}">
        ${nav}
      </p>`;
}

/** The related lists as JSON for <meta name="ash:related">, which the React page reads: recently
 *  added, random, and (since 12-23) the topic-matched alternatives, which replaced the React
 *  page's same-category list of the biggest repositories. */
export function relatedMeta({ recent, random, alts = [] }) {
  const row = (s) => [s.repo_full_name, displayName(s.repo_full_name, s.repo_name), s.stars || 0];
  if (!recent.length && !random.length && !alts.length) return "";
  const lists = { recent: recent.map(row), random: random.map(row), alts: alts.map(row) };
  return `\n  <meta name="ash:related" content="${esc(JSON.stringify(lists))}" />`;
}
