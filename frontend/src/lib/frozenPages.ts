// Target pages of the brand questions in the GIGALinks test (ops/geo/questions.json;
// treated and control groups in ops/geo/experiments.json). Nothing on them changes
// before the 2027-01-01 read-out, so shared chrome guards new links behind this check.
export const FROZEN_UNTIL_2027 = new Set([
  "/",
  "/zh/",
  "/analyzer/",
  "/how-we-grade/",
  "/agent-skills-directories/",
]);

export function isFrozenSpaPath(pathname: string): boolean {
  return FROZEN_UNTIL_2027.has(pathname.replace(/\/?$/, "/"));
}
