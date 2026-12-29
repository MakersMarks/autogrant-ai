/**
 * North Carolina: the Department of Commerce publishes one server-rendered
 * grants and incentives index. Program cards link to their own pages, so the
 * shared index crawler reads them with the Tennessee page parser.
 *
 * Section pages, document lists, housing and film grants, and public
 * infrastructure programs sit in the same index. They are skipped because a
 * small business cannot use them.
 */
import { crawlState } from "./index-list.mjs";

export const STATE = {
  code: "NC",
  name: "North Carolina",
  portalName: "North Carolina Department of Commerce",
  listUrls: ["https://www.nccommerce.com/grants-incentives"],
  excludeTitle:
    /^(?:Grants & Incentives|Competitive Incentives|Grants Management Documents)$|\b(?:Community Housing Grants|Film Industry Grants|Infrastructure\s*-\s*State\/Rural Grants|Rail Industrial Access Program|Job Development Investment Grant)\b/i,
};

export async function crawl(options) {
  const outcome = await crawlState({ ...STATE, listUrl: STATE.listUrls[0] }, options);
  return {
    ...outcome,
    // Two cards say "Details about ..."; keep the program name as the card title.
    listings: outcome.listings.map((listing) => ({
      ...listing,
      title: listing.title.replace(/^Details about (?:the )?/i, ""),
    })),
  };
}
