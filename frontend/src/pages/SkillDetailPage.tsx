import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { fetchCompatibleSkills } from "../api/client";
import { useSkillPage } from "../hooks/useSkillPage";
import { useI18n } from "../i18n/I18nContext";
import { QualityRadar } from "../components/QualityRadar";
import { ScoreBadge } from "../components/ScoreBadge";
import { ProjectTypeBadge } from "../components/ProjectTypeBadge";
import { PlatformBadges } from "../components/PlatformBadges";
import { SecurityBadge } from "../components/SecurityBadge";
import { AuditVerdictCard } from "../components/AuditVerdictCard";
import { SizeBadge } from "../components/SizeBadge";
import { InstallCommand } from "../components/InstallCommand";
import { RepoSubSkills } from "../components/SubSkillList";
import { TestedByUs } from "../components/TestedByUs";
import { FeaturedInGuides } from "../components/FeaturedInGuides";
import { SkillComparisons } from "../components/SkillComparisons";
import { skillPageTitle, skillPageDescription, fallbackTitle } from "../lib/skillMeta.mjs";
import { displayName } from "../lib/repoBrand.mjs";
import { goneCopy, matchGoneGuide } from "../lib/goneRepo.mjs";
import {
  prerenderedCreatorPath,
  prerenderedDescription,
  prerenderedGuides,
  prerenderedInstalls,
  prerenderedShell,
} from "../lib/prerenderedMeta";
import type { SkillDetail } from "../types/skill";
import { BadgeEmbed } from "../components/BadgeEmbed";
import { FavoriteButton } from "../components/FavoriteButton";
import { ShareButtons } from "../components/ShareButtons";
import { SiteHeader } from "../components/SiteHeader";
import { StaticShell } from "../components/StaticShell";
import { isSsrShell } from "../lib/ssrShell.mjs";
import { SiteFooter } from "../components/SiteFooter";
import { ComboRecommendation } from "../components/ComboRecommendation";
import { RelatedSkills } from "../components/RelatedSkills";
import { RotatingLinks } from "../components/RotatingLinks";
import { CategoryMonetizationStrip } from "../components/CategoryMonetizationStrip";
import { VerifiedBadge } from "../components/VerifiedBadge";
import { ContactCreatorModal } from "../components/ContactCreatorModal";
import {
  getVerifiedCreator,
  isVerifiedCreator,
} from "../data/verifiedCreators";

/**
 * The pre-rendered page's content under the app's header, on the page's own background, so
 * the header and the content stay where they are when the live page replaces this.
 */
function StaticPage({ shell, label }: { shell: string; label: string }) {
  if (!isSsrShell(shell)) return <div dangerouslySetInnerHTML={{ __html: shell }} />;
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <SiteHeader breadcrumb={[{ label }]} />
      <StaticShell html={shell} />
    </div>
  );
}

