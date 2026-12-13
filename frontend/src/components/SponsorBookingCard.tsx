import { useI18n } from "../i18n/I18nContext";
import { trackEvent } from "../lib/analytics";
import { CHECKOUT_LINKS, USD_PRICING, buildStripeCheckoutUrl, sanitizeStripeRef } from "../lib/checkout";
import { LEFT_SPONSORS, RIGHT_SPONSORS, TOTAL_SPONSOR_SLOTS } from "../data/sponsors";

/** Dated reach figures the card quotes (GA, bots excluded); SubmitPage owns the numbers. */
export interface SiteReach {
  site: string;
  home: string;
  en: string;
  zh: string;
}

/**
 * Pay first, send the details after (TrustMRR-style, chosen 2026-12-13): one button straight to Stripe,
 * no form. After payment the order issue's checklist collects the logo, pitch, link and side by email.
 * A button, not a link, on purpose: a crawler that follows hrefs opens a real Checkout Session, and 24 h
 * later a 「结账没完成」 alert arrives (the category card's buy.stripe.com href did that on 2026-12-11).
 * stripe-fulfill's classify() reads this ref as sku "sponsor", target "homepage-rail".
 */
export const SPONSOR_CHECKOUT_REF = sanitizeStripeRef("homepage-rail", "sponsor");

const BUTTON_CLASS =
  "px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer text-center";

function openSponsorCheckout(): void {
  const url = buildStripeCheckoutUrl(CHECKOUT_LINKS.sponsor, { clientReferenceId: SPONSOR_CHECKOUT_REF });
  trackEvent("sponsor_checkout_click", { sku: "homepage_sponsor", price: USD_PRICING.sponsorMonthly, flow: "pay_first" });
  window.location.assign(url);
}

function StarIcon() {
  return (
    <div className="flex-none w-12 h-12 bg-amber-50 dark:bg-amber-950/40 rounded-lg flex items-center justify-center text-amber-600 dark:text-amber-400">
      <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
        />
      </svg>
    </div>
  );
}

function SponsorHeading({ isZh, remaining }: { isZh: boolean; remaining: number }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
      <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
        {isZh ? "首页左右侧边栏赞助位（TrustMRR 同款）" : "Homepage Side-Rail Sponsor"}
      </h2>
      <div className="flex items-center gap-2">
        <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          {USD_PRICING.sponsorMonthly}
        </span>
        <span className="px-2.5 py-0.5 text-xs font-medium rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          {isZh ? `余 ${remaining}/${TOTAL_SPONSOR_SLOTS} 席` : `${remaining}/${TOTAL_SPONSOR_SLOTS} slots open`}
        </span>
      </div>
    </div>
  );
}

function reachLine(isZh: boolean, reach: SiteReach): string {
  return isZh
    ? `桌面端首页左右两侧常驻品牌卡片（参考 TrustMRR 样式），与安全评级及自然榜单完全隔离。侧栏只在桌面端首页显示：${reach.zh}这 28 天，首页访客 ${reach.home} 人，全站 ${reach.site} 人（Google Analytics，已剔除机器流量）。`
    : `Sticky desktop sponsor cards on the left & right rails of the AgentSkillsHub homepage (TrustMRR-style), with full editorial separation. Homepage rail (desktop only): in 28 days (${reach.en}) the homepage had ${reach.home} visitors and the whole site ${reach.site} (Google Analytics, bots excluded).`;
}

