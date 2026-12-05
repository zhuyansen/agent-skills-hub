import type {
  CategoryCount,
  ExtraRepoData,
  LandingData,
  MasterData,
  PaginatedSkills,
  SearchQueryData,
  Skill,
  SkillDetail,
  SkillsQueryParams,
  Stats,
  SyncLogData,
} from "../types/skill";
import { supabase } from "../lib/supabase";
import { trackEvent } from "../lib/analytics";
import { trackSearch } from "../lib/searchLog";
import { correctTerm, githubRepoFromInput } from "../lib/searchAssist.mjs";
import { railSafe } from "../lib/projectSignals.mjs";
import SEARCH_ASSIST from "../data/search-assist.json";
import {
  sbFetchSkills,
  sbFetchSkillsByIds,
  sbFetchStats,
  sbFetchCategories,
  sbFetchTrending,
  sbFetchRising,
  sbFetchTopRated,
  sbFetchMostStarred,
  sbFetchRecentlyUpdated,
  sbFetchSkillDetail,
  sbFetchSkillBySlug,
  sbFetchCompatibleSkills,
  sbFetchLanguageStats,
  sbFetchLandingData,
  sbFetchMasters,
  sbFetchOrgBuilders,
  sbFetchTrendingWeeks,
  sbFetchTrendingHistory,
  sbFetchNewThisWeek,
  sbQuickSearch,
  sbSubmitSkill,
  sbSubscribe,
  sbVerifyEmail,
  sbSubmitMasterApplication,
  sbSubmitVerifiedCreatorApplication,
  sbSubmitWorkflow,
  sbAdminAction,
} from "./supabaseClient";
import type { VerifiedCreatorApplicationPayload } from "./supabaseClient";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

// Use Supabase when configured AND no local API base URL is set.
// When VITE_API_BASE_URL is set (local dev), use FastAPI backend.
// When deployed (no API base), use Supabase directly.
const USE_SUPABASE = !!supabase && !API_BASE;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, options);
  if (!res.ok) {
    throw new Error(`API error ${res.status}: ${res.statusText}`);
  }
  return res.json();
}

// ═══ Public API (auto-switches between Supabase and FastAPI) ═══

// The shadow search record counts a list search only when no filter narrows
// it, so zero results there mean the catalog has nothing for the words.
function isPlainSearch(
  p: SkillsQueryParams,
): p is SkillsQueryParams & { search: string } {
  return (
    !!p.search &&
    !p.category &&
    !p.platform &&
    !p.size_category &&
    !p.quality_tiers &&
    !p.min_stars &&
    !p.author
  );
}

/**
 * A pasted GitHub URL searches as its owner/repo, and a plain search that finds
 * nothing is retried once with its typos corrected (lib/searchAssist.mjs).
 */
async function assistedSearch(params: SkillsQueryParams): Promise<PaginatedSkills> {
  const repo = githubRepoFromInput(params.search);
  if (repo) {
    const page = await sbFetchSkills({ ...params, search: repo });
    return { ...page, github_repo: repo };
  }
  const page = await sbFetchSkills(params);
  if (page.total > 0 || params.page !== 1 || !isPlainSearch(params)) return page;
  const fixed = correctTerm(params.search ?? "", SEARCH_ASSIST.vocab);
  if (!fixed) return page;
  const retry = await sbFetchSkills({ ...params, search: fixed });
  return retry.total > 0 ? { ...retry, corrected_to: fixed } : page;
}

export async function fetchSkills(
  params: SkillsQueryParams,
): Promise<PaginatedSkills> {
  if (USE_SUPABASE) {
    const page = assistedSearch(params);
    if (isPlainSearch(params)) {
      trackSearch("list", params.search, page.then((p) => p.total));
    }
    return page;
  }
  const sp = new URLSearchParams();
  sp.set("page", String(params.page));
  sp.set("page_size", String(params.page_size));
  sp.set("sort_by", params.sort_by);
  sp.set("sort_order", params.sort_order);
  if (params.search) sp.set("search", params.search);
  if (params.category) sp.set("category", params.category);
  if (params.platform) sp.set("platform", params.platform);
  if (params.size_category) sp.set("size_category", params.size_category);
  if (params.author) sp.set("author", params.author);
  return request<PaginatedSkills>(`/api/skills?${sp}`);
}

