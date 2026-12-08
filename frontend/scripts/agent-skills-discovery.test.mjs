import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AGENT_SKILLS_SCHEMA, verifyAgentSkillsIndex } from "./agent-skills-discovery.mjs";

const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));
const HEADERS_FILE = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
const API_CATALOG_RAW = readFileSync(new URL("../public/.well-known/api-catalog", import.meta.url), "utf8");
const OPENAPI_RAW = readFileSync(new URL("../public/openapi.json", import.meta.url), "utf8");

test("agent-skills/index.json conforms to RFC v0.2.0 and all 3 SKILL.md SHA-256 digests match exact bytes", () => {
  const verified = verifyAgentSkillsIndex(PUBLIC_DIR);
  assert.deepEqual(
    verified.map((item) => item.name),
    ["search-skills", "audit-skill", "install-skill"],
  );
  const manifest = JSON.parse(readFileSync(`${PUBLIC_DIR}/.well-known/agent-skills/index.json`, "utf8"));
  assert.equal(manifest.$schema, AGENT_SKILLS_SCHEMA);
  for (const skill of manifest.skills) {
    assert.equal(skill.type, "skill-md");
    assert.match(skill.url, /^\/\.well-known\/agent-skills\/[a-z-]+\/SKILL\.md$/);
    assert.match(skill.digest, /^sha256:[0-9a-f]{64}$/);
  }
});

test("api-catalog conforms to RFC 9727 and links to real /openapi.json and /llms.txt", () => {
  const catalog = JSON.parse(API_CATALOG_RAW);
  assert.ok(Array.isArray(catalog.linkset) && catalog.linkset.length >= 2);
  const anchors = catalog.linkset.map((entry) => entry.anchor);
  assert.ok(anchors.includes("https://agentskillshub.top/mcp"));
  assert.ok(anchors.includes("https://agentskillshub.top/.well-known/search"));
  for (const entry of catalog.linkset) {
    assert.ok(entry["service-desc"]?.some((l) => l.href === "https://agentskillshub.top/openapi.json"));
    assert.ok(entry["service-doc"]?.some((l) => l.href === "https://agentskillshub.top/llms.txt"));
  }
});

test("openapi.json is valid OpenAPI 3.1.0 covering ASH public read-only endpoints", () => {
  const spec = JSON.parse(OPENAPI_RAW);
  assert.equal(spec.openapi, "3.1.0");
  assert.ok(spec.paths["/.well-known/search"]?.get);
  assert.ok(spec.paths["/mcp"]?.post);
  assert.ok(spec.paths["/search-index.json"]?.get);
  assert.ok(spec.paths["/search-index-meta.json"]?.get);
});

test("homepage _headers advertises api-catalog, agent-skills, and existing Link relations", () => {
  assert.match(HEADERS_FILE, /rel="describedby"/);
  assert.match(HEADERS_FILE, /rel="alternate"/);
  assert.match(HEADERS_FILE, /rel="service-desc"/);
  assert.match(HEADERS_FILE, /<\/\.well-known\/api-catalog>; rel="api-catalog"; type="application\/linkset\+json"/);
  assert.match(HEADERS_FILE, /<\/\.well-known\/agent-skills\/index\.json>; rel="agent-skills"; type="application\/json"/);
  assert.match(HEADERS_FILE, /Content-Type: application\/linkset\+json; charset=utf-8/);
});
