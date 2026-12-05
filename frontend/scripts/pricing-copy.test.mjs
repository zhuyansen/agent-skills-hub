/**
 * Pages state the prices the checkout charges (src/lib/pricing.mjs, re-exported by checkout.ts).
 * index.html is static and cannot import them, so this checks it word for word; the generators
 * import them. Until 2026-12-05 pages said Pro $39/yr, Fast-Track $49 and Team CI $29/mo, the
 * sponsor card called the free Fast-Track a "$49 value", and /submit/ claimed "20K+ monthly
 * developers", which no analytics export backed.
 *
 * Run: node --test scripts/pricing-copy.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PRO_PRICE_TEXT, USD_PRICING, zhPrice } from "../src/lib/pricing.mjs";
import { buildHomeMarkdown } from "./home-markdown.mjs";

const { proEarly, proStandard, fastTrack, fastTrackOriginal, ciGate } = USD_PRICING;

test("Chinese prices and the Pro wording follow USD_PRICING", () => {
  assert.equal(zhPrice("$29/yr"), "$29/年");
  assert.equal(zhPrice("$49/mo"), "$49/月");
  assert.equal(zhPrice("$19"), "$19");
  assert.equal(PRO_PRICE_TEXT.en, `${proEarly} for the first 100 orders, then ${proStandard}`);
  assert.equal(PRO_PRICE_TEXT.zh, `前 100 单 ${zhPrice(proEarly)}，之后 ${zhPrice(proStandard)}`);
});

test("the home page shell (index.html) states the checkout's prices", () => {
  const html = readFileSync("index.html", "utf8");
  for (const phrase of [
    `Pro Deep Search (${PRO_PRICE_TEXT.en})`,
    `Fast-Track Security Audit (${fastTrack}, was ${fastTrackOriginal})`,
    `Team CI Skill Gate (${ciGate})`,
    `Starting price: free (paid plans from ${fastTrack})`,
  ]) assert.ok(html.includes(phrase), `index.html lacks "${phrase}"`);
});

test("index.md (the home page for text/markdown) states them too", () => {
  const md = buildHomeMarkdown({ site: "https://agentskillshub.top", counts: null, indexCount: 1, generatedDate: "2026-12-05" });
  assert.ok(md.includes(`Pro Deep Search (${PRO_PRICE_TEXT.en}), Fast-Track Audit (${fastTrack}, was ${fastTrackOriginal}), CI Skill Gate (${ciGate})`));
});

/** Every page source: the shell, the generators and the SPA (tests excluded). */
function pageSources(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) pageSources(path, out);
    else if (/\.(mjs|ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(path);
  }
  return out;
}

test("no page source keeps a retired price or the old reach claim", () => {
  const retired = [/\$39\/(yr|年)/, /\$29\/(mo|月)/, /¥365/, /20K\+/, /2 万\+/, /\$49 value/, /价值 \$49/];
  const files = ["index.html", ...pageSources("scripts"), ...pageSources("src")].filter((f) => !f.endsWith("pricing.mjs"));
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const re of retired) assert.ok(!re.test(text), `${file} still says ${re}`);
  }
});
