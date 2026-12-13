import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useLocation } from "react-router-dom";
import { SiteHeader } from "../components/SiteHeader";
import { SiteFooter } from "../components/SiteFooter";
import { submitSkill } from "../api/client";
import { WorkflowComposeModal } from "../components/WorkflowComposeModal";
import { useI18n } from "../i18n/I18nContext";
import { CHECKOUT_LINKS, USD_PRICING } from "../lib/checkout";
import { normalizeGitHubInput } from "../lib/auditScan";
import { isCompleteEmail } from "../lib/enterpriseLead";
import { startFastTrack } from "../lib/fastTrack";
import { trackEvent } from "../lib/analytics";
import { catalogTotal } from "../lib/catalogCounts";
import { RULE_COUNT } from "../lib/howWeGradeMeta.mjs";
import { useStats } from "../hooks/useStats";
import { HomepageSponsorRail } from "../components/HomepageSponsorRails";
import { SponsorBookingCard, type SiteReach } from "../components/SponsorBookingCard";

// Reach as dated figures anyone can check (GA export of 2026-12-05, ops/ga/out/, bots excluded). They replaced
// an undated monthly-developers claim that no export backed. Update both counts and the dates together.
const VISITORS_28D: SiteReach = { site: "29,610", home: "4,444", en: "Nov 7 – Dec 5, 2026", zh: "2026 年 11 月 7 日至 12 月 5 日" };

/** Wait before leaving for Stripe so the success line paints first. */
const REDIRECT_DELAY_MS = 120;

function invalidRepoMessage(isZh: boolean): string {
  return isZh
    ? "请输入有效的 GitHub 仓库地址（支持 owner/repo 或完整链接）。"
    : "Please enter a valid GitHub repo (owner/repo or https://github.com/owner/repo).";
}

function fastTrackOkMessage(isZh: boolean, slug: string, toStripe: boolean): string {
  if (toStripe) {
    return isZh
      ? `已登记 ${slug} 加急审计，正在前往 Stripe 结账页，付款后 48 小时内发报告至邮箱。`
      : `Fast-Track queued for ${slug}. Redirecting to Stripe checkout — report arrives within 48h of payment.`;
  }
  return isZh
    ? `已收到 ${slug} 的加急审计请求(${USD_PRICING.fastTrack}),我们将尽快发 Stripe 付款链接并在 48 小时内交付报告。`
    : `Fast-Track request recorded for ${slug} (${USD_PRICING.fastTrack}). We'll send your Stripe checkout link and deliver your report within 48h.`;
}

type SubmitState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; message: string; checkoutUrl?: string }
  | { kind: "error"; message: string };

function isFastTrackLocation(hash: string, search: string): boolean {
  if (hash.toLowerCase() === "#fasttrack") return true;
  const params = new URLSearchParams(search);
  return params.get("lane")?.toLowerCase() === "fasttrack";
}

