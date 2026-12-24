/**
 * scripts/check-live-pages.mjs: what counts as an error after a deploy, and what is only a change.
 * No network: only the reading and comparing are tested.
 *
 * Run: node --test scripts/check-live-pages.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { googlebotAllowed, pageErrors, pageWarnings, readPage, sample } from "./check-live-pages.mjs";

const URL_A = "https://example.test/best/a/";
const page = (head, body = "<h1>A</h1><p>Some words here.</p>") => `<!doctype html><html><head><title>A page</title>${head}</head><body>${body}</body></html>`;
const good = `<link rel="canonical" href="${URL_A}" /><meta name="robots" content="index, follow, max-image-preview:large" />`;
const errorsOf = (head, header = null) => pageErrors(URL_A, readPage(page(head)), header);

test("a healthy page has no errors", () => {
  assert.deepEqual(errorsOf(good), []);
  assert.deepEqual(errorsOf(good, "max-snippet:-1"), []);
});

test("noindex is caught in either meta tag, any attribute order, and in the header", () => {
  const canonical = `<link href='${URL_A}' rel='canonical'>`;
  assert.match(errorsOf(`${canonical}<meta name="robots" content="noindex, follow">`)[0], /noindex/);
  assert.match(errorsOf(`${canonical}<meta content="NOINDEX" name="googlebot">`)[0], /noindex/);
  assert.match(errorsOf(`${canonical}<meta name="robots" content="none">`)[0], /none/);
  assert.match(errorsOf(canonical, "noindex")[0], /X-Robots-Tag/);
  assert.match(errorsOf(canonical, "googlebot: noindex")[0], /X-Robots-Tag/);
});

test("a noindex aimed at another bot, or commented out, is not an error", () => {
  assert.deepEqual(errorsOf(good, "bingbot: noindex"), []);
  assert.deepEqual(errorsOf(`${good}<!-- <meta name="robots" content="noindex"> -->`), []);
});

test("a missing, repeated or foreign canonical is an error", () => {
  assert.deepEqual(errorsOf(""), ["no canonical"]);
  assert.match(errorsOf(`${good}<link rel="canonical" href="https://example.test/">`)[0], /2 canonicals/);
  assert.match(errorsOf(`<link rel="canonical" href="https://example.test/">`)[0], /points at https:\/\/example\.test\/$/);
  assert.match(errorsOf(`<link rel="canonical" href="https://example.test/best/a">`)[0], /points at/);
});

test("changes since the last run are warnings; without a last run there are none", () => {
  const ld = `<script type="application/ld+json">{"@graph":[{"@type":"ItemList"},{"@type":["Article","TechArticle"]}]}</script>`;
  const before = readPage(page(good + ld, `<p>${"word ".repeat(200)}</p>`));
  assert.deepEqual(before.types, ["Article", "ItemList", "TechArticle"]);
  const after = { ...readPage(page(good, `<p>${"word ".repeat(100)}</p>`)), title: "Another" };
  const warnings = pageWarnings(before, after);
  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /title was "A page", now "Another"/);
  assert.match(warnings[1], /visible text fell/);
  assert.match(warnings[2], /lost Article, ItemList, TechArticle/);
  assert.deepEqual(pageWarnings(before, before), []);
  assert.deepEqual(pageWarnings(undefined, after), []);
});

test("robots.txt: Googlebot's own group replaces *, the longest rule wins, Allow wins a tie", () => {
  const txt = `User-agent: *
Allow: /
Disallow: /*?page=
Disallow: /best-runs/*.html$

User-agent: ChatGPT-User
User-agent: Claude-User
Disallow: /
`;
  assert.equal(googlebotAllowed(txt, "/best/a/"), true);
  assert.equal(googlebotAllowed(txt, "/skills?page=2"), false);
  assert.equal(googlebotAllowed(txt, "/best-runs/x.html"), false);
  assert.equal(googlebotAllowed(txt, "/best-runs/x.html5"), true);
  assert.equal(googlebotAllowed(`${txt}\nUser-agent: Googlebot\nDisallow: /best/ # oops`, "/best/a/"), false);
  assert.equal(googlebotAllowed("User-agent: *\nDisallow: /", "/"), false);
  assert.equal(googlebotAllowed("User-agent: *\nDisallow:", "/"), true);
  assert.equal(googlebotAllowed("User-agent: *\nDisallow: /a\nAllow: /a", "/a"), true);
});

test("sample spreads over the list and never repeats a URL", () => {
  const urls = Array.from({ length: 100 }, (_, i) => `u${i}`);
  assert.deepEqual(sample(urls, 3), ["u0", "u50", "u99"]);
  assert.deepEqual(sample(["a", "b"], 3), ["a", "b"]);
  assert.deepEqual(sample([], 3), []);
});
