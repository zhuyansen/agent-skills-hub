/**
 * Cloudflare Worker edge proxy for agentskillshub.top.
 *
 * Capabilities:
 *   1. RFC 8288 Link response headers on the homepage pointing to /llms.txt,
 *      /index.md, and /.well-known/mcp/server-card.json.
 *   2. Content negotiation for `Accept: text/markdown` on `/` (serves /index.md
 *      with `Content-Type: text/markdown; charset=utf-8` and `Vary: Accept`).
 *   3. Lightweight AI crawler & AI referral edge telemetry (inspired by
 *      yaojingang/GEOInflow, MIT) with official IPv4 CIDR verification logged
 *      to Cloudflare Workers Analytics Engine (`AI_CRAWL_AE`, dataset
 *      `ash_ai_crawl_log`) for core pages (skipping `/audit/*`, zero KV writes).
 *   4. A 301 from an audit page the build no longer writes to the repo's skill
 *      page, which carries the same grade (auditGoneRedirect, 2026-11).
 *   5. One log record per crawler request, posted to the crawler-log relay
 *      (forwardCrawlerLog, 2026-12). Off unless GEO_DRAIN_URL and
 *      GEO_DRAIN_SECRET are set as Worker secrets.
 *   6. One `nav` point per page view by a person on any HTML page, keeping the
 *      browser's Sec-Fetch-Site value and whether a Referer came with it
 *      (navTelemetryPoint, 2026-12), so Direct visits that started on another
 *      site can be told apart from typed ones.
 */

import { OFFICIAL_BOT_CIDRS } from "./bot-ranges.js";
import { handleMcpRequest } from "./mcp.js";
import { handleSearchRequest } from "./search.js";
import { hallucinationRedirect } from "./redirects.js";
import { ensureAgentFrontmatter, FALLBACK_HOME_MARKDOWN, serveEdgeManifestFallback } from "./well-known.js";

// Chrome 149-162 WebMCP Origin Trial token for https://agentskillshub.top (expires 2027-03-29).
const WEBMCP_ORIGIN_TRIAL_TOKEN = "Av4qNLcb6Jnxq9G/Vb1xVmK1nQboDSeyS/8XmOVwjvBdZnqnCdkfq+o0CugmDVMA5Dm/aodgb738bqyoFm9iiwYAAABSeyJvcmlnaW4iOiJodHRwczovL2FnZW50c2tpbGxzaHViLnRvcDo0NDMiLCJmZWF0dXJlIjoiV2ViTUNQIiwiZXhwaXJ5IjoxODA2MzY0ODAwfQ==";

const HOME_LINK_HEADER = [
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</index.md>; rel="alternate"; type="text/markdown"',
  '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  '</.well-known/agent-skills/index.json>; rel="agent-skills"; type="application/json"',
  '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"',
].join(", ");

const AI_CRAWLER_RULES = [
  { pattern: /OAI-SearchBot/i, bot: "OAI-SearchBot", provider: "OpenAI", purpose: "ai_search" },
  { pattern: /ChatGPT-User/i, bot: "ChatGPT-User", provider: "OpenAI", purpose: "user_triggered" },
  { pattern: /GPTBot/i, bot: "GPTBot", provider: "OpenAI", purpose: "training" },
  { pattern: /Perplexity-User/i, bot: "Perplexity-User", provider: "Perplexity", purpose: "user_triggered" },
  { pattern: /PerplexityBot/i, bot: "PerplexityBot", provider: "Perplexity", purpose: "ai_search" },
  { pattern: /Claude-SearchBot/i, bot: "Claude-SearchBot", provider: "Anthropic", purpose: "ai_search" },
  { pattern: /Claude-User/i, bot: "Claude-User", provider: "Anthropic", purpose: "user_triggered" },
  { pattern: /ClaudeBot|anthropic-ai/i, bot: "ClaudeBot", provider: "Anthropic", purpose: "training" },
  { pattern: /Google-Extended/i, bot: "Google-Extended", provider: "Google", purpose: "training" },
  { pattern: /Googlebot/i, bot: "Googlebot", provider: "Google", purpose: "search_engine" },
  { pattern: /Bingbot/i, bot: "Bingbot", provider: "Microsoft", purpose: "search_engine" },
  { pattern: /Applebot-Extended/i, bot: "Applebot-Extended", provider: "Apple", purpose: "training" },
  { pattern: /Bytespider/i, bot: "Bytespider", provider: "ByteDance", purpose: "training" },
  { pattern: /meta-externalagent/i, bot: "Meta-ExternalAgent", provider: "Meta", purpose: "ai_search" },
];

