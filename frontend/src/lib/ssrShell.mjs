/**
 * The first paint of a pre-rendered page that the app then takes over (/skill/, /category/),
 * shared by the generator that writes the page and the app that replaces it.
 *
 * Until 2026-12 such a page changed its look three times before settling. No theme was set
 * before the app ran, so on a site that is dark by default the static content first showed
 * dark-on-white; then a spinner on a dark page while the route's code loaded; then the static
 * content again, now dark-on-dark and unreadable; then the page. The content also jumped 40px
 * at each step (its top margin collapsed through <body>) and again when the header arrived.
 *
 * Now the static page
 *   - sets the theme before the first paint, the way the app will (THEME_SCRIPT);
 *   - holds the header's place with an empty bar of the same height (the app's header
 *     replaces it), drawn by CSS so the page gains no text and no links;
 *   - sits in the column the app's page uses, so the swap does not move the text sideways.
 * The static content is written in light colors; in the dark theme it is shown inverted.
 * The styles for every class used here are in src/index.css ("Pre-rendered page shell").
 *
 * Test: node --test scripts/ssr-shell.test.mjs
 */

/** The class of the column that holds the static content; the app looks for it. */
export const SHELL_CLASS = "ssr-shell";

/**
 * Dark unless the visitor chose light: the same rule as getInitialTheme() in
 * src/contexts/ThemeContext.tsx. A browser that blocks storage throws on the read, and gets dark.
 */
export const THEME_SCRIPT =
  '<script>try{if(localStorage.getItem("theme")!=="light")document.documentElement.classList.add("dark")}' +
  'catch(e){document.documentElement.classList.add("dark")}</script>';

/**
 * Per page type: whether the app's header has a breadcrumb row there (it is taller), and the
 * column of the app's page (<main> in SkillDetailPage.tsx and CategoryPage.tsx), in rem as
 * that one is: "max-w-4xl px-4 py-6" and "max-w-6xl px-4 py-8".
 */
const KINDS = {
  skill: { crumb: true, maxWidth: 56, padTop: 1.5 },
  category: { crumb: false, maxWidth: 72, padTop: 2 },
};
const PAD_SIDE = 1;
const PAD_BOTTOM = 2.5;

function kindOf(kind) {
  const found = KINDS[kind];
  if (!found) throw new Error(`ssrShell: unknown page kind "${kind}"`);
  return found;
}

/** The empty bar that keeps the header's height until the app draws the real one. No strip for the
 *  top banner above it since 12-24: the app shows that banner only on the pages frozen for the
 *  GIGALinks test (lib/frozenPages.ts), and /skill/ and /category/ are not among them. */
function barHtml(crumb) {
  const cls = crumb ? "ssr-bar ssr-bar--crumb" : "ssr-bar";
  return `<div class="${cls}" aria-hidden="true"><div class="ssr-bar-main"><span class="ssr-bar-brand"></span></div></div>`;
}

/**
 * Opens the content of #root: the page wrapper, the header's placeholder, then the column the
 * static content goes in. Padding, not margin: a top margin here collapses through <body> and
 * moves the whole page when the app replaces this markup. Close with SHELL_CLOSE.
 */
export function shellOpen(kind) {
  const { crumb, maxWidth, padTop } = kindOf(kind);
  const column =
    `max-width:${maxWidth}rem;margin:0 auto;padding:${padTop}rem ${PAD_SIDE}rem ${PAD_BOTTOM}rem;` +
    "font-family:system-ui,-apple-system,sans-serif;color:#1e293b";
  return `<div class="ssr-page ssr-page--${kind}">${barHtml(crumb)}<div class="${SHELL_CLASS}" style="${column}">`;
}

export const SHELL_CLOSE = "</div></div>";

/** Whether this #root markup was written by shellOpen(), so the app can show it while it loads. */
export function isSsrShell(html) {
  return typeof html === "string" && html.includes(`class="${SHELL_CLASS}"`);
}
