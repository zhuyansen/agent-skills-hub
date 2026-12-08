// Types for pricing.mjs, a plain module so the Node page generators can import it too.
export interface UsdPricing {
  readonly proEarly: string;
  readonly proStandard: string;
  readonly fastTrack: string;
  readonly fastTrackOriginal: string;
  readonly ciGate: string;
  readonly sponsorMonthly: string;
}

export declare const USD_PRICING: UsdPricing;
export declare function zhPrice(price: string): string;
export declare const EARLY_BIRD_OPEN: boolean;
export declare const PRO_LABEL_PRICE: string;
export declare const PRO_PRICE_TEXT: Readonly<{ en: string; zh: string }>;
