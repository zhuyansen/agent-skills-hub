/**
 * Search for Agents endpoint (`/.well-known/search`) serving ranked Markdown
 * results from the cached `/search-index.json` catalog.
 * Supports GET (?q=...), HEAD, QUERY (RFC 10008), and OPTIONS.
 */
import { loadCatalog, matchesMinGrade, scoreEntry, formatSkillSummary } from "./mcp.js";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
const ALLOWED_METHODS = "GET, HEAD, QUERY, OPTIONS";

const BASE_HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  "Accept-Query": "q",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": ALLOWED_METHODS,
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

function sanitizeHeadingQuery(raw) {
  return raw.replace(/[\r\n]+/g, " ").replace(/"/g, "'").trim();
}

function clampLimit(raw) {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_LIMIT;
  return Math.min(Math.max(parsed, 1), MAX_LIMIT);
}

async function extractParams(request, url) {
  const params = url.searchParams;
  let query = (params.get("q") || "").trim();
  let category = (params.get("category") || "").trim().toLowerCase();
  let minSecurity = (params.get("min_security") || "").trim().toLowerCase();
  let limit = clampLimit(params.get("limit"));

  if (request.method === "QUERY" && !query) {
    const ct = (request.headers.get("Content-Type") || "").toLowerCase();
    const raw = (await request.text()).trim();
    if (ct.includes("application/json")) {
      const parsed = JSON.parse(raw || "{}");
      query = typeof parsed.q === "string" ? parsed.q.trim() : "";
      if (typeof parsed.category === "string") category = parsed.category.trim().toLowerCase();
      if (typeof parsed.min_security === "string") minSecurity = parsed.min_security.trim().toLowerCase();
      if (parsed.limit !== undefined) limit = clampLimit(parsed.limit);
    } else {
      query = raw;
    }
  }
  return { query, category, minSecurity, limit };
}

function renderResultBlock(summary, normalizedScore) {
  const quality = summary.quality_score === null ? "n/a" : `${summary.quality_score}/100`;
  const lines = [
    `## ${summary.url} (score: ${normalizedScore.toFixed(3)})`,
    "",
    `**${summary.name}** (\`${summary.repo}\`) — Security: \`${summary.security_grade}\` | Quality: \`${quality}\` | Stars: \`${summary.stars}\` | Category: \`${summary.category}\``,
  ];
  if (summary.description) lines.push("", summary.description);
  lines.push("", `- Audit: \`npx @agentskillshub/cli audit ${summary.repo}\``, "", "---");
  return lines.join("\n");
}

function renderMarkdownResults(query, totalMatches, topEntries) {
  const safeQuery = sanitizeHeadingQuery(query);
  const topScore = topEntries[0]?.score || 1;
  const header = `# Search results for: "${safeQuery}"`;
  if (topEntries.length === 0) {
    return `${header}\n\nNo matching skills found in the indexed catalog. Try broader keywords or scan any GitHub repo directly at https://agentskillshub.top/analyzer/.\n`;
  }
  const intro = `Showing top ${topEntries.length} of ${totalMatches} matches from AgentSkillsHub's security-graded catalog.`;
  const blocks = topEntries.map(({ item, score }) =>
    renderResultBlock(formatSkillSummary(item), Math.min(1, score / topScore)),
  );
  return `${header}\n\n${intro}\n\n${blocks.join("\n\n")}\n`;
}

function markdownResponse(body, status, isHead) {
  const headers = new Headers(BASE_HEADERS);
  headers.set("Cache-Control", status === 200 ? "public, max-age=300" : "no-store");
  if (body) headers.set("x-markdown-tokens", String(Math.max(1, Math.ceil(body.length / 4))));
  return new Response(isHead ? null : body, { status, headers });
}

/** onSearch(term, matches) is told about each answered search; see searchLogPoint in worker.js. */
export async function handleSearchRequest(request, url, onSearch) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: BASE_HEADERS });
  }
  if (!["GET", "HEAD", "QUERY"].includes(request.method)) {
    const headers = new Headers(BASE_HEADERS);
    headers.set("Allow", ALLOWED_METHODS);
    return new Response("Method Not Allowed. Use GET ?q=<query> or QUERY.\n", { status: 405, headers });
  }

  let parsed;
  try {
    parsed = await extractParams(request, url);
  } catch {
    return markdownResponse("Invalid QUERY payload. Send plain text or JSON `{\"q\": \"...\"}`.\n", 400, false);
  }

  if (!parsed.query) {
    if (request.method === "HEAD") return markdownResponse("", 200, true);
    return markdownResponse("Missing query parameter: ?q=<query>\n", 400, false);
  }

  const tokens = parsed.query.toLowerCase().split(/\s+/).filter(Boolean);
  const skills = await loadCatalog(url.origin);
  const scored = [];
  for (const item of skills) {
    if (parsed.category && (item.c ?? "").toLowerCase() !== parsed.category) continue;
    if (!matchesMinGrade(item.g, parsed.minSecurity)) continue;
    const score = scoreEntry(item, tokens);
    if (score > 0) scored.push({ score, item });
  }
  scored.sort((a, b) => b.score - a.score);
  if (onSearch) onSearch(parsed.query, scored.length);
  const body = renderMarkdownResults(parsed.query, scored.length, scored.slice(0, parsed.limit));
  return markdownResponse(body, 200, request.method === "HEAD");
}