const AI_REFERRAL_HOSTS = [
  { pattern: /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/i, engine: "chatgpt" },
  { pattern: /(^|\.)perplexity\.ai$/i, engine: "perplexity" },
  { pattern: /(^|\.)claude\.ai$/i, engine: "claude" },
  { pattern: /(^|\.)gemini\.google\.com$/i, engine: "gemini" },
  { pattern: /(^|\.)copilot\.microsoft\.com$/i, engine: "copilot" },
  { pattern: /(^|\.)chat\.deepseek\.com$/i, engine: "deepseek" },
  { pattern: /(^|\.)doubao\.com$/i, engine: "doubao" },
  { pattern: /(^|\.)kimi\.moonshot\.cn$|(^|\.)kimi\.ai$/i, engine: "kimi" },
  { pattern: /(^|\.)grok\.com$/i, engine: "grok" },
];

/** Parses Accept header quality values to decide whether the client wants Markdown. */
export function prefersMarkdown(acceptHeader) {
  if (!acceptHeader) return false;
  const parts = acceptHeader.split(",").map((part) => part.trim().toLowerCase());
  let mdQuality = -1;
  let htmlQuality = -1;
  for (const part of parts) {
    const [media, ...params] = part.split(";").map((s) => s.trim());
    const qParam = params.find((p) => p.startsWith("q="));
    const q = qParam ? Number.parseFloat(qParam.slice(2)) : 1;
    const quality = Number.isFinite(q) ? q : 1;
    if (media === "text/markdown") mdQuality = Math.max(mdQuality, quality);
    if (media === "text/html") htmlQuality = Math.max(htmlQuality, quality);
  }
  return mdQuality > 0 && mdQuality >= htmlQuality;
}

export function classifyAiCrawler(userAgent) {
  if (!userAgent) return null;
  for (const rule of AI_CRAWLER_RULES) {
    if (rule.pattern.test(userAgent)) {
      return { bot: rule.bot, provider: rule.provider, purpose: rule.purpose };
    }
  }
  return null;
}

export function classifyAiReferral(referer) {
  if (!referer) return null;
  try {
    const host = new URL(referer).hostname;
    for (const rule of AI_REFERRAL_HOSTS) {
      if (rule.pattern.test(host)) return { engine: rule.engine, host };
    }
  } catch {
    return null;
  }
  return null;
}

function ipv4ToInt(ip) {
  if (!ip || typeof ip !== "string") return null;
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    out = (out << 8) | n;
  }
  return out >>> 0;
}

export function isIpv4InCidrs(ip, cidrs) {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null || !Array.isArray(cidrs) || cidrs.length === 0) return false;
  for (const cidr of cidrs) {
    const [net, bitsStr] = cidr.split("/");
    const netInt = ipv4ToInt(net);
    const bits = Number(bitsStr);
    if (netInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) continue;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if ((ipInt & mask) === (netInt & mask)) return true;
  }
  return false;
}

export function verifyBotIp(botName, clientIp) {
  const entry = OFFICIAL_BOT_CIDRS[botName];
  if (!entry || !entry.prefixes || entry.prefixes.length === 0) return "no_cidr_list";
  if (!clientIp) return "unknown_ip";
  if (clientIp.includes(":")) return "ipv6_unchecked";
  return isIpv4InCidrs(clientIp, entry.prefixes) ? "verified" : "unverified_ip";
}

function normalizePath(pathname) {
  if (!pathname) return "/";
  const clean = pathname.length > 180 ? pathname.slice(0, 180) : pathname;
  return clean === "/index.html" ? "/" : clean;
}

/**
 * Only core GEO/Sitemap routes emit edge telemetry. `/audit/*` stays routed on
 * the Worker exclusively for `auditGoneRedirect` (301 -> /skill/*) and is
 * skipped here so bulk crawler sweeps of audit pages never flood telemetry.
 */
