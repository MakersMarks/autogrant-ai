/**
 * The app's typed entry point to the shared junk-listing filter. The rules
 * live in supabase/functions/_shared/listing-quality.mjs so the feed and the
 * crawlers always reject the same pages.
 */
export {
  isArticlePath,
  isHistoricalSpendListing,
  isJunkGrantListing,
  isJunkListingFunder,
  isJunkListingTitle,
  isJunkListingUrl,
  type HistoricalSpendInput,
  type ListingQualityInput,
} from "../../../supabase/functions/_shared/listing-quality.mjs";
