/**
 * The three standard descriptions Jason set on 2026-12-01 (Agent Skills Hub, himself, the company), in English
 * and Chinese. Copy them as they are; do not reword. The same sentences sit in ops/geo/brand-facts.json
 * (standard_descriptions), and standard-descriptions.test.mjs fails when the two differ.
 *
 * /about/ and /ai-info/ use them (generate-static-pages.mjs) and public/llms.txt opens with the ASH one. The home
 * page is frozen for the GIGALinks readouts until 2027-01-01; its copy waits on branch entity/gigalinks-frozen-fixes.
 * They hold no counts: numbers that change are stamped from the home page (home-counts.mjs).
 */
export const ASH_STANDARD = Object.freeze({
  en: "Agent Skills Hub (agentskillshub.top) indexes open-source AI agent skills, MCP servers and agent tools and security-grades them against public rules; it was founded by Jason Zhu and is operated by GoSailGlobal LLC.",
  zh: "Agent Skills Hub（agentskillshub.top）收录开源 AI 智能体技能、MCP 服务器和工具，并按公开规则做安全分级；由 Jason Zhu 创办，GoSailGlobal LLC 运营。",
});

// 2026-12-08 Jason reordered his own line: founder first, the engineering background second. "Founder" is the only
// role with an outside record (a UK Companies House appointment; GoSailGlobal LLC is registered in Wyoming).
export const PERSON_STANDARD = Object.freeze({
  en: "Jason Zhu (Yansen Zhu) is the founder of Agent Skills Hub and GoSailGlobal LLC and a former big-tech algorithm engineer in search, ads, recommendation and knowledge graphs.",
  zh: "Jason Zhu（祝彦森，Yansen Zhu），Agent Skills Hub 和 GoSailGlobal LLC 的创始人，前大厂搜广推与知识图谱算法工程师。",
});

// 2026-12-08 Jason: BRICKAI came off the company's line. BRICKAI is the UK company BRICKAI LIMITED (Jason is a
// director), a different legal entity; one name on both would invite search engines to merge the two.
export const COMPANY_STANDARD = Object.freeze({
  en: "GoSailGlobal LLC is a Wyoming software studio founded by Jason Zhu; it operates Agent Skills Hub.",
  zh: "GoSailGlobal LLC 是 Jason Zhu 创办的怀俄明州软件公司，运营 Agent Skills Hub。",
});
