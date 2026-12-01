import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { fetchSkills } from "../api/client";
import { SkillCard } from "../components/SkillCard";
import { SkeletonCards } from "../components/SkeletonCards";
import { Pagination } from "../components/Pagination";
import { SiteHeader } from "../components/SiteHeader";
import { SiteFooter } from "../components/SiteFooter";
import { CategoryMonetizationStrip } from "../components/CategoryMonetizationStrip";
import { useI18n } from "../i18n/I18nContext";
import { CATEGORY_COPY } from "../data/categoryCopy";
import { useStats } from "../hooks/useStats";
import type { PaginatedSkills, Skill } from "../types/skill";

const CATEGORY_LABELS: Record<string, string> = {
  "mcp-server": "MCP Server",
  "claude-skill": "Claude Skill",
  "codex-skill": "OpenClaw Ecosystem",
  "agent-tool": "Agent Tool",
  "prompt-library": "Prompt Library",
  "ai-coding-assistant": "AI Coding Assistant",
  uncategorized: "AI Tool",
};

const CATEGORY_LABELS_ZH: Record<string, string> = {
  "mcp-server": "MCP 服务器",
  "claude-skill": "Claude 技能",
  "codex-skill": "OpenClaw 生态",
  "agent-tool": "Agent 工具",
  "prompt-library": "提示词库",
  "ai-coding-assistant": "AI 编程助手",
  uncategorized: "AI 工具",
};

const ALL_CATEGORIES = Object.keys(CATEGORY_LABELS);

export function CategoryPage() {
  const { t, lang } = useI18n();
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<PaginatedSkills | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const { categories } = useStats();
  // The landing row's per-category total is exact as of the last sync; the
  // list's own total is PostgREST's estimate above 1,000 rows.
  const total = categories.find((c) => c.name === slug)?.count ?? data?.total;

  const labels = lang === "zh" ? CATEGORY_LABELS_ZH : CATEGORY_LABELS;
  const catLabel =
    labels[slug || ""] || slug || (lang === "zh" ? "AI 工具" : "AI Tool");

  const load = useCallback(() => {
    if (!slug) return;
    setLoading(true);
    fetchSkills({
      category: slug,
      sort_by: "stars",
      sort_order: "desc",
      page,
      page_size: 30,
    })
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [slug, page]);

  useEffect(() => {
    load();
    window.scrollTo(0, 0);
  }, [load]);

  const handleShowDetail = useCallback(
    (skill: Skill) => {
      navigate(`/skill/${skill.repo_full_name}/`);
    },
    [navigate],
  );

  // Hand-written per-category copy (LobeHub pattern); fall back to the generic
  // template for any slug not in the map.
  const copy = slug ? CATEGORY_COPY[slug] : undefined;
  const isZh = lang === "zh";
  const title = copy
    ? `${(isZh ? copy.titleZh : copy.title).replace("{year}", String(new Date().getFullYear()))} | Agent Skills Hub`
    : `Best ${catLabel} Tools — Open-Source Skills & MCP Servers | Agent Skills Hub`;
  const description = copy
    ? isZh
      ? copy.introZh
      : copy.intro
    : `Agent Skills Hub indexes the top open-source ${catLabel} skills & MCP servers — security-graded and quality-scored, browsable by stars, quality, and compatibility.`;
  const heading = copy ? (isZh ? copy.headingZh : copy.heading) : null;
  const intro = copy ? (isZh ? copy.introZh : copy.intro) : null;

  return (
    <div className="min-h-screen flex flex-col">
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
        <link
          rel="canonical"
          href={`https://agentskillshub.top/category/${slug}/`}
        />
      </Helmet>

      <SiteHeader />

      <main className="max-w-6xl mx-auto px-4 py-8">
        {/* Breadcrumb */}
        <nav className="text-sm text-gray-400 mb-4">
          <Link to="/" className="text-indigo-500 hover:text-indigo-600">
            {t("common.home")}
          </Link>
          <span className="mx-2">&gt;</span>
          <span className="text-gray-600">{catLabel}</span>
        </nav>

        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
          {heading || t("category.heading").replace("{cat}", catLabel)}
        </h1>
        {/* Hand-written value-prop (SEO body + human context) */}
        {intro && (
          <p className="text-[var(--text-2)] max-w-3xl leading-relaxed mb-3">
            {intro}
          </p>
        )}
        <p className="text-gray-500 dark:text-gray-400 mb-6 text-sm">
          {total
            ? t("category.summary")
                .replace("{n}", String(total))
                .replace("{cat}", catLabel.toLowerCase())
            : t("category.loading").replace("{cat}", catLabel.toLowerCase())}
        </p>

        {/* Other category links */}
        <div className="flex flex-wrap gap-2 mb-8">
          {ALL_CATEGORIES.filter((c) => c !== slug).map((c) => (
            <Link
              key={c}
              to={`/category/${c}/`}
              className="px-3 py-1 text-sm rounded-full border border-gray-200 text-gray-600 hover:border-indigo-300 hover:text-indigo-600 transition-colors"
            >
              {labels[c]}
            </Link>
          ))}
        </div>

        <CategoryMonetizationStrip
          contextKey={slug || "ai-tools"}
          category={slug}
          text={catLabel}
          pageType="category"
        />

        {/* Skills grid */}
        {loading ? (
          <SkeletonCards count={12} />
        ) : data?.items?.length ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.items.map((skill: Skill) => (
                <SkillCard
                  key={skill.id}
                  skill={skill}
                  onShowDetail={handleShowDetail}
                />
              ))}
            </div>
            {data.total_pages > 1 && (
              <div className="mt-8">
                <Pagination
                  page={page}
                  totalPages={data.total_pages}
                  onPageChange={setPage}
                />
              </div>
            )}
          </>
        ) : (
          <p className="text-center text-gray-400 py-16">
            {t("category.noSkills")}
          </p>
        )}

        {/* Back to home */}
        <div className="text-center mt-12">
          <Link
            to="/"
            className="inline-block px-6 py-3 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors"
          >
            {t("common.exploreAll")}
          </Link>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
