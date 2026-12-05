/**
 * The sameAs of the Agent Skills Hub Organization node (@id https://agentskillshub.top/#organization): the
 * product's own accounts, packages and listings, never the founder's profiles (those sit on his Person node).
 *
 * /about/ and /ai-info/ (generate-static-pages.mjs) both write this list, so they cannot drift apart. Until
 * 2026-11-29 /ai-info/ listed 6 of the home page's 9 (no Glama, Smithery or AlternativeTo; found by the OpenSEO
 * entity check) and /about/ listed none.
 *
 * The home page (frontend/index.html) keeps its own hand-written copy: it is frozen for the GIGALinks readouts
 * until 2027-01-01. ash-org-ld.test.mjs fails when the two lists differ.
 *
 * Smithery was on the list until 2026-11-30: its listing page answers 404 (the site moved to /servers/ and no
 * longer carries this entry), so it came off both copies.
 *
 * Wikidata Q141986406 was deleted on 2026-12-05T00:32Z for notability (HTTP 404), so it comes off both copies
 * when the GIGALinks freeze lifts on 2027-01-02.
 */
export const ASH_ORG_SAME_AS = Object.freeze([
  "https://github.com/zhuyansen/agent-skills-hub",
  "https://x.com/agentskillshub",
  "https://www.npmjs.com/package/@agentskillshub/cli",
  "https://www.npmjs.com/package/@agentskillshub/mcp",
  "https://glama.ai/mcp/servers/zhuyansen/agentskillshub-mcp",
  "https://alternativeto.net/software/agent-skills-hub/",
  "https://www.crunchbase.com/organization/agent-skills-hub",
]);

/** The list as a JSON array for a hand-written JSON-LD block, its lines indented to sit under a key at `indent` spaces. */
export const sameAsJson = (indent) =>
  JSON.stringify(ASH_ORG_SAME_AS, null, 2).replaceAll("\n", `\n${" ".repeat(indent)}`);
