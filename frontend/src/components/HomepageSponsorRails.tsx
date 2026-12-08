import { Link } from "react-router-dom";
import { useI18n } from "../i18n/I18nContext";
import { trackEvent } from "../lib/analytics";
import { USD_PRICING } from "../lib/checkout";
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

function RailCard({ slot, side }: { slot: SponsorSlot; side: "left" | "right" }) {
  const { lang } = useI18n();
  const isZh = lang === "zh";
  const name = isZh && slot.nameZh ? slot.nameZh : slot.name;
  const tagline = isZh && slot.taglineZh ? slot.taglineZh : slot.tagline;
  const isExternal = /^https?:\/\//i.test(slot.url);
  const isStaticPage = slot.url === "/daily/" || slot.url === "/best/" || slot.url === "/blog/";

  const inner = (
    <div className="group relative rounded-xl border border-gray-200/80 dark:border-white/[0.08] bg-gray-50/70 dark:bg-white/[0.025] hover:border-gray-300 dark:hover:border-white/[0.16] hover:bg-white dark:hover:bg-white/[0.04] px-3.5 py-3.5 transition-colors">
      <div className="flex items-center justify-between gap-2 mb-2">
        {slot.logoUrl ? (
          <img
            src={slot.logoUrl}
            alt={name}
            width={28}
            height={28}
            loading="lazy"
            className="w-7 h-7 rounded-md object-cover border border-gray-200/60 dark:border-white/10"
          />
        ) : (
          <span className="w-7 h-7 rounded-md bg-white dark:bg-white/[0.06] border border-gray-200/80 dark:border-white/[0.08] flex items-center justify-center shrink-0">
            <HouseIcon id={slot.id} fallback={slot.badge} />
          </span>
        )}
        <span className="text-[10px] font-medium uppercase tracking-wider text-gray-400 dark:text-white/35">
          {slot.sponsored ? "Sponsored" : isZh ? "工具" : "Tool"}
        </span>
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
        href={slot.url}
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
      to={slot.url}
      onClick={() => trackEvent("sponsor_slot_click", { slot_id: slot.id, side, sponsored: false })}
      className="block no-underline"
    >
      {inner}
    </Link>
  );
}

function AdvertiseCard({ side, openTotal }: { side: "left" | "right"; openTotal: number }) {
  const { lang } = useI18n();
  const isZh = lang === "zh";

  return (
    <Link
      to="/submit/#sponsor"
      onClick={() => trackEvent("sponsor_rail_advertise_click", { side })}
      className="group rounded-xl border border-gray-200/80 dark:border-white/[0.08] bg-white dark:bg-white/[0.02] hover:border-gray-300 dark:hover:border-white/[0.16] px-3.5 py-3 flex flex-col gap-1 transition-colors no-underline"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-gray-700 dark:text-white/80 group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
          {isZh ? "赞助位合作" : "Sponsor this directory"}
        </span>
        <span className="text-xs text-gray-400">→</span>
      </div>
      <span className="text-[11px] text-gray-500 dark:text-white/45">
        {isZh
          ? `${USD_PRICING.sponsorMonthly} · 余 ${openTotal}/${TOTAL_SPONSOR_SLOTS} 席`
          : `${USD_PRICING.sponsorMonthly} · ${openTotal}/${TOTAL_SPONSOR_SLOTS} open`}
      </span>
    </Link>
  );
}

/**
 * Desktop-only side rail (xl+ screens): 5 left + 5 right = 10 symmetric slots.
 * Shows booked paid sponsors first, fills remaining top seats with restrained
 * monochrome utility house cards, and places the Sponsor CTA card in the 5th slot
 * on each side whenever seats remain open.
 */
export function HomepageSponsorRail({ side }: { side: "left" | "right" }) {
  const paid = side === "left" ? LEFT_SPONSORS : RIGHT_SPONSORS;
  const house = side === "left" ? LEFT_HOUSE_CARDS : RIGHT_HOUSE_CARDS;
  const openTotal = Math.max(
    0,
    TOTAL_SPONSOR_SLOTS - LEFT_SPONSORS.length - RIGHT_SPONSORS.length,
  );

  const maxContentSlots = openTotal > 0 ? Math.max(1, SLOTS_PER_SIDE - 1) : SLOTS_PER_SIDE;
  const cards: SponsorSlot[] = [
    ...paid.slice(0, maxContentSlots).map((s) => ({ ...s, sponsored: true })),
    ...house.slice(0, Math.max(0, maxContentSlots - paid.length)),
  ];

  return (
    <aside
      aria-label={side === "left" ? "Featured tools and sponsors (left)" : "Featured tools and sponsors (right)"}
      className="hidden xl:flex flex-col gap-2.5 w-[192px] 2xl:w-[208px] shrink-0 sticky top-[104px] self-start z-30"
    >
      {cards.map((slot) => (
        <RailCard key={slot.id} slot={slot} side={side} />
      ))}
      {openTotal > 0 && <AdvertiseCard side={side} openTotal={openTotal} />}
    </aside>
  );
}
