import { submitSkill } from "../api/client";
import { trackEvent } from "./analytics";
import { CHECKOUT_LINKS, USD_PRICING, buildStripeCheckoutUrl, sanitizeStripeRef } from "./checkout";
import { submitEnterpriseLead, type LeadEvents, type LeadInput } from "./enterpriseLead";

const LEAD_EVENTS: LeadEvents = {
  attempt: "fasttrack_submit_attempt",
  submitted: "fasttrack_submit_ok",
  failed: "fasttrack_submit_fail",
};

function fastTrackLead(slug: string, email: string, repoUrl: string): LeadInput {
  return {
    email,
    use_case: `Fast-Track Security Review (${USD_PRICING.fastTrack}): ${slug}`,
    estimated_budget: USD_PRICING.fastTrack,
    timeline: "48h priority turnaround",
    message: `Repo URL: ${repoUrl}`,
  };
}

/**
 * Fast-Track, the paid add-on of a free submission: queue the repo, record the lead (so an
 * unfinished checkout still leaves the email), and return the Stripe URL to send the buyer to.
 * Returns "" when no Payment Link is configured; the lead is then the request.
 */
export async function startFastTrack(slug: string, email: string): Promise<string> {
  const repoUrl = `https://github.com/${slug}`;
  await submitSkill(repoUrl).catch(() => null); // an already tracked repo is fine
  await submitEnterpriseLead(fastTrackLead(slug, email, repoUrl), "submit_fasttrack", LEAD_EVENTS, { repo: slug });
  if (!CHECKOUT_LINKS.fasttrack) return "";
  trackEvent("fasttrack_checkout_click", { sku: "fasttrack", price: USD_PRICING.fastTrack });
  const clientReferenceId = sanitizeStripeRef(slug, "fasttrack");
  return buildStripeCheckoutUrl(CHECKOUT_LINKS.fasttrack, { clientReferenceId, prefilledEmail: email });
}
