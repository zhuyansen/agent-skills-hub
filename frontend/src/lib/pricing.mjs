/**
 * The self-serve USD prices, kept once (2026-12-05). The checkout UI reads them through
 * checkout.ts, and the static pages (/, /index.md, /about/, /ai-info/, the /best/ CTAs) read them
 * here, so no page states a price the checkout no longer charges. Before, those pages still said
 * Pro $39/yr, Fast-Track $49 and Team CI $29/mo. Stripe's side is PAYMENT_LINK_SKUS in
 * ops/stripe/poll_stripe.py. A plain module so the Node page generators can import it too.
 */
export const USD_PRICING = Object.freeze({
  proEarly: "$29/yr", // the first 100 Pro orders (pro_early_bird_status, migration 045)
  proStandard: "$49/yr",
  fastTrack: "$19", // launch promo; /submit/ strikes through fastTrackOriginal
  fastTrackOriginal: "$49",
  ciGate: "$49/mo",
  sponsorMonthly: "$69/mo",
});

/** "$29/yr" -> "$29/年", "$49/mo" -> "$49/月": the same price in Chinese copy. */
export function zhPrice(price) {
  return price.replace("/yr", "/年").replace("/mo", "/月");
}

/** The Pro price as pages state it: /pro/ sells the early-bird price until 100 orders, then the standard one. */
export const PRO_PRICE_TEXT = Object.freeze({
  en: `${USD_PRICING.proEarly} for the first 100 orders, then ${USD_PRICING.proStandard}`,
  zh: `前 100 单 ${zhPrice(USD_PRICING.proEarly)}，之后 ${zhPrice(USD_PRICING.proStandard)}`,
});
