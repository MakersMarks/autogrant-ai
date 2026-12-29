/**
 * Local, county and community-foundation programs this project crawls nightly.
 *
 * The directory used to carry these as hand-typed registry entries: a title, a
 * plausible ceiling and "check the current cycle" as the deadline. That is a
 * directory, not an opportunity. Each source below is the funder's own program
 * page — the page that publishes the rules — so the crawler can read the closing
 * date and the award amount off it every night, and leave both blank when the page
 * does not state them.
 *
 * Rules for adding a source:
 *  - `title` overrides the page heading only where the page's own <h1> is the
 *    city's name rather than the program's;
 *  - the URL must be the funder's own page, not an aggregator or a news article;
 *  - the city/county and state are the program's geography, taken from the page,
 *    not guessed from the domain;
 *  - every URL here was fetched successfully before it was added. A source that
 *    stops answering keeps its previous rows instead of emptying them.
 *
 * Coverage is deliberately uneven: a state appears when a verified program page
 * exists for it, and states without one are covered by their state crawler
 * (scripts/sync-state-parsers.mjs) rather than by an invented city page.
 */

/** @typedef {"government" | "nonprofit" | "private_foundation"} FunderType */

/**
 * @type {Array<{
 *   id: string;
 *   funder: string;
 *   state: string;
 *   city?: string;
 *   county?: string;
 *   title?: string;
 *   url: string;
 *   funderType: FunderType;
 *   kind: "local" | "foundation";
 *   multiProgram?: boolean;
 *   note: string;
 * }>}
 */
