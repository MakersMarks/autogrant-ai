export type ListingQualityInput = {
  title?: string | null | undefined;
  url?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  portalUrl?: string | null | undefined;
  portal_url?: string | null | undefined;
  directApplyUrl?: string | null | undefined;
  direct_apply_url?: string | null | undefined;
  officialApplicationUrl?: string | null | undefined;
  official_application_url?: string | null | undefined;
};

export declare const LISTING_QUALITY_URL_KEYS: readonly string[];
export declare function isJunkListingTitle(title: string | null | undefined): boolean;
export declare function isJunkListingUrl(url: string | null | undefined): boolean;
export declare function isJunkGrantListing(input: ListingQualityInput): boolean;
export declare function isArticlePath(url: string | null | undefined): boolean;
export declare function isJunkProgramPage(
  url: string | null | undefined,
  title?: string,
): boolean;