export async function fetchStats(): Promise<Stats> {
  if (USE_SUPABASE) return sbFetchStats();
  return request<Stats>("/api/stats");
}

export async function fetchSkillsByIds(ids: number[]): Promise<Skill[]> {
  if (!ids.length) return [];
  if (USE_SUPABASE) return sbFetchSkillsByIds(ids);
  return request<Skill[]>(`/api/skills/by-ids?ids=${ids.join(",")}`);
}

export async function fetchCategories(): Promise<CategoryCount[]> {
  if (USE_SUPABASE) return sbFetchCategories();
  return request<CategoryCount[]>("/api/categories");
}

// The homepage rails (Trending, New this week, the charts and lists under them) never show a game
// cheat, popularity that looks bought, or a repo GitHub no longer serves (src/lib/projectSignals.mjs).
// The sync curates the cached lists the same way; this covers a cache written before it did.
// RAIL_POOL: rows fetched per row shown, so a list stays full after the filter.
const RAIL_POOL = 2;

export async function fetchTrending(limit = 10): Promise<Skill[]> {
  const rows = USE_SUPABASE
    ? await sbFetchTrending(limit * RAIL_POOL)
    : await request<Skill[]>(`/api/trending?limit=${limit * RAIL_POOL}`);
  return railSafe(rows).slice(0, limit);
}

export async function fetchRising(days = 7, limit = 10): Promise<Skill[]> {
  const rows = USE_SUPABASE
    ? await sbFetchRising(days, limit * RAIL_POOL)
    : await request<Skill[]>(`/api/rising?days=${days}&limit=${limit * RAIL_POOL}`);
  return railSafe(rows).slice(0, limit);
}

export async function fetchTrendingWeeks(): Promise<
  import("../types/skill").TrendingWeek[]
> {
  if (USE_SUPABASE) return sbFetchTrendingWeeks();
  return request<import("../types/skill").TrendingWeek[]>(
    "/api/trending/weeks",
    { cache: "no-store" },
  );
}

export async function fetchTrendingHistory(
  weekStart: string,
): Promise<import("../types/skill").WeeklyTrendingEntry[]> {
  const rows = USE_SUPABASE
    ? await sbFetchTrendingHistory(weekStart)
    : await request<import("../types/skill").WeeklyTrendingEntry[]>(
        `/api/trending/history?week_start=${weekStart}`,
        { cache: "no-store" },
      );
  return railSafe(rows); // snapshots carry no forks or dates: the game check alone applies
}

export async function fetchTopRated(limit = 10): Promise<Skill[]> {
  if (USE_SUPABASE) return sbFetchTopRated(limit);
  return request<Skill[]>(`/api/top-rated?limit=${limit}`);
}

export async function fetchMostStarred(limit = 10): Promise<Skill[]> {
  if (USE_SUPABASE) return sbFetchMostStarred(limit);
  return request<Skill[]>(`/api/most-starred?limit=${limit}`);
}

export async function fetchRecentlyUpdated(limit = 10): Promise<Skill[]> {
  if (USE_SUPABASE) return sbFetchRecentlyUpdated(limit);
  return request<Skill[]>(`/api/recently-updated?limit=${limit}`);
}

export async function fetchNewThisWeek(limit = 10): Promise<Skill[]> {
  const rows = USE_SUPABASE
    ? await sbFetchNewThisWeek(limit * RAIL_POOL)
    : await request<Skill[]>(`/api/rising?days=7&limit=${limit * RAIL_POOL}`); // fallback: the rising endpoint
  return railSafe(rows).slice(0, limit);
}

