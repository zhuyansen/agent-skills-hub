import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  resolveVertical,
  pickStaticPartners,
  categoryMonetizationHtml,
} from "./category-partners.mjs";

describe("category-partners monetization helper", () => {
  it("routes top traffic categories to the right commercial vertical", () => {
    assert.equal(resolveVertical({ slug: "claude-video-skills" }), "video");
    assert.equal(resolveVertical({ slug: "animation-skills" }), "video");
    assert.equal(resolveVertical({ slug: "ppt-presentation" }), "presentation");
    assert.equal(resolveVertical({ slug: "image-generation" }), "design");
    assert.equal(resolveVertical({ category: "mcp-server" }), "infra");
    assert.equal(resolveVertical({ slug: "code-review" }), "coding");
  });

  it("renders sponsored rel attributes and explicit disclosure, with no sponsor slot", () => {
    for (const lang of ["en", "zh"]) {
      const html = categoryMonetizationHtml({ slug: "claude-video-skills", lang });
      assert.ok(html.includes('rel="sponsored noopener noreferrer"'));
      assert.ok(html.includes("HeyGen"));
      assert.ok(html.includes("ElevenLabs"));
      // The $149/mo "Featured Category Slot" card was removed on 2026-12-13: no such product exists.
      assert.ok(!html.includes("/submit/#sponsor"));
      assert.ok(!html.includes("$149/mo"));
      assert.ok(!html.includes("Featured Category Slot"));
      assert.ok(!html.includes("类目 Featured 赞助位"));
    }
    assert.ok(categoryMonetizationHtml({ slug: "claude-video-skills", lang: "en" }).includes("Never affects grades"));
  });

  it("supports env-var affiliate override cleanly", () => {
    process.env.VITE_AFF_GAMMA_URL = "https://gamma.app/?ref=ash_test_123";
    try {
      const { partners } = pickStaticPartners({ slug: "ppt-presentation" });
      assert.equal(partners[0].id, "gamma");
      assert.equal(partners[0].url, "https://gamma.app/?ref=ash_test_123");
    } finally {
      delete process.env.VITE_AFF_GAMMA_URL;
    }
  });
});
