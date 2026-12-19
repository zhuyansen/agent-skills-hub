import { Link } from "react-router-dom";
import { useI18n } from "../i18n/I18nContext";
import { trackEvent } from "../lib/analytics";
import { USD_PRICING } from "../lib/checkout";
import { zhPrice } from "../lib/pricing.mjs";
import {
  LEFT_SPONSORS,
  RIGHT_SPONSORS,
  LEFT_HOUSE_CARDS,
  RIGHT_HOUSE_CARDS,
  SLOTS_PER_SIDE,
  TOTAL_SPONSOR_SLOTS,
  type SponsorSlot,
} from "../data/sponsors";

/**
 * Restrained monochrome icon set for internal house cards so rails never rely
 * on emojis or loud rainbow tinted borders.
 */
function HouseIcon({ id, fallback }: { id: string; fallback: string }) {
  const props = {
    className: "w-4 h-4 text-gray-600 dark:text-gray-300",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    viewBox: "0 0 24 24",
    "aria-hidden": true as const,
  };
  switch (id) {
    case "house-analyzer":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" />
        </svg>
      );
    case "house-fasttrack":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 3L4 14h7l-1 7 9-11h-7l1-7z" />
        </svg>
      );
    case "house-bluebook":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 5.5A2.5 2.5 0 016.5 3H20v17H6.5A2.5 2.5 0 004 22V5.5zM4 18.5A2.5 2.5 0 016.5 16H20" />
        </svg>
      );
    case "house-daily":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 17l6-6 4 4 8-8M14 7h7v7" />
        </svg>
      );
    case "house-pro":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 20h16M7 16v-5m5 5V6m5 10v-8" />
        </svg>
      );
    case "house-cigate":
      return (
        <svg {...props}>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path strokeLinecap="round" d="M8 11V7a4 4 0 018 0v4" />
        </svg>
      );
    case "house-guides":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      );
    case "house-compare":
      return (
        <svg {...props}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 17h16M8 3v8m8 2v8" />
        </svg>
      );
    default:
      return (
        <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
          {fallback.slice(0, 2)}
        </span>
      );
  }
}

/** What the card is, said plainly: our own other site, a paid sponsor, the price of our own paid product, or Free. */
function SlotLabel({ slot, isZh }: { slot: SponsorSlot; isZh: boolean }) {
  if (slot.ownSite) {
    return <span className="rounded border border-indigo-300 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-700 dark:border-indigo-400/40 dark:text-indigo-300">{isZh ? "自家网站" : "Our site"}</span>;
  }
  if (slot.sponsored) {
    return <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">{isZh ? "广告" : "Sponsored"}</span>;
  }
  if (slot.price) {
    return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">{isZh ? zhPrice(slot.price) : slot.price}</span>;
  }
  return <span className="text-[10px] font-medium uppercase tracking-wider text-gray-400 dark:text-white/35">{isZh ? "免费" : "Free"}</span>;
}

/** Paid sponsors get their own tint, as on TrustMRR, so they never pass for our grey house cards. */
const SPONSOR_SURFACE: Record<SponsorSlot["theme"], string> = {
  emerald: "border-emerald-200 bg-emerald-50 dark:border-emerald-400/30 dark:bg-emerald-400/10",
  indigo: "border-indigo-200 bg-indigo-50 dark:border-indigo-400/30 dark:bg-indigo-400/10",
  violet: "border-violet-200 bg-violet-50 dark:border-violet-400/30 dark:bg-violet-400/10",
  rose: "border-rose-200 bg-rose-50 dark:border-rose-400/30 dark:bg-rose-400/10",
  blue: "border-blue-200 bg-blue-50 dark:border-blue-400/30 dark:bg-blue-400/10",
  amber: "border-amber-200 bg-amber-50 dark:border-amber-400/30 dark:bg-amber-400/10",
  teal: "border-teal-200 bg-teal-50 dark:border-teal-400/30 dark:bg-teal-400/10",
  sky: "border-sky-200 bg-sky-50 dark:border-sky-400/30 dark:bg-sky-400/10",
};
const HOUSE_SURFACE =
  "border-gray-200/80 dark:border-white/[0.08] bg-gray-50/70 dark:bg-white/[0.025] hover:border-gray-300 dark:hover:border-white/[0.16] hover:bg-white dark:hover:bg-white/[0.04]";

