/**
 * Redirect pages at the /skill/ URLs of repositories' old names (scripts/skill-redirects.mjs says
 * why). Runs after generate-skill-pages.mjs, so an old name that has a row again keeps the page
 * that script wrote for it.
 *
 *   dist/skill/<old owner>/<old repo>/index.html   -> /skill/<owner>/<repo>/
 *
 * Not in any sitemap: generate-sitemap.mjs lists catalog rows, and an old name has none.
 *
 * Run: node scripts/generate-skill-redirects.mjs  (after generate-skill-pages.mjs)
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "fs";
import { join } from "path";
import { fetchSkillRedirects, stubsToWrite, lowercaseStubs, redirectStubHtml } from "./skill-redirects.mjs";

const DIST = "dist";
const SKILL_DIR = join(DIST, "skill");
const pageDir = (fullName) => join(SKILL_DIR, ...fullName.split("/"));
const hasPage = (name) => existsSync(join(pageDir(name), "index.html"));

/** Every generated dist/skill/<owner>/<repo>/index.html canonical full name. */
function generatedSkillNames() {
  if (!existsSync(SKILL_DIR)) return [];
  const names = [];
  for (const owner of readdirSync(SKILL_DIR, { withFileTypes: true })) {
    if (!owner.isDirectory()) continue;
    const ownerDir = join(SKILL_DIR, owner.name);
    for (const repo of readdirSync(ownerDir, { withFileTypes: true })) {
      if (!repo.isDirectory()) continue;
      if (existsSync(join(ownerDir, repo.name, "index.html"))) {
        names.push(`${owner.name}/${repo.name}`);
      }
    }
  }
  return names;
}

async function main() {
  const canonicalNames = generatedSkillNames();
  const redirects = await fetchSkillRedirects();
  const stubs = stubsToWrite(redirects, hasPage);
  for (const [from, to] of stubs) {
    mkdirSync(pageDir(from), { recursive: true });
    writeFileSync(join(pageDir(from), "index.html"), redirectStubHtml(to));
  }
  console.log(`  ✓ ${stubs.length} redirect pages at old repository names (${redirects.length} redirects)`);

  const caseStubs = lowercaseStubs(canonicalNames, hasPage);
  for (const [from, to] of caseStubs) {
    mkdirSync(pageDir(from), { recursive: true });
    writeFileSync(join(pageDir(from), "index.html"), redirectStubHtml(to));
  }
  console.log(`  ✓ ${caseStubs.length} lowercase redirect pages for mixed-case /skill/ URLs`);
}

main().catch((err) => {
  console.error("Failed to generate skill redirect pages:", err);
  process.exit(1);
});
