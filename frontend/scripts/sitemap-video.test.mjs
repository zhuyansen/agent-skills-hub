import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildVideoSitemap, checkVideo } from "./sitemap-video.mjs";

const videos = JSON.parse(readFileSync(new URL("./site-videos.json", import.meta.url), "utf-8"));
const SITE = "https://agentskillshub.top";

test("every entry in site-videos.json is complete", () => {
  assert.ok(videos.length > 0);
  for (const v of videos) assert.doesNotThrow(() => checkVideo(v), v.page);
});

test("one <url> with one <video:video> per entry, in the video namespace", () => {
  const out = buildVideoSitemap(SITE, videos);
  assert.match(out, /xmlns:video="http:\/\/www\.google\.com\/schemas\/sitemap-video\/1\.1"/);
  assert.equal((out.match(/<url>/g) || []).length, videos.length);
  assert.equal((out.match(/<video:video>/g) || []).length, videos.length);
  const v = videos[0];
  assert.ok(out.includes(`<loc>${SITE}${v.page}</loc>`));
  assert.ok(out.includes(`<video:player_loc>https://www.youtube.com/embed/${v.id}</video:player_loc>`));
  assert.ok(out.includes(`<video:duration>${v.durationSeconds}</video:duration>`));
  assert.ok(out.includes(`<lastmod>${v.added}</lastmod>`));
});

test("text is XML-escaped", () => {
  const out = buildVideoSitemap(SITE, [{ ...videos[0], title: `Tom & Jerry's <test>`, description: `"quoted" & more` }]);
  assert.ok(out.includes("<video:title>Tom &amp; Jerry&apos;s &lt;test&gt;</video:title>"));
  assert.ok(out.includes("<video:description>&quot;quoted&quot; &amp; more</video:description>"));
});

test("a bad entry fails instead of shipping", () => {
  const good = videos[0];
  assert.throws(() => checkVideo({ ...good, uploadDate: "2026-12-10" }), /UTC offset/);
  assert.throws(() => checkVideo({ ...good, page: "/blog/no-slash" }), /trailing slash/);
  assert.throws(() => checkVideo({ ...good, id: "short" }), /YouTube id/);
  assert.throws(() => checkVideo({ ...good, durationSeconds: 6.5 }), /positive integer/);
});
