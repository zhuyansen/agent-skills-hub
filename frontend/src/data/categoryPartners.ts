/**
 * White-hat SaaS / AI / DevTools affiliate & category-sponsor catalog.
 *
 * Domain & E-E-A-T hygiene rule:
 *   - Strictly B2B SaaS, AI APIs, creative SaaS, cloud hosting, and developer tools
 *     (PartnerStack / Impact / FirstPromoter / Rewardful). Never add adult/CPA/gambling offers.
 *   - Every external partner link carries `rel="sponsored noopener noreferrer"` and explicit disclosure.
 *   - Sponsorship / affiliate links never influence security grades or organic rankings.
 *
 * Drop approved affiliate tracking URLs into GitHub Actions repo variables (`VITE_AFF_*_URL`)
 * at any time — defaults cleanly to UTM-tagged partner landing pages until overridden.
 */

export type PartnerVertical =
  | "video"
  | "presentation"
  | "design"
  | "coding"
  | "infra";

export interface AffiliatePartner {
  id: string;
  name: string;
  badge: string;
  tagline: string;
  taglineZh: string;
  commissionNote: string;
  url: string;
  envKey: string;
  verticals: PartnerVertical[];
}

export interface CategorySponsorSlot {
  /** Paid category sponsor override (null = show self-serve "Sponsor this category" card). */
  activeSponsor: {
    name: string;
    tagline: string;
    taglineZh: string;
    url: string;
    badge: string;
  } | null;
  monthlyPrice: string;
  ctaUrl: string;
}

const envUrl = (key: string, fallback: string): string => {
  const val = (import.meta.env as Record<string, string | undefined>)[key];
  return val && val.trim().startsWith("http") ? val.trim() : fallback;
};

