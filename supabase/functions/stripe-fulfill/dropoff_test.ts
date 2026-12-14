// deno test supabase/functions/stripe-fulfill/
import { assert, assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1";
import { type Dropoff, dropoffAlert, dropoffFrom, fromRemovedCard } from "./dropoff.ts";
import { type DropoffDeps, processDropoff } from "./process.ts";

const GOSAIL_SPONSOR = "plink_1UkLDxKxN1pR2MRjHQSSFIwu";
const PH = "01a25c0b-0073-7ad6-ae4b-117ddeccfddb";

const expired = (object: Record<string, unknown>, id = "evt_exp_1") => ({
  id, type: "checkout.session.expired",
  data: { object: { id: "cs_live_1", livemode: true, status: "expired", created: 1_765_304_561, ...object } },
});
const failed = (object: Record<string, unknown>, id = "evt_fail_1") => ({
  id, type: "payment_intent.payment_failed", data: { object: { id: "pi_1", livemode: true, created: 1_765_304_600, ...object } },
});

Deno.test("an expired sponsor checkout keeps product, visitor and the email Stripe has", () => {
  const row = dropoffFrom(expired({
    payment_link: GOSAIL_SPONSOR, client_reference_id: `sponsor--https---thecognitive-io__ph_${PH}`,
    customer_email: "contact@thecognitive.io", customer_details: null, amount_total: 6900, currency: "usd",
  }))!;
  assertEquals([row.event_type, row.sku, row.posthog_distinct_id, row.email], ["checkout.session.expired", "sponsor", PH, "contact@thecognitive.io"]);
  assertEquals([row.amount_cents, row.currency, row.livemode, row.decline_code], [6900, "usd", true, null]);
  assertEquals(row.stripe_created, "2025-12-09T18:22:41.000Z");
});

Deno.test("customer_details.email wins over customer_email, and an expired session with no email keeps null", () => {
  const both = dropoffFrom(expired({ payment_link: GOSAIL_SPONSOR, customer_email: "a@x.io", customer_details: { email: "b@x.io" } }))!;
  assertEquals(both.email, "b@x.io");
  assertEquals(dropoffFrom(expired({ payment_link: GOSAIL_SPONSOR }))!.email, null);
});

Deno.test("another product's expired checkout is not ours", () => {
  assertEquals(dropoffFrom(expired({ payment_link: "plink_someone_else", client_reference_id: "order-77" })), null);
});

Deno.test("a declined card keeps the reason, the card's country and a product guessed from our USD price", () => {
  const row = dropoffFrom(failed({
    amount: 6900, currency: "usd", receipt_email: null,
    last_payment_error: { code: "card_declined", decline_code: "do_not_honor", message: "Your card was declined.",
      payment_method: { card: { country: "IN" }, billing_details: { email: "contact@thecognitive.io" } } },
  }))!;
  assertEquals([row.sku, row.decline_code, row.card_country, row.email], ["sponsor", "do_not_honor", "IN", "contact@thecognitive.io"]);
  assertEquals(row.failure_message, "Your card was declined.");
});

Deno.test("a failed payment in another currency or at another price has no product guess", () => {
  assertEquals(dropoffFrom(failed({ amount: 574_000, currency: "inr" }))!.sku, null);
  assertEquals(dropoffFrom(failed({ amount: 1234, currency: "usd" }))!.sku, null);
  assertEquals(dropoffFrom(failed({ amount: 6900, currency: "usd", last_payment_error: { code: "expired_card" } }))!.decline_code, "expired_card");
});

Deno.test("other events, and events without an id or object, give no row", () => {
  assertEquals(dropoffFrom({ id: "evt_x", type: "checkout.session.completed", data: { object: {} } }), null);
  assertEquals(dropoffFrom({ type: "checkout.session.expired", data: { object: {} } }), null);
  assertEquals(dropoffFrom({ id: "evt_y", type: "payment_intent.payment_failed" }), null);
});

Deno.test("the alert names what happened, escapes what came from Stripe and flags test mode", () => {
  const row = dropoffFrom(failed({ livemode: false, amount: 6900, currency: "usd",
    last_payment_error: { decline_code: "insufficient_funds", message: "<b>declined</b>" } }))!;
  const alert = dropoffAlert(row);
  assert(alert.subject.startsWith("[测试] ❌ 付款被拒 [≈sponsor] 69.00 USD"), alert.subject);
  assertStringIncludes(alert.html, "&lt;b&gt;declined&lt;/b&gt;");
  assertStringIncludes(alert.html, "insufficient_funds");
  const live = dropoffAlert(dropoffFrom(expired({ payment_link: GOSAIL_SPONSOR, customer_email: "x@y.io" }))!);
  assertStringIncludes(live.subject, "🛒 结账没完成 [sponsor]");
  assertStringIncludes(live.subject, "x@y.io");
});

function fakeDeps(opts: { stored?: Set<string>; mailOk?: boolean; storeFails?: boolean } = {}) {
  const stored = opts.stored ?? new Set<string>();
  const mails: string[] = [];
  const deps: DropoffDeps = {
    alertEmail: "ops@example.com",
    storeDropoff: (row: Dropoff) => {
      if (opts.storeFails) return Promise.reject(new Error("db down"));
      if (stored.has(row.event_id)) return Promise.resolve(false);
      stored.add(row.event_id);
      return Promise.resolve(true);
    },
    sendEmail: (_to: string, subject: string) => {
      mails.push(subject);
      return Promise.resolve(opts.mailOk ?? true);
    },
  };
  return { deps, mails, stored };
}

Deno.test("a new drop-off is stored once and mailed once; Stripe resending it changes nothing", async () => {
  const { deps, mails, stored } = fakeDeps();
  const event = expired({ payment_link: GOSAIL_SPONSOR, customer_email: "x@y.io" });
  assertEquals(await processDropoff(event, deps), { recorded: true, type: "checkout.session.expired", alerted: true });
  assertEquals(await processDropoff(event, deps), { recorded: false, reason: "already_recorded" });
  assertEquals([mails.length, stored.size], [1, 1]);
});

Deno.test("a failed email still keeps the row; a failed store throws so Stripe retries", async () => {
  const mailDown = fakeDeps({ mailOk: false });
  assertEquals(await processDropoff(failed({ amount: 2900, currency: "usd" }), mailDown.deps),
    { recorded: true, type: "payment_intent.payment_failed", alerted: false });
  assertEquals(mailDown.stored.size, 1);
  await assertRejects(() => processDropoff(failed({ amount: 2900, currency: "usd" }), fakeDeps({ storeFails: true }).deps));
});

Deno.test("another product's checkout is neither stored nor mailed", async () => {
  const { deps, mails, stored } = fakeDeps();
  assertEquals(await processDropoff(expired({ payment_link: "plink_other" }), deps), { recorded: false, reason: "not_ours" });
  assertEquals([mails.length, stored.size], [0, 0]);
});

Deno.test("a link of the removed category card is kept but not mailed, with or without a PostHog id", async () => {
  for (const ref of ["cat-sponsor-video--KilledByAPixel--LittleJS-AI", `cat-sponsor-video--AgriciDaniel--claude-shorts__ph_${PH}`]) {
    const { deps, mails, stored } = fakeDeps();
    const event = expired({ payment_link: GOSAIL_SPONSOR, client_reference_id: ref, amount_total: 6900, currency: "usd" });
    assertEquals(await processDropoff(event, deps),
      { recorded: true, type: "checkout.session.expired", alerted: false, muted: "removed_card" });
    assertEquals([mails.length, stored.size], [0, 1]);
    assert(dropoffFrom(event)!.target!.includes("/"), "the row keeps the page it came from");
  }
});

Deno.test("checkouts from the live site are still mailed: the sponsor button, Pro, and a declined card", async () => {
  const { deps, mails } = fakeDeps();
  const button = expired({ payment_link: GOSAIL_SPONSOR, client_reference_id: `sponsor--homepage-rail__ph_${PH}` }, "evt_a");
  const pro = expired({ payment_link: "plink_1UkLDlKxN1pR2MRjgk5gb96J", client_reference_id: "pro--web" }, "evt_b");
  for (const event of [button, pro, failed({ amount: 6900, currency: "usd" })]) {
    assertEquals(fromRemovedCard(event), false);
    assertEquals((await processDropoff(event, deps) as { alerted: boolean }).alerted, true);
  }
  assertEquals(mails.length, 3);
});
