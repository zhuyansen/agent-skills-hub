/**
 * High-impression /skill/<owner>/<repo>/ pages observed in Google Search Console
 * (>= 500 28d impressions) that sit below the 500-star sitemap-top.xml cutoff.
 *
 * Pinning them guarantees:
 *  - generate-skill-pages.mjs emits a static indexable page (never noindex),
 *  - generate-sitemap.mjs submits them in sitemap-top.xml so Googlebot recrawls
 *    their upgraded titles, meta descriptions, and BLUF summaries promptly.
 */

export const PINNED_TOP_SKILLS = [
  // Top Q1 CTR bleeders (2026-12-03 Crawl Monitor)
  "bangtutorial/bang-motion",
  "nexu-io/openmotion",
  "kajisho5/ffmpeg-skill",
  "trycompai/crm",
  "Adkid-Zephyr/anti-defensive-writing-Skill",
  "nanaism/yomiyasu",
  "op7418/guizang-ppt-skill",
  // Additional high-impression (>= 500 impr/28d) skills absent from sitemap-top.xml
  "erkamyaman/rust-anything",
  "deepcoldy/botmux",
  "caru-ini/stack-diagram",
  "awarexone/Agentic-Bug-Hunter",
  "qianyiai/kurocat",
  "mikubaka88/CCFA-Skills",
  "JuneYaooo/rea-video",
  "calesthio/OpenMontage",
  "ashhart/TensorFold",
  "ZJU-REAL/Easel",
  "Oldcircle/geo-sleuth",
  "qybaihe/bla",
  "Seagey/couch-tv",
  "Moh4696/cinematic-skill",
  "nightly-labs/openbot",
  "kaomei/stickman-video-director",
  "alexgreensh/anidoodle",
  "vincentsch/explainroo",
  "milind-soni/OpenMausBot",
  "renezander030/capcut-cli",
  "alchaincyf/huashu-bird-sticker",
  "heartleo/zlib",
  "edenfunf/reelmimic",
  "WEIFENG2333/VideoCaptioner",
  "jo-inc/camofox-browser",
  "router-for-me/EasyCLIProxyAPI",
  "leancoderkavy/premiere-pro-mcp",
  "KKKKhazix/agent-autoloop",
  "boardshogunfluctuate/Capri-AI",
];

const PINNED_SET = new Set(PINNED_TOP_SKILLS.map((r) => r.toLowerCase()));

/** Whether a skill repo is pinned for indexing and sitemap-top.xml inclusion. */
export const isPinnedTopSkill = (repoFullName) =>
  PINNED_SET.has(String(repoFullName || "").toLowerCase());
