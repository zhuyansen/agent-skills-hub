/**
 * Build-time static HTML generator for category-matched white-hat SaaS/AI
 * affiliate partners + Featured Category Sponsor CTA.
 *
 * Mirrors `src/data/categoryPartners.ts` so static /skill/*, /category/*,
 * and (when unfrozen) /best/* pages carry zero-JS partner cards with strict
 * `rel="sponsored noopener noreferrer"` and explicit disclosure.
 */
import { esc } from "./shared-utils.mjs";

const PARTNERS = [
  {
    id: "heygen",
    name: "HeyGen",
    badge: "Video AI",
    tagline: "AI avatar & localized product video studio for developer demos",
    taglineZh: "AI 数字人与多语言产品演示视频引擎",
    envKey: "VITE_AFF_HEYGEN_URL",
    fallbackUrl: "https://www.heygen.com/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=video",
    verticals: ["video"],
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    badge: "Voice API",
    tagline: "Studio-grade AI voiceovers & sound effects API for video pipelines",
    taglineZh: "专业级 AI 配音与音效 API，直连视频工作流",
    envKey: "VITE_AFF_ELEVENLABS_URL",
    fallbackUrl: "https://elevenlabs.io/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=video",
    verticals: ["video"],
  },
  {
    id: "runway",
    name: "Runway",
    badge: "Gen-Video",
    tagline: "Production generative video & camera motion models for creators",
    taglineZh: "生产级生成式视频与镜头运动控制模型",
    envKey: "VITE_AFF_RUNWAY_URL",
    fallbackUrl: "https://runwayml.com/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=video",
    verticals: ["video"],
  },
  {
    id: "gamma",
    name: "Gamma",
    badge: "AI Decks",
    tagline: "Generate polished pitch decks and docs from outlines in seconds",
    taglineZh: "秒级把大纲转成高颜值商业 PPT 与互动文档",
    envKey: "VITE_AFF_GAMMA_URL",
    fallbackUrl: "https://gamma.app/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=ppt",
    verticals: ["presentation"],
  },
  {
    id: "beautiful-ai",
    name: "Beautiful.ai",
    badge: "Smart Slides",
    tagline: "Auto-layout presentation software for executive & client decks",
    taglineZh: "自动排版商业演示工具，适合高管与客户提案",
    envKey: "VITE_AFF_BEAUTIFULAI_URL",
    fallbackUrl: "https://www.beautiful.ai/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=ppt",
    verticals: ["presentation"],
  },
  {
    id: "framer",
    name: "Framer",
    badge: "Design & Web",
    tagline: "Ship fast, SEO-ready marketing sites and interactive prototypes",
    taglineZh: "面向独立开发与设计团队的高性能落地页工具",
    envKey: "VITE_AFF_FRAMER_URL",
    fallbackUrl: "https://www.framer.com/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=design",
    verticals: ["design", "presentation"],
  },
  {
    id: "fal-ai",
    name: "fal.ai",
    badge: "Media API",
    tagline: "Fast serverless inference for FLUX image-gen and video models",
    taglineZh: "超低延迟 FLUX 图像与视频生成推理 API",
    envKey: "VITE_AFF_FAL_URL",
    fallbackUrl: "https://fal.ai/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=design",
    verticals: ["design", "video"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    badge: "LLM Router",
    tagline: "One API key to route Claude, GPT, Gemini, and open models for MCP",
    taglineZh: "一个 API Key 统一路由主流大模型，适配 MCP 与 Skills",
    envKey: "VITE_AFF_OPENROUTER_URL",
    fallbackUrl: "https://openrouter.ai/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=coding",
    verticals: ["coding", "infra"],
  },
  {
    id: "railway",
    name: "Railway",
    badge: "MCP Hosting",
    tagline: "Deploy remote MCP servers, agent workers, and Postgres in one click",
    taglineZh: "一键部署远程 MCP Server 与 Agent Worker",
    envKey: "VITE_AFF_RAILWAY_URL",
    fallbackUrl: "https://railway.com/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=infra",
    verticals: ["infra", "coding"],
  },
  {
    id: "semrush",
    name: "Semrush",
    badge: "SEO & AI",
    tagline: "Track organic keywords, backlinks, and AI search visibility at scale",
    taglineZh: "关键词、外链与 AI 搜索可见度增长平台",
    envKey: "VITE_AFF_SEMRUSH_URL",
    fallbackUrl: "https://www.semrush.com/?utm_source=agentskillshub&utm_medium=static_partner&utm_campaign=coding",
    verticals: ["coding", "design"],
  },
];

export function resolveVertical({ slug = "", category = "", text = "" } = {}) {
  const hay = `${slug} ${category} ${text}`.toLowerCase();
  if (/(video|animation|motion|remotion|ffmpeg|clip|reel|manim|cinema)/.test(hay)) {
    return "video";
  }
  if (/(ppt|powerpoint|presentation|slide|deck|keynote)/.test(hay)) {
    return "presentation";
  }
  if (/(image|design|figma|ui-ux|flux|midjourney|banana|illustration|frontend-design|canvas)/.test(hay)) {
    return "design";
  }
  if (/(mcp-server|mcp|deploy|docker|cloud|kubernetes|telegram-bot|webhook|database|postgres)/.test(hay)) {
    return "infra";
  }
  return "coding";
}

export function pickStaticPartners({ slug = "", category = "", text = "", limit = 3 } = {}) {
  const vertical = resolveVertical({ slug, category, text });
  const primary = PARTNERS.filter((p) => p.verticals.includes(vertical));
  const rest = PARTNERS.filter((p) => !p.verticals.includes(vertical));
  const chosen = [...primary, ...rest].slice(0, limit).map((p) => {
    const override = process.env[p.envKey];
    const url = override && override.trim().startsWith("http") ? override.trim() : p.fallbackUrl;
    return { ...p, url };
  });
  return { vertical, partners: chosen };
}

export function categoryMonetizationHtml({ slug = "", category = "", text = "", lang = "en" } = {}) {
  const isZh = lang === "zh";
  const { partners } = pickStaticPartners({ slug, category, text, limit: 3 });

  const cards = partners
    .map(
      (p) =>
        `<a href="${esc(p.url)}" target="_blank" rel="sponsored noopener noreferrer" style="display:block;padding:12px 14px;border:1px solid var(--bp-border,#e2e8f0);border-radius:10px;background:var(--bp-card-bg,#fff);text-decoration:none;color:var(--bp-text,#0f172a)">` +
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">` +
        `<strong style="font-size:14px">${esc(p.name)}</strong>` +
        `<span style="font-size:11px;padding:1px 6px;border-radius:4px;background:var(--bp-bg-alt,#f1f5f9);color:var(--bp-text-slate,#475569)">${esc(p.badge)}</span>` +
        `</div>` +
        `<div style="font-size:12px;color:var(--bp-text-secondary,#64748b);line-height:1.45">${esc(isZh ? p.taglineZh : p.tagline)}</div>` +
        `</a>`,
    )
    .join("");

  const sponsorCard =
    `<a href="/submit/#sponsor" style="display:block;padding:12px 14px;border:1px dashed var(--bp-border-accent,#6366f1);border-radius:10px;background:var(--bp-badge-purple-bg,#eef2ff);text-decoration:none;color:var(--bp-badge-purple-text,#1e1b4b)">` +
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">` +
    `<strong style="font-size:14px">${isZh ? "类目 Featured 赞助位" : "Featured Category Slot"}</strong>` +
    `<span style="font-size:11px;padding:1px 6px;border-radius:4px;background:#4f46e5;color:#fff">$149/mo</span>` +
    `</div>` +
    `<div style="font-size:12px;color:var(--bp-badge-purple-text,#3730a3);opacity:0.9;line-height:1.45">${
      isZh
        ? "面向本类目高意图 AI 开发者展示你的产品与 MCP →"
        : "Feature your AI SaaS, API, or MCP tool to builders browsing this category →"
    }</div>` +
    `</a>`;

  return (
    `<section style="margin:24px 0;padding:16px;border:1px solid var(--bp-border,#e2e8f0);border-radius:12px;background:var(--bp-bg-alt,#f8fafc)">` +
    `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">` +
    `<span style="font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--bp-text-slate,#475569)">${
      isZh ? "配套云与 AI 工具栈 · 含推广合作（不影响安全评级）" : "Recommended Stack & Partners · Affiliate & Sponsor (Never affects grades)"
    }</span>` +
    `<a href="/submit/#sponsor" style="font-size:12px;color:var(--bp-link,#4f46e5);text-decoration:none;font-weight:500">${
      isZh ? "投放赞助位 →" : "Sponsor this category →"
    }</a>` +
    `</div>` +
    `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px">${cards}${sponsorCard}</div>` +
    `</section>`
  );
}
