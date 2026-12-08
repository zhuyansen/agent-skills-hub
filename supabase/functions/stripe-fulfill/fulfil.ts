/**
 * Instant fulfilment of Agent Skills Hub orders, from Stripe's webhook.
 *
 * Until 2026-11-26 orders were fulfilled only by ops/stripe/poll_stripe.py on a GitHub cron
 * "every 30 minutes". GitHub runs scheduled jobs late: the first early-bird Pro order (paid
 * 03:44 UTC) got its key at 04:19, and the poll before it had last run at 22:26 the day before.
 * Stripe now calls this function the moment a checkout completes. The poll stays as the
 * fallback and leaves orders younger than WEBHOOK_WINDOW_SECONDS to this function.
 *
 * Same rules and order as poll_stripe.process_session, so either path records an order the
 * same way: key (issue_pro_key, idempotent per order), buyer email, operator alert, GitHub
 * issue labelled `order` (what both paths treat as "done"), then one PostHog purchase.
 * The subscription expiry is left to the poll, which syncs every subscription on each run.
 */

export type Session = {
  id: string;
  livemode?: boolean;
  payment_status?: string;
  payment_link?: string | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
  customer_details?: { email?: string | null } | null;
  amount_total?: number | null;
  currency?: string | null;
  created?: number;
};

export type Sku = "pro" | "cigate" | "fasttrack" | "sponsor" | "deep_audit" | "gosailclub";

/** The $29/yr Pro early-bird link on each account: a session from either records note pro-usd-29. */
export const EARLY_BIRD_LINKS: ReadonlySet<string> = new Set([
  "plink_1UchmqC0OZ4h2np2kGFSR5Qr", // BRICKAI LIMITED
  "plink_1UkLDlKxN1pR2MRjgk5gb96J", // GoSailGlobal LLC: capped at 99 sessions, as 1 early-bird key already exists
]);
export const EARLY_BIRD_LIMIT = 100;
export const WEBHOOK_WINDOW_SECONDS = 600;
/** Stripe's own default tolerance for a signed timestamp. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export function isEarlyBirdLink(link: string | null | undefined): boolean {
  return Boolean(link && EARLY_BIRD_LINKS.has(link));
}

/** Our Payment Links on both Stripe accounts (ops/stripe/poll_stripe.py keeps the same map). */
export const PAYMENT_LINK_SKUS: Record<string, Sku> = {
  // BRICKAI LIMITED (UK, acct_1RKfdrC0OZ4h2np2), the first links. Kept after the move: their
  // subscriptions renew there, and a late payment on one of them is still our order.
  "plink_1Uci7YC0OZ4h2np2hIc1ZLGo": "pro", // $49/yr standard (also shared with GoSail Club via gosailclub-- prefix)
  "plink_1UchmqC0OZ4h2np2kGFSR5Qr": "pro", // $29/yr early bird
  "plink_1UchmwC0OZ4h2np2J1kAJkOW": "fasttrack", // $49 one-time (legacy)
  "plink_1UgzRAC0OZ4h2np2aID8YJyu": "fasttrack", // $19 one-time launch promo
  "plink_1UchmyC0OZ4h2np253XNPeHj": "cigate", // $49/mo
  "plink_1UgzUyC0OZ4h2np2GtR3MNok": "sponsor", // $69/mo homepage side-rail sponsor
  // GoSailGlobal LLC (US, acct_1UkJcyKxN1pR2MRj), created 2026-12-08 with metadata source=agentskillshub
  // and sku: every new order.
  "plink_1UkLDlKxN1pR2MRjgk5gb96J": "pro", // $29/yr early bird
  "plink_1UkLDoKxN1pR2MRjWh4qEaCN": "pro", // $49/yr standard
  "plink_1UkLDtKxN1pR2MRjIZZ0noY5": "cigate", // $49/mo Team CI Gate
  "plink_1UkLDvKxN1pR2MRj1Ydp2Ayv": "fasttrack", // $19 one-time
  "plink_1UkLDxKxN1pR2MRjHQSSFIwu": "sponsor", // $69/mo homepage sponsor
  "plink_1UkLE3KxN1pR2MRjzp5XXKkM": "gosailclub", // $49/yr GoSail Club Starter, its own link (jasonzhu.ai fulfils it)
};

const PREFIXES: [string, Sku, string][] = [
  ["gosailclub--", "gosailclub", "club-starter"],
  ["pro--", "pro", "pro-member"],
  ["cigate--", "cigate", "team-ci-gate"],
  ["fasttrack--", "fasttrack", "(not provided)"],
  ["sponsor--", "sponsor", "homepage-rail"],
];
const META_SKUS = new Set(["pro", "fasttrack", "cigate", "sponsor", "deep_audit", "gosailclub"]);

