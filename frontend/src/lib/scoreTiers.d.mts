// Types for scoreTiers.mjs, a plain module so the Node tests can import it too.
export type Tier = "S" | "A" | "B" | "C" | "D";
export type TierFloors = Readonly<Record<Exclude<Tier, "D">, number>>;
export declare const TIER_LETTERS: readonly Tier[];
export declare const SCORE_TIERS: TierFloors;
export declare const QUALITY_TIERS: TierFloors;
export declare function tierOf(value: number, floors: TierFloors): Tier;
export declare function tierRange(tier: Tier, floors: TierFloors): string;
export declare function tierCondition(tier: Tier, floors: TierFloors, column: string): string;
