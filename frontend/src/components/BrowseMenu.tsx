import { useState } from "react";
import { Link } from "react-router-dom";
import browseExplorer from "../data/browseExplorer.json";
import { useStats } from "../hooks/useStats";
import { useI18n } from "../i18n/I18nContext";

type ExplorerItem = {
  id: string;
  titleEn: string;
  titleZh: string;
  descEn: string;
  descZh: string;
  href: string;
  icon: string;
  tone: string;
  badgeEn?: string;
  badgeZh?: string;
  categorySlug?: string;
  isStatic: boolean;
};

type ExplorerTab = {
  id: string;
  labelEn: string;
  labelZh: string;
  items: ExplorerItem[];
};

const TABS = browseExplorer.tabs as ExplorerTab[];

const TONE_CLASS: Record<string, string> = {
  rose: "bg-rose-500/12 text-rose-600 dark:text-rose-400",
  amber: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  sky: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
  violet: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  indigo: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
  emerald: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  teal: "bg-teal-500/12 text-teal-600 dark:text-teal-400",
  orange: "bg-orange-500/12 text-orange-600 dark:text-orange-400",
};

const ICON_PATHS: Record<string, string> = {
  video: "M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z",
  slides: "M4 5h16a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zm4 14l4-3 4 3",
  browser: "M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zm0 3h18",
  shield: "M12 3l7 4v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V7l7-4z",
  book: "M12 6.5a8.5 8.5 0 00-7-2v12a8.5 8.5 0 017 2m0-12a8.5 8.5 0 017-2v12a8.5 8.5 0 00-7 2m0-12v12",
  code: "M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zm6 12l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9L18 15z",
  chart: "M4 19h16M7 16V9m5 7V5m5 11v-4",
  creator: "M15 10l4-2v8l-4-2M5 17h8a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2z",
  founder: "M13 10V3L4 14h7v7l9-11h-7z",
  designer: "M15.232 5.232l3.536 3.536M4 20h4.5L19 9.5 14.5 5 4 15.5V20z",
  researcher: "M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z",
  megaphone: "M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z",
  cpu: "M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z",
  film: "M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z",
  image: "M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z",
  cube: "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4",
  pen: "M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z",
  terminal: "M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  bolt: "M13 10V3L4 14h7v7l9-11h-7z",
  plug: "M9 3v5m6-5v5M7 8h10v3a5 5 0 01-10 0V8zm5 8v5",
  wrench: "M14.7 6.3a4 4 0 00-5.4 5.4l-5.3 5.3a1.5 1.5 0 002.1 2.1l5.3-5.3a4 4 0 005.4-5.4l-2.2 2.2-2.1-2.1 2.2-2.2z",
  layers: "M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  grid: "M4 5a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm9 0a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1h-5a1 1 0 01-1-1V5zM4 14a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1H5a1 1 0 01-1-1v-5zm9 0a1 1 0 011-1h5a1 1 0 011 1v5a1 1 0 01-1 1h-5a1 1 0 01-1-1v-5z",
};

export function BrowseMenu() {
  const { lang } = useI18n();
  const isZh = lang === "zh";
  const [open, setOpen] = useState(false);

  return (
    <div
      className="relative hidden lg:block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 px-2.5 py-1 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-lg transition-colors font-medium cursor-pointer"
        aria-haspopup="true"
        aria-expanded={open}
      >
        {isZh ? "浏览" : "Browse"}
        <svg
          className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </button>

      {open && <BrowsePanel isZh={isZh} onPick={() => setOpen(false)} />}
    </div>
  );
}

// Mounted only while the menu is open, so the category counts are fetched on
// first open, not on every page load. Every page carries this header, and the
// crawlers that make most page loads never open it, yet each of their cold
// loads pulled the whole landing payload (~20 KB gzipped) for it (2026-10-16).
function BrowsePanel({ isZh, onPick }: { isZh: boolean; onPick: () => void }) {
  const { categories } = useStats();
  const [activeTabId, setActiveTabId] = useState<string>("role");
  const activeTab = TABS.find((t) => t.id === activeTabId) ?? TABS[0];
  const counts = new Map(categories.map((c) => [c.name, c.count]));

  return (
    <div className="absolute left-0 top-full pt-2 z-50">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700/80 p-2.5 w-[660px] flex gap-2.5">
        {/* Left 4-tab rail */}
        <div
          className="w-40 shrink-0 bg-gray-100/80 dark:bg-gray-800/70 rounded-xl p-1.5 flex flex-col gap-1"
          role="tablist"
          aria-label={isZh ? "浏览维度" : "Browse dimensions"}
        >
          {TABS.map((tab) => {
            const active = tab.id === activeTab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onMouseEnter={() => setActiveTabId(tab.id)}
                onClick={() => setActiveTabId(tab.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                  active
                    ? "bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-sm ring-1 ring-gray-200/80 dark:ring-gray-700"
                    : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200"
                }`}
              >
                <span>{isZh ? tab.labelZh : tab.labelEn}</span>
                <svg
                  className={`w-3.5 h-3.5 transition-opacity ${active ? "opacity-90" : "opacity-40"}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              </button>
            );
          })}
        </div>

        {/* Right 2-column card stage */}
        <div className="flex-1 bg-gray-50/80 dark:bg-gray-800/40 rounded-xl p-2.5 flex flex-col justify-between gap-2.5">
          <div className="grid grid-cols-2 gap-2" role="tabpanel">
            {activeTab.items.map((item) => {
              const count = item.categorySlug ? counts.get(item.categorySlug) : undefined;
              const badge = item.badgeEn ? (isZh ? item.badgeZh ?? item.badgeEn : item.badgeEn) : null;
              const content = (
                <>
                  <span
                    className={`w-8 h-8 rounded-lg shrink-0 inline-flex items-center justify-center ${
                      TONE_CLASS[item.tone] ?? TONE_CLASS.indigo
                    }`}
                    aria-hidden="true"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.8}
                        d={ICON_PATHS[item.icon] ?? ICON_PATHS.sparkle}
                      />
                    </svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="text-[13px] font-semibold text-gray-800 dark:text-gray-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate">
                        {isZh ? item.titleZh : item.titleEn}
                      </span>
                      {badge && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 shrink-0">
                          {badge}
                        </span>
                      )}
                      {!badge && typeof count === "number" && (
                        <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500 tabular-nums shrink-0">
                          {count.toLocaleString()}
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                      {isZh ? item.descZh : item.descEn}
                    </span>
                  </span>
                </>
              );

              const cls =
                "group flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-white dark:bg-gray-900/90 border border-gray-200/80 dark:border-gray-700/70 hover:border-indigo-400 dark:hover:border-indigo-500/70 hover:shadow-sm transition-all";

              return item.isStatic ? (
                <a key={item.id} href={item.href} onClick={onPick} className={cls}>
                  {content}
                </a>
              ) : (
                <Link key={item.id} to={item.href} onClick={onPick} className={cls}>
                  {content}
                </Link>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-200/70 dark:border-gray-700/60">
            <a
              href="/for/"
              onClick={onPick}
              className="text-xs font-medium text-gray-600 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            >
              {isZh ? "4 套安全角色套装 →" : "4 verified Role Stacks →"}
            </a>
            <a
              href="/browse/"
              onClick={onPick}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
            >
              {isZh ? "浏览全部 Skills →" : "Browse all Skills →"}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
