/**
 * Editorial Quick Verdict & Author Spotlight for high-impression /skill/<owner>/<repo>/ pages.
 *
 * Unlike `skill-tested.mjs` (which strictly reports end-to-end sandbox runs from
 * `scenario-runs.json`), this module surfaces honest editorial context: who built the
 * skill, what workflow it fits, how it differs from similarly named repos, and which
 * `/best/` buyer's guide compares its top alternatives.
 */
import { esc } from "./shared-utils.mjs";

export const SKILL_SPOTLIGHTS = {
  "heydamir/unslop": {
    author: "heydamir",
    bestForEn: "Redesigning AI-generated ('vibecoded') UIs in Claude Code so they lose generic purple gradients and template layouts.",
    bestForZh: "在 Claude Code 中改造充满 AI 模板感（「vibecoded」）的前端界面，去掉千篇一律的紫蓝渐变和套模板排版。",
    noteEn: "Over a dozen GitHub repos share the name 'unslop' (some rewrite prose, others lint code). heydamir/unslop is specifically the UI redesign skill — verify the author before installing.",
    noteZh: "GitHub 上有十几个同名「unslop」仓库（有的改文字，有的改代码）。heydamir/unslop 专攻前端 UI 去 AI 味，安装前请认准作者。",
    guide: { slug: "anti-slop", labelEn: "Compare all 70+ anti-slop & humanizer skills", labelZh: "对比全部 70+ 去 AI 味与反模板技能" },
    alternatives: [
      { repo: "Leonxlnx/taste-skill", label: "taste-skill" },
      { repo: "0design/unslop-skill", label: "0design/unslop-skill" },
      { repo: "blader/humanizer", label: "blader/humanizer (for prose)" },
    ],
  },
  "lemomo-ai/lemo-opuscar": {
    author: "lemomo-ai",
    bestForEn: "Turning prompts and briefs into cinematic short-form videos and motion edits directly from Claude Code.",
    bestForZh: "在 Claude Code 中直接把创意简报变成电影感短视频与动效剪辑。",
    noteEn: "Built by lemomo-ai and security-graded SAFE under our 44-rule scanner. Works alongside Remotion and ffmpeg pipelines; compare output quality against our 16 tested video skills before picking a stack.",
    noteZh: "由 lemomo-ai 构建，已通过 44 条安全规则扫描（SAFE）。可与 Remotion、ffmpeg 流程搭配；选型前建议对照我们端到端实测的 16 个视频技能。",
    guide: { slug: "claude-video-skills", labelEn: "See all Claude Video & Animation skills (16 tested)", labelZh: "查看全部 Claude 视频与动效技能（16 个实测）" },
    alternatives: [
      { repo: "heygen-com/hyperframes", label: "HyperFrames" },
      { repo: "remotion-dev/skills", label: "Remotion Skills" },
      { repo: "bangtutorial/bang-motion", label: "bang-motion" },
    ],
  },
  "ethanplusai/sellbird": {
    author: "ethanplusai",
    bestForEn: "Running agent-driven outbound sales, lead research, and outreach sequences from Codex and Claude Code.",
    bestForZh: "在 Codex 与 Claude Code 中自动化运行潜在客户调研与外呼触达序列。",
    noteEn: "Published by ethanplusai as an open-source Codex & agent skill and verified SAFE by our 44-rule audit. Review API credentials and outbound rate limits before connecting production email or CRM accounts.",
    noteZh: "由 ethanplusai 开源的 Codex / Agent 外呼技能，已通过 44 条安全规则审查（SAFE）。接入生产邮箱或 CRM 前建议先核对 API 凭据与发送频率限制。",
    guide: { slug: "codex-skills", labelEn: "Browse top security-graded Codex skills", labelZh: "浏览安全评级最高的 Codex 技能" },
    alternatives: [
      { repo: "trycompai/crm", label: "trycompai/crm" },
      { repo: "Panniantong/Agent-Reach", label: "Agent-Reach" },
    ],
  },
  "openfilm/openfilm": {
    author: "openfilm",
    bestForEn: "End-to-end AI video agent workflows — script, storyboard, scene assembly, and rendering from a coding agent.",
    bestForZh: "端到端 AI 视频 Agent 工作流：脚本、分镜、素材拼装到最终渲染一站完成。",
    noteEn: "Maintained by openfilm and audited SAFE (44 rules). Best suited for multi-scene video production; if you need deterministic React-based motion graphics, compare it with Remotion skills.",
    noteZh: "由 openfilm 维护，已通过 44 条安全规则扫描（SAFE）。适合多镜头视频制作；如果需要可控的 React 动效渲染，建议对比 Remotion 技能栈。",
    guide: { slug: "claude-video-skills", labelEn: "Compare OpenFilm against 16 tested Claude video skills", labelZh: "将 OpenFilm 与 16 个实测 Claude 视频技能横向对比" },
    alternatives: [
      { repo: "heygen-com/hyperframes", label: "HyperFrames" },
      { repo: "calesthio/OpenMontage", label: "OpenMontage" },
      { repo: "remotion-dev/skills", label: "Remotion Skills" },
    ],
  },
  "vibha-ramprakash/claude-video-effects": {
    author: "Vibha-Ramprakash",
    bestForEn: "Adding scripted visual effects, transitions, and motion polish to videos inside Claude Code.",
    bestForZh: "在 Claude Code 中为视频添加代码驱动的视觉特效、转场和动效细节。",
    noteEn: "Created by Vibha-Ramprakash and graded SAFE across our 44 security rules. Pairs cleanly with Remotion and ffmpeg-based editors when you want reusable effect presets instead of hand-coding keyframes.",
    noteZh: "由 Vibha-Ramprakash 开发，通过 44 条安全规则评级（SAFE）。适合与 Remotion 或 ffmpeg 剪辑链配合，快速复用特效预设。",
    guide: { slug: "claude-video-skills", labelEn: "Explore Claude Video & Effects skills", labelZh: "探索更多 Claude 视频与特效技能" },
    alternatives: [
      { repo: "bangtutorial/bang-motion", label: "bang-motion" },
      { repo: "remotion-dev/skills", label: "Remotion Skills" },
      { repo: "heygen-com/hyperframes", label: "HyperFrames" },
    ],
  },
  "bangtutorial/bang-motion": {
    author: "bangtutorial",
    bestForEn: "Creating motion-graphics explainer clips and kinetic typography animations with Claude Code.",
    bestForZh: "用 Claude Code 快速制作动态图形（Motion Graphics）解说片段与动态排版动画。",
    noteEn: "Developed by bangtutorial and audited SAFE. Frequently searched alongside Claude Motion alternatives — compare it against OpenMotion, HyperFrames, and Remotion before standardizing your team's pipeline.",
    noteZh: "由 bangtutorial 开发，已通过安全扫描（SAFE）。常与 Claude Motion 替代方案一起被搜索，建议与 OpenMotion、HyperFrames、Remotion 做横向对比。",
    guide: { slug: "animation-skills", labelEn: "Compare Animation & Motion Graphics skills", labelZh: "对比动画与 Motion Graphics 技能" },
    alternatives: [
      { repo: "nexu-io/openmotion", label: "OpenMotion" },
      { repo: "heygen-com/hyperframes", label: "HyperFrames" },
      { repo: "remotion-dev/skills", label: "Remotion Skills" },
    ],
  },
  "trycompai/crm": {
    author: "trycompai",
    bestForEn: "Running an agentic-first open-source CRM that coding agents can query, update, and automate via tools.",
    bestForZh: "面向 AI Agent 设计的开源 CRM，支持通过工具接口查询、更新与自动化客户管线。",
    noteEn: "Built by trycompai and security-graded SAFE under our 44-rule static audit. Ideal when you want a self-hosted CRM designed for agent tool-calling rather than bolting MCP onto a legacy SaaS.",
    noteZh: "由 trycompai 打造，已通过 44 条静态安全规则评级（SAFE）。适合希望自托管、原生支持 Agent 工具调用的团队。",
    guide: { slug: "claude-code-skills", labelEn: "See top Claude Code & agent workflow tools", labelZh: "查看热门 Claude Code 与 Agent 工作流工具" },
    alternatives: [
      { repo: "ethanplusai/sellbird", label: "sellbird" },
      { repo: "Panniantong/Agent-Reach", label: "Agent-Reach" },
    ],
  },
  "jakeschincariol/day-trader-skill": {
    author: "Jakeschincariol",
    bestForEn: "Equipping Claude with structured market-analysis, risk-checklist, and trade-journaling skills.",
    bestForZh: "为 Claude 装配结构化的行情分析、风控检查单与交易复盘技能包。",
    noteEn: "Authored by Jakeschincariol (11 Claude skills) and audited SAFE for code hygiene under our 44 rules. Always verify broker integrations in paper-trading mode first — static code safety does not validate trading strategies.",
    noteZh: "由 Jakeschincariol 编写（含 11 个 Claude 技能），代码层面已通过 44 条安全扫描（SAFE）。接入实盘前务必先用模拟盘验证——静态代码安全不代表交易策略盈利保障。",
    guide: { slug: "claude-code-skills", labelEn: "Browse all audited Claude Code skills", labelZh: "浏览全部通过安全审计的 Claude Code 技能" },
    alternatives: [
      { repo: "anthropics/skills", label: "Anthropic Official Skills" },
    ],
  },
  "zju-real/easel": {
    author: "ZJU-REAL",
    bestForEn: "Automating social-media content creation, visual cards, and multi-channel publishing via an MCP server.",
    bestForZh: "通过 MCP 服务自动化完成社交媒体内容创作、视觉卡片生成与多平台发布。",
    noteEn: "Open-sourced by ZJU-REAL and verified SAFE across 44 security rules. Compare it with other cross-platform distribution agents in our Content Syndication guide before wiring up social tokens.",
    noteZh: "由 ZJU-REAL 开源，已通过 44 条安全规则扫描（SAFE）。在配置社媒凭据前，可在「跨平台内容分发」榜单中对比同类开源工具。",
    guide: { slug: "content-syndication", labelEn: "Compare Content Syndication & social media skills", labelZh: "对比跨平台内容分发与社媒技能" },
    alternatives: [
      { repo: "Panniantong/Agent-Reach", label: "Agent-Reach" },
      { repo: "xpzouying/xiaohongshu-mcp", label: "xiaohongshu-mcp" },
    ],
  },
};

