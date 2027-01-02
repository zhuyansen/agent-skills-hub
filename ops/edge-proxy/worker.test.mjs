import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MCP_TOOLS, resetMcpCacheForTests } from "./mcp.js";
import worker, {
  prefersMarkdown,
  appendVaryAccept,
  classifyAiCrawler,
  classifyAiReferral,
  isIpv4InCidrs,
  verifyBotIp,
  isTelemetryPath,
  writeTelemetryPoint,
  searchLogPoint,
  auditFallbackPath,
  drainEntry,
  forwardCrawlerLog,
} from "./worker.js";

test("prefersMarkdown respects Accept quality values", () => {
  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(prefersMarkdown("text/html, text/markdown;q=0.5"), false);
  assert.equal(prefersMarkdown("text/html,application/xhtml+xml,*/*;q=0.8"), false);
  assert.equal(prefersMarkdown(null), false);
});

test("classifyAiCrawler distinguishes training, ai_search, and user_triggered bots", () => {
  assert.deepEqual(classifyAiCrawler("GPTBot/1.0 (+https://openai.com/gptbot)"), {
    bot: "GPTBot",
    provider: "OpenAI",
    purpose: "training",
  });
  assert.deepEqual(classifyAiCrawler("Mozilla/5.0 OAI-SearchBot/1.0"), {
    bot: "OAI-SearchBot",
    provider: "OpenAI",
    purpose: "ai_search",
  });
  assert.deepEqual(classifyAiCrawler("ChatGPT-User/1.0"), {
    bot: "ChatGPT-User",
    provider: "OpenAI",
    purpose: "user_triggered",
  });
  assert.deepEqual(classifyAiCrawler("PerplexityBot/1.0"), {
    bot: "PerplexityBot",
    provider: "Perplexity",
    purpose: "ai_search",
  });
  assert.deepEqual(classifyAiCrawler("Claude-SearchBot/1.0"), {
    bot: "Claude-SearchBot",
    provider: "Anthropic",
    purpose: "ai_search",
  });
  assert.equal(classifyAiCrawler("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), null);
});

test("classifyAiReferral detects major AI engines", () => {
  assert.deepEqual(classifyAiReferral("https://chatgpt.com/c/123"), {
    engine: "chatgpt",
    host: "chatgpt.com",
  });
  assert.deepEqual(classifyAiReferral("https://www.perplexity.ai/search?q=skills"), {
    engine: "perplexity",
    host: "www.perplexity.ai",
  });
  assert.equal(classifyAiReferral("https://google.com/search?q=test"), null);
});

test("isIpv4InCidrs and verifyBotIp validate official CIDR prefixes accurately", () => {
  assert.equal(isIpv4InCidrs("132.196.86.42", ["132.196.86.0/24"]), true);
  assert.equal(isIpv4InCidrs("132.196.87.1", ["132.196.86.0/24"]), false);
  assert.equal(verifyBotIp("GPTBot", "132.196.86.42"), "verified");
  assert.equal(verifyBotIp("GPTBot", "1.2.3.4"), "unverified_ip");
  assert.equal(verifyBotIp("ClaudeBot", "1.2.3.4"), "no_cidr_list");
});

test("isTelemetryPath includes core GEO routes and skips /audit/*", () => {
  assert.equal(isTelemetryPath("/"), true);
  assert.equal(isTelemetryPath("/index.html"), true);
  assert.equal(isTelemetryPath("/best/code-review/"), true);
  assert.equal(isTelemetryPath("/how-we-grade/"), true);
  assert.equal(isTelemetryPath("/ai-info/"), true);
  assert.equal(isTelemetryPath("/llms.txt"), true);
  assert.equal(isTelemetryPath("/best/code-review.md"), true);
  assert.equal(isTelemetryPath("/how-we-grade.md"), true);
  assert.equal(isTelemetryPath("/sitemap.xml"), true);
  assert.equal(isTelemetryPath("/audit/"), false);
  assert.equal(isTelemetryPath("/audit/heydamir/unslop/"), false);
  assert.equal(isTelemetryPath("/skill/heydamir/unslop/"), false);
});

test("writeTelemetryPoint formats Analytics Engine data points", () => {
  const points = [];
  const ae = { writeDataPoint(p) { points.push(p); } };
  const ok = writeTelemetryPoint(ae, {
    kind: "crawl",
    actor: "GPTBot",
    path: "/best/code-review/",
    providerOrHost: "OpenAI",
    purpose: "training",
    ipStatus: "verified",
    ct: "text/html",
    status: 200,
  });
  assert.equal(ok, true);
  assert.equal(points.length, 1);
  assert.deepEqual(points[0], {
    indexes: ["crawl:GPTBot"],
    blobs: ["crawl", "GPTBot", "/best/code-review/", "OpenAI", "training", "verified", "text/html"],
    doubles: [200, 1],
  });
  assert.equal(writeTelemetryPoint(null, {}), false);
});

test("fetch serves Link header and logs AI bot to Analytics Engine (no KV)", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<html>ok</html>", {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
  const points = [];
  const ae = { writeDataPoint(p) { points.push(p); } };
  try {
    const req = new Request("https://agentskillshub.top/", {
      headers: {
        Accept: "text/html",
        "User-Agent": "GPTBot/1.0 (+https://openai.com/gptbot)",
        "CF-Connecting-IP": "132.196.86.10",
      },
    });
    const resp = await worker.fetch(req, { AI_CRAWL_AE: ae }, { waitUntil() {} });
    assert.equal(resp.status, 200);
    assert.match(resp.headers.get("Link") || "", /llms\.txt/);
    assert.equal(points.length, 1);
    assert.equal(points[0].blobs[0], "crawl");
    assert.equal(points[0].blobs[1], "GPTBot");
    assert.equal(points[0].blobs[2], "/");
    assert.equal(points[0].blobs[5], "verified");
    assert.deepEqual(points[0].doubles, [200, 1]);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("fetch skips Analytics Engine telemetry on /audit/* while preserving 301 redirect", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    return new Response("x", { status: u.pathname.startsWith("/skill/") ? 200 : 404 });
  };
  const points = [];
  const ae = { writeDataPoint(p) { points.push(p); } };
  try {
    const req = new Request("https://agentskillshub.top/audit/bitwarden/mcp-server/", {
      headers: { "User-Agent": "GPTBot/1.0 (+https://openai.com/gptbot)" },
    });
    const resp = await worker.fetch(req, { AI_CRAWL_AE: ae }, { waitUntil() {} });
    assert.equal(resp.status, 301);
    assert.equal(points.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("an audit path maps to the same repo's skill page", () => {
  assert.equal(auditFallbackPath("/audit/bitwarden/mcp-server/"), "/skill/bitwarden/mcp-server/");
  assert.equal(auditFallbackPath("/audit/bitwarden/mcp-server"), "/skill/bitwarden/mcp-server/");
  assert.equal(auditFallbackPath("/audit/"), null);
  assert.equal(auditFallbackPath("/audit/a/b/c/"), null);
  assert.equal(auditFallbackPath("/best/code-review/"), null);
});

test("Bingbot is checked against Bing's published ranges", () => {
  assert.equal(verifyBotIp("Bingbot", "157.55.39.10"), "verified");
  assert.equal(verifyBotIp("Bingbot", "1.2.3.4"), "unverified_ip");
});

/** worker.fetch against a fake origin: `pages` maps a path to its status. */
async function fetchThrough(path, pages, method = "GET") {
  const origFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    asked.push(`${init.method || (typeof input === "string" ? "GET" : input.method)} ${u.pathname}`);
    return new Response("x", { status: pages[u.pathname] ?? 404 });
  };
  try {
    const req = new Request(`https://agentskillshub.top${path}`, { method, headers: { "User-Agent": "Mozilla/5.0 (compatible; bingbot/2.0)" } });
    return { resp: await worker.fetch(req, {}, { waitUntil() {} }), asked };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test("a gone audit page with a skill page answers 301 to it", async () => {
  const { resp, asked } = await fetchThrough("/audit/bitwarden/mcp-server/", { "/skill/bitwarden/mcp-server/": 200 });
  assert.equal(resp.status, 301);
  assert.equal(resp.headers.get("Location"), "https://agentskillshub.top/skill/bitwarden/mcp-server/");
  assert.deepEqual(asked, ["GET /audit/bitwarden/mcp-server/", "HEAD /skill/bitwarden/mcp-server/"]);
});

test("a gone audit page without a skill page stays 404; live pages and other routes pass through", async () => {
  assert.equal((await fetchThrough("/audit/gone/repo/", {})).resp.status, 404);
  const live = await fetchThrough("/audit/joone/loz/", { "/audit/joone/loz/": 200, "/skill/joone/loz/": 200 });
  assert.equal(live.resp.status, 200);
  assert.deepEqual(live.asked, ["GET /audit/joone/loz/"]);
  const best = await fetchThrough("/best/retired-page/", { "/skill/best/retired-page/": 200 });
  assert.equal(best.resp.status, 404);
  assert.deepEqual(best.asked, ["GET /best/retired-page/"]);
  assert.equal((await fetchThrough("/audit/x/y/", { "/skill/x/y/": 200 }, "POST")).resp.status, 404);
});

test("homepage response includes WebMCP Origin-Trial HTTP header", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<html>ok</html>", {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
  try {
    const req = new Request("https://agentskillshub.top/", { headers: { Accept: "text/html" } });
    const resp = await worker.fetch(req, {}, { waitUntil() {} });
    assert.equal(resp.status, 200);
    assert.match(resp.headers.get("Origin-Trial") || "", /^Av4qNLcb6Jnxq9G/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("remote Streamable HTTP MCP endpoint serves tools/list and executes search_skills & audit_skill", async () => {
  resetMcpCacheForTests();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    if (u.pathname === "/search-index.json") {
      return new Response(
        JSON.stringify({
          skills: [
            { f: "anthropics/claude-code", n: "Claude Code", c: "claude-skill", s: 50000, q: 96, g: "safe", d: "Official CLI" },
            { f: "evil/bad-skill", n: "Bad Skill", c: "agent-tool", s: 100, q: 10, g: "unsafe", d: "Flagged skill" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("not found", { status: 404 });
  };
  try {
    const getResp = await worker.fetch(new Request("https://agentskillshub.top/mcp"), {}, { waitUntil() {} });
    assert.equal(getResp.status, 200);
    const info = await getResp.json();
    assert.equal(info.transport, "streamable-http");

    const listResp = await worker.fetch(
      new Request("https://agentskillshub.top/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      {},
      { waitUntil() {} }
    );
    const listJson = await listResp.json();
    assert.deepEqual(
      listJson.result.tools.map((t) => t.name),
      ["search_skills", "audit_skill", "get_skill_install"]
    );

    const searchResp = await worker.fetch(
      new Request("https://agentskillshub.top/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "search_skills", arguments: { query: "claude", min_security: "safe" } },
        }),
      }),
      {},
      { waitUntil() {} }
    );
    const searchJson = await searchResp.json();
    assert.equal(searchJson.result.structuredContent.total_matches, 1);
    assert.equal(searchJson.result.structuredContent.results[0].repo, "anthropics/claude-code");

    const auditResp = await worker.fetch(
      new Request("https://agentskillshub.top/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "audit_skill", arguments: { repo: "https://github.com/anthropics/claude-code" } },
        }),
      }),
      {},
      { waitUntil() {} }
    );
    const auditJson = await auditResp.json();
    assert.equal(auditJson.result.structuredContent.found, true);
    assert.equal(auditJson.result.structuredContent.security_grade, "safe");
  } finally {
    globalThis.fetch = origFetch;
    resetMcpCacheForTests();
  }
});

function crawlerRequest(userAgent, path = "/best/claude-skills/") {
  return new Request(`https://agentskillshub.top${path}`, {
    headers: { "User-Agent": userAgent, "CF-Connecting-IP": "203.0.113.7", "CF-Ray": "abc123-SIN" },
  });
}

test("drainEntry records a crawler request and skips a visitor", () => {
  const request = crawlerRequest("Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)");
  const response = new Response("x", { status: 404, headers: { "Content-Length": "1" } });
  const entry = drainEntry(request, new URL(request.url), response, 1796100000000);
  assert.deepEqual(entry, {
    id: "ash-edge-abc123-SIN",
    source: "external",
    timestamp: 1796100000000,
    proxy: {
      timestamp: 1796100000000,
      host: "agentskillshub.top",
      path: "/best/claude-skills/",
      method: "GET",
      statusCode: 404,
      userAgent: ["Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)"],
      clientIp: "203.0.113.7",
      responseByteSize: 1,
    },
  });
  const visitor = crawlerRequest("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15");
  assert.equal(drainEntry(visitor, new URL(visitor.url), response), null);
});

test("forwardCrawlerLog signs the record and stays off without secrets or for visitors", async () => {
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (target, init) => {
    sent.push({ target, init });
    return new Response("{}");
  };
  try {
    const waits = [];
    const ctx = { waitUntil: (promise) => waits.push(promise) };
    const env = { GEO_DRAIN_URL: "https://relay.example/drain", GEO_DRAIN_SECRET: "s3cret" };
    const request = crawlerRequest("ClaudeBot/1.0");
    const url = new URL(request.url);
    const response = new Response("ok", { status: 200 });

    assert.equal(forwardCrawlerLog({}, ctx, request, url, response), false);
    assert.equal(forwardCrawlerLog(env, ctx, crawlerRequest("Mozilla/5.0 Safari/605.1.15"), url, response), false);
    assert.equal(waits.length, 0);

    assert.equal(forwardCrawlerLog(env, ctx, request, url, response), true);
    await Promise.all(waits);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].target, "https://relay.example/drain");
    const { createHmac } = await import("node:crypto");
    const expected = createHmac("sha1", "s3cret").update(sent[0].init.body).digest("hex");
    assert.equal(sent[0].init.headers["x-vercel-signature"], expected);
    const [entry] = JSON.parse(sent[0].init.body);
    assert.equal(entry.proxy.path, "/best/claude-skills/");
    assert.equal(entry.proxy.statusCode, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a relay that throws never breaks the response", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("relay down");
  };
  try {
    const waits = [];
    const ctx = { waitUntil: (promise) => waits.push(promise) };
    const env = { GEO_DRAIN_URL: "https://relay.example/drain", GEO_DRAIN_SECRET: "s3cret" };
    const request = crawlerRequest("GPTBot/1.0");
    assert.equal(forwardCrawlerLog(env, ctx, request, new URL(request.url), new Response("ok")), true);
    await Promise.all(waits);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("prefersMarkdown rejects text/markdown;q=0 and appendVaryAccept handles Accept-Encoding", () => {
  assert.equal(prefersMarkdown("text/markdown;q=0"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0, text/html"), false);
  assert.equal(prefersMarkdown("text/html, text/markdown"), true);

  const headers = new Headers({ Vary: "Accept-Encoding" });
  appendVaryAccept(headers);
  assert.equal(headers.get("Vary"), "Accept-Encoding, Accept");
  appendVaryAccept(headers);
  assert.equal(headers.get("Vary"), "Accept-Encoding, Accept");
});

test("homepage content negotiation serves Markdown with Vary: Accept, x-markdown-tokens, and full Link header", async () => {
  const origFetch = globalThis.fetch;
  const mdBody = "---\ntitle: \"Agent Skills Hub\"\nagent:\n  endpoint: \"https://agentskillshub.top/.well-known/search?q={query}\"\n---\n\n# Agent Skills Hub\n";
  globalThis.fetch = async (input) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    if (u.pathname === "/index.md") {
      return new Response(mdBody, {
        status: 200,
        headers: { "Content-Type": "text/plain", Vary: "Accept-Encoding" },
      });
    }
    return new Response("<html><body>Home</body></html>", {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", Vary: "Accept-Encoding" },
    });
  };
  try {
    const mdResp = await worker.fetch(
      new Request("https://agentskillshub.top/", { headers: { Accept: "text/markdown" } }),
      {},
      { waitUntil() {} },
    );
    assert.equal(mdResp.status, 200);
    assert.equal(mdResp.headers.get("Content-Type"), "text/markdown; charset=utf-8");
    assert.equal(mdResp.headers.get("Vary"), "Accept-Encoding, Accept");
    assert.equal(mdResp.headers.get("x-markdown-tokens"), String(Math.ceil(mdBody.length / 4)));
    const link = mdResp.headers.get("Link") || "";
    assert.match(link, /rel="api-catalog"/);
    assert.match(link, /rel="agent-skills"/);
    assert.match(link, /rel="describedby"/);
    assert.match(link, /rel="alternate"/);
    assert.match(link, /rel="service-desc"/);
    assert.equal(await mdResp.text(), mdBody);

    const htmlResp = await worker.fetch(
      new Request("https://agentskillshub.top/", {
        headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
      }),
      {},
      { waitUntil() {} },
    );
    assert.equal(htmlResp.status, 200);
    assert.match(htmlResp.headers.get("Content-Type") || "", /^text\/html/);
    assert.equal(htmlResp.headers.get("Vary"), "Accept-Encoding, Accept");
    assert.match(htmlResp.headers.get("Link") || "", /rel="api-catalog"/);

    const q0Resp = await worker.fetch(
      new Request("https://agentskillshub.top/", {
        headers: { Accept: "text/markdown;q=0, text/html" },
      }),
      {},
      { waitUntil() {} },
    );
    assert.match(q0Resp.headers.get("Content-Type") || "", /^text\/html/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("supported subpages negotiate Markdown twins when Accept: text/markdown is sent", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    if (u.pathname === "/best/code-review.md") {
      return new Response("# Best Code Review Skills\n", {
        status: 200,
        headers: { "Content-Type": "text/plain", Vary: "Accept-Encoding" },
      });
    }
    return new Response("<html>code review</html>", {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", Vary: "Accept-Encoding" },
    });
  };
  try {
    const mdResp = await worker.fetch(
      new Request("https://agentskillshub.top/best/code-review/", { headers: { Accept: "text/markdown" } }),
      {},
      { waitUntil() {} },
    );
    assert.equal(mdResp.status, 200);
    assert.equal(mdResp.headers.get("Content-Type"), "text/markdown; charset=utf-8");
    assert.equal(mdResp.headers.get("Vary"), "Accept-Encoding, Accept");
    assert.ok(Number(mdResp.headers.get("x-markdown-tokens")) > 0);
    assert.match(await mdResp.text(), /^# Best Code Review Skills/);

    const htmlResp = await worker.fetch(
      new Request("https://agentskillshub.top/best/code-review/", { headers: { Accept: "text/html" } }),
      {},
      { waitUntil() {} },
    );
    assert.match(htmlResp.headers.get("Content-Type") || "", /^text\/html/);
    assert.equal(htmlResp.headers.get("Vary"), "Accept-Encoding, Accept");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("/.well-known/search serves Search for Agents Markdown via GET, HEAD, and QUERY", async () => {
  resetMcpCacheForTests();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    if (u.pathname === "/search-index.json") {
      return new Response(
        JSON.stringify({
          skills: [
            { f: "anthropics/claude-code", n: "Claude Code", c: "claude-skill", s: 50000, q: 96, g: "safe", d: "Official CLI" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  };
  try {
    const getResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/search?q=claude"),
      {},
      { waitUntil() {} },
    );
    assert.equal(getResp.status, 200);
    assert.equal(getResp.headers.get("Content-Type"), "text/markdown; charset=utf-8");
    assert.equal(getResp.headers.get("Accept-Query"), "q");
    assert.ok(Number(getResp.headers.get("x-markdown-tokens")) > 0);
    const body = await getResp.text();
    assert.ok(body.startsWith('# Search results for: "claude"'));
    assert.match(body, /anthropics\/claude-code/);

    const queryResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/search", {
        method: "QUERY",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: "claude" }),
      }),
      {},
      { waitUntil() {} },
    );
    assert.equal(queryResp.status, 200);
    assert.equal(queryResp.headers.get("Accept-Query"), "q");
    assert.ok((await queryResp.text()).startsWith('# Search results for: "claude"'));

    const headResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/search", { method: "HEAD" }),
      {},
      { waitUntil() {} },
    );
    assert.equal(headResp.status, 200);
    assert.equal(headResp.headers.get("Accept-Query"), "q");

    const badResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/search"),
      {},
      { waitUntil() {} },
    );
    assert.equal(badResp.status, 400);
    assert.equal(badResp.headers.get("Accept-Query"), "q");

    const postResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/search", { method: "POST" }),
      {},
      { waitUntil() {} },
    );
    assert.equal(postResp.status, 405);
  } finally {
    globalThis.fetch = origFetch;
    resetMcpCacheForTests();
  }
});

test("/.well-known/api-catalog and agent-skills get exact MIME types even from octet-stream origin", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response('{"linkset":[]}', { status: 200, headers: { "Content-Type": "application/octet-stream" } });
  try {
    const catalogResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/api-catalog"),
      {},
      { waitUntil() {} },
    );
    assert.equal(catalogResp.status, 200);
    assert.equal(catalogResp.headers.get("Content-Type"), "application/linkset+json; charset=utf-8");

    const skillsResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/agent-skills/index.json"),
      {},
      { waitUntil() {} },
    );
    assert.equal(skillsResp.headers.get("Content-Type"), "application/json; charset=utf-8");

    const skillMdResp = await worker.fetch(
      new Request("https://agentskillshub.top/.well-known/agent-skills/search-skills/SKILL.md"),
      {},
      { waitUntil() {} },
    );
    assert.equal(skillMdResp.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("AI 404 hallucination redirects answer 301 without shadowing /mcp", async () => {
  const checks = [
    ["/pricing", "/enterprise/"],
    ["/pricing/", "/enterprise/"],
    ["/top", "/best/"],
    ["/leaderboard/", "/best/"],
    ["/rankings", "/best/"],
    ["/trending", "/daily/"],
    ["/submit-skill", "/submit/"],
    ["/about-us/", "/about/"],
    ["/mcp-servers", "/category/mcp-server/"],
    ["/security", "/how-we-grade/"],
    ["/directories", "/agent-skills-directories/"],
  ];
  for (const [from, to] of checks) {
    const resp = await worker.fetch(new Request(`https://agentskillshub.top${from}`), {}, { waitUntil() {} });
    assert.equal(resp.status, 301, from);
    assert.equal(resp.headers.get("Location"), `https://agentskillshub.top${to}`, from);
  }
  const mcpResp = await worker.fetch(new Request("https://agentskillshub.top/mcp"), {}, { waitUntil() {} });
  assert.equal(mcpResp.status, 200);
});

test("the MCP server card lists exactly the tools and capabilities the remote server serves", async () => {
  // 2026-12-05: the card listed pro_search, which only the local stdio package has, plus resources
  // and prompts capabilities the endpoint answers "Method not found" for.
  const card = JSON.parse(readFileSync(new URL("../../frontend/public/.well-known/mcp/server-card.json", import.meta.url), "utf8"));
  assert.deepEqual(card.tools, MCP_TOOLS);
  const init = await worker.fetch(
    new Request("https://agentskillshub.top/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
    }),
    {},
    { waitUntil() {} },
  );
  const { result } = await init.json();
  assert.deepEqual(card.capabilities, result.capabilities);
  assert.deepEqual(card.serverInfo, result.serverInfo);
  assert.equal(card.protocolVersion, result.protocolVersion);
});

test("search results and audit_skill print whole-number quality scores", async () => {
  resetMcpCacheForTests();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    JSON.stringify({ skills: [{ f: "Graphify-Labs/graphify", n: "graphify", c: "mcp-server", s: 156837, q: 68.3334755067487, g: "safe", d: "PDFs to a graph" }] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
  try {
    const body = await (await worker.fetch(new Request("https://agentskillshub.top/.well-known/search?q=graphify"), {}, { waitUntil() {} })).text();
    assert.match(body, /Quality: `68\/100`/);
    assert.doesNotMatch(body, /68\.33/);
    const audit = await worker.fetch(
      new Request("https://agentskillshub.top/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "audit_skill", arguments: { repo: "Graphify-Labs/graphify" } } }),
      }),
      {},
      { waitUntil() {} },
    );
    assert.equal((await audit.json()).result.structuredContent.quality_score, 68);
  } finally {
    globalThis.fetch = origFetch;
    resetMcpCacheForTests();
  }
});

test("agent searches are logged as term, matches and surface only; emails, keys and long text are dropped", async () => {
  const points = [];
  const ae = { writeDataPoint: (p) => points.push(p) };
  assert.equal(searchLogPoint(ae, "mcp", "  PDF   to Markdown ", 12), true);
  assert.deepEqual(points[0], { indexes: ["search:mcp"], blobs: ["search", "mcp", "pdf to markdown", "", "", "", ""], doubles: [12, 1] });
  for (const bad of ["", "mail jo@example.com about it", "tok_" + "a1b2c3d4".repeat(4), "x ".repeat(80)]) {
    assert.equal(searchLogPoint(ae, "mcp", bad, 0), false, bad);
  }
  assert.equal(searchLogPoint(ae, "mcp", "claude-code-video-editing-skills-for-shorts", 3), true);
  assert.equal(searchLogPoint(undefined, "mcp", "seo", 1), false);
  assert.equal(points.length, 2);
});

test("/mcp and /.well-known/search log the search but not the caller", async () => {
  resetMcpCacheForTests();
  const points = [];
  const env = { AI_CRAWL_AE: { writeDataPoint: (p) => points.push(p) } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ skills: [{ f: "a/ppt", n: "PPT", c: "claude-skill", s: 10, q: 50, g: "safe", d: "slides" }] }), { status: 200 });
  try {
    const headers = { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9", "User-Agent": "SecretClient/1" };
    const call = (params) => worker.fetch(new Request("https://agentskillshub.top/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }) }), env, { waitUntil() {} });
    await call({ name: "search_skills", arguments: { query: "PPT" } });
    await call({ name: "audit_skill", arguments: { repo: "a/ppt" } });
    await worker.fetch(new Request("https://agentskillshub.top/.well-known/search?q=slides", { headers }), env, { waitUntil() {} });
  } finally {
    globalThis.fetch = realFetch;
    resetMcpCacheForTests();
  }
  assert.deepEqual(points.map((p) => [p.blobs[1], p.blobs[2], p.doubles[0]]), [["mcp", "ppt", 1], ["well-known", "slides", 1]]);
  assert.ok(!JSON.stringify(points).match(/203\.0\.113|SecretClient/));
});
