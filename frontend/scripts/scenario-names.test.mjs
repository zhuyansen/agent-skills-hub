/**
 * No list on a /best/ page shows two different repos under one name (2026-12-05: two "awesome-claude-skills",
 * "kiln" and "Kiln", "skills" and "Skills", three "seo-audit-skill"). A shared name, in any case, is shown as
 * owner/repo.
 *
 * Run: node --test scripts/scenario-names.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { listNames } from "../src/lib/repoBrand.mjs";
import { allRuns, runsSectionHtml, runsFor } from "./scenario-runs.mjs";
import { cardNamer } from "./scenario-cards.mjs";

const plain = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();

/** The names one rendered test section shows in its tables and its not-run list, one per repo. */
function sectionNames(html) {
  const rows = [...html.matchAll(/<td class="bp-tr-skill"><b>(.*?)<\/b>/g)].map((m) => plain(m[1]));
  const notRun = [...html.matchAll(/<li><b>(.*?)<\/b>:/g)].map((m) => plain(m[1]));
  return [...rows, ...notRun];
}

test("listNames gives owner/repo only to names two repos share, in any case", () => {
  const names = listNames([["instruktlabs/kiln", "kiln"], ["codeofaxel/Kiln", "Kiln"], ["a/solo", "solo"], ["a/solo", "solo"]]);
  assert.equal(names("instruktlabs/kiln", "kiln"), "instruktlabs/kiln");
  assert.equal(names("codeofaxel/Kiln", "Kiln"), "codeofaxel/Kiln");
  assert.equal(names("a/solo", "solo"), "solo");   // the same repo twice is not a clash
});

test("no test section names two repos alike in its tables and not-run list", () => {
  for (const [key, run] of Object.entries(allRuns())) {
    const html = runsSectionHtml({ ...run, passages: [] });
    const seen = new Map();
    for (const n of sectionNames(html)) {
      assert.ok(!seen.has(n.toLowerCase()), `${key}: "${n}" and "${seen.get(n.toLowerCase())}" in one section`);
      seen.set(n.toLowerCase(), n);
    }
  }
});

test("the reported clashes now show their owners", () => {
  const html = (key) => runsSectionHtml(runsFor(key) || { ...allRuns()[key], passages: [] });
  assert.match(html("3d-mcp"), /<b>instruktlabs\/kiln<\/b>/);
  assert.match(html("3d-mcp"), /<li><b>codeofaxel\/Kiln<\/b>/);
  assert.match(html("ai-design"), /<b>emilkowalski\/skills<\/b>/);
  assert.match(html("ai-design"), /<b>MengTo\/Skills<\/b>/);
  assert.match(html("code-review"), /<b>alibaba\/open-code-review<\/b>/);
  assert.match(html("code-review"), /<b>spencermarx\/open-code-review<\/b>/);
});

test("cards: a shared name shows owner/repo, a sub-skill keeps its own name", () => {
  const cards = [
    { repo_full_name: "ComposioHQ/awesome-claude-skills", repo_name: "awesome-claude-skills" },
    { repo_full_name: "travisvn/awesome-claude-skills", repo_name: "awesome-claude-skills" },
    { repo_full_name: "instruktlabs/kiln", repo_name: "kiln" },
    { repo_full_name: "codeofaxel/Kiln", repo_name: "Kiln" },
    { repo_full_name: "anthropics/skills", repo_name: "pdf", sub_path: "skills/pdf" },
    { repo_full_name: "someone/pdf", repo_name: "pdf" },
  ];
  const name = cardNamer(cards);
  assert.deepEqual(cards.map(name), [
    "ComposioHQ/awesome-claude-skills", "travisvn/awesome-claude-skills", "instruktlabs/kiln", "codeofaxel/Kiln", "pdf", "pdf",
  ]);
});