export function isTelemetryPath(pathname) {
  const path = normalizePath(pathname);
  if (path === "/audit" || path.startsWith("/audit/")) return false;
  return (
    path === "/" ||
    path === "/best" ||
    path.startsWith("/best/") ||
    path.startsWith("/how-we-grade") ||
    path.startsWith("/ai-info") ||
    path.startsWith("/llms") ||
    path.startsWith("/sitemap") ||
    path.endsWith(".md")
  );
}

/**
 * Writes a structured edge telemetry point to Cloudflare Workers Analytics Engine.
 * Schema (dataset: ash_ai_crawl_log):
 *   indexes[0]: "<kind>:<actor>" (sampling key)
 *   blob1: kind ("crawl" | "ref" | "nav")
 *   blob2: actor (bot name, referral engine, or the Sec-Fetch-Site value for nav)
 *   blob3: normalized path
 *   blob4: provider (crawl) or referer host (ref, nav; "" when no Referer)
 *   blob5: purpose (training | ai_search | user_triggered | search_engine | referral | with_referer | no_referer)
 *   blob6: ip_status (verified | unverified_ip | no_cidr_list | ipv6_unchecked | unknown_ip | "")
 *   blob7: content-type
 *   double1: HTTP status code
 *   double2: 1 (hit counter)
 */
export function writeTelemetryPoint(ae, point) {
  if (!ae || typeof ae.writeDataPoint !== "function") return false;
  try {
    ae.writeDataPoint({
      indexes: [`${point.kind}:${point.actor}`.slice(0, 96)],
      blobs: [
        point.kind,
        point.actor,
        point.path,
        point.providerOrHost || "",
        point.purpose || "",
        point.ipStatus || "",
        point.ct || "",
      ],
      doubles: [Number(point.status) || 0, 1],
    });
    return true;
  } catch {
    return false;
  }
}

function scheduleTelemetry(env, _ctx, request, url, response) {
  const ae = env && env.AI_CRAWL_AE;
  if (!ae) return;
  const path = normalizePath(url.pathname);
  const nav = navTelemetryPoint(request, path, response);
  if (nav) writeTelemetryPoint(ae, nav);
  if (!isTelemetryPath(path)) return;

  const ua = request.headers.get("User-Agent") || "";
  const referer = request.headers.get("Referer") || "";
  const clientIp = request.headers.get("CF-Connecting-IP") || "";
  const status = response.status;
  const ct = (response.headers.get("Content-Type") || "").split(";")[0].trim();

  const crawler = classifyAiCrawler(ua);
  if (crawler) {
    writeTelemetryPoint(ae, {
      kind: "crawl",
      actor: crawler.bot,
      path,
      providerOrHost: crawler.provider,
      purpose: crawler.purpose,
      ipStatus: verifyBotIp(crawler.bot, clientIp),
      ct,
      status,
    });
  }

  const ref = classifyAiReferral(referer);
  if (ref) {
    writeTelemetryPoint(ae, {
      kind: "ref",
      actor: ref.engine,
      path,
      providerOrHost: ref.host,
      purpose: "referral",
      ipStatus: "",
      ct,
      status,
    });
  }
}

/**
 * Same test the relay applies: it keeps crawler requests and drops visitors, so
 * a visitor's address or path never leaves the Worker.
 */
const DRAIN_CRAWLER = /bot|crawl|spider|slurp|fetch|agent|-user|cohere|anthropic|openai|perplexity|gemini|mistral|kimi|bytedance|petal/i;

/** Sec-Fetch-Site values that get a nav point; same-origin is a click inside the site, not a way in. */
const NAV_SITES_KEPT = new Set(["cross-site", "same-site", "none"]);
const MAX_REFERER_HOST_LENGTH = 100;

/**
 * A page view by a person: a top-level GET navigation from a browser that sends Sec-Fetch-*
 * headers, not a prefetch or prerender, and not a crawler. Older browsers, simple bots and plain
 * HTTP send no Sec-Fetch-* at all; they count as unknown and get no point.
 */
