/**
 * The A–Z directory is human navigation. B2 keeps the old directory scope
 * (including /browse/skills/a/2/) even when pages leave search. Use the lists
 * of pages written before the rename stubs, independent of robots tags.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BROWSE_PATH, hubHtml, listHtml, paginate } from "./browse-pages.mjs";
import { AUDIT_MANIFEST } from "./audit-meta.mjs";
import { SKILL_MANIFEST } from "./skill-index.mjs";
import { SUB_SKILL_MANIFEST } from "./sub-skills.mjs";
import { SITE } from "./shared-utils.mjs";

const DIST = "dist";
const read = (name) => JSON.parse(readFileSync(join(DIST, name), "utf8"));

function write(path, html) {
  const dir = join(DIST, path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
}

const skills = read(SKILL_MANIFEST).map((s) => s.repo_full_name);
for (const { loc } of read(SUB_SKILL_MANIFEST)) skills.push(loc.slice((SITE + "/skill/").length, -1));
const audits = read(AUDIT_MANIFEST);
const sections = { skills: paginate("skills", skills), audits: paginate("audits", audits) };
// A rebuild on the same dist must not keep a letter page that no longer has links.
rmSync(join(DIST, BROWSE_PATH), { recursive: true, force: true });
write(BROWSE_PATH, hubHtml(sections));
for (const pages of Object.values(sections)) for (const page of pages) write(page.path, listHtml(page, pages));
const pageCount = 1 + sections.skills.length + sections.audits.length;
console.log(`Directory: ${pageCount} pages under ${BROWSE_PATH}; ${skills.length} skill links, ${audits.length} audit links`);