export async function fetchQuickSearch(
  query: string,
  limit = 8,
): Promise<Skill[]> {
  if (!query.trim()) return [];
  if (USE_SUPABASE) {
    const rows = sbQuickSearch(githubRepoFromInput(query) ?? query, limit);
    trackSearch("suggest", query, rows.then((r) => r.length));
    return rows;
  }
  return request<Skill[]>(
    `/api/skills?search=${encodeURIComponent(query)}&page_size=${limit}&sort_by=score&sort_order=desc`,
  ).then((r: Skill[] | { items: Skill[] }) => ("items" in r ? r.items : r));
}

export async function fetchSkillDetail(id: number): Promise<SkillDetail> {
  if (USE_SUPABASE) return sbFetchSkillDetail(id);
  return request<SkillDetail>(`/api/skills/${id}`);
}

export async function fetchSkillBySlug(slug: string): Promise<SkillDetail> {
  if (USE_SUPABASE) return sbFetchSkillBySlug(slug);
  return request<SkillDetail>(
    `/api/skills/by-slug/${encodeURIComponent(slug)}`,
  );
}

export async function fetchCompatibleSkills(
  skillId: number,
): Promise<SkillDetail["compatible_skills"]> {
  if (USE_SUPABASE) return sbFetchCompatibleSkills(skillId);
  return [];
}

export async function fetchLanguageStats(): Promise<
  { language: string; count: number }[]
> {
  if (USE_SUPABASE) return sbFetchLanguageStats();
  return request(`/api/language-stats?limit=10`);
}

export async function fetchPlatformStats(): Promise<
  { platform: string; count: number }[]
> {
  return request(`/api/platforms`);
}

export interface Master {
  github: string;
  name: string;
  x_handle: string | null;
  bio: string | null;
  tags: string[];
  // Optional — present when the RPC/table provides them (used by AuthorPage
  // to match aliases and show the verified-master badge).
  github_aliases?: string[];
  is_verified?: boolean;
  avatar_url: string;
  repo_count: number;
  total_stars: number;
  x_followers: number;
  x_posts_count: number;
  x_verified_at: string | null;
  x_notes: string | null;
  top_repos: {
    id: number;
    repo_name: string;
    repo_full_name: string;
    repo_url: string;
    description: string;
    stars: number;
    score: number;
    category: string;
  }[];
  discovered?: boolean;
}

export async function fetchMasters(): Promise<Master[]> {
  if (USE_SUPABASE) return sbFetchMasters();
  return request<Master[]>("/api/masters");
}

export type { OrgBuilder } from "./supabaseClient";

export async function fetchOrgBuilders(): Promise<
  import("./supabaseClient").OrgBuilder[]
> {
  if (USE_SUPABASE) return sbFetchOrgBuilders();
  return []; // FastAPI fallback not implemented yet
}

// ═══ Landing Page Bundle (single-request for all overview data) ═══

export async function fetchLandingData(): Promise<LandingData> {
  // Single RPC call replaces 7+ individual requests
  const data = USE_SUPABASE ? await sbFetchLandingData() : await request<LandingData>("/api/landing");
  return {
    ...data,
    trending: railSafe(data.trending),
    rising: railSafe(data.rising),
    top_rated: railSafe(data.top_rated),
    hall_of_fame: railSafe(data.hall_of_fame),
    recently_updated: railSafe(data.recently_updated),
  };
}

// ═══ Security Analyzer (always uses backend API) ═══

