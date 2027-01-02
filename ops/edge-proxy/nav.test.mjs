import test from "node:test";
import assert from "node:assert/strict";
import worker, { isHumanNavigation, navTelemetryPoint } from "./worker.js";

const CHROME_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const HTML = { "Content-Type": "text/html; charset=utf-8" };

function navRequest(path, extra = {}) {
  return new Request(`https://agentskillshub.top${path}`, {
    headers: {
      "User-Agent": CHROME_UA,
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Dest": "document",
      "Sec-Fetch-Site": "cross-site",
      ...extra,
    },
  });
}

const okHtml = () => new Response("<html>ok</html>", { status: 200, headers: HTML });

test("a cross-site page view with no Referer becomes a nav point", () => {
  const point = navTelemetryPoint(navRequest("/audit/a/b/"), "/audit/a/b/", okHtml());
  assert.deepEqual(point, {
    kind: "nav",
    actor: "cross-site",
    path: "/audit/a/b/",
    providerOrHost: "",
    purpose: "no_referer",
    ipStatus: "",
    ct: "text/html",
    status: 200,
  });
});

test("the Referer's host is kept, never the full URL", () => {
  const req = navRequest("/best/x/", { Referer: "https://chatgpt.com/c/123?q=secret" });
  const point = navTelemetryPoint(req, "/best/x/", okHtml());
  assert.equal(point.providerOrHost, "chatgpt.com");
  assert.equal(point.purpose, "with_referer");
});

test("typed or app-opened visits (none) and same-site ones are kept", () => {
  for (const site of ["none", "same-site"]) {
    const point = navTelemetryPoint(navRequest("/", { "Sec-Fetch-Site": site }), "/", okHtml());
    assert.equal(point.actor, site);
  }
});

test("clicks inside the site and requests without Sec-Fetch-Site get no point", () => {
  const inSite = navRequest("/skill/a/b/", { "Sec-Fetch-Site": "same-origin" });
  assert.equal(navTelemetryPoint(inSite, "/skill/a/b/", okHtml()), null);
  const old = new Request("https://agentskillshub.top/skill/a/b/", { headers: { "User-Agent": CHROME_UA } });
  assert.equal(navTelemetryPoint(old, "/skill/a/b/", okHtml()), null);
});

test("crawlers, prefetches, frames and fetch() calls are not page views by a person", () => {
  assert.equal(isHumanNavigation(navRequest("/")), true);
  assert.equal(isHumanNavigation(navRequest("/", { "User-Agent": "Claude-User/1.0" })), false);
  assert.equal(isHumanNavigation(navRequest("/", { "User-Agent": "Mozilla/5.0 (compatible; SomeBot/2.1)" })), false);
  assert.equal(isHumanNavigation(navRequest("/", { "Sec-Purpose": "prefetch;prerender" })), false);
  assert.equal(isHumanNavigation(navRequest("/", { "Sec-Fetch-Dest": "iframe" })), false);
  assert.equal(isHumanNavigation(navRequest("/", { "Sec-Fetch-Mode": "cors" })), false);
  const head = new Request("https://agentskillshub.top/", { method: "HEAD", headers: navRequest("/").headers });
  assert.equal(isHumanNavigation(head), false);
});

test("only a 200 HTML response is counted", () => {
  const notFound = new Response("x", { status: 404, headers: HTML });
  assert.equal(navTelemetryPoint(navRequest("/audit/a/b/"), "/audit/a/b/", notFound), null);
  const md = new Response("# x", { status: 200, headers: { "Content-Type": "text/markdown" } });
  assert.equal(navTelemetryPoint(navRequest("/best/x.md"), "/best/x.md", md), null);
});

async function fetchWithAe(request) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => okHtml();
  const points = [];
  const ae = { writeDataPoint(p) { points.push(p); } };
  try {
    const resp = await worker.fetch(request, { AI_CRAWL_AE: ae }, { waitUntil() {} });
    return { resp, points };
  } finally {
    globalThis.fetch = origFetch;
  }
}

test("fetch writes a nav point on /audit/* even though crawl telemetry skips it", async () => {
  const { resp, points } = await fetchWithAe(navRequest("/audit/a/b/"));
  assert.equal(resp.status, 200);
  assert.equal(points.length, 1);
  assert.deepEqual(points[0].blobs.slice(0, 5), ["nav", "cross-site", "/audit/a/b/", "", "no_referer"]);
  assert.deepEqual(points[0].indexes, ["nav:cross-site"]);
});

test("fetch writes both the nav point and the AI referral point when ChatGPT sends a Referer", async () => {
  const { points } = await fetchWithAe(navRequest("/best/x/", { Referer: "https://chatgpt.com/" }));
  assert.deepEqual(points.map((p) => p.blobs[0]).sort(), ["nav", "ref"]);
});
