/**
 * Which creator pages (/author/<name>/, /organization/<name>/) left the index on 2026-12-24.
 *
 * Jason, 12-24: 「/author/ 和 /organization/ 里改版前 3 个月零展示的页 noindex」「砍掉」. Of the 231
 * creator pages that were indexable that day, 148 had no Search Console impression from 09-05 to
 * 12-04, the three months before the December drop. 126 of them are listed in
 * creator-no-demand.json. The other 22 stay indexable: 10 entered the catalog too late in the
 * window to be judged (or their age could not be read), 9 drew impressions from 12-05 to 12-22,
 * and 3 are a curated Master or organisation, whose page a person wrote.
 *
 * It is a list of names, not a rule over all pages: a creator who qualifies for a page later is
 * not on it and starts indexable (ops rule since 2026-12-10: never noindex a page at birth).
 * The pages stay live and linked; only the robots tag changes (generate-author-pages.mjs).
 */
import { readFileSync } from "node:fs";

const NO_DEMAND = new Set(JSON.parse(readFileSync(new URL("./creator-no-demand.json", import.meta.url), "utf8")).names);

/** Whether this creator's page was taken out of the index on 2026-12-24. Names compare without case. */
export function creatorWithdrawn(name) {
  return NO_DEMAND.has(String(name ?? "").toLowerCase());
}

/** How many creators are on the list (for the build log). */
export const WITHDRAWN_CREATORS = NO_DEMAND.size;
