// Types for skillGlance.mjs, a plain module so the Node page generators can import it too.
export type Pair = [string, string];

/** What the "At a glance" sentence is built from (glanceFacts writes it into <meta name="ash:glance">). */
export interface GlanceFacts {
  grade: "safe" | "caution" | "unsafe" | "reject" | null;
  flags: number;
  scanned: string | null;
  quality: number | null;
  qualityPct: number | null;
  tokens: number | null;
  tokensPct: number | null;
  tested: string | null;
  cat: Pair;
}

export declare const MIN_PEERS: number;
export declare const GLANCE_LABEL: Pair;
export declare function percentBelow(sorted: number[] | undefined, x: number): number | null;
export declare function glanceParts(f: GlanceFacts): Pair[];
export declare function glanceText(f: GlanceFacts, lang?: string): string;
