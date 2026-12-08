import { Link } from "react-router-dom";
import { useI18n } from "../i18n/I18nContext";
import { trackEvent } from "../lib/analytics";
import { CHECKOUT_LINKS, buildStripeCheckoutUrl, sanitizeStripeRef } from "../lib/checkout";
import {
  CATEGORY_SPONSOR_SLOT,
  getPartnersForContext,
} from "../data/categoryPartners";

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

  const sponsorCheckout = CHECKOUT_LINKS.sponsor
    ? buildStripeCheckoutUrl(CHECKOUT_LINKS.sponsor, {
        clientReferenceId: sanitizeStripeRef(contextKey, `cat-sponsor-${vertical}`),
      })
    : "";

  const activeSponsor = CATEGORY_SPONSOR_SLOT.activeSponsor;

  return (
    <section
      aria-label={isZh ? "推荐工具与类目赞助位" : "Recommended tools & featured sponsor"}
      className="my-6 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-900/60 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            {isZh ? "配套云与 AI 工具栈" : "Recommended Stack & Partners"}
          </span>
          <span className="rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-400">
            {isZh ? "含推广合作 · 不影响安全评级" : "Affiliate & Sponsor · Never affects grades"}
          </span>
        </div>
        <Link
          to="/submit/#sponsor"
          onClick={() =>
            trackEvent("category_sponsor_header_click", {
              page_type: pageType,
              context: contextKey,
              vertical,
            })
          }
          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline no-underline"
        >
          {isZh ? "投放此分类赞助位 →" : "Sponsor this category →"}
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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

        {/* Featured Category Sponsor Seat */}
        {activeSponsor ? (
          <a
            href={activeSponsor.url}
            target="_blank"
            rel="sponsored noopener noreferrer"
            onClick={() =>
              trackEvent("category_sponsor_click", {
                sponsor: activeSponsor.name,
                vertical,
                page_type: pageType,
                context: contextKey,
              })
            }
            className="flex flex-col justify-between rounded-lg border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/60 dark:bg-amber-950/20 p-3.5 hover:border-amber-400 transition-colors no-underline"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {activeSponsor.name}
                </span>
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                  {isZh ? "赞助" : "Sponsored"}
                </span>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed line-clamp-2">
                {isZh ? activeSponsor.taglineZh : activeSponsor.tagline}
              </p>
            </div>
            <div className="mt-2.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {isZh ? "了解详情 ↗" : "Learn more ↗"}
            </div>
          </a>
        ) : sponsorCheckout ? (
          <a
            href={sponsorCheckout}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              trackEvent("category_sponsor_cta_click", {
                vertical,
                page_type: pageType,
                context: contextKey,
                checkout: "stripe",
              })
            }
            className="flex flex-col justify-between rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 hover:border-indigo-500 transition-colors no-underline"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                  {isZh ? "类目 Featured 赞助位" : "Featured Category Slot"}
                </span>
                <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {CATEGORY_SPONSOR_SLOT.monthlyPrice}
                </span>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                {isZh
                  ? "把你的 AI SaaS / MCP 工具展示给本类目高意图开发者。"
                  : "Put your AI SaaS, API, or MCP tool in front of high-intent builders browsing this category."}
              </p>
            </div>
            <div className="mt-2.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
              {isZh ? "立即预订赞助位 →" : "Book this slot →"}
            </div>
          </a>
        ) : (
          <Link
            to={CATEGORY_SPONSOR_SLOT.ctaUrl}
            onClick={() =>
              trackEvent("category_sponsor_cta_click", {
                vertical,
                page_type: pageType,
                context: contextKey,
                checkout: "submit_page",
              })
            }
            className="flex flex-col justify-between rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 hover:border-indigo-500 transition-colors no-underline"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                  {isZh ? "类目 Featured 赞助位" : "Featured Category Slot"}
                </span>
                <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {CATEGORY_SPONSOR_SLOT.monthlyPrice}
                </span>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                {isZh
                  ? "把你的 AI SaaS / MCP 工具展示给本类目高意图开发者。"
                  : "Put your AI SaaS, API, or MCP tool in front of high-intent builders browsing this category."}
              </p>
            </div>
            <div className="mt-2.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
              {isZh ? "立即预订赞助位 →" : "Book this slot →"}
            </div>
          </Link>
        )}
      </div>
    </section>
  );
}