export function isHumanNavigation(request) {
  if (request.method !== "GET") return false;
  const headers = request.headers;
  if ((headers.get("Sec-Fetch-Mode") || "").toLowerCase() !== "navigate") return false;
  if ((headers.get("Sec-Fetch-Dest") || "document").toLowerCase() !== "document") return false;
  const purpose = `${headers.get("Sec-Purpose") || ""} ${headers.get("Purpose") || ""}`.toLowerCase();
  if (purpose.includes("prefetch") || purpose.includes("prerender")) return false;
  const ua = headers.get("User-Agent") || "";
  return Boolean(ua) && !classifyAiCrawler(ua) && !DRAIN_CRAWLER.test(ua);
}

function refererHost(referer) {
  if (!referer) return "";
  try {
    return new URL(referer).hostname.slice(0, MAX_REFERER_HOST_LENGTH);
  } catch {
    return "invalid";
  }
}

/**
 * The nav point for a page view by a person, or null (Jason's decision C, 2026-12-15). AI
 * assistants often send no Referer and no UTM tag, so GA4 files the click under Direct; in SEJ's
 * 2026-12-14 test that was 18 of 24 assistant and app combinations. The browser still says
 * whether the navigation started on another site (cross-site) or was typed or opened from an app
 * (none), and only the server sees that header. Kept: the value, the path, and the Referer's host
 * when there is one. No IP, user agent or query string.
 */
export function navTelemetryPoint(request, path, response) {
  const site = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
  if (!NAV_SITES_KEPT.has(site) || !isHumanNavigation(request)) return null;
  const ct = (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (response.status !== 200 || ct !== "text/html") return null;
  const referer = request.headers.get("Referer") || "";
  return {
    kind: "nav",
    actor: site,
    path,
    providerOrHost: refererHost(referer),
    purpose: referer ? "with_referer" : "no_referer",
    ipStatus: "",
    ct,
    status: response.status,
  };
}

/**
 * One request as a log-drain record (the shape Vercel Log Drains use, which the
 * relay and GEOInflow already read), or null for a request that is not a crawler's.
 */
export function drainEntry(request, url, response, now = Date.now()) {
  const userAgent = request.headers.get("User-Agent") || "";
  if (!DRAIN_CRAWLER.test(userAgent)) return null;
  const ray = request.headers.get("CF-Ray") || crypto.randomUUID();
  return {
    id: `ash-edge-${ray}`,
    source: "external",
    timestamp: now,
    proxy: {
      timestamp: now,
      host: url.hostname,
      path: url.pathname.length > 500 ? url.pathname.slice(0, 500) : url.pathname,
      method: request.method,
      statusCode: response.status,
      userAgent: [userAgent.slice(0, 500)],
      clientIp: request.headers.get("CF-Connecting-IP") || "",
      responseByteSize: Number(response.headers.get("Content-Length")) || 0,
    },
  };
}

async function hmacSha1Hex(secret, body) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Posts a crawler request's record to the relay after the response is on its
 * way. A relay that is down or slow never touches the page: the send runs in
 * waitUntil and its failure is dropped.
 */
export function forwardCrawlerLog(env, ctx, request, url, response) {
  const target = env && env.GEO_DRAIN_URL;
  const secret = env && env.GEO_DRAIN_SECRET;
  if (!target || !secret || !ctx || typeof ctx.waitUntil !== "function") return false;
  const entry = drainEntry(request, url, response);
  if (!entry) return false;
  const body = JSON.stringify([entry]);
  ctx.waitUntil(
    hmacSha1Hex(secret, body)
      .then((signature) =>
        fetch(target, {
          method: "POST",
          headers: { "content-type": "application/json", "x-vercel-signature": signature },
          body,
        }),
      )
      .catch(() => {}),
  );
  return true;
}

function estimateTokens(markdown) {
  return String(Math.max(1, Math.ceil(markdown.length / 4)));
}

function estimateTokensHeader(body, headers) {
  if (body !== null) return estimateTokens(body);
  const len = Number(headers.get("Content-Length"));
  return Number.isFinite(len) && len > 0 ? String(Math.max(1, Math.ceil(len / 4))) : null;
}

function isHomepagePath(pathname) {
  return pathname === "/" || pathname === "/index.html";
}

export function appendVaryAccept(headers) {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", "Accept");
    return;
  }
  const tokens = existing.split(",").map((token) => token.trim().toLowerCase());
  if (!tokens.includes("accept")) {
    headers.set("Vary", `${existing}, Accept`);
  }
}