export interface GosailClubRef {
  intentId: string;
  github: string;
  refCode: string;
  lang: string;
  posthogDistinctId: string;
}

/** Parse `gosailclub--<intentId>--<gh>--<ref>--<lang>__ph_<distinctId>`. */
export function parseGosailClubRef(raw: string | null | undefined): GosailClubRef {
  const [clean, phId] = splitClientRef(raw);
  const rest = clean.startsWith("gosailclub--") ? clean.slice("gosailclub--".length) : clean;
  const [intentId = "", gh = "", ref = "", lang = "en"] = rest.split("--");
  return {
    intentId,
    github: gh && gh !== "nogh" ? gh : "",
    refCode: ref && ref !== "noref" ? ref : "",
    lang: lang === "zh" ? "zh" : "en",
    posthogDistinctId: phId,
  };
}

/** "pro--web__ph_<id>" -> ["pro--web", "<id>"]. */
export function splitClientRef(raw: string | null | undefined): [string, string] {
  const ref = (raw || "").trim();
  const at = ref.indexOf("__ph_");
  return at < 0 ? [ref, ""] : [ref.slice(0, at).trim(), ref.slice(at + 5).trim()];
}

/**
 * Orders reach us from two Stripe accounts: BRICKAI LIMITED (UK), where the subscriptions sold before
 * the move keep renewing, and GoSailGlobal LLC (US), which takes every new order. Either account can
 * carry other products' checkouts too, so only sessions that are provably ours count.
 */
export function isOurs(s: Session): boolean {
  const [ref] = splitClientRef(s.client_reference_id);
  return Boolean(s.payment_link && s.payment_link in PAYMENT_LINK_SKUS)
    || s.metadata?.source === "agentskillshub"
    || PREFIXES.some(([p]) => ref.startsWith(p));
}

/** [sku, target] as poll_stripe.classify_session, or null for another product's session. */
export function classify(s: Session): [Sku, string] | null {
  if (!isOurs(s)) return null;
  const [ref] = splitClientRef(s.client_reference_id);
  const metaSku = String(s.metadata?.sku || "").toLowerCase();
  if (META_SKUS.has(metaSku)) {
    const target = ref.includes("--") ? ref.split("--").slice(1).join("--").replaceAll("--", "/") : (ref || "(self-serve)");
    return [metaSku as Sku, target];
  }
  if (ref.startsWith("gosailclub--")) {
    const parsed = parseGosailClubRef(s.client_reference_id);
    const label = parsed.github ? `${parsed.github}/${parsed.lang}` : `club-starter/${parsed.lang}`;
    return ["gosailclub", label];
  }
  for (const [prefix, sku, fallback] of PREFIXES) {
    if (ref.startsWith(prefix)) return [sku, ref.slice(prefix.length).replaceAll("--", "/") || fallback];
  }
  const linkSku = s.payment_link ? PAYMENT_LINK_SKUS[s.payment_link] : undefined;
  if (!linkSku) return null;
  const fallback = PREFIXES.find(([, sku]) => sku === linkSku)?.[2] ?? "";
  return [linkSku, ref ? ref.replaceAll("--", "/") : fallback];
}

/** The member_keys note issue_pro_key records, as poll_stripe.issue_member_key picks it. */
export function keyNote(s: Session, sku: Sku): string {
  if (sku === "cigate") return "cigate-team-49";
  const early = isEarlyBirdLink(s.payment_link) || (!s.payment_link && (s.amount_total || 0) <= 3000);
  return early ? "pro-usd-29" : "pro-usd-49";
}

export function maskEmail(email: string): string {
  if (!email.includes("@")) return "(none)";
  const [local, domain] = email.split("@", 2);
  return `${local.slice(0, 1)}***@${domain}`;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const HEX = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Stripe-Signature check: "t=<unix>,v1=<hex hmac of `${t}.${body}`>", within the tolerance. */
export async function verifySignature(secret: string, header: string | null, body: string, now: number): Promise<boolean> {
  if (!secret || !header) return false;
  const parts = header.split(",").map((p) => p.split("=", 2) as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || Math.abs(now - t) > SIGNATURE_TOLERANCE_SECONDS || !signatures.length) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = HEX(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  return signatures.some((sig) => timingSafeEqual(sig, expected));
}

/** verifySignature against each account's webhook secret: valid if any one verifies. An empty (unset) secret never does. */
export async function verifyWithAnySecret(secrets: string[], header: string | null, body: string, now: number): Promise<boolean> {
  for (const secret of secrets) {
    if (await verifySignature(secret, header, body, now)) return true;
  }
  return false;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
