// Types for projectSignals.mjs, a plain module so the Node page generators can import it too.
export declare const GAME_CHEAT_FLAG: "game_cheat_tool";
export declare const POPULARITY_FLAG: "popularity_anomaly";
export declare const MIN_STARS: number;
export declare const QUIET_DAYS: number;
export declare const ESTABLISHED_FOLLOWERS: number;
export declare const GAME_TITLES: readonly string[];
export declare const CHEAT_TERMS: readonly string[];
export declare const STRONG_CHEAT_TERMS: readonly string[];
export declare const DEFENSIVE_TERMS: readonly string[];
export declare const EVASION_TERMS: readonly string[];

/** The catalog fields the checks read; every one may be missing. */
export interface ProjectFacts {
  repo_name?: string | null;
  repo_full_name?: string | null;
  description?: string | null;
  topics?: string | readonly string[] | null;
  stars?: number | null;
  forks?: number | null;
  created_at?: string | null;
  pushed_at?: string | null;
  last_commit_at?: string | null;
  author_followers?: number | null;
  repo_status?: string | null;
}

export declare function gameCheatTerm(
  name: string | null | undefined,
  description: string | null | undefined,
  topics: string | readonly string[] | null | undefined,
): string;
export declare function popularityAnomaly(
  stars: number | null | undefined,
  forks: number | null | undefined,
  createdAt: string | null | undefined,
  pushedAt: string | null | undefined,
  authorFollowers?: number | null,
): boolean;
export declare function projectFlags(s: ProjectFacts): string[];
export declare function excludedFromRails(s: ProjectFacts): boolean;
export declare function railSafe<T extends ProjectFacts>(rows: readonly T[] | null | undefined): T[];