function RailCard({ slot, side }: { slot: SponsorSlot; side: "left" | "right" }) {
  const { lang } = useI18n();
  const isZh = lang === "zh";
  const name = isZh && slot.nameZh ? slot.nameZh : slot.name;
  const tagline = isZh && slot.taglineZh ? slot.taglineZh : slot.tagline;
  const url = isZh && slot.urlZh ? slot.urlZh : slot.url;
  const isExternal = /^https?:\/\//i.test(url);
  const isStaticPage = url === "/daily/" || url === "/best/" || url === "/blog/";

  const inner = (
    <div className={`group relative rounded-xl border px-3.5 py-3.5 transition-colors ${slot.sponsored ? SPONSOR_SURFACE[slot.theme] : HOUSE_SURFACE}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        {slot.logoUrl ? (
          <img
            src={slot.logoUrl}
            alt={name}
            width={28}
            height={28}
            loading="lazy"
            className={`w-7 h-7 ${slot.logoRound ? "rounded-full" : "rounded-md"} object-cover border border-gray-200/60 dark:border-white/10`}
          />
        ) : (
          <span className="w-7 h-7 rounded-md bg-white dark:bg-white/[0.06] border border-gray-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
            <HouseIcon id={slot.id} fallback={slot.badge} />
          </span>
        )}
        <SlotLabel slot={slot} isZh={isZh} />
      </div>
      <div className="text-[13px] font-semibold text-gray-900 dark:text-white leading-snug mb-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
        {name}
      </div>
      <p className="text-[11px] leading-relaxed text-gray-500 dark:text-white/55 line-clamp-2">
        {tagline}
      </p>
    </div>
  );

  if (isExternal || isStaticPage) {
    return (
      <a
        href={url}
        target={isExternal ? "_blank" : undefined}
        rel={
          isExternal
            ? slot.sponsored
              ? "sponsored noopener noreferrer"
              : "noopener noreferrer"
            : undefined
        }
        onClick={() => trackEvent("sponsor_slot_click", { slot_id: slot.id, side, sponsored: !!slot.sponsored })}
        className="block no-underline"
      >
        {inner}
      </a>
    );
  }

  return (
    <Link
      to={url}
      onClick={() => trackEvent("sponsor_slot_click", { slot_id: slot.id, side, sponsored: false })}
      className="block no-underline"
    >
      {inner}
    </Link>
  );
}

function MegaphoneIcon() {
  return (
    <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
    </svg>
  );
}

function AdSlotTop({ isZh }: { isZh: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2">
      <span className="w-7 h-7 rounded-md bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
        <MegaphoneIcon />
      </span>
      <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">{isZh ? "广告位" : "Ad slot"}</span>
    </div>
  );
}

/**
 * The open seat, as TrustMRR shows it: a card the size of the others that says it is an ad slot,
 * with the price and the seats left; solid indigo so it stands out from the grey cards (Jason:
 * 「突出对比」). It links to /submit/#sponsor, not to Stripe, so a stray click or a crawler never
 * opens a checkout.
 */
function AdvertiseCard({ side, openTotal }: { side: "left" | "right"; openTotal: number }) {
  const { lang } = useI18n();
  const isZh = lang === "zh";
  const price = isZh ? zhPrice(USD_PRICING.sponsorMonthly) : USD_PRICING.sponsorMonthly;
  const seats = `${openTotal}/${TOTAL_SPONSOR_SLOTS}`;

  return (
    <Link
      to="/submit/#sponsor"
      onClick={() => trackEvent("sponsor_rail_advertise_click", { side, placement: "rail_top" })}
      className="group block rounded-xl border border-transparent bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500 shadow-md shadow-indigo-600/25 dark:shadow-none px-3.5 py-3.5 transition-colors no-underline"
    >
      <AdSlotTop isZh={isZh} />
      <div className="text-[13px] font-semibold text-white leading-snug mb-1">{isZh ? "你的工具可以放这里" : "Your tool here"}</div>
      <p className="text-[11px] leading-relaxed text-indigo-100 tabular-nums">{isZh ? `${price} · 余 ${seats} 席` : `${price} · ${seats} spots left`}</p>
      <p className="text-[11px] leading-relaxed font-semibold text-white group-hover:underline">{isZh ? "预订这个位置 →" : "Book this slot →"}</p>
    </Link>
  );
}

/** The cards of one rail, and whether it carries the open-seat card (right rail first, as on TrustMRR). */
function railContent(side: "left" | "right") {
  const paid = side === "left" ? LEFT_SPONSORS : RIGHT_SPONSORS;
  const house = side === "left" ? LEFT_HOUSE_CARDS : RIGHT_HOUSE_CARDS;
  const openTotal = Math.max(0, TOTAL_SPONSOR_SLOTS - LEFT_SPONSORS.length - RIGHT_SPONSORS.length);
  const adSide = RIGHT_SPONSORS.length < SLOTS_PER_SIDE ? "right" : "left";
  const showAd = openTotal > 0 && side === adSide;
  const seats = showAd ? SLOTS_PER_SIDE - 1 : SLOTS_PER_SIDE;
  const cards: SponsorSlot[] = [
    ...paid.slice(0, seats).map((s) => ({ ...s, sponsored: true })),
    ...house.slice(0, Math.max(0, seats - paid.length)),
  ];
  return { cards, showAd, openTotal };
}

/**
 * Desktop-only side rail (xl+ screens): 5 left + 5 right = 10 paid seats. Booked sponsors come
 * first; while seats are open, the ad-slot card sits at the top of the right rail and our own
 * house cards fill the unsold seats.
 */
export function HomepageSponsorRail({ side }: { side: "left" | "right" }) {
  const { cards, showAd, openTotal } = railContent(side);

  return (
    <aside
      aria-label={side === "left" ? "Featured tools and sponsors (left)" : "Featured tools and sponsors (right)"}
      className="hidden xl:flex flex-col gap-2.5 w-[192px] 2xl:w-[208px] shrink-0 sticky top-[104px] self-start z-30"
    >
      {showAd && <AdvertiseCard side={side} openTotal={openTotal} />}
      {cards.map((slot) => (
        <RailCard key={slot.id} slot={slot} side={side} />
      ))}
    </aside>
  );
}