async function serveMarkdownHome(request, url) {
  const mdUrl = new URL("/index.md", url.origin);
  let mdResp = null;
  try {
    mdResp = await fetch(mdUrl.toString(), {
      method: request.method,
      headers: { "User-Agent": "agentskillshub-edge/1.0" },
    });
  } catch {
    mdResp = null;
  }
  const rawBody = mdResp && mdResp.ok ? (request.method === "HEAD" ? null : await mdResp.text()) : null;
  const body = request.method === "HEAD" ? null : ensureAgentFrontmatter(rawBody || FALLBACK_HOME_MARKDOWN);
  const headers = new Headers(mdResp && mdResp.ok ? mdResp.headers : undefined);
  headers.set("Content-Type", "text/markdown; charset=utf-8");
  headers.set("Link", HOME_LINK_HEADER);
  headers.set("Cache-Control", "public, max-age=600");
  appendVaryAccept(headers);
  const tokens = estimateTokensHeader(body, headers);
  if (tokens) headers.set("x-markdown-tokens", tokens);
  return new Response(body, { status: 200, headers });
}

function markdownTwinPath(pathname) {
  if (pathname.endsWith(".md") || pathname.startsWith("/.well-known/") || pathname.startsWith("/audit/")) return null;
  const clean = pathname.replace(/\/+$/, "");
  if (!clean) return null;
  if (clean === "/how-we-grade" || clean === "/ai-info" || clean === "/best" || clean.startsWith("/best/")) {
    return `${clean}.md`;
  }
  return null;
}

async function serveMarkdownTwin(request, url, twinPath) {
  const mdUrl = new URL(twinPath, url.origin);
  const mdResp = await fetch(mdUrl.toString(), {
    method: request.method,
    headers: { "User-Agent": "agentskillshub-edge/1.0" },
  });
  if (!mdResp.ok) return null;
  const body = request.method === "HEAD" ? null : await mdResp.text();
  const headers = new Headers(mdResp.headers);
  const canonicalPath = `${twinPath.slice(0, -3)}/`;
  headers.set("Content-Type", "text/markdown; charset=utf-8");
  headers.set("Link", `<${url.origin}${canonicalPath}>; rel="canonical"`);
  appendVaryAccept(headers);
  const tokens = estimateTokensHeader(body, headers);
  if (tokens) headers.set("x-markdown-tokens", tokens);
  return new Response(body, { status: mdResp.status, headers });
}

function wellKnownContentType(pathname) {
  if (pathname === "/.well-known/api-catalog") return "application/linkset+json; charset=utf-8";
  if (pathname === "/.well-known/agent-skills/index.json") return "application/json; charset=utf-8";
  if (pathname === "/.well-known/mcp/server-card.json") return "application/json; charset=utf-8";
  if (pathname === "/.well-known/agent-card.json") return "application/json; charset=utf-8";
  if (pathname === "/.well-known/ai-catalog.json") return "application/json; charset=utf-8";
  if (pathname === "/openapi.json") return "application/openapi+json; charset=utf-8";
  if (pathname === "/auth.md") return "text/markdown; charset=utf-8";
  if (pathname.startsWith("/.well-known/agent-skills/") && pathname.endsWith("/SKILL.md")) {
    return "text/markdown; charset=utf-8";
  }
  return null;
}