export const LOCAL_FOUNDATION_SOURCES = [
  // --- Arizona ------------------------------------------------------------
  {
    id: "az-page-facade-improvement",
    funder: "City of Page Economic Development",
    state: "AZ",
    city: "Page",
    url: "https://choosepage.com/facade",
    funderType: "government",
    kind: "local",
    note: "Façade improvement reimbursement for Page commercial buildings; FY26-27 round closes March 1, 2027.",
  },
  // --- Arkansas -----------------------------------------------------------
  {
    id: "ar-conway-downtown-revitalization",
    funder: "Conway Downtown Partnership",
    state: "AR",
    city: "Conway",
    url: "https://conwayarkansas.org/conway-downtown-revitalization-grant-application",
    funderType: "nonprofit",
    kind: "local",
    note: "Downtown revitalization grants of $1,500 to $7,500 for Conway storefronts.",
  },
  // --- California ---------------------------------------------------------
  {
    id: "ca-mission-viejo-thrives",
    funder: "City of Mission Viejo",
    title: "Mission Viejo Thrives Grant Program",
    state: "CA",
    city: "Mission Viejo",
    url: "https://www.missionviejo.gov/news/mission-viejo-thrives-grant-program",
    funderType: "government",
    kind: "local",
    note: "Grants up to $3,500 for Mission Viejo brick-and-mortar businesses with 2-25 employees.",
  },
  // --- Colorado -----------------------------------------------------------
  {
    id: "co-denver-business-impact-opportunity",
    funder: "Denver Economic Development & Opportunity",
    state: "CO",
    city: "Denver",
    url: "https://denvergov.org/Government/Agencies-Departments-Offices/Agencies-Departments-Offices-Directory/Economic-Development-Opportunity/Business-Support/Fund-and-Finance-Your-Business/Business-Impact-Opportunity-Fund-RD-4",
    funderType: "government",
    kind: "local",
    note: "Construction-impact stabilization grants for Denver small businesses.",
  },
  // --- Florida ------------------------------------------------------------
  {
    id: "fl-lake-worth-beach-commercial-facade",
    funder: "Lake Worth Beach Community Redevelopment Agency",
    title: "Commercial Façade Grant Program",
    state: "FL",
    city: "Lake Worth Beach",
    url: "https://www.lakeworthbeachcra.org/resources/commercial_grant_applications.php",
    funderType: "government",
    kind: "local",
    note: "CRA façade, interior and signage grants up to $55,000 for commercial properties in the district.",
  },
  // --- Georgia ------------------------------------------------------------
  {
    id: "ga-hiawassee-marketing-assistance",
    funder: "Hiawassee Downtown Development Authority",
    title: "Hiawassee Marketing Assistance Grant",
    state: "GA",
    city: "Hiawassee",
    url: "https://www.downtownhiawassee.com/",
    funderType: "government",
    kind: "local",
    note: "Marketing assistance grant for Hiawassee businesses; confirm the current window on the city page.",
  },
  // --- Illinois -----------------------------------------------------------
  {
    id: "il-mundelein-star-business-grant",
    funder: "Village of Mundelein Economic Development Commission",
    title: "ST.A.R. Business Grant Pilot Program",
    state: "IL",
    city: "Mundelein",
    url: "https://www.mundelein.org/165/STAR-Business-Grant-Pilot-Program",
    funderType: "government",
    kind: "local",
    note: "Matching grants up to $5,000 for for-profit Mundelein businesses; window runs May 1, 2026 to April 30, 2027.",
  },
  {
    id: "il-woodstock-route47-business-relief",
    funder: "City of Woodstock & McHenry County Community Foundation",
    title: "Route 47 Business Relief Fund",
    state: "IL",
    city: "Woodstock",
    url: "https://www.woodstockroute47project.org/business-relief-fund",
    funderType: "nonprofit",
    kind: "foundation",
    note: "Relief grants up to $5,000 for Woodstock businesses affected by Route 47 construction.",
  },
  // --- Kentucky -----------------------------------------------------------
  {
    id: "ky-fort-thomas-grow-grant",
    funder: "City of Fort Thomas",
    title: "Grow Grant",
    state: "KY",
    city: "Fort Thomas",
    url: "https://fortthomasky.org/2026/12/01/2027-grow-grant-application-now-available",
    funderType: "government",
    kind: "local",
    note: "Small business growth and improvement grants up to $20,000 with a 50% match.",
  },
  // --- Maryland -----------------------------------------------------------
  {
    id: "md-baltimore-facade-improvement",
    funder: "Baltimore Development Corporation",
    state: "MD",
    city: "Baltimore",
    url: "https://baltimoredevelopment.com/business-support/property-improvement-grants/facade-improvement-grant-fig",
    funderType: "nonprofit",
    kind: "local",
    note: "City façade and property improvement grants, administered by the BDC.",
  },
  // --- Michigan -----------------------------------------------------------
  {
    id: "mi-detroit-legacy-business",
    funder: "City of Detroit",
    title: "Detroit Legacy Business Project",
    state: "MI",
    city: "Detroit",
    url: "https://detroitmi.gov/opportunities/business/detroit-legacy-business-project/apply-grant",
    funderType: "government",
    kind: "local",
    note: "Legacy Business Project grants for long-standing Detroit businesses.",
  },
  {
    id: "mi-kalamazoo-micro-enterprise",
    funder: "United Way of South Central Michigan",
    state: "MI",
    city: "Kalamazoo",
    url: "https://unitedforscmi.org/battle-creek-kalamazoo/kalamazoo-micro-enterprise-grants/",
    funderType: "nonprofit",
    kind: "foundation",
    note: "Micro-enterprise grants for Kalamazoo microbusinesses; rounds have fixed dates.",
  },
  {
    id: "mi-detroit-startup-fund",
    funder: "City of Detroit / Detroit Economic Growth Corporation",
    title: "Detroit Startup Fund",
    state: "MI",
    city: "Detroit",
    url: "https://detroitmi.gov/government/mayors-office/mayors-initiatives-and-programs/detroit-startup-fund",
    funderType: "government",
    kind: "local",
    note: "City startup fund for early-stage Detroit businesses; confirm the current round.",
  },
  // --- Minnesota ----------------------------------------------------------
  {
    id: "mn-minneapolis-facade-improvement",
    funder: "City of Minneapolis",
    title: "Great Streets Facade Improvement Matching Grant",
    state: "MN",
    city: "Minneapolis",
    url: "https://www.minneapolismn.gov/business-services/business-assistance/financing-developers/great-streets/facade-improvement-matching-grant",
    funderType: "government",
    kind: "local",
    note: "Great Streets façade improvement matching grant for Minneapolis businesses.",
  },
  // --- New York -----------------------------------------------------------
  {
    id: "ny-columbia-county-microenterprise",
    funder: "Columbia Economic Development Corporation",
    state: "NY",
    county: "Columbia County",
    url: "https://columbiaedc.com/grow-here/microenterprise",
    funderType: "nonprofit",
    kind: "local",
    note: "County microenterprise grants up to $20,000 for small businesses and startups.",
  },
  // --- North Carolina -----------------------------------------------------
  {
    id: "nc-wilmington-facade-improvement",
    funder: "Wilmington Downtown, iNC",
    state: "NC",
    city: "Wilmington",
    url: "https://wilmingtondowntown.com/business/apply-for-fig-program",
    funderType: "nonprofit",
    kind: "foundation",
    note: "Downtown Wilmington façade improvement grant, run by the downtown nonprofit.",
  },
  // --- Ohio ---------------------------------------------------------------
  {
    id: "oh-defiance-county-homegrown",
    funder: "Defiance County Economic Development",
    title: "Homegrown Grant Program",
    state: "OH",
    county: "Defiance County",
    url: "https://defiancecountyed.com/homegrown",
    funderType: "government",
    kind: "local",
    note: "Homegrown grant program for Defiance County businesses.",
  },
  // --- Pennsylvania -------------------------------------------------------
  {
    id: "pa-philadelphia-catalyst-fund",
    funder: "City of Philadelphia Department of Commerce",
    title: "Philadelphia Small Business Catalyst Fund",
    state: "PA",
    city: "Philadelphia",
    url: "https://www.phila.gov/programs/the-catalyst-fund",
    funderType: "government",
    kind: "local",
    note: "Catalyst Fund growth grants for Philadelphia small businesses.",
  },
  // --- South Carolina -----------------------------------------------------
  {
    id: "sc-greenville-opportunity",
    funder: "City of Greenville Community Development",
    title: "OpportUnity Community Development Microenterprise Grant",
    state: "SC",
    city: "Greenville",
    url: "https://www.greenvillesc.gov/2793/OpportUnity-Community-Development-Grant",
    funderType: "government",
    kind: "local",
    note: "Microenterprise grant tied to the city's CO.STARTERS bootcamp.",
  },
  {
    id: "sc-greenville-local-roots",
    funder: "Greenville City Economic Development Corporation",
    state: "SC",
    city: "Greenville",
    url: "https://www.greenvillecityedc.org/local-roots-grant-program",
    funderType: "nonprofit",
    kind: "foundation",
    note: "Local Roots pilot grants for established Greenville city businesses.",
  },
  // --- Tennessee ----------------------------------------------------------
  {
    id: "tn-nashville-small-business-growth",
    funder: "Nashville Mayor's Office of Economic Opportunity",
    title: "Small Business Growth Incentives",
    state: "TN",
    city: "Nashville",
    url: "https://www.nashville.gov/departments/mayor/economic-opportunity/small-business-growth-incentives",
    funderType: "government",
    kind: "local",
    note: "Small business growth incentives up to $50,000 for Nashville businesses.",
  },
  {
    id: "tn-johnson-city-downtown-micro-grant",
    funder: "Connect Downtown Johnson City",
    state: "TN",
    city: "Johnson City",
    url: "https://www.downtownjctn.com/micro-grant",
    funderType: "nonprofit",
    kind: "foundation",
    note: "Main Street micro-grants for downtown Johnson City businesses.",
  },
  // --- Texas --------------------------------------------------------------
  {
    id: "tx-brownsville-biglift",
    funder: "Brownsville Community Improvement Corporation",
    title: "BIG LIFT Citywide Storefront Improvement Grant",
    state: "TX",
    city: "Brownsville",
    url: "https://brownsvillecic.com/community-development/biglift",
    funderType: "nonprofit",
    kind: "local",
    note: "Storefront improvement grants up to $30,000, with a city-district application window.",
  },
  // --- Virginia -----------------------------------------------------------
  {
    id: "va-newport-news-facade-improvement",
    funder: "City of Newport News",
    state: "VA",
    city: "Newport News",
    url: "https://www.nnva.gov/628/Facade-Improvement-Grant-Program",
    funderType: "government",
    kind: "local",
    note: "Façade improvement grant for Newport News commercial properties.",
  },
  // --- Washington ---------------------------------------------------------
  {
    id: "wa-seattle-storefront-security",
    funder: "Seattle Office of Economic Development",
    state: "WA",
    city: "Seattle",
    url: "https://www.seattle.gov/economic-development/grants-and-funding/back-to-business/storefront-security-fund",
    funderType: "government",
    kind: "local",
    note: "Reimbursement for storefront security improvements in Seattle.",
  },
  // --- Wisconsin ----------------------------------------------------------
  {
    id: "wi-madison-facade-improvement",
    funder: "City of Madison Economic Development",
    state: "WI",
    city: "Madison",
    url: "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program",
    funderType: "government",
    kind: "local",
    note: "Façade improvement grants for Madison commercial buildings.",
  },
  {
    id: "wi-milwaukee-commercial-revitalization",
    funder: "City of Milwaukee Department of City Development",
    title: "Commercial Revitalization Grants",
    state: "WI",
    city: "Milwaukee",
    url: "https://city.milwaukee.gov/dcd/business-toolbox/commercial-revitalization-fund",
    funderType: "government",
    kind: "local",
    note: "Commercial revitalization grants for Milwaukee storefronts; confirm the current window on the city page.",
  },
  {
    id: "wi-neenah-sign-awning-grant",
    funder: "Future Neenah",
    title: "Future Neenah Downtown Business Grants",
    state: "WI",
    city: "Neenah",
    url: "https://futureneenah.org/downtown-business-resources/grants-and-resources",
    funderType: "nonprofit",
    kind: "local",
    multiProgram: true,
    note: "One page for five Future Neenah downtown grants (sign and awning, sandwich board, façade, retention and recruitment, placemaking); kept as a lead because the page is not one program.",
  },
];

/** Row ids and URLs must be unique, or one program would overwrite another. */
export function duplicateSourceProblems(sources = LOCAL_FOUNDATION_SOURCES) {
  const problems = [];
  const ids = new Set();
  const urls = new Set();
  for (const source of sources) {
    if (ids.has(source.id)) problems.push(`duplicate id ${source.id}`);
    if (urls.has(source.url)) problems.push(`duplicate url ${source.url}`);
    ids.add(source.id);
    urls.add(source.url);
  }
  return problems;
}