function rightsItems(isZh: boolean): string[] {
  return isZh
    ? [
        "首页桌面端左 / 右固定侧边栏卡片（Logo + 产品名 + 一句话卖点 + 直达链接）",
        `全站严格限额 ${TOTAL_SPONSOR_SLOTS} 席（左 5 + 右 5），按月订阅、随时可停`,
        `赠送 1 次开源项目 Fast-Track 48h 优先安全初审（价值 ${USD_PRICING.fastTrack}）`,
        "透明合规：标注 Sponsored 并使用 rel=\"sponsored\"，绝不售卖安全评级或自然排名",
      ]
    : [
        "Sticky desktop left/right rail card (logo + name + 1-line pitch + direct link)",
        `Strictly capped at ${TOTAL_SPONSOR_SLOTS} seats (5 left + 5 right), monthly, cancel anytime`,
        `Includes 1× Fast-Track 48h security review if your tool is open-source (${USD_PRICING.fastTrack} value)`,
        "Transparent & compliant: labeled Sponsored with rel=\"sponsored\"; never buys grades or rankings",
      ];
}

function RightsList({ isZh }: { isZh: boolean }) {
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4 text-xs text-gray-700 dark:text-gray-300">
      {rightsItems(isZh).map((item) => (
        <li key={item} className="flex items-start gap-2 rounded-lg bg-gray-50 dark:bg-gray-950/60 p-2.5 border border-gray-100 dark:border-gray-800">
          <span className="text-indigo-500 font-bold">✓</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** What the visitor can do instead of paying: no Payment Link in this build, or every seat taken. */
function ContactInstead({ isZh, remaining }: { isZh: boolean; remaining: number }) {
  const full = isZh
    ? `${TOTAL_SPONSOR_SLOTS} 席已满，联系我们排下一个空位 →`
    : `All ${TOTAL_SPONSOR_SLOTS} seats are taken. Contact us for the next one →`;
  const book = isZh ? "联系我们预订 →" : "Contact us to book →";
  return (
    <a href="/contact/" className={BUTTON_CLASS}>
      {remaining > 0 ? book : full}
    </a>
  );
}

function BookingCta({ isZh, remaining }: { isZh: boolean; remaining: number }) {
  const canPay = CHECKOUT_LINKS.sponsor.length > 0 && remaining > 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        {canPay ? (
          <button type="button" onClick={openSponsorCheckout} className={BUTTON_CLASS}>
            {isZh ? `预订赞助位 (${USD_PRICING.sponsorMonthly}) →` : `Book Slot (${USD_PRICING.sponsorMonthly}) →`}
          </button>
        ) : (
          <ContactInstead isZh={isZh} remaining={remaining} />
        )}
        <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
          {isZh
            ? "先付款，资料后补：付款后 24 小时内我们发邮件向你收 Logo、产品名、一句话卖点和链接，你确认后上线。"
            : "Pay first, details after: within 24h of payment we email you for your logo, name, 1-line pitch and link, and go live once you confirm."}
        </p>
      </div>
      {canPay && (
        <p className="text-xs text-gray-400 dark:text-gray-500">
          {isZh ? "想先问问题？" : "Questions first? "}
          <a href="/contact/" className="text-indigo-600 dark:text-indigo-400 hover:underline">
            {isZh ? "联系我们" : "Contact us"}
          </a>
        </p>
      )}
    </div>
  );
}

/** The /submit/#sponsor card: price, seats left, reach, what a sponsor gets, and one pay button. */
export function SponsorBookingCard({ reach }: { reach: SiteReach }) {
  const { lang } = useI18n();
  const isZh = lang === "zh";
  const remaining = Math.max(0, TOTAL_SPONSOR_SLOTS - LEFT_SPONSORS.length - RIGHT_SPONSORS.length);
  return (
    <article
      id="sponsor"
      className="scroll-mt-24 bg-white dark:bg-gray-900 border border-indigo-200 dark:border-indigo-800/70 rounded-xl p-6 sm:p-8 shadow-sm"
    >
      <div className="flex gap-5">
        <StarIcon />
        <div className="flex-1 min-w-0">
          <SponsorHeading isZh={isZh} remaining={remaining} />
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-4 leading-relaxed">{reachLine(isZh, reach)}</p>
          <RightsList isZh={isZh} />
          <BookingCta isZh={isZh} remaining={remaining} />
        </div>
      </div>
    </article>
  );
}