export async function analyzeRepo(
  repoUrl: string,
): Promise<import("../types/analyzer").AnalyzerResult> {
  // Analyzer always goes through the backend API (needs GitHub API + LLM)
  // In production, use dedicated ANALYZER_API_URL (Railway); in dev, use local backend
  const base = import.meta.env.VITE_ANALYZER_API_URL || API_BASE || "";
  const res = await fetch(`${base}/api/analyzer/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo_url: repoUrl }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || `Analysis failed (${res.status})`);
  }
  return res.json();
}

// ═══ Community Submission ═══

export async function submitSkill(
  repoUrl: string,
): Promise<{ status: string; message: string; skill_id?: number }> {
  if (supabase) return sbSubmitSkill(repoUrl);
  return request("/api/submit-skill", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo_url: repoUrl }),
  });
}

export async function subscribe(
  email: string,
): Promise<{ status: string; message: string }> {
  // Always prefer Supabase for subscribe (works without backend)
  let result: { status: string; message: string };
  if (supabase) {
    result = await sbSubscribe(email);
  } else {
    const res = await fetch(`${API_BASE}/api/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Subscription failed");
    result = { status: "success", message: data.message || "Subscribed!" };
  }
  trackEvent("newsletter_subscribe");
  return result;
}

export async function submitMasterApplication(
  github: string,
  name: string,
  bio: string,
  repoUrls: string[],
): Promise<{ status: string; message: string }> {
  if (supabase) return sbSubmitMasterApplication(github, name, bio, repoUrls);
  return request("/api/submit-master", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ github, name, bio, repo_urls: repoUrls }),
  });
}

