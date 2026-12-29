/**
 * Missouri: the Department of Economic Development program index. Tax-credit
 * programs share the index and are skipped, because a credit is not a grant.
 */
import { crawlState } from "./index-list.mjs";

export const STATE = {
  code: "MO",
  name: "Missouri",
  portalName: "Missouri Department of Economic Development",
  listUrls: ["https://ded.mo.gov/programs"],
  /** Brownfield tax credits, closed cell-tower rounds and BEAD are not open business grants. */
  excludeTitle:
    /^(?:Programs|Program Lookup)\b|\b(?:Brownfield Remediation|Cell Towers|Broadband Equity, Access, and Deployment)\b/i,
};

export const crawl = (options) => crawlState({ ...STATE, listUrl: STATE.listUrls[0] }, options);
