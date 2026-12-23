/**
 * The "At a glance" line on a static /skill/ page and the <meta name="ash:glance"> tag the React
 * page reads it from (src/lib/skillGlance.mjs builds the facts and the sentence).
 */
import { biAttrs, esc } from "./shared-utils.mjs";
import { GLANCE_LABEL, glanceText } from "../src/lib/skillGlance.mjs";

/** The line under the page's byline, or "" when there is nothing to say. */
export function glanceHtml(facts, lang = "en") {
  const en = facts ? glanceText(facts, "en") : "";
  if (!en) return "";
  const zh = glanceText(facts, "zh");
  const i = lang === "zh" ? 1 : 0;
  return `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155"><strong ${biAttrs(GLANCE_LABEL[0], GLANCE_LABEL[1])}>${esc(GLANCE_LABEL[i])}</strong> <span ${biAttrs(en, zh)}>${esc(i ? zh : en)}</span></p>`;
}

/** The facts as JSON for the React page, or "" when there is nothing to say. */
export function glanceMeta(facts) {
  if (!facts || !glanceText(facts, "en")) return "";
  return `\n  <meta name="ash:glance" content="${esc(JSON.stringify(facts))}" />`;
}
