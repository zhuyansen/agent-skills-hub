/**
 * Checkouts that did not end in a payment, from Stripe's webhook (2026-12-10):
 *   checkout.session.expired      someone opened one of our checkout pages and nobody paid within the
 *                                 session's lifetime (24 hours for a Payment Link session);
 *   payment_intent.payment_failed a card was tried and declined (the reason is in last_payment_error).
 * Each is kept in checkout_dropoffs (migration 054) and mailed to the operator, so a buyer or sponsor
 * who got stuck can be followed up the same day. Before this the webhook heard only completed checkouts:
 * sponsor lead #27 reached Stripe on 12-09 (PostHog sponsor_checkout_click) and left, and nothing said so.
 */
import { classify, escapeHtml, splitClientRef, type Session } from "./fulfil.ts";

export const DROPOFF_EVENTS: ReadonlySet<string> = new Set(["checkout.session.expired", "payment_intent.payment_failed"]);

export type ExpiredSession = Session & { customer_email?: string | null };

export type PaymentIntent = {
  id: string;
  livemode?: boolean;
  amount?: number | null;
  currency?: string | null;
  created?: number;
  receipt_email?: string | null;
  last_payment_error?: {
    code?: string | null;
    decline_code?: string | null;
    message?: string | null;
    payment_method?: {
      card?: { country?: string | null } | null;
      billing_details?: { email?: string | null } | null;
    } | null;
  } | null;
};

export type StripeEvent = { id?: string; type?: string; data?: { object?: unknown } };

/** One row of checkout_dropoffs. */
export type Dropoff = {
  event_id: string;
  event_type: string;
  object_id: string;
  livemode: boolean;
  sku: string | null;
  target: string | null;
  payment_link: string | null;
  posthog_distinct_id: string | null;
  email: string | null;
  amount_cents: number | null;
  currency: string | null;
  decline_code: string | null;
  failure_message: string | null;
  card_country: string | null;
  stripe_created: string | null;
};

/** A failed payment carries no product: guess it from our USD prices, or leave it null. */
const SKU_BY_USD_CENTS: Record<number, string> = { 1900: "fasttrack", 2900: "pro", 4900: "pro/cigate", 6900: "sponsor" };

const iso = (unix: number | undefined) => (unix ? new Date(unix * 1000).toISOString() : null);

/** The ref prefix of the $149 "Featured Category Slot" card on /skill/ and /category/ pages, removed 2026-12-13
 *  (PR #156). From 12-08 its JS-rendered href opened the sponsor Payment Link with a unique ref per page, and
 *  crawlers that kept those URLs still open them after the removal (two sessions within 80 minutes of it, no
 *  visitor on the pages). Such a session is still kept, but not mailed: nobody can reach it from the site. */
export const REMOVED_CARD_REF_PREFIX = "cat-sponsor-";

/** True for an expired checkout opened from a link of the removed category card. */
export function fromRemovedCard(event: StripeEvent): boolean {
  if (event.type !== "checkout.session.expired") return false;
  const [ref] = splitClientRef((event.data?.object as ExpiredSession | undefined)?.client_reference_id);
  return ref.startsWith(REMOVED_CARD_REF_PREFIX);
}

/** The row to keep for a drop-off event, or null when it isn't one (or isn't one of our checkouts). */
export function dropoffFrom(event: StripeEvent): Dropoff | null {
  if (!event.id || !event.type || !DROPOFF_EVENTS.has(event.type) || !event.data?.object) return null;
  return event.type === "checkout.session.expired"
    ? fromExpiredSession(event.id, event.data.object as ExpiredSession)
    : fromFailedPayment(event.id, event.data.object as PaymentIntent);
}

function fromExpiredSession(eventId: string, s: ExpiredSession): Dropoff | null {
  const classified = classify(s);
  if (!classified) return null;
  const [, phId] = splitClientRef(s.client_reference_id);
  return {
    event_id: eventId, event_type: "checkout.session.expired", object_id: s.id, livemode: s.livemode === true,
    sku: classified[0], target: classified[1], payment_link: s.payment_link ?? null, posthog_distinct_id: phId || null,
    email: s.customer_details?.email || s.customer_email || null,
    amount_cents: s.amount_total ?? null, currency: s.currency ?? null,
    decline_code: null, failure_message: null, card_country: null, stripe_created: iso(s.created),
  };
}

function fromFailedPayment(eventId: string, pi: PaymentIntent): Dropoff {
  const err = pi.last_payment_error || {};
  const usd = (pi.currency || "").toLowerCase() === "usd";
  return {
    event_id: eventId, event_type: "payment_intent.payment_failed", object_id: pi.id, livemode: pi.livemode === true,
    sku: usd ? SKU_BY_USD_CENTS[pi.amount ?? -1] ?? null : null, target: null, payment_link: null, posthog_distinct_id: null,
    email: pi.receipt_email || err.payment_method?.billing_details?.email || null,
    amount_cents: pi.amount ?? null, currency: pi.currency ?? null,
    decline_code: err.decline_code || err.code || null, failure_message: err.message || null,
    card_country: err.payment_method?.card?.country || null, stripe_created: iso(pi.created),
  };
}

const money = (d: Dropoff) =>
  d.amount_cents === null ? "?" : `${(d.amount_cents / 100).toFixed(2)} ${(d.currency || "usd").toUpperCase()}`;

const NEXT_STEP_EXPIRED = "对方打开了付款页，24 小时内没付款。有邮箱就跟进一封（附付款链接，问问是不是卡或币种的问题）；赞助位的留资在 enterprise_leads。";
const NEXT_STEP_FAILED = "对方试了卡，被拒了。按被拒原因跟进：换一张卡、换币种，或者改成一次性付款或发票。";

/** The operator's email: everything needed to follow up, the customer's address included (private inbox). */
export function dropoffAlert(d: Dropoff): { subject: string; html: string } {
  const expired = d.event_type === "checkout.session.expired";
  const test = d.livemode ? "" : "[测试] ";
  const what = expired ? "🛒 结账没完成" : "❌ 付款被拒";
  const product = d.sku ? (expired ? d.sku : `≈${d.sku}`) : "未知产品";
  const rows: [string, string | null][] = [
    ["产品", expired ? `${d.sku}（${d.target}）` : `${product}（按金额推断）`], ["金额", money(d)],
    ["客户邮箱", d.email || "（Stripe 没给：对方没填，或没同意接收邮件）"],
    ["被拒原因", d.decline_code ? `${d.decline_code}：${d.failure_message || ""}` : null],
    ["卡的发行国", d.card_country], ["PostHog 访客", d.posthog_distinct_id], ["Stripe 对象", d.object_id],
  ];
  const body = rows.filter(([, v]) => v).map(([k, v]) => `<b>${k}</b>：${escapeHtml(String(v))}`).join("<br>");
  const next = expired ? NEXT_STEP_EXPIRED : NEXT_STEP_FAILED;
  const html = `<div lang="zh"><h2>${test}${what}：${escapeHtml(money(d))}（${escapeHtml(product)}）</h2><p>${body}</p><p>${next}</p></div>`;
  return { subject: `${test}${what} [${product}] ${money(d)}${d.email ? ` · ${d.email}` : ""}`, html };
}
