import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FROZEN_PAGE_LINKS, FROZEN_PAGE_LINKS_UNTIL, readScenarioDefs, skillPageRule } from "./skill-page-rule.mjs";
import { MIN_STARS_FOR_PAGE } from "./shared-utils.mjs";
import { reviewedOnlyRepos } from "./scenario-kinds.mjs";
import { PINNED_TOP_SKILLS } from "./pinned-top-skills.mjs";
import { featuredRepoSet } from "./featured-repos.mjs";
import { COMPARISON_LINKS } from "../src/data/comparisonLinks.mjs";

const repo = (name, stars) => ({ repo_full_name: name, stars });
const farmed = (name, stars = 600) => ({ repo_full_name: name, stars, forks: 0 });
const noSearch = { repos: [] };

test("a repo at the star floor has a page, one under it does not", () => {
  const hasPage = skillPageRule([]);
  assert.equal(hasPage(repo("open-webui/mcpo", MIN_STARS_FOR_PAGE)), true);
  assert.equal(hasPage(repo("Graphify-Labs/REAgraph", 11)), false);
  assert.equal(hasPage(repo("someone/no-stars-field", undefined)), false);
});

test("a repo a scenario page admits under the floor has a page, whatever its letter case", () => {
  const hasPage = skillPageRule([{ slug: "x", match: { admit_reviewed: ["Some-Owner/Tiny-Repo"] } }]);
  assert.equal(hasPage(repo("some-owner/tiny-repo", 3)), true);
  assert.equal(hasPage(repo("Some-Owner/Tiny-Repo", 3)), true);
  assert.equal(hasPage(repo("some-owner/other", 3)), false);
});

test("a name that is not owner/repo has no page", () => {
  const hasPage = skillPageRule([]);
  assert.equal(hasPage(repo("just-a-name", 9000)), false);
  assert.equal(hasPage(repo("a/b/c", 9000)), false);
});

test("a star-farmed repo gets no page (2026-12-30); one fork or an unknown fork count keeps it", () => {
  const hasPage = skillPageRule([], noSearch);
  assert.equal(hasPage(farmed("Cli-red/autogen", 612)), false);
  assert.equal(hasPage({ ...farmed("Cli-red/autogen", 612), forks: 1 }), true);
  assert.equal(hasPage({ ...farmed("Cli-red/autogen", 612), forks: undefined }), true);
});

test("a star-farmed repo someone chose, or one people search for, keeps its page", () => {
  const defs = [{ slug: "x", match: { admit_reviewed: ["Owner/Admitted"] } }];
  const hasPage = skillPageRule(defs, { repos: ["owner/searched"] });
  const chosen = ["Owner/Admitted", "Owner/Searched", PINNED_TOP_SKILLS[0], [...featuredRepoSet()][0], COMPARISON_LINKS[0].b];
  for (const name of chosen) assert.equal(hasPage(farmed(name)), true, name);
  assert.equal(hasPage(farmed("Owner/Nobody")), false);
});

test("a star-farmed repo a reviewed-only page lists keeps its page", () => {
  const page = readScenarioDefs().find((s) => !s.retired && s.match?.reviewed_only);
  const listed = [...reviewedOnlyRepos([page])][0];
  assert.ok(listed, "a reviewed-only page with a reviewed repo");
  assert.equal(skillPageRule([page], noSearch)(farmed(listed)), true, listed);
  assert.equal(skillPageRule([], noSearch)(farmed(listed)), false, listed);
});

test("until the freeze ends, star-farmed repos that frozen pages link to keep their pages", () => {
  const hasPage = skillPageRule([], noSearch);
  assert.equal(hasPage(farmed("rupert863/security-auth-kit", 311)), true); // a /best/authentication/ card
  assert.equal(hasPage(farmed("klarluft/pitupitu", 195)), true); // a /daily/2026-11-04/ pick
});

test("the frozen-page list goes when the freeze ends", () => {
  const guard = readFileSync(new URL("../../ops/geo/check_frozen.py", import.meta.url), "utf8");
  const [, y, m, d] = guard.match(/FROZEN_UNTIL = date\((\d{4}), (\d+), (\d+)\)/);
  assert.equal(FROZEN_PAGE_LINKS_UNTIL, `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
  const today = new Date().toISOString().slice(0, 10);
  assert.ok(today <= FROZEN_PAGE_LINKS_UNTIL || FROZEN_PAGE_LINKS.size === 0,
    "The freeze is over: empty FROZEN_PAGE_LINKS in skill-page-rule.mjs and have the /best/ matcher leave star-farmed repos out.");
});

test("the site's own scenario file loads", () => {
  const defs = readScenarioDefs();
  assert.ok(Array.isArray(defs) && defs.length > 50);
  assert.equal(typeof skillPageRule(defs), "function");
});
