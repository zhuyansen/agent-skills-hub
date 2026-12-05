#!/usr/bin/env node
/**
 * Validates (and optionally updates) /.well-known/agent-skills/index.json
 * against Agent Skills Discovery RFC v0.2.0 and exact SHA-256 bytes of each SKILL.md.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const AGENT_SKILLS_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";
const SKILL_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;

export function sha256Digest(buffer) {
  return `sha256:${createHash("sha256").update(buffer).digest("hex")}`;
}

function skillFilePath(rootDir, skillUrl) {
  if (typeof skillUrl !== "string" || !skillUrl.startsWith("/.well-known/agent-skills/")) {
    throw new Error(`Invalid skill url: ${String(skillUrl)}`);
  }
  const rel = skillUrl.replace(/^\/+/, "");
  const full = resolve(rootDir, rel);
  if (!full.startsWith(resolve(rootDir))) {
    throw new Error(`Skill url escapes root directory: ${skillUrl}`);
  }
  return full;
}

function validateSkillEntry(rootDir, skill) {
  if (!SKILL_NAME_RE.test(skill.name || "")) throw new Error(`Invalid skill name: ${skill.name}`);
  if (skill.type !== "skill-md") throw new Error(`Expected type "skill-md" for ${skill.name}`);
  if (!skill.description || typeof skill.description !== "string") {
    throw new Error(`Missing description for ${skill.name}`);
  }
  if (!DIGEST_RE.test(skill.digest || "")) throw new Error(`Malformed digest for ${skill.name}`);
  const filePath = skillFilePath(rootDir, skill.url);
  if (!existsSync(filePath)) throw new Error(`Missing skill artifact: ${filePath}`);
  const actual = sha256Digest(readFileSync(filePath));
  if (actual !== skill.digest) {
    throw new Error(`Digest mismatch for ${skill.name}: expected ${actual}, got ${skill.digest}`);
  }
  return { name: skill.name, digest: actual };
}

export function verifyAgentSkillsIndex(rootDir) {
  const indexPath = join(rootDir, ".well-known", "agent-skills", "index.json");
  const manifest = JSON.parse(readFileSync(indexPath, "utf8"));
  if (manifest.$schema !== AGENT_SKILLS_SCHEMA) {
    throw new Error(`Expected $schema ${AGENT_SKILLS_SCHEMA}, got ${manifest.$schema}`);
  }
  if (!Array.isArray(manifest.skills) || manifest.skills.length === 0) {
    throw new Error("skills array must be non-empty");
  }
  return manifest.skills.map((skill) => validateSkillEntry(rootDir, skill));
}

export function syncAgentSkillsDigests(rootDir) {
  const indexPath = join(rootDir, ".well-known", "agent-skills", "index.json");
  const manifest = JSON.parse(readFileSync(indexPath, "utf8"));
  manifest.$schema = AGENT_SKILLS_SCHEMA;
  manifest.skills = manifest.skills.map((skill) => {
    const filePath = skillFilePath(rootDir, skill.url);
    return { ...skill, digest: sha256Digest(readFileSync(filePath)) };
  });
  writeFileSync(indexPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const writeMode = process.argv.includes("--write");
  const targetDir = process.argv.find((arg) => !arg.startsWith("-") && arg !== process.argv[0] && arg !== process.argv[1]) || "public";
  if (writeMode) {
    const updated = syncAgentSkillsDigests(targetDir);
    console.log(`agent-skills index.json synced (${updated.skills.length} skills)`);
  }
  const verified = verifyAgentSkillsIndex(targetDir);
  console.log(`agent-skills verified: ${verified.map((s) => `${s.name}=${s.digest.slice(0, 19)}…`).join(", ")}`);
}
