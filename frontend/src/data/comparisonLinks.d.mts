export interface ComparisonLinkItem {
  slug: string;
  a: string;
  b: string;
  labelEn: string;
  labelZh: string;
  categories: string[];
  guideSlugs: string[];
}

export declare const COMPARISON_LINKS: ComparisonLinkItem[];
export declare const FOOTER_COMPARISON_SLUGS: string[];
export declare const FOOTER_COMPARISON_LINKS: ComparisonLinkItem[];
export declare function comparisonsForRepo(repoFullName: string | null | undefined): ComparisonLinkItem[];
export declare function comparisonsForCategory(catSlug: string | null | undefined): ComparisonLinkItem[];
export declare function guideSlugsForComparison(slug: string | null | undefined): string[];