export function spotlightFor(repoFullName) {
  if (!repoFullName) return null;
  return SKILL_SPOTLIGHTS[String(repoFullName).toLowerCase()] || null;
}

/** Static HTML card shown right under the audit verdict for spotlighted high-traffic skills. */
export function spotlightHtml(repoFullName, lang = "en") {
  const s = spotlightFor(repoFullName);
  if (!s) return "";
  const isZh = lang === "zh";
  const heading = isZh
    ? `快速选型摘要（作者：${s.author}）`
    : `Quick Verdict & Author Notes (by ${s.author})`;
  const bestLabel = isZh ? "最适合场景：" : "Best for: ";
  const bestText = isZh ? s.bestForZh : s.bestForEn;
  const noteText = isZh ? s.noteZh : s.noteEn;
  const guideHref = `/best/${s.guide.slug}/${isZh ? "zh/" : ""}`;
  const guideLabel = isZh ? s.guide.labelZh : s.guide.labelEn;
  const altLabel = isZh ? "同类热门替代：" : "Compare with: ";
  const altLinks = (s.alternatives || [])
    .map((a) => `<a href="/skill/${esc(a.repo)}/" style="color:#4f46e5;text-decoration:none;font-weight:500">${esc(a.label)}</a>`)
    .join(" &middot; ");

  return `<section style="margin:0 0 16px;padding:14px 16px;border:1px solid #e2e8f0;background:#f8fafc;border-radius:10px">
        <h2 style="font-size:16px;margin:0 0 8px;color:#0f172a">${esc(heading)}</h2>
        <p style="margin:0 0 6px;line-height:1.6;font-size:14px;color:#334155"><strong>${esc(bestLabel)}</strong>${esc(bestText)}</p>
        <p style="margin:0 0 8px;line-height:1.6;font-size:13px;color:#475569">${esc(noteText)}</p>
        <p style="margin:0;font-size:13px;color:#475569">${altLinks ? `${esc(altLabel)}${altLinks} &middot; ` : ""}<a href="${esc(guideHref)}" style="color:#4f46e5;font-weight:600;text-decoration:none">${esc(guideLabel)} &rarr;</a></p>
      </section>`;
}