export const AFFILIATE_PARTNERS: AffiliatePartner[] = [
  {
    id: "heygen",
    name: "HeyGen",
    badge: "Video AI",
    tagline: "AI avatar & localized product video studio for dev demos and launches",
    taglineZh: "AI 数字人与多语言产品演示视频引擎，适合出海发布视频",
    commissionNote: "PartnerStack · 20% recurring",
    envKey: "VITE_AFF_HEYGEN_URL",
    url: envUrl(
      "VITE_AFF_HEYGEN_URL",
      "https://www.heygen.com/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=video",
    ),
    verticals: ["video"],
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    badge: "Voice & Audio",
    tagline: "Studio-grade AI voiceovers & sound effects API for Claude video pipelines",
    taglineZh: "专业级 AI 配音与音效 API，直连 Claude 视频与动效工作流",
    commissionNote: "PartnerStack · 22% recurring",
    envKey: "VITE_AFF_ELEVENLABS_URL",
    url: envUrl(
      "VITE_AFF_ELEVENLABS_URL",
      "https://elevenlabs.io/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=video",
    ),
    verticals: ["video"],
  },
  {
    id: "runway",
    name: "Runway",
    badge: "Gen-Video",
    tagline: "Production generative video & motion control models for creators",
    taglineZh: "生产级生成式视频与镜头运动控制模型",
    commissionNote: "Creative SaaS partner",
    envKey: "VITE_AFF_RUNWAY_URL",
    url: envUrl(
      "VITE_AFF_RUNWAY_URL",
      "https://runwayml.com/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=video",
    ),
    verticals: ["video"],
  },
  {
    id: "gamma",
    name: "Gamma",
    badge: "AI Decks",
    tagline: "Generate polished pitch decks, docs, and webpages from outlines in seconds",
    taglineZh: "秒级把大纲转成高颜值商业 PPT 演示文稿与互动文档",
    commissionNote: "PartnerStack · SaaS partner",
    envKey: "VITE_AFF_GAMMA_URL",
    url: envUrl(
      "VITE_AFF_GAMMA_URL",
      "https://gamma.app/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=ppt",
    ),
    verticals: ["presentation"],
  },
  {
    id: "beautiful-ai",
    name: "Beautiful.ai",
    badge: "Smart Slides",
    tagline: "Auto-layout presentation software built for executive & client decks",
    taglineZh: "自动排版商业演示工具，适合高管汇报与客户提案",
    commissionNote: "Impact · B2B SaaS partner",
    envKey: "VITE_AFF_BEAUTIFULAI_URL",
    url: envUrl(
      "VITE_AFF_BEAUTIFULAI_URL",
      "https://www.beautiful.ai/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=ppt",
    ),
    verticals: ["presentation"],
  },
  {
    id: "framer",
    name: "Framer",
    badge: "Design & Web",
    tagline: "Ship fast, SEO-ready marketing sites and interactive design prototypes",
    taglineZh: "面向独立开发与设计团队的高性能落地页与交互建站工具",
    commissionNote: "PartnerStack · 50% first year",
    envKey: "VITE_AFF_FRAMER_URL",
    url: envUrl(
      "VITE_AFF_FRAMER_URL",
      "https://www.framer.com/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=design",
    ),
    verticals: ["design", "presentation"],
  },
  {
    id: "fal-ai",
    name: "fal.ai",
    badge: "Image & Media API",
    tagline: "Fast serverless inference for FLUX, image-gen, and video models",
    taglineZh: "超低延迟 FLUX 图像与视频生成 Serverless 推理 API",
    commissionNote: "AI infra partner",
    envKey: "VITE_AFF_FAL_URL",
    url: envUrl(
      "VITE_AFF_FAL_URL",
      "https://fal.ai/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=design",
    ),
    verticals: ["design", "video"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    badge: "Unified LLM API",
    tagline: "One API key to route Claude, GPT, Gemini, and open models for MCP & skills",
    taglineZh: "一个 API Key 统一路由 Claude / GPT / Gemini 与开源模型，适配 MCP 与 Skills",
    commissionNote: "AI developer infra",
    envKey: "VITE_AFF_OPENROUTER_URL",
    url: envUrl(
      "VITE_AFF_OPENROUTER_URL",
      "https://openrouter.ai/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=coding",
    ),
    verticals: ["coding", "infra"],
  },
  {
    id: "railway",
    name: "Railway",
    badge: "MCP Hosting",
    tagline: "Deploy remote MCP servers, agent workers, and Postgres in one click",
    taglineZh: "一键部署远程 MCP Server、Agent Worker 与 Postgres 数据库",
    commissionNote: "Developer cloud partner",
    envKey: "VITE_AFF_RAILWAY_URL",
    url: envUrl(
      "VITE_AFF_RAILWAY_URL",
      "https://railway.com/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=infra",
    ),
    verticals: ["infra", "coding"],
  },
  {
    id: "semrush",
    name: "Semrush",
    badge: "SEO & AI Visibility",
    tagline: "Track organic keywords, backlinks, and AI search visibility at scale",
    taglineZh: "关键词、外链与 AI 搜索可见度一站式增长平台",
    commissionNote: "Impact · $200/sale",
    envKey: "VITE_AFF_SEMRUSH_URL",
    url: envUrl(
      "VITE_AFF_SEMRUSH_URL",
      "https://www.semrush.com/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=coding",
    ),
    verticals: ["coding", "design"],
  },
  {
    id: "cloudflare",
    name: "Cloudflare Workers",
    badge: "Edge Runtime",
    tagline: "Zero-cold-start edge hosting for MCP servers, OAuth, and static docs",
    taglineZh: "零冷启动边缘托管，适合 MCP Server 与高并发静态文档",
    commissionNote: "Edge infrastructure",
    envKey: "VITE_AFF_CLOUDFLARE_URL",
    url: envUrl(
      "VITE_AFF_CLOUDFLARE_URL",
      "https://workers.cloudflare.com/?utm_source=agentskillshub&utm_medium=partner&utm_campaign=infra",
    ),
    verticals: ["infra"],
  },
];

export const CATEGORY_SPONSOR_SLOT: CategorySponsorSlot = {
  activeSponsor: null,
  monthlyPrice: "$149/mo",
  ctaUrl: "/submit/#sponsor",
};

/**
 * Resolves the highest-relevance commercial vertical from a category slug,
 * /best/ scenario slug, or skill metadata (name, topics, description).
 */
export function resolvePartnerVertical(input: {
  slug?: string;
  category?: string;
  text?: string;
}): PartnerVertical {
  const hay = `${input.slug || ""} ${input.category || ""} ${input.text || ""}`.toLowerCase();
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

export function getPartnersForContext(input: {
  slug?: string;
  category?: string;
  text?: string;
  limit?: number;
}): { vertical: PartnerVertical; partners: AffiliatePartner[] } {
  const vertical = resolvePartnerVertical(input);
  const limit = input.limit ?? 3;
  const primary = AFFILIATE_PARTNERS.filter((p) => p.verticals.includes(vertical));
  const fallback = AFFILIATE_PARTNERS.filter((p) => !p.verticals.includes(vertical));
  return {
    vertical,
    partners: [...primary, ...fallback].slice(0, limit),
  };
}
