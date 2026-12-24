import { useI18n } from "../i18n/I18nContext";
import { prerenderedGlance } from "../lib/prerenderedMeta";
import { GLANCE_LABEL, glanceText } from "../lib/skillGlance.mjs";

/** One sentence of our own numbers (scan, quality and context cost against the category, our own
 *  test), the same as the static page's (src/lib/skillGlance.mjs). Only on a direct load of the
 *  page, where the build wrote the facts; after an in-app navigation the line is not shown. */
export function SkillGlance() {
  const { lang } = useI18n();
  const facts = prerenderedGlance();
  const text = facts ? glanceText(facts, lang) : "";
  if (!text) return null;
  return (
    <p className="text-sm leading-relaxed text-gray-700 dark:text-gray-300 mb-6">
      <strong className="font-semibold text-gray-900 dark:text-gray-100">{lang === "zh" ? GLANCE_LABEL[1] : GLANCE_LABEL[0]}</strong>{" "}
      {text}
    </p>
  );
}
