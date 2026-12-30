import { test } from "node:test";
import assert from "node:assert/strict";
import { hasAuditPage } from "./shared-utils.mjs";
import { skillIndexRule } from "./skill-index.mjs";
import { featuredRepoSet } from "./featured-repos.mjs";
import { PINNED_TOP_SKILLS } from "./pinned-top-skills.mjs";
import { COMPARISON_LINKS } from "../src/data/comparisonLinks.mjs";

const classify = skillIndexRule("2026-12-17", { repos: ["owner/earned"] });
const skill = (repo_full_name, stars = 500, first_seen) => ({ repo_full_name, stars, first_seen });

test("the directory keeps old candidates, but even 50k stars alone cannot earn indexing", () => {
  assert.equal(classify(skill("Owner/Quiet", 50000)), "directory");
  assert.equal(classify(skill("Owner/Quiet", 500)), "directory");
  assert.equal(classify(skill("Owner/Earned")), "index");
  assert.equal(classify(skill("Owner/Earned", 499)), "unlisted");
  assert.equal(classify(skill("Owner/New", 85, "2026-12-16")), "unlisted");
});

test("new candidates have 28 days from discovery at UTC build time", () => {
  const rule = (seen) => classify(skill("Owner/New", 500, seen));
  assert.equal(rule("2026-11-19T00:00:00"), "directory");
  assert.equal(rule("2026-11-19T00:00:01.000100"), "index");
  assert.equal(rule("2026-11-19T01:00:00+01:00"), "directory");
  assert.equal(rule("2026-12-17T14:00:00Z"), "index");
  for (const date of ["2026-12-18", "bad date", null, undefined]) assert.equal(rule(date), "directory");
});

test("protect current editorial picks, pinned pages and both sides of comparisons independent of GSC", () => {
  for (const name of [...featuredRepoSet(), ...COMPARISON_LINKS.flatMap((pair) => [pair.a, pair.b])]) {
    assert.equal(classify(skill(name.toUpperCase(), 50)), "index", name);
  }
  for (const name of PINNED_TOP_SKILLS) assert.equal(classify(skill(name, 20)), "index", name);
  assert.equal(classify(skill([...featuredRepoSet()][0], 10)), "unlisted");
});

test("retain the existing report that fell below the star floor without opening the whole tier", () => {
  const report = { ...skill("orwa-mahmoud/nightshift", 396), security_grade: "safe" };
  assert.equal(hasAuditPage(report), true);
  assert.equal(hasAuditPage({ ...report, security_grade: "unknown" }), false);
  assert.equal(hasAuditPage({ ...report, repo_full_name: "owner/other" }), false);
});

test("build reads its local snapshot and rejects an empty replacement", () => {
  assert.equal(typeof skillIndexRule("2026-12-17"), "function");
  assert.throws(() => skillIndexRule("2026-12-17", { repos: [] }), /Empty skill search snapshot/);
});

// Exercise the production generators together, including incremental builds
// which can still have an audit sitemap on disk. No external requests.
test("the HTML, related links, A–Z directory and sitemap agree on B2", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const cwd = mkdtempSync(join(tmpdir(), "ash-index-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dist = join(cwd, "dist");
  mkdirSync(dist);
  writeFileSync(join(dist, "index.html"), readFileSync(new URL("../index.html", import.meta.url)));
  writeFileSync(join(dist, "sitemap-audit.xml"), "<urlset><url>stale</url></urlset>");
  writeFileSync(join(dist, "sub-skill-pages.json"), JSON.stringify([
    { loc: "https://agentskillshub.top/skill/owner/quiet/nested/", lastmod: "2026-12-01" },
  ]));
  // Supply enough rows for both catalog guards, with just two rendered repos.
  const mock = join(cwd, "catalog.mjs");
  writeFileSync(mock, `
    globalThis.fetch = async (url) => {
      const { pathname, searchParams: q } = new URL(url);
      if (!pathname.endsWith("/skills") || q.has("readme_content")) return Response.json([]);
      const offset = Number(q.get("id").slice(3));
      const size = Math.min(10000 - offset, Number(q.get("limit")));
      return Response.json(Array.from({length: size}, (_, i) => {
        const id = offset + i + 1;
        const repo_name = id === 1 ? "quiet" : id === 2 ? "new" : id === 3 ? "farmed" : "other-" + id;
        return { id, repo_name, author_name: "owner", repo_full_name: "owner/" + repo_name,
          category: "agent-tool", stars: id <= 3 ? 9000 : 0, forks: id === 3 ? 0 : undefined, security_grade: "safe",
          first_seen: (id === 2 || id === 3) && q.get("select").includes("first_seen") ? "2026-12-16" : "2025-01-01" };
      }));
    };
  `);
  for (const script of ["skill-pages", "audit-pages", "browse-pages", "sitemap"]) {
    const file = fileURLToPath(new URL(`./generate-${script}.mjs`, import.meta.url));
    execFileSync(process.execPath, ["--import", mock, file], { cwd, env: { ...process.env, ASH_BUILD_DATE: "2026-12-17" } });
  }
  const read = (path) => readFileSync(join(dist, path), "utf8");
  const robots = '<meta name="robots" content="noindex, follow" />';
  assert.ok(read("skill/owner/quiet/index.html").includes(robots));
  assert.ok(!read("skill/owner/new/index.html").includes(robots));
  assert.ok(!read("skill/owner/new/index.html").includes("/skill/owner/quiet/"));
  // 12-23: a report whose repository has a /skill/ page is a redirect to it, and the A–Z
  // directory of reports no longer lists it.
  const auditStub = read("audit/owner/new/index.html");
  assert.ok(auditStub.includes('content="0; url=/skill/owner/new/"'));
  assert.ok(auditStub.includes('rel="canonical" href="https://agentskillshub.top/skill/owner/new/"'));
  assert.ok(!existsSync(join(dist, "browse/audits/o/index.html"))
    || !read("browse/audits/o/index.html").includes("/audit/owner/new/"));
  assert.ok(read("browse/skills/o/index.html").includes("/skill/owner/quiet/"));
  assert.ok(!existsSync(join(dist, "sitemap-audit.xml")));
  assert.ok(!read("sitemap.xml").includes("sitemap-audit"));
  const top = read("sitemap-top.xml");
  assert.ok(top.includes("/skill/owner/new/</loc>"));
  assert.ok(top.includes("/skill/owner/quiet/nested/</loc>"));
  assert.doesNotMatch(top, /\/(audit|browse)\/|\/skill\/owner\/quiet\/<\/loc>/);
  // 12-30: a star-farmed repo (9,000 stars, no fork) gets no /skill/ page and no /audit/ report,
  // and nothing links to it, although it is new enough to be indexed.
  assert.ok(!existsSync(join(dist, "skill/owner/farmed")));
  assert.ok(!existsSync(join(dist, "audit/owner/farmed")));
  assert.ok(!read("skill/owner/new/index.html").includes("/skill/owner/farmed/"));
  assert.ok(!read("index.html").includes("/skill/owner/farmed/"));
  assert.ok(!read("browse/skills/o/index.html").includes("owner/farmed"));
  assert.doesNotMatch(top, /owner\/farmed/);
});
