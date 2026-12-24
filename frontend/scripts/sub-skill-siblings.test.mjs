/**
 * scripts/sub-skills.mjs: what a sub-skill page says about the other skills of its repository.
 *
 * Run: node --test scripts/sub-skill-siblings.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSubSkillHtml, parentSectionHtml } from "./sub-skills.mjs";

const list = [
  { slug: "pdf", name: "pdf", path: "skills/pdf", grade: "safe", description: "Use this skill whenever the user wants to do anything with PDF files.", page: true },
  { slug: "docx", name: "docx", path: "skills/docx", grade: "caution", description: "Use this skill whenever the user wants to create, read or edit Word documents.", page: true },
  { slug: "xlsx", name: "xlsx", path: "skills/xlsx", grade: null, description: "Use this skill any time a spreadsheet file is the primary input or output.", page: false },
];
const sub = { repo_full_name: "owner/repo", path: "skills/pdf", slug: "pdf", name: "pdf", description: list[0].description, body_excerpt: "", security_grade: "safe" };
const parent = { repo_full_name: "owner/repo", repo_name: "repo", stars: 1200 };
const html = buildSubSkillHtml(sub, parent, list, { scriptTags: [], linkTags: [] });
const siblings = html.slice(html.indexOf("Other skills in owner/repo"));

test("a sub-skill page lists its siblings by name and our grade, without their descriptions", () => {
  assert.match(siblings, /href="\/skill\/owner\/repo\/docx\/"[^>]*>docx<\/a> <span [^>]*>CAUTION<\/span>/);
  assert.match(siblings, /href="https:\/\/github\.com\/owner\/repo\/tree\/[^"]*skills\/xlsx"[^>]*>xlsx<\/a><\/li>/);   // no page, not graded
  assert.doesNotMatch(siblings, /Word documents|spreadsheet file/);
  assert.doesNotMatch(siblings, />pdf<\/a>/);   // not itself
});

test("the repository page keeps each skill's description: it is the page about the whole set", () => {
  assert.match(parentSectionHtml("owner/repo", list), /Word documents/);
});
