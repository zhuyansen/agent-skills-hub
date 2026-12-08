/**
 * Redirect stubs for tests that are a section of another /best/ page, not a page of their own (run.page in
 * scenario-runs.json). Their key reads like a page: /best/anti-slop-ui/ was a 404 on 2026-12-05 while the
 * interface test sat at /best/anti-slop/#test-results-ui. generate-static-pages.mjs writes one stub per key
 * and language, pointing at the section, the same way it handles renamed /best/ pages.
 */
import { allRuns } from "./scenario-runs.mjs";

/** [{ path, to }]: /best/<key>/ and /best/<key>/zh/ to the section on the page that shows the test. */
export function sectionRedirects(runs = allRuns()) {
  return Object.entries(runs)
    .filter(([key, run]) => run.page && run.page !== key)
    .flatMap(([key, run]) => {
      const anchor = `#${run.anchor || "test-results"}`;
      return [
        { path: `best/${key}`, to: `/best/${run.page}/${anchor}` },
        { path: `best/${key}/zh`, to: `/best/${run.page}/zh/${anchor}` },
      ];
    });
}
