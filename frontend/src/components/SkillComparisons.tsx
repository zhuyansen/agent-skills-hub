import { useI18n } from "../i18n/I18nContext";
import { comparisonsForRepo } from "../data/comparisonLinks.mjs";

interface Props {
  repoFullName: string;
}

/** Head-to-head /compare/<slug>/ links for skills that appear in our comparison pages. */
export function SkillComparisons({ repoFullName }: Props) {
  const { lang } = useI18n();
  const pairs = comparisonsForRepo(repoFullName);
  if (!pairs.length) return null;
  const zh = lang === "zh";

  return (
    <section className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5 mb-6">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
          {zh ? "正面对比评测" : "Head-to-Head Comparisons"}
        </h2>
        <a
          href="/compare/"
          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          {zh ? "全部对比 →" : "All comparisons →"}
        </a>
      </div>
      <div className="flex flex-wrap gap-2">
        {pairs.map((p) => (
          <a
            key={p.slug}
            href={`/compare/${p.slug}/`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
          >
            <span>{zh ? p.labelZh : p.labelEn}</span>
            <span aria-hidden="true">→</span>
          </a>
        ))}
      </div>
    </section>
  );
}
