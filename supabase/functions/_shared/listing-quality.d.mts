export type ListingQualityInput = {
  title?: string | null | undefined;
  funder?: string | null | undefined;
  funderName?: string | null | undefined;
  funder_name?: string | null | undefined;
  url?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  portalUrl?: string | null | undefined;
  portal_url?: string | null | undefined;
  directApplyUrl?: string | null | undefined;
  direct_apply_url?: string | null | undefined;
  officialApplicationUrl?: string | null | undefined;
  official_application_url?: string | null | undefined;
};

export type HistoricalSpendInput = {
  title?: string | null | undefined;
  summary?: string | null | undefined;
  summary_text?: string | null | undefined;
  summaryText?: string | null | undefined;
  source_system?: string | null | undefined;
  sourceSystem?: string | null | undefined;
};

export declare const LISTING_QUALITY_URL_KEYS: readonly string[];
export declare function isHistoricalSpendListing(input: HistoricalSpendInput): boolean;
export declare function isJunkListingTitle(title: string | null | undefined): boolean;
export declare function isJunkListingFunder(funder: string | null | undefined): boolean;
export declare function isJunkListingUrl(url: string | null | undefined): boolean;
export declare function isJunkGrantListing(input: ListingQualityInput): boolean;
export declare function isArticlePath(url: string | null | undefined): boolean;
export declare function isJunkProgramPage(
  url: string | null | undefined,
  title?: string,
  funder?: string,
): boolean;
