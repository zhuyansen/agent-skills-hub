// node --test scripts/ssr-shell.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { SHELL_CLASS, SHELL_CLOSE, THEME_SCRIPT, isSsrShell, shellOpen } from "../src/lib/ssrShell.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFileSync(join(here, path), "utf-8");

/** Runs THEME_SCRIPT against a fake page and returns the classes it put on <html>. */
function themeClasses(localStorage) {
  const classes = new Set();
  const document = { documentElement: { classList: { add: (name) => classes.add(name) } } };
  const code = THEME_SCRIPT.replace(/^<script>/, "").replace(/<\/script>$/, "");
  vm.runInNewContext(code, { document, localStorage });
  return [...classes];
}
const storing = (theme) => ({ getItem: (key) => (key === "theme" ? theme : null) });

test("the theme is dark before the first paint unless the visitor chose light", () => {
  assert.deepEqual(themeClasses(storing(null)), ["dark"]);
  assert.deepEqual(themeClasses(storing("dark")), ["dark"]);
  assert.deepEqual(themeClasses(storing("light")), []);
});

test("a browser that blocks storage gets the dark theme, not an error", () => {
  const blocked = { getItem() { throw new Error("SecurityError"); } };
  assert.deepEqual(themeClasses(blocked), ["dark"]);
});

test("the theme script follows the app's own rule", () => {
  // getInitialTheme() in ThemeContext.tsx: a stored light or dark wins, anything else is dark.
  const app = read("../src/contexts/ThemeContext.tsx");
  assert.match(app, /if \(stored === "light" \|\| stored === "dark"\) return stored;/);
  assert.match(app, /return "dark";/);
  assert.match(app, /readStored\("theme"\)/);
});

test("the static content has no top margin to collapse through <body>", () => {
  for (const kind of ["skill", "category"]) {
    const html = shellOpen(kind);
    assert.match(html, /margin:0 auto;/, kind);
    assert.doesNotMatch(html, /margin:[1-9]/, kind);
  }
});

test("each page type sits in the column of the app's page", () => {
  // <main className="max-w-4xl mx-auto px-4 py-6"> and "max-w-6xl mx-auto px-4 py-8":
  // 56rem and 72rem wide, 1rem at the sides, 1.5rem and 2rem above. In rem, as Tailwind's
  // are: in px the column was 108px off for a visitor whose browser font is 20px.
  assert.match(read("../src/pages/SkillDetailPage.tsx"), /<main className="max-w-4xl mx-auto px-4 py-6">/);
  assert.match(read("../src/pages/CategoryPage.tsx"), /<main className="max-w-6xl mx-auto px-4 py-8">/);
  assert.match(shellOpen("skill"), /max-width:56rem;margin:0 auto;padding:1\.5rem 1rem 2\.5rem;/);
  assert.match(shellOpen("category"), /max-width:72rem;margin:0 auto;padding:2rem 1rem 2\.5rem;/);
});

test("the header placeholder is taller where the app's header has a breadcrumb row", () => {
  assert.match(shellOpen("skill"), /class="ssr-bar ssr-bar--crumb"/);
  assert.match(shellOpen("category"), /class="ssr-bar"/);
  assert.match(read("../src/pages/SkillDetailPage.tsx"), /<SiteHeader breadcrumb=/);
  assert.match(read("../src/pages/CategoryPage.tsx"), /<SiteHeader \/>/);
});

test("the placeholder adds no text and no links to the page", () => {
  for (const kind of ["skill", "category"]) {
    const html = shellOpen(kind);
    assert.doesNotMatch(html, /<a\b/, kind);
    assert.equal(html.replace(/<[^>]+>/g, "").trim(), "", kind);
    assert.match(html, /class="ssr-bar[^"]*" aria-hidden="true"/, kind);
  }
});

test("the markup opens and closes the same number of elements", () => {
  for (const kind of ["skill", "category"]) {
    const html = shellOpen(kind) + SHELL_CLOSE;
    const opened = (html.match(/<(div|span)\b/g) || []).length;
    const closed = (html.match(/<\/(div|span)>/g) || []).length;
    assert.equal(opened, closed, kind);
  }
});

test("an unknown page type is an error, not a page without a column", () => {
  assert.throws(() => shellOpen("author"), /unknown page kind "author"/);
});

test("the app recognises the markup it may keep on screen", () => {
  assert.equal(isSsrShell(shellOpen("skill") + "<h1>x</h1>" + SHELL_CLOSE), true);
  assert.equal(isSsrShell('<div style="max-width:800px;margin:40px auto"><h1>x</h1></div>'), false);
  assert.equal(isSsrShell(null), false);
  assert.equal(isSsrShell(undefined), false);
});

