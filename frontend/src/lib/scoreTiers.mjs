/**
 * Letter tiers, from one table per number. The composite Score (the ranking index) was rescaled
 * ×1.42 on 2026-07-03 and its badge tiers re-cut; the Quality Score is a measurement and kept its
 * cut-offs (CONTEXT.md). So the S on a Score badge (90+) is not the S of the Quality Grade filter
 * (quality 80+). Until 2026-12-05 the filter's labels were typed by hand and the table's quality
 * letter used the Score cut-offs, so a quality-70 row showed B under the filter's A.
 */

export const TIER_LETTERS = ["S", "A", "B", "C", "D"];

/** The composite Score: ScoreBadge's letters and colours. */
export const SCORE_TIERS = Object.freeze({ S: 90, A: 80, B: 60, C: 40 });
/** The Quality Score: the Quality Grade filter and the quality letter in the table. */
export const QUALITY_TIERS = Object.freeze({ S: 80, A: 65, B: 50, C: 35 });

const tierAbove = (tier) => (tier === "S" ? null : TIER_LETTERS[TIER_LETTERS.indexOf(tier) - 1]);

export function tierOf(value, floors) {
  return TIER_LETTERS.find((tier) => tier === "D" || value >= floors[tier]);
}

/** What a tier covers, as the filter shows it: "≥80", "65–79", "<35". */
export function tierRange(tier, floors) {
  const above = tierAbove(tier);
  if (!above) return `≥${floors.S}`;
  if (tier === "D") return `<${floors.C}`;
  return `${floors[tier]}–${floors[above] - 1}`;
}

/** The PostgREST condition that selects `tier` on `column`. */
export function tierCondition(tier, floors, column) {
  const above = tierAbove(tier);
  if (!above) return `${column}.gte.${floors.S}`;
  if (tier === "D") return `${column}.lt.${floors.C}`;
  return `and(${column}.gte.${floors[tier]},${column}.lt.${floors[above]})`;
}
