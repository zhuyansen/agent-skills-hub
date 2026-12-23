/**
 * The full-width top announcement bar (SiteHeader).
 *
 * Until 2027-01-02 this file also held the homepage's left and right sponsor rails
 * ($69/mo, 5 + 5 seats). Jason removed them on 2026-12-23 (「去掉首页的两边广告」): no seat
 * had ever sold, the rails were house cards, and he would rather add Google ads later.
 * The rail-slot offer on /submit/ and the header's "Advertise" link went with them.
 */

export interface TopBannerConfig {
  badge: string;
  badgeZh: string;
  prefix: string;
  prefixZh: string;
  tagline: string;
  taglineZh: string;
  url: string;
  /** True when occupied by a paid external title sponsor (adds rel="sponsored"). */
  sponsored?: boolean;
}

/**
 * Full-width top announcement / title-sponsor bar (mcp.so style).
 * Swap to a paid brand (`sponsored: true`) whenever the top-banner slot sells.
 */
export const TOP_BANNER_SPONSOR: TopBannerConfig = {
  prefix: "Launch Promo",
  prefixZh: "限时特惠",
  badge: "Fast-Track $19",
  badgeZh: "48h 加急审核 $19",
  tagline: "48h priority security review (was $49)",
  taglineZh: "48 小时优先安全初审（原价 $49）",
  url: "/submit/#fasttrack",
  sponsored: false,
};
