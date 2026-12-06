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
  excludeTitle: /^(?:Programs|Program Lookup)\b/i,
};

export const crawl = (options) => crawlState({ ...STATE, listUrl: STATE.listUrls[0] }, options);
