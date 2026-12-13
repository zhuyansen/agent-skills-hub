import { useI18n } from "../i18n/I18nContext";
import { trackEvent } from "../lib/analytics";
import { getPartnersForContext } from "../data/categoryPartners";

interface CategoryMonetizationStripProps {
  /** Category slug, /best/ slug, or repo_full_name for analytics & matching */
  contextKey: string;
  category?: string;
  text?: string;
  pageType: "category" | "skill";
}

export function CategoryMonetizationStrip({
  contextKey,
  category,
  text,
  pageType,
}: CategoryMonetizationStripProps) {
  const { lang } = useI18n();
  const isZh = lang === "zh";
  const { vertical, partners } = getPartnersForContext({
    slug: contextKey,
    category,
    text,
    limit: 3,
  });

  return (
    <section
      aria-label={isZh ? "推荐工具" : "Recommended tools"}
      className="my-6 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-900/60 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            {isZh ? "配套云与 AI 工具栈" : "Recommended Stack & Partners"}
          </span>
          <span className="rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-400">
            {isZh ? "含推广合作 · 不影响安全评级" : "Affiliate · Never affects grades"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {partners.map((p) => (
          <a
            key={p.id}
            href={p.url}
            target="_blank"
            rel="sponsored noopener noreferrer"
            onClick={() =>
              trackEvent("affiliate_partner_click", {
                partner_id: p.id,
                vertical,
                page_type: pageType,
                context: contextKey,
              })
            }
            className="group flex flex-col justify-between rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors no-underline"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                  {p.name}
                </span>
                <span className="rounded bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 dark:text-gray-300">
                  {p.badge}
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed line-clamp-2">
                {isZh ? p.taglineZh : p.tagline}
              </p>
            </div>
            <div className="mt-2.5 flex items-center justify-between text-[11px] text-gray-400">
              <span>{isZh ? "合作伙伴" : "Partner"}</span>
              <span className="font-medium text-indigo-600 dark:text-indigo-400">
                {isZh ? "前往试用 ↗" : "Try free ↗"}
              </span>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
