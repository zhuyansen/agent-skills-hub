/**
 * What the creator pages are built from: every catalog row and the curated creator profiles.
 *
 * Both stop the build when the database does not answer. Until 2026-12-25 a page of rows that
 * came back as an error ended the loop with the rows read so far, and the build went on. That
 * day's 00:35 UTC build read 239,100 of 319,824 rows: 54 creator pages left the site (404),
 * 54 others took their places and four more lost a Skill and turned noindex. A build that
 * stops leaves the last complete site up, and the next build tries again.
 */
import { SUPABASE_URL, SUPABASE_ANON_KEY, fetchPageWithRetry } from "./shared-utils.mjs";

// 300 rows a page stays near 2 s on a slow database; the anon statement timeout is about 8 s.
export const PAGE_ROWS = 300;
const RPC_TRIES = 5;
const RPC_TIMEOUT_MS = 20000;
const HEADERS = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` };

// Superset of every field SkillCard renders: the creator-data snapshot feeds real <SkillCard>s,
// and a missing numeric field (forks, say) crashes on .toLocaleString(). Keep in sync with
// what SkillCard reads.
const AUTHOR_FIELDS = [
  "id", "repo_full_name", "repo_name", "author_name", "author_avatar_url",
  "stars", "forks", "description", "category", "score",
  "quality_score", "security_grade", "repo_url", "language", "topics",
  "platforms", "size_category", "repo_size_kb", "last_commit_at",
  "first_seen", "star_momentum",
].join(",");

/**
 * Every catalog row, keyset-paged by id (a deep OFFSET on stars sorts and skips 100K rows a
 * page and runs past the statement timeout; grouping re-sorts anyway).
 * `getPage(url, headers)` returns the rows of one page and throws when it cannot read them.
 */
export async function fetchAuthorSkills(getPage = fetchPageWithRetry) {
  const skills = [];
  for (let lastId = 0; ; ) {
    const url = `${SUPABASE_URL}/rest/v1/skills?select=${AUTHOR_FIELDS}&order=id.asc&id=gt.${lastId}&limit=${PAGE_ROWS}`;
    const page = await getPage(url, HEADERS);
    if (!Array.isArray(page)) {
      throw new Error(`creator rows after id ${lastId}: expected an array, got ${JSON.stringify(page).slice(0, 160)}`);
    }
    skills.push(...page);
    if (page.length < PAGE_ROWS) return skills;
    lastId = page[page.length - 1].id;
  }
}

async function callRpc(fn) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return res.json();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One RPC, tried again after 1, 2, 4 and 8 seconds; throws after the fifth failure. */
export async function rpcWithRetry(fn, call = callRpc, wait = sleep) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call(fn);
    } catch (err) {
      if (attempt >= RPC_TRIES) throw new Error(`${fn} failed ${RPC_TRIES} times: ${err.message}`);
      console.warn(`  ⚠ ${fn} attempt ${attempt} failed (${String(err.message).slice(0, 80)}); trying again`);
      await wait(1000 * 2 ** (attempt - 1));
    }
  }
}

/** Masters and emerging masters by lowercase GitHub name, their aliases included. */
function mastersByName(data) {
  const byName = new Map();
  for (const m of [...data.masters, ...(data.emerging ?? [])]) {
    if (m.github) byName.set(String(m.github).toLowerCase(), m);
    for (const alias of m.github_aliases ?? []) byName.set(String(alias).toLowerCase(), m);
  }
  return byName;
}

/**
 * Verified masters and org builders (the RPCs the SPA uses): display name, bio, X handle and
 * verified status for the page and its Person/Organization JSON-LD.
 *
 * Not optional. The org list decides whether a creator's page is /organization/{name}/ or
 * /author/{name}/, and a master bio keeps a one-or-two-Skill creator indexable. Built without
 * them, 20 organization pages would move to /author/ and their own URLs would 404.
 */
export async function fetchCreatorProfiles(rpc = rpcWithRetry) {
  const mastersData = await rpc("get_masters");
  if (!Array.isArray(mastersData?.masters)) {
    throw new Error(`get_masters: expected { masters: [...] }, got ${JSON.stringify(mastersData).slice(0, 160)}`);
  }
  const orgsData = await rpc("get_org_builders");
  if (!Array.isArray(orgsData)) {
    throw new Error(`get_org_builders: expected an array, got ${JSON.stringify(orgsData).slice(0, 160)}`);
  }
  const orgSet = new Set(orgsData.filter((o) => o.github).map((o) => String(o.github).toLowerCase()));
  return { masterMap: mastersByName(mastersData), orgSet };
}
