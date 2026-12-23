import { Link } from "react-router-dom";
import { useI18n } from "../i18n/I18nContext";
import { prerenderedRelated } from "../lib/prerenderedMeta";

const TITLE = { en: "Alternatives", zh: "替代品" } as const;

const formatStars = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** The topic-matched alternatives the static page lists (findAlternatives in
 *  scripts/generate-skill-pages.mjs). Until 12-23 the React page, the one Google indexes, showed
 *  the biggest repositories of the same category with their own descriptions instead: the same
 *  few names on thousands of pages, unrelated to the page's topic. Only on a direct load of the
 *  page; after an in-app navigation the list is not known and the block is not shown. */
export function SkillAlternatives() {
  const { lang } = useI18n();
  const { alts } = prerenderedRelated();
  if (!alts.length) return null;
  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5 mb-6">
      <h3 className="text-xs font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-3">
        {lang === "zh" ? TITLE.zh : TITLE.en}
      </h3>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
        {alts.map(([slug, name, stars]) => (
          <li key={slug} className="text-sm">
            <Link to={`/skill/${slug}/`} className="text-indigo-600 dark:text-indigo-400 hover:underline">
              {name}
            </Link>
            <span className="text-xs text-gray-400 dark:text-gray-500"> ⭐ {formatStars(stars)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