test("every class the markup uses is styled in index.css", () => {
  const css = read("../src/index.css");
  const html = shellOpen("skill") + shellOpen("category");
  const classes = new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
  assert.ok(classes.has(SHELL_CLASS));
  // ssr-page--category only names the page type; it needs no rule of its own.
  classes.delete("ssr-page--category");
  for (const name of classes) {
    assert.ok(css.includes(`.${name}`), `index.css has no rule for .${name}`);
  }
  assert.match(css, /\.ssr-in-app \.ssr-bar \{\s*display: none;/);
});

/** rem lengths of Tailwind's spacing scale (0.25rem a step), as the header's classes use them. */
const REM = { "py-0.5": 0.25, "py-1.5": 0.75, "py-2.5": 1.25, "h-8": 2, "mb-2": 0.5, "pb-2": 0.5, "-mb-3": -0.75, "-mb-4": -1 };

test("the placeholder's heights are the header's, from the classes the header has now", () => {
  // If this fails, SiteHeader.tsx changed its spacing: work the new heights out the same way
  // and change the placeholder in index.css with it.
  const header = read("../src/components/SiteHeader.tsx");
  const css = read("../src/index.css");
  for (const classes of [
    "max-w-[1680px] mx-auto px-4 py-1.5 flex items-center justify-center gap-2 text-xs", // the strip
    "px-1.5 py-0.5 rounded bg-white/10 text-white text-[11px]",                           // its badge
    "max-w-[1680px] mx-auto px-4 py-2.5",                                                 // the header
    "w-8 h-8 items-center justify-center",                                                // its tallest items
    '? "mb-2" : ""',                                                                      // gap above the breadcrumb row
    "text-sm -mb-3 sm:-mb-4 pb-2 border-b",                                               // the breadcrumb row
    "text-lg sm:text-xl font-bold",                                                       // the name
    "w-6 h-6 sm:w-7 sm:h-7 shrink-0",                                                     // the logo
  ]) {
    assert.ok(header.includes(classes), `SiteHeader.tsx no longer has "${classes}"`);
  }
  // Strip: padding, the taller of a text-xs line (1rem) and the badge (11px at 4/3 plus its padding), a rule.
  assert.ok(css.includes(`height: calc(${REM["py-1.5"]}rem + max(1rem, 44px / 3 + ${REM["py-0.5"]}rem) + 1px);`));
  // Header: padding, the row, a rule.
  const plain = REM["py-2.5"] + REM["h-8"];
  assert.ok(css.includes(`.ssr-bar-main {\n  box-sizing: border-box;\n  height: calc(${plain}rem + 1px);`));
  // With a breadcrumb row: the gap, a text-sm line (1.25rem), its padding and its own rule, pulled up by its negative margin.
  const crumb = (pull) => plain + REM["mb-2"] + 1.25 + REM["pb-2"] + REM[pull];
  assert.ok(css.includes(`.ssr-bar--crumb .ssr-bar-main {\n  height: calc(${crumb("-mb-3")}rem + 2px);`));
  assert.ok(css.includes(`@media (min-width: 40rem) {\n  .ssr-bar--crumb .ssr-bar-main {\n    height: calc(${crumb("-mb-4")}rem + 2px);`));
  // The name sits in the row: the same height, the header's side padding.
  assert.ok(css.includes(`height: ${plain}rem;\n  margin: 0 auto;\n  padding: 0 1rem;`));
});

test("the placeholder and the column are not sized in px", () => {
  // Measured 2026-12-05 at 16px: strip 31.66px, header 53px, 78px / 74px with a breadcrumb
  // row, the same as the header at 320–1920px. In px they were 18px short at a 20px font.
  const css = read("../src/index.css");
  const rules = css.slice(css.indexOf("Pre-rendered page shell"));
  const sized = [...rules.matchAll(/^\s*(?:height|width|padding|gap|font-size|line-height): ([^;]+);/gm)].map((m) => m[1]);
  assert.ok(sized.length >= 10);
  for (const value of sized) {
    const px = value.replace(/44px \/ 3/, "").replace(/\+ [12]px\)/, ")").match(/\d+px/);
    assert.equal(px, null, `"${value}" is sized in px`);
  }
  assert.doesNotMatch(shellOpen("skill") + shellOpen("category"), /\d+px/);
});

test("the generator writes both page types through this module", () => {
  const generator = read("generate-skill-pages.mjs");
  assert.match(generator, /\$\{shellOpen\("skill"\)\}/);
  assert.match(generator, /\$\{shellOpen\("category"\)\}/);
  assert.equal((generator.match(/\$\{SHELL_CLOSE\}/g) || []).length, 2);
  // Before the stylesheet, so the script never waits for it.
  assert.equal((generator.match(/\$\{THEME_SCRIPT\}\n {2}\$\{scriptTags\.join/g) || []).length, 2);
  assert.doesNotMatch(generator, /margin:40px auto/);
});
