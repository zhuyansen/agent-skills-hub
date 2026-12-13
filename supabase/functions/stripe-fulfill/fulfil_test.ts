// deno test supabase/functions/stripe-fulfill/
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  classify, EARLY_BIRD_LINKS, type GosailClubRef, isEarlyBirdLink, keyNote, maskEmail, parseGosailClubRef, PAYMENT_LINK_SKUS,
  type Session, verifySignature, verifyWithAnySecret,
} from "./fulfil.ts";
import { type Deps, processSession } from "./process.ts";

const SECRET = "whsec_test";
const NOW = 1_800_000_000;
const BRICKAI_EARLY_BIRD = "plink_1UchmqC0OZ4h2np2kGFSR5Qr";
const GOSAIL_EARLY_BIRD = "plink_1UkLDlKxN1pR2MRjgk5gb96J";
const GOSAIL_CLUB = "plink_1UkLE3KxN1pR2MRjzp5XXKkM";
const CLUB_REF = "gosailclub--sc123--octocat--REF88--en__ph_vis99";

async function sign(body: string, t = NOW, secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`));
  return `t=${t},v1=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

Deno.test("a body Stripe signed is accepted", async () => {
  assert(await verifySignature(SECRET, await sign("{}"), "{}", NOW));
});

Deno.test("a changed body, a wrong secret, an old timestamp or no header is refused", async () => {
  const header = await sign("{}");
  assert(!(await verifySignature(SECRET, header, '{"x":1}', NOW)));
  assert(!(await verifySignature("whsec_other", header, "{}", NOW)));
  assert(!(await verifySignature(SECRET, await sign("{}", NOW - 301), "{}", NOW)));
  assert(!(await verifySignature(SECRET, null, "{}", NOW)));
});

Deno.test("an event signed with either account's webhook secret is accepted, with neither refused", async () => {
  const secrets = ["whsec_brickai", "whsec_gosail"];
  assert(await verifyWithAnySecret(secrets, await sign("{}", NOW, "whsec_brickai"), "{}", NOW));
  assert(await verifyWithAnySecret(secrets, await sign("{}", NOW, "whsec_gosail"), "{}", NOW));
  assert(!(await verifyWithAnySecret(secrets, await sign("{}", NOW, "whsec_other"), "{}", NOW)));
  assert(!(await verifyWithAnySecret(secrets, await sign("{}", NOW - 301, "whsec_gosail"), "{}", NOW)));
  assert(!(await verifyWithAnySecret(["", ""], await sign("{}"), "{}", NOW)));
  assert(!(await verifyWithAnySecret([], await sign("{}"), "{}", NOW)));
});

Deno.test("with only BRICKAI's secret set (GoSailGlobal's empty), verification is unchanged", async () => {
  const header = await sign("{}");
  assert(await verifyWithAnySecret([SECRET, ""], header, "{}", NOW));
  assert(!(await verifyWithAnySecret([SECRET, ""], header, '{"x":1}', NOW)));
  assert(!(await verifyWithAnySecret([SECRET, ""], await sign("{}", NOW, "whsec_other"), "{}", NOW)));
  assert(!(await verifyWithAnySecret([SECRET, ""], await sign("{}", NOW - 301), "{}", NOW)));
  assert(!(await verifyWithAnySecret([SECRET, ""], null, "{}", NOW)));
});

const order = (extra: Partial<Session> = {}): Session => ({
  id: "cs_live_a1", livemode: true, payment_status: "paid", payment_link: BRICKAI_EARLY_BIRD,
  client_reference_id: "pro--web__ph_abc", customer_details: { email: "buyer@example.com" },
  amount_total: 2900, currency: "usd", created: NOW, ...extra,
});

Deno.test("sessions are classified as the poll classifies them", () => {
  assertEquals(classify(order()), ["pro", "web"]);
  assertEquals(classify(order({ client_reference_id: "cigate--acme--team", payment_link: null })), ["cigate", "acme/team"]);
  assertEquals(classify(order({ client_reference_id: null, payment_link: "plink_1UchmwC0OZ4h2np2J1kAJkOW" })), ["fasttrack", "(not provided)"]);
  assertEquals(classify(order({ client_reference_id: null, payment_link: "plink_1UgzRAC0OZ4h2np2aID8YJyu" })), ["fasttrack", "(not provided)"]);
  assertEquals(classify(order({ client_reference_id: null, payment_link: "plink_1UgzUyC0OZ4h2np2GtR3MNok" })), ["sponsor", "homepage-rail"]);
  assertEquals(classify(order({ client_reference_id: "x", metadata: { source: "agentskillshub", sku: "pro" } })), ["pro", "x"]);
});

Deno.test("GoSailGlobal's links classify as BRICKAI's do", () => {
  const link = (payment_link: string) => classify(order({ payment_link, client_reference_id: null }));
  assertEquals(link(GOSAIL_EARLY_BIRD), ["pro", "pro-member"]);
  assertEquals(link("plink_1UkLDoKxN1pR2MRjWh4qEaCN"), ["pro", "pro-member"]);
  assertEquals(link("plink_1UkLDtKxN1pR2MRjIZZ0noY5"), ["cigate", "team-ci-gate"]);
  assertEquals(link("plink_1UkLDvKxN1pR2MRj1Ydp2Ayv"), ["fasttrack", "(not provided)"]);
  assertEquals(link("plink_1UkLDxKxN1pR2MRjHQSSFIwu"), ["sponsor", "homepage-rail"]);
  assertEquals(link(GOSAIL_CLUB), ["gosailclub", "club-starter"]);
  // As Stripe sends them: the link's metadata is on the session.
  const meta = (sku: string) => ({ source: "agentskillshub", sku });
  assertEquals(classify(order({ payment_link: "plink_1UkLDtKxN1pR2MRjIZZ0noY5", client_reference_id: "cigate--acme--team", metadata: meta("cigate") })),
    ["cigate", "acme/team"]);
  assertEquals(classify(order({ payment_link: "plink_1UkLDvKxN1pR2MRj1Ydp2Ayv", client_reference_id: "fasttrack--o--r", metadata: meta("fasttrack") })),
    ["fasttrack", "o/r"]);
});

Deno.test("the pay-first sponsor button's ref names the rail, with or without a PostHog id", () => {
  // frontend/src/components/SponsorBookingCard.tsx: SPONSOR_CHECKOUT_REF (no form, so no product name yet)
  const meta = { source: "agentskillshub", sku: "sponsor" };
  const sponsor = (client_reference_id: string) =>
    classify(order({ payment_link: "plink_1UkLDxKxN1pR2MRjHQSSFIwu", client_reference_id, metadata: meta }));
  assertEquals(sponsor("sponsor--homepage-rail__ph_01a26429"), ["sponsor", "homepage-rail"]);
  assertEquals(sponsor("sponsor--homepage-rail"), ["sponsor", "homepage-rail"]);
});

Deno.test("another site's checkout on the shared Stripe account is not ours", () => {
  assertEquals(classify(order({ payment_link: "plink_someone_else", client_reference_id: "user_42" })), null);
});

Deno.test("the early-bird link records the $29 note", () => {
  assertEquals(keyNote(order(), "pro"), "pro-usd-29");
  assertEquals(keyNote(order({ payment_link: "plink_1Uci7YC0OZ4h2np2hIc1ZLGo", amount_total: 4900 }), "pro"), "pro-usd-49");
  assertEquals(keyNote(order(), "cigate"), "cigate-team-49");
  assertEquals(maskEmail("buyer@example.com"), "b***@example.com");
});

Deno.test("either account's early-bird link is a Pro link that records the $29 note", () => {
  assertEquals([...EARLY_BIRD_LINKS].sort(), [BRICKAI_EARLY_BIRD, GOSAIL_EARLY_BIRD].sort());
  for (const link of EARLY_BIRD_LINKS) {
    assertEquals(PAYMENT_LINK_SKUS[link], "pro");
    assert(isEarlyBirdLink(link));
    assertEquals(keyNote(order({ payment_link: link, metadata: { source: "agentskillshub", sku: "pro" } }), "pro"), "pro-usd-29");
  }
  assertEquals(keyNote(order({ payment_link: "plink_1UkLDoKxN1pR2MRjWh4qEaCN", amount_total: 4900 }), "pro"), "pro-usd-49");
  assert(!isEarlyBirdLink("plink_1UkLDoKxN1pR2MRjWh4qEaCN") && !isEarlyBirdLink(null) && !isEarlyBirdLink(undefined));
});

Deno.test("GoSail Club's own link is gosailclub with and without the gosailclub-- prefix", () => {
  const meta = { source: "agentskillshub", sku: "gosailclub" };
  // metadata.sku decides first, so the target is the rest of the reference, as for any SKU sold that way
  assertEquals(classify(order({ payment_link: GOSAIL_CLUB, metadata: meta, client_reference_id: CLUB_REF })), ["gosailclub", "sc123/octocat/REF88/en"]);
  assertEquals(classify(order({ payment_link: GOSAIL_CLUB, metadata: meta, client_reference_id: null })), ["gosailclub", "(self-serve)"]);
  assertEquals(classify(order({ payment_link: GOSAIL_CLUB, client_reference_id: CLUB_REF })), ["gosailclub", "octocat/en"]);
  assertEquals(classify(order({ payment_link: GOSAIL_CLUB, client_reference_id: null })), ["gosailclub", "club-starter"]);
});

function stubDeps(over: Partial<Deps> = {}) {
  const calls: string[] = [];
  const deps: Deps = {
    orderRecorded: () => (calls.push("recorded?"), Promise.resolve(false)),
    issueKey: (_e, note, id) => (calls.push(`key ${note} ${id}`), Promise.resolve({ status: "issued", key: "ash_pro_X" })),
    storeClaim: (id, key, note) => (calls.push(`claim ${id} ${key} ${note}`), Promise.resolve(true)),
    sendEmail: (to, subject) => (calls.push(`mail ${to} ${subject}`), Promise.resolve(true)),
    alertEmail: "ops@example.com",
    earlyBirdSold: () => Promise.resolve(1),
    createIssue: (title) => (calls.push(`issue ${title}`), Promise.resolve("https://github.com/o/r/issues/9")),
    capturePurchase: () => (calls.push("posthog"), Promise.resolve(true)),
    ...over,
  };
  return { deps, calls };
}

Deno.test("a Pro order: key, buyer email, alert, issue, then one purchase event", async () => {
  const { deps, calls } = stubDeps();
  const out = await processSession(order(), deps);
  assertEquals(out, { done: true, sku: "pro", keyStatus: "issued_and_emailed", issueUrl: "https://github.com/o/r/issues/9" });
  assertEquals(calls, ["recorded?", "key pro-usd-29 cs_live_a1", "claim cs_live_a1 ash_pro_X pro-usd-29",
    "mail buyer@example.com Your Agent Skills Hub Pro Access Key",
    "mail ops@example.com 💰 29.00 USD [pro] 成交:web", "issue ⚡ Pro Membership — web", "posthog"]);
});

Deno.test("an order the poll or a retry already recorded is left alone", async () => {
  const { deps, calls } = stubDeps({ orderRecorded: () => Promise.resolve(true) });
  assertEquals(await processSession(order(), deps), { done: false, reason: "already_recorded" });
  assertEquals(calls, []);
});

Deno.test("test-mode, unpaid and other sites' sessions do nothing", async () => {
  const { deps, calls } = stubDeps();
  assertEquals((await processSession(order({ livemode: false }), deps)), { done: false, reason: "test_mode" });
  assertEquals((await processSession(order({ payment_status: "unpaid" }), deps)), { done: false, reason: "not_paid" });
  assertEquals((await processSession(order({ payment_link: "plink_x", client_reference_id: "u" }), deps)), { done: false, reason: "not_ours" });
  assertEquals(calls, []);
});

Deno.test("a key issued earlier (a retry) sends no second buyer email", async () => {
  const { deps, calls } = stubDeps({ issueKey: () => Promise.resolve({ status: "already_issued" }) });
  const out = await processSession(order(), deps);
  assert(out.done && out.keyStatus === "already_issued");
  assert(!calls.some((c) => c.startsWith("mail buyer@")));
});

Deno.test("a Fast-Track order gets no key", async () => {
  const { deps, calls } = stubDeps();
  const out = await processSession(order({ payment_link: "plink_1UchmwC0OZ4h2np2J1kAJkOW", client_reference_id: "fasttrack--o--r" }), deps);
  assert(out.done && out.keyStatus === "n/a");
  assert(!calls.some((c) => c.startsWith("key")));
});

Deno.test("a Sponsor rail order alerts ops and opens a placement issue with no key", async () => {
  const { deps, calls } = stubDeps();
  const out = await processSession(order({ payment_link: null, client_reference_id: "sponsor--Acme--left__ph_abc", amount_total: 6900 }), deps);
  assertEquals(out, { done: true, sku: "sponsor", keyStatus: "n/a", issueUrl: "https://github.com/o/r/issues/9" });
  assert(!calls.some((c) => c.startsWith("key")));
  assert(calls.includes("mail ops@example.com 💰 69.00 USD [sponsor] 成交:Acme/left"));
  assert(calls.includes("issue ⭐ Homepage Rail Sponsor — Acme/left"));
});

Deno.test("a failed alert stops before the issue and the purchase event, so Stripe's retry redoes them", async () => {
  const { deps, calls } = stubDeps({ sendEmail: (to) => Promise.resolve(to !== "ops@example.com") });
  await assertRejects(() => processSession(order(), deps));
  assert(!calls.some((c) => c.startsWith("issue") || c === "posthog"));
});

Deno.test("the key is kept for the success page even when the email fails", async () => {
  const { deps, calls } = stubDeps({ sendEmail: (to) => Promise.resolve(to === "ops@example.com") });
  const out = await processSession(order(), deps);
  assert(out.done && out.keyStatus === "issued_manual_email_needed");
  assert(calls.includes("claim cs_live_a1 ash_pro_X pro-usd-29"));
});

Deno.test("a sealed key opens with the same secret only", async () => {
  const { sealKey, openKey } = await import("../_shared/claim.ts");
  const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const other = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const sealed = await sealKey("ash_pro_secret", secret);
  assertEquals(await openKey(sealed, secret), "ash_pro_secret");
  await assertRejects(() => openKey(sealed, other));
});

Deno.test("a key that could not be kept for the success page is called out in the alert and issue", async () => {
  const { deps } = stubDeps({ storeClaim: () => Promise.resolve(false) });
  const out = await processSession(order(), deps);
  assert(out.done && out.keyStatus === "issued_and_emailed+success_page_failed");
});

Deno.test("a GoSail Club checkout on the shared $49/yr link routes to jasonzhu.ai fulfillment", async () => {
  const clubSession = order({
    payment_link: "plink_1Uci7YC0OZ4h2np2hIc1ZLGo",
    client_reference_id: "gosailclub--sc123--octocat--REF88--en__ph_vis99",
    amount_total: 4900,
  });
  assertEquals(classify(clubSession), ["gosailclub", "octocat/en"]);
  const { deps, calls } = stubDeps({
    fulfillGosailClub: (s) => (calls.push(`gosail ${s.id}`), Promise.resolve("club_issued_and_emailed")),
  });
  const out = await processSession(clubSession, deps);
  assertEquals(out, {
    done: true,
    sku: "gosailclub",
    keyStatus: "club_issued_and_emailed",
    issueUrl: "https://github.com/o/r/issues/9",
  });
  assertEquals(calls, [
    "recorded?",
    "gosail cs_live_a1",
    "mail ops@example.com 💰 49.00 USD [gosailclub] 成交:octocat/en",
    "issue ⛵ GoSail Club Starter ($49/yr) — octocat/en",
  ]);
});

Deno.test("a Pro order on GoSailGlobal's early-bird link gets a $29 key", async () => {
  const { deps, calls } = stubDeps();
  const out = await processSession(order({ id: "cs_live_g1", payment_link: GOSAIL_EARLY_BIRD, metadata: { source: "agentskillshub", sku: "pro" } }), deps);
  assert(out.done && out.sku === "pro" && out.keyStatus === "issued_and_emailed");
  assert(calls.includes("key pro-usd-29 cs_live_g1"));
});

Deno.test("a checkout on GoSail Club's own link still goes to jasonzhu.ai with its reference parsed", async () => {
  const club = order({ payment_link: GOSAIL_CLUB, metadata: { source: "agentskillshub", sku: "gosailclub" }, client_reference_id: CLUB_REF, amount_total: 4900 });
  const parsed: GosailClubRef[] = [];
  const { deps, calls } = stubDeps({
    // deps.ts builds the jasonzhu.ai request from parseGosailClubRef(s.client_reference_id), as here.
    fulfillGosailClub: (s) => (parsed.push(parseGosailClubRef(s.client_reference_id)), Promise.resolve("club_issued_and_emailed")),
  });
  const out = await processSession(club, deps);
  assert(out.done && out.sku === "gosailclub" && out.keyStatus === "club_issued_and_emailed");
  assertEquals(parsed, [{ intentId: "sc123", github: "octocat", refCode: "REF88", lang: "en", posthogDistinctId: "vis99" }]);
  assert(!calls.some((c) => c.startsWith("key") || c.startsWith("claim") || c === "posthog"), "no Hub key and no Hub purchase event");
});
