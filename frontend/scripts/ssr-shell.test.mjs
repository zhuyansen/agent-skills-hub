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
    assert.doesNotMatch(html, /margin:\d+px/, kind);
  }
});

test("each page type sits in the column of the app's page", () => {
  // <main className="max-w-4xl mx-auto px-4 py-6"> and "max-w-6xl mx-auto px-4 py-8":
  // 56rem and 72rem wide, 16px at the sides, 24px and 32px above.
  assert.match(read("../src/pages/SkillDetailPage.tsx"), /<main className="max-w-4xl mx-auto px-4 py-6">/);
  assert.match(read("../src/pages/CategoryPage.tsx"), /<main className="max-w-6xl mx-auto px-4 py-8">/);
  assert.match(shellOpen("skill"), /max-width:896px;margin:0 auto;padding:24px 16px 40px;/);
  assert.match(shellOpen("category"), /max-width:1152px;margin:0 auto;padding:32px 16px 40px;/);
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

test("the placeholder is as tall as the header (measured 2026-12-05)", () => {
  // SiteHeader.tsx at 320–1920px: strip 31.66px; header 53px, with a breadcrumb row 78px
  // below 640px and 74px from 640px up.
  const css = read("../src/index.css");
  assert.match(css, /\.ssr-bar-top \{\s*box-sizing: border-box;\s*height: calc\(44px \/ 3 \+ 17px\);/);
  assert.match(css, /\.ssr-bar-main \{\s*box-sizing: border-box;\s*height: 53px;/);
  assert.match(css, /\.ssr-bar--crumb \.ssr-bar-main \{\s*height: 78px;/);
  assert.match(css, /@media \(min-width: 640px\) \{\s*\.ssr-bar--crumb \.ssr-bar-main \{\s*height: 74px;/);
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