export function SkillDetailPage() {
  const { lang, t } = useI18n();
  const { id, owner, repo } = useParams<{
    id?: string;
    owner?: string;
    repo?: string;
  }>();
  const page = useSkillPage(id, owner, repo);
  const [contactOpen, setContactOpen] = useState(false);
  const [compatSkills, setCompatSkills] = useState<SkillDetail["compatible_skills"]>([]);
  const loadedId = page.kind === "ready" ? page.detail.id : null;

  useEffect(() => {
    setCompatSkills([]);
    if (loadedId == null) return;
    let cancelled = false;
    fetchCompatibleSkills(loadedId)
      .then((rows) => {
        if (!cancelled && rows.length > 0) setCompatSkills(rows);
      })
      .catch(() => {
        // Non-critical below-the-fold enrichment
      });
    return () => {
      cancelled = true;
    };
  }, [loadedId]);

  if (page.kind === "loading" || page.kind === "redirecting") {
    // On a direct landing (e.g. from Google), keep the pre-rendered static HTML on
    // screen while Supabase fetches live stats instead of wiping the page into a blank
    // "Loading details..." spinner for 5–30s on slow networks.
    const shell = page.kind === "loading" ? prerenderedShell() : null;
    if (shell) {
      const description = prerenderedDescription();
      return (
        <>
          {description && (
            <Helmet>
              <meta name="description" content={description} />
            </Helmet>
          )}
          <div className="fixed top-0 left-0 right-0 h-0.5 bg-indigo-500/70 animate-pulse z-50" />
          <StaticPage shell={shell} label={repo ?? "..."} />
        </>
      );
    }
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <SiteHeader breadcrumb={[{ label: "..." }]} />
        <div className="flex items-center justify-center py-32">
          <div className="text-center">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-3">
              {t("detail.loading")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (page.kind === "failed") {
    // A failed or timed-out request on a pre-rendered page keeps that page: its static
    // title, canonical and robots tags are still in <head>; only the description needs
    // putting back, since main.tsx removed it for Helmet.
    const shell = prerenderedShell();
    if (shell) {
      const description = prerenderedDescription();
      return (
        <>
          {description && (
            <Helmet>
              <meta name="description" content={description} />
            </Helmet>
          )}
          <StaticPage shell={shell} label={repo ?? "..."} />
        </>
      );
    }
    // No static page to fall back on: an error page must not be indexed under this URL.
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <Helmet>
          <meta name="robots" content="noindex" />
        </Helmet>
        <SiteHeader breadcrumb={[{ label: "Error" }]} />
        <div className="flex items-center justify-center py-32">
          <div className="text-center">
            <svg
              className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto mb-3"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
              />
            </svg>
            <h2 className="text-lg font-medium text-gray-700 dark:text-gray-200">
              {page.message || "Skill not found"}
            </h2>
            <Link
              to="/"
              className="mt-4 inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10 19l-7-7m0 0l7-7m-7 7h18"
                />
              </svg>
              {t("detail.backToHome")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { detail } = page;

  // Same title and description as the static page (scripts/generate-skill-pages.mjs).
  // Google renders this page, so these are what it indexes; deleted repos keep the old
  // title on both. On a direct load the description is the static page's own (it has the
  // install command found in the README); after a client-side hop it is rebuilt without it.
  const serpMeta = {
    grade: detail.security_grade,
    quality: detail.quality_score,
    score: detail.score,
  };
  const pageTitle =
    detail.repo_status === "gone"
      ? fallbackTitle(detail.repo_full_name)
      : skillPageTitle(detail.repo_full_name, detail.repo_name, detail.description, serpMeta);
  const metaDescription =
    prerenderedDescription() ??
    skillPageDescription(
      displayName(detail.repo_full_name, detail.repo_name),
      detail.description,
      [],
      serpMeta,
    );

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* SEO Meta Tags */}
      <Helmet>
        <title>{pageTitle}</title>
        <meta name="description" content={metaDescription} />
        {/* Open Graph */}
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={metaDescription} />
        <meta property="og:type" content="website" />
        <meta
          property="og:url"
          content={`https://agentskillshub.top/skill/${detail.repo_full_name}/`}
        />
        <meta property="og:image" content={detail.author_avatar_url} />
        {/* Twitter Card */}
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={metaDescription} />
        <meta name="twitter:image" content={detail.author_avatar_url} />
        {/* Canonical URL */}
        <link
          rel="canonical"
          href={`https://agentskillshub.top/skill/${detail.repo_full_name}/`}
        />
      </Helmet>

      {/* Shared Navigation Bar */}
      <SiteHeader breadcrumb={[{ label: detail.repo_name }]} />

      <main className="max-w-4xl mx-auto px-4 py-6">
        {/* Hero Section */}
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6 mb-6">
          <div className="flex items-start gap-4">
            <ScoreBadge score={detail.score} size="lg" showTier />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <img
                  src={detail.author_avatar_url}
                  alt={detail.author_name}
                  className="w-6 h-6 rounded-full"
                />
                {(() => {
                  const creatorPath = prerenderedCreatorPath();
                  return (
                    <Link
                      to={creatorPath ?? `/author/${detail.author_name}/`}
                      rel={creatorPath === null ? "nofollow" : undefined}
                      className="text-sm text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                    >
                      {detail.author_name}
                    </Link>
                  );
                })()}
                {isVerifiedCreator(detail.author_name) && (
                  <VerifiedBadge
                    size="sm"
                    showLabel
                    tier={getVerifiedCreator(detail.author_name)?.tier}
                  />
                )}
                <div className="ml-auto flex items-center gap-2">
                  <FavoriteButton skillId={detail.id} />
                  <ShareButtons
                    url={`https://agentskillshub.top/skill/${detail.repo_full_name}/`}
                    title={`${detail.repo_name} — ${detail.category} by ${detail.author_name}`}
                  />
                </div>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100 mb-2">
                {displayName(detail.repo_full_name, detail.repo_name)}
                <span className="block sm:inline text-base font-normal text-gray-400 dark:text-gray-500 sm:ml-2">
                  <span className="hidden sm:inline">— </span>
                  {detail.category} by {detail.author_name}
                </span>
              </h1>
              {detail.description && (
                <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed mb-4">
                  {detail.description}
                </p>
              )}

              {/* Metadata badges */}
              <div className="flex flex-wrap items-center gap-2 mb-4">
                {/* A link: visitors click this badge to see the category (it did nothing). */}
                {detail.category && (
                  <Link
                    to={`/category/${detail.category}/`}
                    className="px-2.5 py-1 text-xs rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-800 hover:border-indigo-300 dark:hover:border-indigo-600 transition-colors"
                  >
                    {detail.category}
                  </Link>
                )}
                <ProjectTypeBadge type={detail.project_type} />
                {detail.language && (
                  <span className="px-2.5 py-1 text-xs rounded-full bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border border-gray-100 dark:border-gray-700">
                    {detail.language}
                  </span>
                )}
                {detail.size_category && detail.size_category !== "unknown" && (
                  <SizeBadge
                    sizeCategory={detail.size_category}
                    sizeKb={detail.repo_size_kb}
                  />
                )}
                {detail.license && (
                  <span className="px-2.5 py-1 text-xs rounded-full bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 border border-green-100 dark:border-green-800">
                    {detail.license}
                  </span>
                )}
                <SecurityBadge grade={detail.security_grade} size="md" explain />
              </div>

              {/* Platforms */}
              {detail.platforms && detail.platforms !== "[]" && (
                <PlatformBadges platforms={detail.platforms} max={8} />
              )}
            </div>
          </div>

          {/* Gone / Mirror Notice */}
          {detail.repo_status === "gone" && (() => {
            const gone = goneCopy(detail.repo_full_name, detail.repo_url);
            const guides = prerenderedGuides();
            const guide = guides[0] ?? matchGoneGuide(detail);
            const isMirror = gone.kind === "mirror";
            return (
              <div
                className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
                  isMirror
                    ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
                    : "border-red-200 bg-red-50 text-red-900 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-200"
                }`}
              >
                <p className="leading-relaxed">
                  <strong>{lang === "zh" ? gone.headingZh : gone.headingEn}</strong>{" "}
                  <span>{lang === "zh" ? gone.bodyZh : gone.bodyEn}</span>
                </p>
                {guide && (
                  <p className="mt-2">
                    <a
                      href={`/best/${guide.slug}/`}
                      className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                    >
                      {lang === "zh"
                        ? `寻找仍在持续维护的同类工具？查看「${guide.titleZh}」→`
                        : `Looking for actively maintained alternatives? See ${guide.title} →`}
                    </a>
                  </p>
                )}
              </div>
            );
          })()}

          {/* Action Buttons */}
          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href={detail.repo_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 rounded-lg hover:bg-gray-800 dark:hover:bg-gray-200 transition-colors font-medium text-sm cursor-pointer"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
              </svg>
              {detail.repo_status === "gone" && goneCopy(detail.repo_full_name, detail.repo_url).kind === "mirror"
                ? (lang === "zh" ? "查看镜像仓库 (GitHub)" : "View Mirror on GitHub")
                : t("detail.viewOnGitHub")}
            </a>
            <Link
              to={`/analyzer/?repo=${detail.repo_full_name}`}
              state={{ autorun: true }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-500 transition-colors font-medium text-sm cursor-pointer"
            >
              {t("detail.auditRepo")}
            </Link>
            <InstallCommand skill={detail} readmeCommands={prerenderedInstalls()} />
            <BadgeEmbed skill={detail} />
            <button
              onClick={() => setContactOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors font-medium text-sm cursor-pointer"
              title="Contact the creator for consulting, customization, or collaboration"
            >
              💬 Contact Creator
            </button>
          </div>
        </div>

        <ContactCreatorModal
          open={contactOpen}
          onClose={() => setContactOpen(false)}
          githubUsername={detail.author_name}
          repoFullName={detail.repo_full_name}
        />

        {/* The /best/ guides that list it, as on the static page (scripts/skill-guides.mjs). */}
        <FeaturedInGuides />

        {/* Grade-first: the audit verdict answers "is this safe to install?"
            before README/stats — the Trust Layer spine of the page. */}
        <AuditVerdictCard skill={detail} />

        {/* The end-to-end tests it was in, as on the static page (scripts/skill-tested.mjs). */}
        <TestedByUs />

        {/* The skills inside a repository that holds several, as on the static page. */}
        <RepoSubSkills repoFullName={detail.repo_full_name} />

        {/* Stats + Quality Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          {/* Stats Card */}
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
            <h3 className="text-xs font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-4">
              {t("detail.stats")}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  label: t("detail.stars"),
                  value: detail.stars.toLocaleString(),
                  icon: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
                  color: "text-amber-400",
                },
                {
                  label: t("detail.forks"),
                  value: detail.forks.toLocaleString(),
                  icon: "M6 3a3 3 0 00-3 3v2.6a3 3 0 001 2.24V18a3 3 0 003 3h10a3 3 0 003-3v-7.16A3 3 0 0021 8.6V6a3 3 0 00-3-3H6z",
                  color: "text-gray-400 dark:text-gray-500",
                },
                {
                  label: t("detail.issues"),
                  value: detail.open_issues.toLocaleString(),
                  icon: "M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
                  color: "text-gray-400 dark:text-gray-500",
                },
                {
                  label: t("detail.tokens"),
                  value:
                    detail.estimated_tokens > 0
                      ? `~${(detail.estimated_tokens / 1000).toFixed(0)}k`
                      : "-",
                  icon: "M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z",
                  color: "text-gray-400 dark:text-gray-500",
                },
                {
                  label: t("detail.commits"),
                  value: detail.total_commits.toLocaleString(),
                  icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2",
                  color: "text-gray-400 dark:text-gray-500",
                },
                {
                  label: t("detail.followers"),
                  value: detail.author_followers.toLocaleString(),
                  icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z",
                  color: "text-gray-400 dark:text-gray-500",
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 text-center"
                >
                  <svg
                    className={`w-4 h-4 mx-auto ${stat.color} mb-1`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d={stat.icon}
                    />
                  </svg>
                  <div className="text-sm font-bold text-gray-900 dark:text-gray-100">
                    {stat.value}
                  </div>
                  <div className="text-[10px] text-gray-400 dark:text-gray-500">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quality Radar Card */}
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
            <h3 className="text-xs font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-4">
              {t("detail.qualityAnalysis")}
            </h3>
            <div className="flex justify-center mb-4">
              <QualityRadar
                completeness={detail.quality_completeness}
                clarity={detail.quality_clarity}
                specificity={detail.quality_specificity}
                examples={detail.quality_examples}
                structure={detail.readme_structure_score}
                agentReadiness={detail.quality_agent_readiness}
                size="md"
              />
            </div>
            <div className="space-y-2">
              {[
                {
                  label: t("detail.completeness"),
                  value: detail.quality_completeness,
                },
                { label: t("detail.clarity"), value: detail.quality_clarity },
                {
                  label: t("detail.specificity"),
                  value: detail.quality_specificity,
                },
                { label: t("detail.examples"), value: detail.quality_examples },
                {
                  label: t("detail.structure"),
                  value: detail.readme_structure_score,
                },
                {
                  label: t("detail.agentReadiness"),
                  value: detail.quality_agent_readiness,
                },
              ].map((dim) => (
                <div key={dim.label} className="flex items-center gap-3">
                  <span className="text-xs text-gray-500 dark:text-gray-400 w-24">
                    {dim.label}
                  </span>
                  <div className="flex-1 h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-500 rounded-full transition-all"
                      style={{ width: `${(dim.value ?? 0) * 100}%` }}
                    />
                  </div>
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300 w-8 text-right">
                    {((dim.value ?? 0) * 100).toFixed(0)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Head-to-Head Comparisons */}
        {detail.repo_status !== "gone" && (
          <SkillComparisons repoFullName={detail.repo_full_name} />
        )}

        {/* Combo Recommendations */}
        <ComboRecommendation
          currentSkill={{
            repo_full_name: detail.repo_full_name,
            topics: detail.topics,
            description: detail.description,
            repo_name: detail.repo_name,
          }}
        />

        {/* Compatible Skills */}
        {(() => {
          const list = compatSkills.length > 0 ? compatSkills : (detail.compatible_skills ?? []);
          if (list.length === 0) return null;
          return (
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5 mb-6">
              <h3 className="text-xs font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-4">
                {t("detail.compatibleSkills")}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {list.map((cs) => (
                // A real <Link>, not a div+navigate(): the old handler built
                // /skill/<numeric-id>/, which React Router renders on a
                // client-side hop but GitHub Pages 404s on any direct load —
                // so refreshing, sharing or opening in a new tab broke. A link
                // also restores cmd-click, right-click-copy, and crawlability.
                <Link
                  key={cs.skill_id}
                  to={`/skill/${cs.repo_full_name}/`}
                  className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors no-underline"
                >
                  <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-bold shrink-0">
                    {cs.skill_score.toFixed(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium text-gray-900 dark:text-gray-100 block truncate">
                      {cs.skill_name}
                    </span>
                    <span className="text-xs text-gray-400 dark:text-gray-500 block truncate">
                      {cs.reason}
                    </span>
                  </div>
                  <span className="text-xs text-green-600 dark:text-green-400 font-medium whitespace-nowrap">
                    {(cs.compatibility_score * 100).toFixed(0)}%
                  </span>
                </Link>
              ))}
            </div>
          </div>
          );
        })()}

        <CategoryMonetizationStrip
          contextKey={detail.repo_full_name}
          category={detail.category}
          text={[detail.repo_name, detail.description, ...(detail.topics ?? [])].filter(Boolean).join(" ")}
          pageType="skill"
        />

        {/* Related Skills (same category) */}
        <RelatedSkills
          category={detail.category}
          currentRepo={detail.repo_full_name}
          stars={detail.stars}
        />

        {/* Recently added + random pages, picked at build time (scripts/related-links.mjs) */}
        <RotatingLinks />
      </main>

      <SiteFooter />
    </div>
  );
}
