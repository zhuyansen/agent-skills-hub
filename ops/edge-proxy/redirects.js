/**
 * Permanent 301 redirects for common AI-hallucinated paths that do not exist
 * as real routes on agentskillshub.top (verified never to shadow /mcp or any
 * live static/SPA route).
 */
export const HALLUCINATION_REDIRECTS = Object.freeze({
  "/pricing": "/enterprise/",
  "/top": "/best/",
  "/leaderboard": "/best/",
  "/rankings": "/best/",
  "/trending": "/daily/",
  "/submit-skill": "/submit/",
  "/about-us": "/about/",
  "/mcp-servers": "/category/mcp-server/",
  "/claude-skills": "/category/claude-skill/",
  "/codex-skills": "/category/codex-skill/",
  "/security": "/how-we-grade/",
  "/methodology": "/how-we-grade/",
  "/docs": "/how-we-grade/",
  "/skills": "/",
  "/directories": "/agent-skills-directories/",
});

/** Returns a 301 Response for a known AI-hallucinated path, or null. */
export function hallucinationRedirect(url) {
  const normalized = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const target = HALLUCINATION_REDIRECTS[normalized.toLowerCase()];
  if (!target) return null;
  return Response.redirect(new URL(target, url.origin).toString(), 301);
}