export function SubmitPage() {
  const { lang } = useI18n();
  const isZh = lang === "zh";
  const { stats } = useStats(); // the home page's count, from the same source
  const location = useLocation();
  const [repoUrl, setRepoUrl] = useState("");
  const [urlTouched, setUrlTouched] = useState(false);
  // Fast-Track is a paid add-on of the free submission (TrustMRR-style, chosen 2026-12-13), not a lane of its own.
  const [fastTrack, setFastTrack] = useState(() => isFastTrackLocation(location.hash, location.search));
  const [requesterEmail, setRequesterEmail] = useState("");
  const [submitState, setSubmitState] = useState<SubmitState>({ kind: "idle" });
  const [workflowOpen, setWorkflowOpen] = useState(false);

  // Tick the add-on & anchor scroll when arriving via /submit/#fasttrack or /submit/#sponsor
  useEffect(() => {
    if (isFastTrackLocation(location.hash, location.search)) {
      setFastTrack(true);
    } else if (location.hash === "#sponsor") {
      const el = document.getElementById("sponsor");
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [location.hash, location.search]);

  const normalizedSlug = normalizeGitHubInput(repoUrl);
  const urlValid = normalizedSlug !== null;
  const showUrlError = urlTouched && repoUrl.trim().length > 0 && !urlValid;
  const hasFastTrackStripe = CHECKOUT_LINKS.fasttrack.length > 0;
  const failMsg = isZh ? "提交失败。" : "Submission failed.";

  function toggleFastTrack(checked: boolean) {
    setFastTrack(checked);
    setSubmitState({ kind: "idle" });
    if (checked) trackEvent("fasttrack_lane_select", { ui: "checkbox" });
  }

  function clearRepo() {
    setRepoUrl("");
    setUrlTouched(false);
  }

  async function submitFastTrack(slug: string) {
    const email = requesterEmail.trim();
    if (!isCompleteEmail(email)) {
      const message = isZh ? "加急审计需要填写完整邮箱以便接收 48h 报告。" : "Please enter a complete email address for your 48h report.";
      setSubmitState({ kind: "error", message });
      return;
    }
    setSubmitState({ kind: "submitting" });
    try {
      const checkoutUrl = await startFastTrack(slug, email);
      setSubmitState({ kind: "success", checkoutUrl: checkoutUrl || undefined, message: fastTrackOkMessage(isZh, slug, Boolean(checkoutUrl)) });
      clearRepo();
      // Same-tab navigation avoids Safari / iOS / Firefox async popup blockers.
      if (checkoutUrl) window.setTimeout(() => window.location.assign(checkoutUrl), REDIRECT_DELAY_MS);
    } catch (err) {
      setSubmitState({ kind: "error", message: err instanceof Error ? err.message : failMsg });
    }
  }

  async function submitFree(slug: string) {
    setSubmitState({ kind: "submitting" });
    const okMsg = isZh ? "已提交,我们会在 24 小时内审核。" : "Submitted. We'll review within 24 hours.";
    try {
      const res = await submitSkill(`https://github.com/${slug}`);
      if (res.status !== "submitted" && res.status !== "success") {
        setSubmitState({ kind: "error", message: res.message || failMsg });
        return;
      }
      setSubmitState({ kind: "success", message: res.message || okMsg });
      clearRepo();
    } catch (err) {
      setSubmitState({ kind: "error", message: err instanceof Error ? err.message : failMsg });
    }
  }

  async function handleSkillSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitState.kind === "submitting") return;
    setUrlTouched(true);
    if (!normalizedSlug) {
      setSubmitState({ kind: "error", message: invalidRepoMessage(isZh) });
      return;
    }
    await (fastTrack ? submitFastTrack(normalizedSlug) : submitFree(normalizedSlug));
  }

  const perks = isZh
    ? ["认证徽章", "热门加权", "创作者数据", "咨询撮合"]
    : [
        "Authenticated badge",
        "Trending boost",
        "Creator analytics",
        "Consulting leads",
      ];

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex flex-col">
      <Helmet>
        <title>
          {isZh
            ? "提交到 Hub — AgentSkillsHub"
            : "Submit to the Hub — AgentSkillsHub"}
        </title>
        <meta
          name="description"
          content={
            isZh
              ? "提交 Skill、编排 Workflow,或申请 Verified Creator。向 AgentSkillsHub 目录贡献的三种方式。"
              : "Submit a Skill, compose a Workflow, or apply for Verified Creator. Three ways to contribute to the AgentSkillsHub directory."
          }
        />
        <link rel="canonical" href="https://agentskillshub.top/submit/" />
      </Helmet>
      <SiteHeader />

      <div className="flex-grow w-full max-w-[1680px] mx-auto flex justify-center gap-4 px-4 pt-4 pb-12">
        <HomepageSponsorRail side="left" />
        <main className="min-w-0 flex-1 max-w-3xl py-2 sm:py-4">
        {/* Hero */}
        <header className="text-center mb-8">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-gray-900 dark:text-white mb-2">
            {isZh ? "提交到 AgentSkillsHub" : "Submit to AgentSkillsHub"}
          </h1>
          <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300">
            {isZh
              ? "提交你的 Skill / MCP，或预订首页双侧边栏赞助位（左右实时预览）。"
              : "List your Skill or MCP server, expedite a 48h security audit, or book a homepage rail slot."}
          </p>
        </header>

        {/* Cards */}
        <div className="space-y-5">
          {/* Card 1 — Submit a Skill */}
          <article className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-6 sm:p-8 hover:border-indigo-500 hover:shadow-md hover:-translate-y-0.5 transition-all">
            <div className="flex gap-5">
              <div className="flex-none w-12 h-12 bg-indigo-50 dark:bg-indigo-950/40 rounded-lg flex items-center justify-center">
                <svg
                  className="w-6 h-6 text-indigo-600 dark:text-indigo-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 4v16m8-8H4"
                  />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                  {isZh ? "提交一个 Skill" : "Submit a Skill"}
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-300 mb-4 leading-relaxed">
                  {isZh
                    ? "发现或做了一个不错的 Claude Skill、MCP server 或 Codex Skill?贴上 GitHub 链接 —— 免费排队收录,也可勾选加急,48 小时输出完整安全审计与实测结论。"
                    : "Found or built a great Claude Skill, MCP server, or Codex Skill? Paste the GitHub URL — queue for free indexing, or tick Fast-Track for a 48h priority security review."}
                </p>

                <form onSubmit={handleSkillSubmit} className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      inputMode="url"
                      value={repoUrl}
                      onChange={(e) => setRepoUrl(e.target.value)}
                      onBlur={() => setUrlTouched(true)}
                      placeholder="owner/repo or https://github.com/owner/repo"
                      className={`flex-1 px-4 py-2.5 bg-white dark:bg-gray-950 border rounded-lg text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-indigo-600/20 outline-none transition-all ${
                        showUrlError
                          ? "border-red-400 focus:border-red-500"
                          : "border-gray-200 dark:border-gray-800 focus:border-indigo-600"
                      }`}
                    />
                    {!fastTrack && (
                      <button
                        type="submit"
                        disabled={submitState.kind === "submitting"}
                        className="px-6 py-2.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-60"
                      >
                        {submitState.kind === "submitting"
                          ? isZh
                            ? "提交中…"
                            : "Submitting…"
                          : isZh
                            ? "免费提交"
                            : "Submit free"}
                      </button>
                    )}
                  </div>

                  {/* Fast-Track: a paid add-on ticked inside the free submission, no longer a separate lane */}
                  <label
                    id="fasttrack"
                    className={`scroll-mt-24 flex items-start gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                      fastTrack
                        ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40"
                        : "border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={fastTrack}
                      onChange={(e) => toggleFastTrack(e.target.checked)}
                      className="mt-0.5 h-4 w-4 flex-none accent-indigo-600 cursor-pointer"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center justify-between gap-2 text-sm font-semibold text-gray-900 dark:text-white">
                        <span>{isZh ? "加急安全初审" : "Add a Fast-Track Review"}</span>
                        <span className="flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                          <span className="line-through font-normal text-gray-400 dark:text-gray-500">
                            {USD_PRICING.fastTrackOriginal}
                          </span>
                          <span>{USD_PRICING.fastTrack} · 48h</span>
                        </span>
                      </span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {isZh
                          ? "优先收录评估 + 44 规则报告 + 实测卡片（不卖评分）"
                          : "48h priority admission + 44-rule report + verdict card (scores stay objective)"}
                      </span>
                    </span>
                  </label>

                  {fastTrack && (
                    <div
                      className="p-3.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="email"
                          required
                          value={requesterEmail}
                          onChange={(e) => setRequesterEmail(e.target.value)}
                          placeholder={
                            isZh
                              ? "接收 48h 审计报告的邮箱 *"
                              : "Email for your 48h review report *"
                          }
                          className="flex-1 px-3.5 py-2 bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-sm text-gray-900 dark:text-white placeholder-gray-400"
                        />
                        <button
                          type="submit"
                          disabled={submitState.kind === "submitting"}
                          className="px-5 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-60"
                        >
                          {submitState.kind === "submitting"
                            ? "…"
                            : hasFastTrackStripe
                              ? isZh
                                ? `支付 ${USD_PRICING.fastTrack} 加急审核 →`
                                : `Pay ${USD_PRICING.fastTrack} & Expedite →`
                              : isZh
                                ? `申请加急审核 (${USD_PRICING.fastTrack}) →`
                                : `Request Fast-Track (${USD_PRICING.fastTrack}) →`}
                        </button>
                      </div>
                      <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">
                        {isZh
                          ? "原则声明：付费仅用于缩短排队与 48h 实测交付速度，绝不出售高分或掩盖安全标记；若触发规则仍如实标注 CAUTION / UNSAFE 并附修复建议。"
                          : "Neutrality pledge: Fast-Track expedites queue turnaround only. Scores and safety grades (SAFE / CAUTION / UNSAFE) are never for sale; any triggered flags are reported transparently with remediation notes."}
                      </p>
                    </div>
                  )}
                </form>

                {showUrlError && (
                  <p className="text-xs text-red-500 mt-2">
                    {isZh
                      ? "请输入有效的 GitHub 仓库地址（支持 owner/repo 或 https://github.com/owner/repo）"
                      : "Please enter a valid GitHub repo (owner/repo or https://github.com/owner/repo)"}
                  </p>
                )}
                {submitState.kind === "success" && (
                  <div className="mt-2.5 space-y-2">
                    <p className="text-xs text-emerald-600 dark:text-emerald-400">
                      ✓ {submitState.message}
                    </p>
                    {submitState.checkoutUrl && (
                      <a
                        href={submitState.checkoutUrl}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
                      >
                        {isZh ? "立即前往 Stripe 结账 →" : "Continue to Stripe Checkout →"}
                      </a>
                    )}
                  </div>
                )}
                {submitState.kind === "error" && (
                  <p className="text-xs text-red-500 mt-2">
                    {submitState.message}
                  </p>
                )}
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-3">
                  {isZh
                    ? "收录要求:README、许可证、≥10 stars 或 有活跃提交"
                    : "Inclusion requires: README, license, ≥10 stars OR active commits"}
                </p>
              </div>
            </div>
          </article>

          {/* Where your listing will be seen (mcp.so/submit trust strip) */}
          <section className="rounded-xl border border-gray-200 dark:border-white/[0.08] bg-white/80 dark:bg-gray-900/70 p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
              {isZh ? "你的项目将展示在哪里" : "Where your listing will be seen"}
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
              {isZh
                ? `面向真实 AI Agent / Claude Code / MCP 开发者检索与安全选型流量，每 8 小时全量同步。访客数来自 Google Analytics，已剔除机器流量，统计 ${VISITORS_28D.zh}。`
                : `High-intent Claude Code, Codex, and MCP developers vetting tools before install — refreshed every 8 hours. Visitors: Google Analytics, bots excluded, ${VISITORS_28D.en}.`}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { value: catalogTotal(stats?.total_skills).toLocaleString("en-US"), label: isZh ? "已索引工具" : "Skills Indexed" },
                { value: VISITORS_28D.site, label: isZh ? "28 天访客" : "Visitors in 28 Days" },
                { value: String(RULE_COUNT), label: isZh ? "静态安全规则" : "Security Rules" },
                { value: "8h", label: isZh ? "同步刷新周期" : "Refresh Cadence" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border border-gray-100 dark:border-white/[0.06] bg-gray-50/80 dark:bg-white/[0.025] px-3 py-3 text-center"
                >
                  <div className="text-lg font-extrabold tracking-tight text-indigo-600 dark:text-indigo-400">
                    {stat.value}
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Card 1.5 — Homepage Side-Rail Sponsor: pay first, details after (TrustMRR-style) */}
          <SponsorBookingCard reach={VISITORS_28D} />

          {/* Card 2 — Submit a Workflow */}
          <article className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-6 sm:p-8 hover:border-indigo-500 hover:shadow-md hover:-translate-y-0.5 transition-all">
            <div className="flex gap-5">
              <div className="flex-none w-12 h-12 bg-indigo-50 dark:bg-indigo-950/40 rounded-lg flex items-center justify-center">
                <svg
                  className="w-6 h-6 text-indigo-600 dark:text-indigo-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 6h16M4 12h16m-7 6h7"
                  />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                  {isZh ? "提交一个 Workflow" : "Submit a Workflow"}
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-300 mb-5 leading-relaxed">
                  {isZh
                    ? "做了一套多 skill 协作的 agent 工作流?写清步骤、用到的工具和场景。我们会挑选优秀的工作流在站内精选展示。"
                    : "Built a multi-skill agent workflow? Document the steps, the tools, and the use case. We feature the best ones on the site."}
                </p>
                <button
                  type="button"
                  onClick={() => setWorkflowOpen(true)}
                  className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  {isZh ? "编排 Workflow →" : "Compose Workflow →"}
                </button>
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-3">
                  {isZh
                    ? "多步表单,约 5 分钟完成。"
                    : "Multi-step form. ~5 minutes to complete."}
                </p>
              </div>
            </div>
          </article>

          {/* Card 3 — Verified Creator */}
          <article className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-6 sm:p-8 hover:border-indigo-500 hover:shadow-md hover:-translate-y-0.5 transition-all">
            <div className="flex gap-5">
              <div className="flex-none w-12 h-12 bg-indigo-50 dark:bg-indigo-950/40 rounded-lg flex items-center justify-center">
                <svg
                  className="w-6 h-6 text-indigo-600 dark:text-indigo-400"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M12 2L4 6v6c0 5.55 3.84 10.74 8 12 4.16-1.26 8-6.45 8-12V6l-8-4zm-1.4 14.6L6 12l1.4-1.4 3.2 3.2 6.2-6.2L18.2 9l-7.6 7.6z" />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start mb-2 gap-3">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {isZh
                      ? "申请 Verified Creator"
                      : "Apply for Verified Creator"}
                  </h2>
                  <span className="text-xs text-gray-400 dark:text-gray-500 whitespace-nowrap pt-1">
                    {isZh ? "5 天内审核" : "Reviewed within 5 days"}
                  </span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-300 mb-5 leading-relaxed">
                  {isZh
                    ? "为严肃的 Skill 作者而设。获得认证徽章、热门加权、创作者数据,以及咨询撮合。"
                    : "For serious Skill authors. Get a verified badge, trending boost, creator analytics, and consulting matchmaking."}
                </p>
                <div className="grid grid-cols-2 gap-y-2 gap-x-5 mb-5">
                  {perks.map((perk) => (
                    <div key={perk} className="flex items-center gap-2 text-sm">
                      <svg
                        className="w-4 h-4 text-emerald-500 flex-none"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fillRule="evenodd"
                          d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                          clipRule="evenodd"
                        />
                      </svg>
                      <span className="text-gray-700 dark:text-gray-300">
                        {perk}
                      </span>
                    </div>
                  ))}
                </div>
                <Link
                  to="/verified-creator/apply/"
                  className="inline-block px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  {isZh ? "开始申请 →" : "Start Application →"}
                </Link>
              </div>
            </div>
          </article>
        </div>

        {/* Bottom — Enterprise banner */}
        <section className="mt-10 bg-gray-100 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex-none w-10 h-10 bg-gray-200 dark:bg-gray-800 rounded-lg flex items-center justify-center">
              <svg
                className="w-5 h-5 text-gray-600 dark:text-gray-400"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                />
              </svg>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                {isZh ? "需要企业级视角?" : "Need an enterprise-grade view?"}
              </h3>
              <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                {isZh
                  ? "安全审计、SBOM、合规标签、私有镜像。为法务与技术决策者而建。"
                  : "Security audits, SBOM, compliance tags, private mirrors. Built for legal and tech decision-makers."}
              </p>
            </div>
          </div>
          <Link
            to="/enterprise/"
            className="flex-none px-4 py-2 border border-gray-300 dark:border-gray-700 hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-400 text-sm font-medium text-gray-700 dark:text-gray-300 rounded-lg transition-colors text-center"
          >
            {isZh ? "查看企业版 →" : "See Enterprise →"}
          </Link>
        </section>
        </main>
        <HomepageSponsorRail side="right" />
      </div>

      <SiteFooter />

      {workflowOpen && (
        <WorkflowComposeModal onClose={() => setWorkflowOpen(false)} />
      )}
    </div>
  );
}
