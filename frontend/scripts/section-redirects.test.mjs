/**
 * /best/anti-slop-ui/ was a 404 (2026-12-05): the interface test is a section of /best/anti-slop/, but its key
 * reads like a page. Every test key that is not a page of its own must have a redirect stub to its section.
 *
 * Run: node --test scripts/section-redirects.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sectionRedirects } from "./section-redirects.mjs";
import { allRuns } from "./scenario-runs.mjs";

const SCENARIOS = JSON.parse(readFileSync(new URL("./scenario-keywords.json", import.meta.url), "utf-8"));
const LIVE = new Set(SCENARIOS.filter((s) => !s.retired).map((s) => s.slug));

test("/best/anti-slop-ui/ and its Chinese twin point to the interface test on /best/anti-slop/", () => {
  const to = Object.fromEntries(sectionRedirects().map((r) => [r.path, r.to]));
  assert.equal(to["best/anti-slop-ui"], "/best/anti-slop/#test-results-ui");
  assert.equal(to["best/anti-slop-ui/zh"], "/best/anti-slop/zh/#test-results-ui");
});

test("every test key is a live /best/ page or has a redirect stub, so /best/<key>/ never 404s", () => {
  const stubs = new Set(sectionRedirects().map((r) => r.path));
  for (const key of Object.keys(allRuns())) {
    assert.ok(LIVE.has(key) || (stubs.has(`best/${key}`) && stubs.has(`best/${key}/zh`)), `/best/${key}/ has no page and no redirect`);
  }
});

test("a stub points to a live page and to the section the test renders under", () => {
  const runs = { "x-ui": { page: "anti-slop", anchor: "test-results-ui" }, other: { page: "anti-slop" }, "anti-slop": {} };
  assert.deepEqual(sectionRedirects(runs), [
    { path: "best/x-ui", to: "/best/anti-slop/#test-results-ui" },
    { path: "best/x-ui/zh", to: "/best/anti-slop/zh/#test-results-ui" },
    { path: "best/other", to: "/best/anti-slop/#test-results" },
    { path: "best/other/zh", to: "/best/anti-slop/zh/#test-results" },
  ]);
  for (const r of sectionRedirects()) assert.ok(LIVE.has(r.to.split("/")[2]), `${r.path} points to a page that is not live`);
});

test("the stub generator strips the fragment from the canonical URL", () => {
  const src = readFileSync(new URL("./generate-static-pages.mjs", import.meta.url), "utf-8");
  assert.match(src, /\.\.\.sectionRedirects\(\)/);
  assert.match(src, /rel="canonical" href="https:\/\/agentskillshub\.top\$\{r\.to\.split\("#"\)\[0\]\}"/);
});
