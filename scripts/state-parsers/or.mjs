/**
 * Oregon: Business Oregon publishes one server-rendered program index, and each
 * program has its own page stating the deadline and award cap. Loans and
 * repayable awards on the index are dropped by the shared repayable policy.
 */
import { crawlState } from "./index-list.mjs";

export const STATE = {
  code: "OR",
  name: "Oregon",
  portalName: "Business Oregon",
  listUrls: ["https://www.oregon.gov/biz/programs/Pages/default.aspx"],
  /** The index repeats its own section links as program cards. */
  excludeTitle:
    /^Programs\b|^Business Incentives\b|^Certified Shovel Ready\b|^Broadband Equity|^Arts Small Operating/i,
};

export const crawl = (options) => crawlState({ ...STATE, listUrl: STATE.listUrls[0] }, options);
