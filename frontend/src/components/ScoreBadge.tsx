import { QUALITY_TIERS, SCORE_TIERS, tierOf, type Tier } from "../lib/scoreTiers.mjs";

interface Props {
  score: number;
  size?: "sm" | "md" | "lg";
  showTier?: boolean;
}

// Tiers re-cut for the ×1.42 composite rescale (2026-07-03): the raw sum
// empirically topped out ~67, so the old S≥80 tier was unreachable dead code.
// On the new scale (ceiling ≈95): S = the handful of all-time best, A = the
// genuine top tier, B = solid, C = average. The cut-offs live in lib/scoreTiers.mjs.
const TIER_BADGE: Record<Tier, string> = {
  S: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
  A: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/60",
  B: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
  C: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/60",
  D: "bg-gray-50 text-gray-600 border-gray-200 dark:bg-gray-800/80 dark:text-gray-300 dark:border-gray-700",
};
const TIER_TEXT: Record<Tier, string> = {
  S: "text-emerald-600 dark:text-emerald-400",
  A: "text-blue-600 dark:text-blue-400",
  B: "text-amber-600 dark:text-amber-400",
  C: "text-orange-600 dark:text-orange-400",
  D: "text-gray-500 dark:text-gray-400",
};

/** Badge colours of a composite Score. */
function getScoreColor(score: number): string {
  return TIER_BADGE[tierOf(score, SCORE_TIERS)];
}

/** The composite Score's letter. */
function getTier(score: number): Tier {
  return tierOf(score, SCORE_TIERS);
}

/** The Quality Score's letter: the tiers the Quality Grade filter selects. */
function getQualityTier(quality: number): Tier {
  return tierOf(quality, QUALITY_TIERS);
}

/** A letter's badge colours, whichever number it grades: an S chip looks like an S badge. */
function getTierBadgeColor(tier: Tier): string {
  return TIER_BADGE[tier];
}

function getTierColor(score: number): string {
  return TIER_TEXT[tierOf(score, SCORE_TIERS)];
}

export function ScoreBadge({ score, size = "md", showTier = false }: Props) {
  const color = getScoreColor(score);

  if (showTier) {
    const tier = getTier(score);
    // Compact: score number on top, tier letter below, all inside one unified element
    const w = size === "sm" ? "w-10" : size === "lg" ? "w-14" : "w-12";
    const h = size === "sm" ? "h-12" : size === "lg" ? "h-18" : "h-16";
    return (
      <div
        className={`${w} ${h} ${color} border rounded-xl flex flex-col items-center justify-center shrink-0`}
      >
        <span
          className={`${size === "sm" ? "text-sm" : size === "lg" ? "text-xl" : "text-lg"} font-bold leading-none`}
        >
          {score.toFixed(0)}
        </span>
        <span
          className={`${size === "sm" ? "text-[9px]" : size === "lg" ? "text-xs" : "text-[10px]"} font-bold opacity-60 leading-none mt-0.5`}
        >
          {tier}
        </span>
      </div>
    );
  }

  const sizeClass = size === "sm" ? "w-10 h-10 text-sm" : "w-12 h-12 text-base";
  return (
    <div
      className={`${sizeClass} ${color} border rounded-xl flex items-center justify-center font-bold shrink-0`}
    >
      {score.toFixed(0)}
    </div>
  );
}

/** Compact quality badge for card/table use. Shows the actual 0-100 quality
 *  score (not just a tier letter) — the plan calls for a visible number, and a
 *  precise "Q 92" reads as a stronger trust signal than "Q:A". */
export function QualityBadge({ score }: { score: number }) {
  if (!score || score <= 0) return null;
  const color = getScoreColor(score);
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded ${color}`}
      title={`Quality score: ${Math.round(score)}/100`}
    >
      <span className="opacity-60">Q</span>
      {Math.round(score)}
    </span>
  );
}

export { getTier, getQualityTier, getTierBadgeColor, getTierColor, getScoreColor };