function withWellKnownHeaders(pathname, response) {
  const contentType = wellKnownContentType(pathname);
  if (!contentType || response.status !== 200) return response;
  const headers = new Headers(response.headers);
  headers.set("Content-Type", contentType);
  headers.set("Access-Control-Allow-Origin", "*");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** /skill/<owner>/<repo>/ for an /audit/<owner>/<repo>/ path, else null. */
export function auditFallbackPath(pathname) {
  const m = /^\/audit\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  return m ? `/skill/${m[1]}/${m[2]}/` : null;
}

/**
 * GitHub Pages answers 404 for an audit page the build stopped writing: since 2026-07-28 a repo
 * needs 500+ stars or a flagged grade to keep one, and grades move with every scan. Bingbot keeps
 * asking for those URLs: in the edge KV log for 11-22 to 11-25, 86 of its 293 audit fetches were
 * 404s, and 85 of those 86 repos still had a live skill page. Send a 301 to that
 * skill page, which shows the same grade, when it exists; otherwise the 404 stands.
 */
export async function auditGoneRedirect(url, originResponse) {
  if (originResponse.status !== 404) return null;
  const target = auditFallbackPath(url.pathname);
  if (!target) return null;
  const targetUrl = new URL(target, url.origin).toString();
  const probe = await fetch(targetUrl, { method: "HEAD", redirect: "manual" });
  return probe.status === 200 ? Response.redirect(targetUrl, 301) : null;
}

const STATIC_ASSET_RE = /^\/assets\/|\.(?:js|css|woff2?|png|jpe?g|webp|svg|ico|gif|map)$/i;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (STATIC_ASSET_RE.test(url.pathname)) {
      return fetch(request);
    }
    const response = await handle(request, env, ctx);
    forwardCrawlerLog(env, ctx, request, url, response);
    return response;
  },
};

async function finalizeNonHome(request, url, originResponse, isRead, twinPath) {
  const moved = isRead ? await auditGoneRedirect(url, originResponse) : null;
  if (moved) return moved;
  if (isRead && originResponse.status === 404) {
    const edgeManifest = serveEdgeManifestFallback(url.pathname, request.method);
    if (edgeManifest) return edgeManifest;
  }
  let response = withWellKnownHeaders(url.pathname, originResponse);
  if (isRead && response.status === 200 && url.pathname.endsWith(".md") && url.pathname !== "/index.md" && url.pathname !== "/skill.md") {
    const canonicalPath = `${url.pathname.slice(0, -3)}/`;
    const body = request.method === "HEAD" ? null : await response.text();
    const headers = new Headers(response.headers);
    headers.set("Content-Type", "text/markdown; charset=utf-8");
    headers.set("Link", `<${url.origin}${canonicalPath}>; rel="canonical"`);
    const tokens = estimateTokensHeader(body, headers);
    if (tokens) headers.set("x-markdown-tokens", tokens);
    return new Response(body, { status: 200, headers });
  }
  if (twinPath && response.status === 200) {
    const headers = new Headers(response.headers);
    appendVaryAccept(headers);
    response = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  return response;
}

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
    return handleMcpRequest(request, url);
  }
  if (url.pathname === "/.well-known/search" || url.pathname === "/.well-known/search/") {
    return handleSearchRequest(request, url);
  }
  const isRead = request.method === "GET" || request.method === "HEAD";
  const redirectResp = isRead ? hallucinationRedirect(url) : null;
  if (redirectResp) return redirectResp;

  const wantsMarkdown = isRead && prefersMarkdown(request.headers.get("Accept"));
  if (wantsMarkdown && isHomepagePath(url.pathname)) {
    const mdResponse = await serveMarkdownHome(request, url);
    if (mdResponse) {
      scheduleTelemetry(env, ctx, request, url, mdResponse);
      return mdResponse;
    }
  }
  const twinPath = markdownTwinPath(url.pathname);
  if (wantsMarkdown && twinPath) {
    const twinResp = await serveMarkdownTwin(request, url, twinPath);
    if (twinResp) {
      scheduleTelemetry(env, ctx, request, url, twinResp);
      return twinResp;
    }
  }

  const originResponse = await fetch(request);
  if (!isHomepagePath(url.pathname)) {
    const response = await finalizeNonHome(request, url, originResponse, isRead, twinPath);
    scheduleTelemetry(env, ctx, request, url, response);
    return response;
  }

  const headers = new Headers(originResponse.headers);
  headers.set("Link", HOME_LINK_HEADER);
  headers.set("Origin-Trial", WEBMCP_ORIGIN_TRIAL_TOKEN);
  appendVaryAccept(headers);
  const finalResp = new Response(originResponse.body, {
    status: originResponse.status,
    statusText: originResponse.statusText,
    headers,
  });
  scheduleTelemetry(env, ctx, request, url, finalResp);
  return finalResp;
}
