/**
 * Nebraska: the Department of Economic Development lists every program by
 * category, each with its own page. Community-only programs are kept out by the
 * index filters (a business cannot apply to a county block grant).
 */
import { crawlState } from "./index-list.mjs";

export const STATE = {
  code: "NE",
  name: "Nebraska",
  portalName: "Nebraska Department of Economic Development",
  listUrls: ["https://opportunity.nebraska.gov/programs/"],
  /** Block grants and civic financing sit in the same index and exclude businesses. */
  excludeTitle:
    /^(?:Incentives|Programs)\b|\b(?:CDBG|Civic and Community Center|Community Development (?:Assistance|Block Grant)|Business Retention|Site and Building Development Fund|Multi-Purpose Community Facilities|Nebraska Seed Investment|Federally Qualified Health Centers)\b|\bEDA\b/i,
};

export const crawl = (options) => crawlState({ ...STATE, listUrl: STATE.listUrls[0] }, options);
