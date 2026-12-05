/**
 * Build-time generator for /for/ and /for/<role>/ Role Workflow Stack pages.
 *
 * Fetches current star counts & security grades for the curated stack repos in a
 * single Supabase query (falling back cleanly to verified snapshot stats if the
 * API is unavailable), then writes pure static HTML under dist/for/.
 *
 * Run: node scripts/generate-role-pages.mjs  (after vite build, before generate-sitemap.mjs)
 */
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./shared-utils.mjs";
import { FOR_PATH, ROLE_STACKS, roleHubHtml, rolePageHtml } from "./role-stacks.mjs";

const DIST = "dist";

async function fetchLiveRoleStats() {
  const repos = [...new Set(ROLE_STACKS.flatMap((r) => r.steps.map((s) => s.repo)))];
  const map = new Map();
  if (!repos.length) return map;
  try {
    const inClause = repos.map((r) => `"${r}"`).join(",");
    const url = `${SUPABASE_URL}/rest/v1/skills?select=repo_full_name,stars,security_grade&repo_full_name=in.(${encodeURIComponent(inClause)})`;
    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row.repo_full_name) {
          map.set(row.repo_full_name.toLowerCase(), {
            stars: row.stars,
            security_grade: row.security_grade,
          });
        }
      }
    }
  } catch (err) {
    console.warn(`  role-stacks: live Supabase fetch skipped (${err.message}); using snapshot stats`);
  }
  return map;
}

function writePage(path, html) {
  const dir = join(DIST, ...path.split("/").filter(Boolean));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
}

async function main() {
  const liveStats = await fetchLiveRoleStats();
  writePage(FOR_PATH, roleHubHtml(liveStats));
  for (const role of ROLE_STACKS) {
    writePage(`${FOR_PATH}${role.slug}/`, rolePageHtml(role, liveStats));
  }
  console.log(`Role stacks: ${ROLE_STACKS.length + 1} pages written under ${FOR_PATH} (${liveStats.size} live repo stats)`);
}

main().catch((err) => {
  console.error("Failed to generate role stack pages:", err);
  process.exit(1);
});