export async function submitVerifiedCreatorApplication(
  payload: VerifiedCreatorApplicationPayload,
): Promise<{ status: string; message: string }> {
  if (supabase) return sbSubmitVerifiedCreatorApplication(payload);
  return request("/api/submit-verified-creator-application", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

// ═══ Workflow Submission ═══

export async function submitWorkflow(
  name: string,
  description: string,
  steps: { name: string; slug: string; description: string }[],
): Promise<{ status: string; message: string }> {
  if (supabase) return sbSubmitWorkflow(name, description, steps);
  return request("/api/submit-workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description, steps }),
  });
}

// ═══ Email Verification ═══

export async function verifyEmail(
  token: string,
): Promise<{ status: string; message: string }> {
  if (supabase) return sbVerifyEmail(token);
  // FastAPI backend handles it via redirect, so this is for SPA verification
  return request(`/api/verify-email?token=${encodeURIComponent(token)}`);
}

// ═══ Admin API (auto-switches between Supabase RPC and FastAPI) ═══

function adminHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

export async function adminFetchMasters(token: string): Promise<MasterData[]> {
  if (USE_SUPABASE) return sbAdminAction<MasterData[]>(token, "fetch_masters");
  return request<MasterData[]>("/api/admin/masters", {
    headers: adminHeaders(token),
  });
}

export async function adminCreateMaster(
  token: string,
  data: {
    github: string;
    name: string;
    github_aliases?: string[];
    x_handle?: string;
    bio?: string;
    tags?: string[];
  },
): Promise<MasterData> {
  if (USE_SUPABASE) {
    return sbAdminAction<MasterData>(token, "create_master", {
      github: data.github,
      name: data.name,
      github_aliases: JSON.stringify(data.github_aliases ?? []),
      x_handle: data.x_handle ?? null,
      bio: data.bio ?? null,
      tags: JSON.stringify(data.tags ?? []),
    });
  }
  return request<MasterData>("/api/admin/masters", {
    method: "POST",
    headers: adminHeaders(token),
    body: JSON.stringify(data),
  });
}

export async function adminUpdateMaster(
  token: string,
  id: number,
  data: Partial<{
    name: string;
    github_aliases: string[];
    x_handle: string;
    bio: string;
    tags: string[];
    is_active: boolean;
    x_followers: number;
    x_posts_count: number;
    x_notes: string;
  }>,
): Promise<MasterData> {
  if (USE_SUPABASE) {
    const payload: Record<string, unknown> = { id };
    if (data.name !== undefined) payload.name = data.name;
    if (data.github_aliases !== undefined)
      payload.github_aliases = JSON.stringify(data.github_aliases);
    if (data.x_handle !== undefined) payload.x_handle = data.x_handle;
    if (data.bio !== undefined) payload.bio = data.bio;
    if (data.tags !== undefined) payload.tags = JSON.stringify(data.tags);
    if (data.is_active !== undefined) payload.is_active = data.is_active;
    if (data.x_followers !== undefined) payload.x_followers = data.x_followers;
    if (data.x_posts_count !== undefined)
      payload.x_posts_count = data.x_posts_count;
    if (data.x_notes !== undefined) payload.x_notes = data.x_notes;
    return sbAdminAction<MasterData>(token, "update_master", payload);
  }
  return request<MasterData>(`/api/admin/masters/${id}`, {
    method: "PUT",
    headers: adminHeaders(token),
    body: JSON.stringify(data),
  });
}

export async function adminDeleteMaster(
  token: string,
  id: number,
): Promise<void> {
  if (USE_SUPABASE) {
    await sbAdminAction(token, "delete_master", { id });
    return;
  }
  await request(`/api/admin/masters/${id}`, {
    method: "DELETE",
    headers: adminHeaders(token),
  });
}

export async function adminFetchExtraRepos(
  token: string,
): Promise<ExtraRepoData[]> {
  if (USE_SUPABASE)
    return sbAdminAction<ExtraRepoData[]>(token, "fetch_extra_repos");
  return request<ExtraRepoData[]>("/api/admin/extra-repos", {
    headers: adminHeaders(token),
  });
}

export async function adminCreateExtraRepo(
  token: string,
  full_name: string,
): Promise<ExtraRepoData> {
  if (USE_SUPABASE)
    return sbAdminAction<ExtraRepoData>(token, "create_extra_repo", {
      full_name,
    });
  return request<ExtraRepoData>("/api/admin/extra-repos", {
    method: "POST",
    headers: adminHeaders(token),
    body: JSON.stringify({ full_name }),
  });
}

export async function adminDeleteExtraRepo(
  token: string,
  id: number,
): Promise<void> {
  if (USE_SUPABASE) {
    await sbAdminAction(token, "delete_extra_repo", { id });
    return;
  }
  await request(`/api/admin/extra-repos/${id}`, {
    method: "DELETE",
    headers: adminHeaders(token),
  });
}

export async function adminApproveExtraRepo(
  token: string,
  id: number,
): Promise<{ message: string }> {
  if (USE_SUPABASE)
    return sbAdminAction<{ message: string }>(token, "approve_extra_repo", {
      id,
    });
  return request(`/api/admin/extra-repos/${id}/approve`, {
    method: "PUT",
    headers: adminHeaders(token),
  });
}

export async function adminRejectExtraRepo(
  token: string,
  id: number,
): Promise<{ message: string }> {
  if (USE_SUPABASE)
    return sbAdminAction<{ message: string }>(token, "reject_extra_repo", {
      id,
    });
  return request(`/api/admin/extra-repos/${id}/reject`, {
    method: "PUT",
    headers: adminHeaders(token),
  });
}

export async function adminFetchSearchQueries(
  token: string,
): Promise<SearchQueryData[]> {
  if (USE_SUPABASE)
    return sbAdminAction<SearchQueryData[]>(token, "fetch_search_queries");
  return request<SearchQueryData[]>("/api/admin/search-queries", {
    headers: adminHeaders(token),
  });
}

export async function adminCreateSearchQuery(
  token: string,
  query: string,
): Promise<SearchQueryData> {
  if (USE_SUPABASE)
    return sbAdminAction<SearchQueryData>(token, "create_search_query", {
      query,
    });
  return request<SearchQueryData>("/api/admin/search-queries", {
    method: "POST",
    headers: adminHeaders(token),
    body: JSON.stringify({ query }),
  });
}

export async function adminDeleteSearchQuery(
  token: string,
  id: number,
): Promise<void> {
  if (USE_SUPABASE) {
    await sbAdminAction(token, "delete_search_query", { id });
    return;
  }
  await request(`/api/admin/search-queries/${id}`, {
    method: "DELETE",
    headers: adminHeaders(token),
  });
}

// ═══ Admin Subscribers ═══

export interface SubscriberData {
  id: number;
  email: string;
  subscribed_at: string | null;
  is_active: boolean;
  verified: boolean;
  verified_at: string | null;
}

export async function adminFetchSubscribers(
  token: string,
): Promise<SubscriberData[]> {
  if (USE_SUPABASE)
    return sbAdminAction<SubscriberData[]>(token, "fetch_subscribers");
  return request<SubscriberData[]>("/api/admin/subscribers", {
    headers: adminHeaders(token),
  });
}

export async function adminDeleteSubscriber(
  token: string,
  id: number,
): Promise<void> {
  if (USE_SUPABASE) {
    await sbAdminAction(token, "delete_subscriber", { id });
    return;
  }
  await request(`/api/admin/subscribers/${id}`, {
    method: "DELETE",
    headers: adminHeaders(token),
  });
}

export async function adminFetchSyncLogs(
  token: string,
): Promise<SyncLogData[]> {
  if (USE_SUPABASE)
    return sbAdminAction<SyncLogData[]>(token, "fetch_sync_logs");
  return request<SyncLogData[]>("/api/admin/sync-logs", {
    headers: adminHeaders(token),
  });
}

export async function adminTriggerSync(
  token: string,
): Promise<{ message: string; sync_id: number }> {
  if (USE_SUPABASE)
    return sbAdminAction<{ message: string; sync_id: number }>(
      token,
      "trigger_sync",
    );
  return request("/api/admin/sync", {
    method: "POST",
    headers: adminHeaders(token),
  });
}

export async function adminFetchSkills(
  token: string,
  page = 1,
  search?: string,
): Promise<Skill[]> {
  if (USE_SUPABASE)
    return sbAdminAction<Skill[]>(token, "fetch_skills", {
      page,
      search: search ?? "",
    });
  const sp = new URLSearchParams({ page: String(page), page_size: "50" });
  if (search) sp.set("search", search);
  return request<Skill[]>(`/api/admin/skills?${sp}`, {
    headers: adminHeaders(token),
  });
}

export async function adminDeleteSkill(
  token: string,
  id: number,
): Promise<void> {
  if (USE_SUPABASE) {
    await sbAdminAction(token, "delete_skill", { id });
    return;
  }
  await request(`/api/admin/skills/${id}`, {
    method: "DELETE",
    headers: adminHeaders(token),
  });
}

// ═══ Admin Master Applications ═══

export interface MasterApplicationData {
  id: number;
  github: string;
  name: string;
  bio: string | null;
  repo_urls: string;
  status: string;
  created_at: string;
}

export async function adminFetchMasterApplications(
  token: string,
): Promise<MasterApplicationData[]> {
  if (USE_SUPABASE)
    return sbAdminAction<MasterApplicationData[]>(
      token,
      "fetch_master_applications",
    );
  return request<MasterApplicationData[]>("/api/admin/master-applications", {
    headers: adminHeaders(token),
  });
}

export async function adminApproveMasterApplication(
  token: string,
  id: number,
): Promise<{ message: string }> {
  if (USE_SUPABASE)
    return sbAdminAction<{ message: string }>(
      token,
      "approve_master_application",
      { id },
    );
  return request(`/api/admin/master-applications/${id}/approve`, {
    method: "PUT",
    headers: adminHeaders(token),
  });
}

export async function adminRejectMasterApplication(
  token: string,
  id: number,
): Promise<{ message: string }> {
  if (USE_SUPABASE)
    return sbAdminAction<{ message: string }>(
      token,
      "reject_master_application",
      { id },
    );
  return request(`/api/admin/master-applications/${id}/reject`, {
    method: "PUT",
    headers: adminHeaders(token),
  });
}
