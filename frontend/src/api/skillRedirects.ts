/**
 * Where an old /skill/ URL went: the current name of a repository GitHub renamed or transferred
 * (table skill_redirects, written by backend/renamed_repos.py). A visit that loads an old URL
 * gets the build's redirect page (scripts/generate-skill-redirects.mjs); this covers links to one
 * followed inside the app. Its own module because supabaseClient.ts is already past the
 * file-size limit.
 */
import { supabase } from "../lib/supabase";
import { DETAIL_TIMEOUT_MS } from "./supabaseClient";

const escapeIlike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/**
 * The repository's current canonical owner/repo, or null:
 * 1) checks skill_redirects (case-insensitively) for renamed/transferred repos;
 * 2) falls back to a case-insensitive lookup in skills so mixed-case repos visited in
 *    lowercase (e.g. /skill/qianyiai/kurocat/) redirect cleanly to /skill/qianyiai/KuroCat/.
 */
export async function fetchSkillRedirect(oldName: string): Promise<string | null> {
  if (!supabase) return null;
  const pattern = escapeIlike(oldName);
  const { data: renamed, error: renamedErr } = await supabase
    .from("skill_redirects")
    .select("new_full_name")
    .ilike("old_full_name", pattern)
    .limit(1)
    .abortSignal(AbortSignal.timeout(DETAIL_TIMEOUT_MS))
    .maybeSingle<{ new_full_name: string }>();
  if (!renamedErr && renamed?.new_full_name) return renamed.new_full_name;

  const { data: canonical, error: canonicalErr } = await supabase
    .from("skills")
    .select("repo_full_name")
    .ilike("repo_full_name", pattern)
    .limit(1)
    .abortSignal(AbortSignal.timeout(DETAIL_TIMEOUT_MS))
    .maybeSingle<{ repo_full_name: string }>();
  if (canonicalErr || !canonical?.repo_full_name || canonical.repo_full_name === oldName) return null;
  return canonical.repo_full_name;
}
