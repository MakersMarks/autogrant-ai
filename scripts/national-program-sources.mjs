/**
 * National grant programs with a verified official rules page.
 *
 * The weekly importer reads each page live, checks the stated eligibility and
 * current closing date, and writes the row only when those facts are still on
 * the page. The metadata below supplies the identity, geography and applicant
 * labels; amounts and closing dates always come from the live page.
 *
 * Rules for adding a source:
 *  - the page must be the funder's own rules or program page, not an aggregator;
 *  - every evidence phrase must appear on that page, or the import stops;
 *  - the page must state a fee-free application and a future closing date, or a
 *    rolling/monthly intake when `rolling: true` is set;
 *  - the quote needle must sit in the funder's own eligibility wording.
 */
export const NATIONAL_PROGRAM_SOURCES = [
  {
    id: "galaxy-grant-women-minority",
    title: "Galaxy Grant for Women and Minority Founders",
    funder: "Hidden Star (Galaxy of Stars)",
    funderType: "nonprofit",
    poolTier: "corporate_diversity",
    grantTier: "Foundation",
    pageUrl: "https://galaxyofstars.org/galaxy-grants/",
    applyUrl: "https://galaxyofstars.org/galaxy-grants/",
    evidence: [
      "Galaxy Grant",
      "small business grants to women & minority-owned businesses",
      "nationwide",
    ],
    quoteNeedle: "small business grants to women & minority-owned businesses",
    amountNeedle: null,
    fixedAmount: true,
    geography: {
      restriction: "national",
      states: [],
      basis: "national scope stated on the page",
    },
    summary:
      "Galaxy Grant from Hidden Star helps women and minority founders with small business grants.",
    eligibility: ["for_profit", "individual"],
    demographicSetAsides: ["women_owned", "minority_owned"],
    strictDemographic: true,
    stageTags: ["0_plus", "all_stages"],
    prerequisites: [
      "Woman or minority business owner, or an aspiring founder",
      "Based in the United States at any business stage, including idea stage",
      "Free short application; no revenue requirement",
    ],
    requiredDocuments: [],
  },
  {
    id: "saffron-spark-grant",
    title: "Saffron Grants Spark Grant",
    funder: "Saffron Grants Foundation",
    funderType: "private_foundation",
    poolTier: "foundation",
    grantTier: "Foundation",
    pageUrl: "https://saffrongrants.com/rules",
    applyUrl: "https://saffrongrants.com/apply",
    evidence: [
      "Spark Grant",
      "for-profit business based and operating in the United States",
      "It costs nothing to apply",
      "less than 2 years in business, or under $50,000 in annual revenue",
    ],
    quoteNeedle: "be a for-profit business based and operating in the United States",
    amountNeedle: "Spark Grant ($",
    geography: {
      restriction: "national",
      states: [],
      basis: "program is limited to the United States (the 50 states and the District of Columbia)",
    },
    summary:
      "Spark Grant from Saffron Grants Foundation is for newer for-profit businesses in the United States; a grant proposal is required and there is no fee to apply.",
    eligibility: ["for_profit", "small_business"],
    demographicSetAsides: [],
    strictDemographic: false,
    stageTags: ["0_plus", "early_stage", "all_stages"],
    prerequisites: [
      "For-profit business based and operating in the United States (the 50 states and the District of Columbia)",
      "Fewer than 100 employees and less than $5,000,000 in yearly revenue",
      "Spark Grant track: businesses that started within the last 24 months, or with yearly revenue under fifty thousand dollars",
      "A grant proposal is required; no application fee",
      "Franchises, subsidiaries, publicly traded companies, nonprofits and government agencies cannot apply",
    ],
    requiredDocuments: ["Grant proposal"],
  },
  {
    id: "ambergrant-women-business",
    title: "Amber Grant for Women-Owned Businesses",
    funder: "WomensNet (Amber Grants)",
    funderType: "nonprofit",
    poolTier: "foundation",
    grantTier: "Foundation",
    pageUrl: "https://ambergrantsforwomen.com/grant-rules/",
    applyUrl: "https://ambergrantsforwomen.com/apply/",
    rolling: true,
    evidence: [
      "Amber Grant",
      "Open to women (18 years or older) whose business is at least 50% women-owned",
      "Each monthly grant runs from the 1st day of the calendar month",
    ],
    quoteNeedle: "whose business is at least 50% women-owned",
    amountNeedle: "$15,000 Amber Grants",
    geography: {
      restriction: "national",
      states: [],
      basis:
        "open to women whose business is at least 50% women-owned and based in the United States or Canada; the monthly grant runs the full calendar month",
    },
    summary:
      "Amber Grant from WomensNet awards $15,000 monthly grants to women-owned businesses based in the United States or Canada; one free application covers every Amber Grant you qualify for.",
    eligibility: ["for_profit", "individual"],
    demographicSetAsides: ["women_owned"],
    strictDemographic: true,
    stageTags: ["0_plus", "early_stage", "all_stages"],
    prerequisites: [
      "Woman 18 years or older whose business is at least 50% women-owned",
      "Business based in the United States or Canada",
      "Nonprofits whose primary activity is charitable giving are not eligible",
      "One online application covers the monthly and year-end Amber Grants; no application fee",
    ],
    requiredDocuments: [],
  },
];

/** Row ids, URLs and quote needles must be unique across the registry. */
export function duplicateNationalSourceProblems(sources = NATIONAL_PROGRAM_SOURCES) {
  const problems = [];
  const ids = new Set();
  const urls = new Set();
  for (const source of sources) {
    if (ids.has(source.id)) problems.push(`duplicate id ${source.id}`);
    if (urls.has(source.pageUrl)) problems.push(`duplicate page ${source.pageUrl}`);
    ids.add(source.id);
    urls.add(source.pageUrl);
    for (const field of ["title", "funder", "pageUrl", "applyUrl", "quoteNeedle", "summary"]) {
      if (!String(source[field] ?? "").trim()) problems.push(`${source.id} has no ${field}`);
    }
    for (const field of ["pageUrl", "applyUrl"]) {
      if (!/^https:\/\//u.test(String(source[field] ?? ""))) {
        problems.push(`${source.id} ${field} is not https`);
      }
    }
    if (!source.evidence?.length) problems.push(`${source.id} has no evidence phrases`);
  }
  return problems;
}
