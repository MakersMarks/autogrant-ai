import { describe, expect, it } from "vitest";
import {
  SITUATIONS,
  admissionProblem,
  applicationRouteSummary,
  buildDiscoveredRows,
  foundationLeadToSiteGrant,
  foundationNameCandidate,
  hasOwnApplicationRoute,
  isArticleUrl,
  isGrantmakingFoundation,
  isNoiseSearchHost,
  parseAwardLeads,
  amountFromPage,
  deadlineFromPage,
  pastDeadlineFromPage,
  demographicFromPage,
  deriveGeographicScope,
  eligibilityFromPage,
  funderNameFromPage,
  isJunkProgramPage,
  parseFoundationLead,
  programTitleFromPage,
  parseSearchLinks,
  programPageToSiteGrant,
  usaspendingRequest,
  verifyProgramPage,
  webSearchUrl,
} from "../../supabase/functions/_shared/funder-discovery.mjs";

const NOW = "2026-12-06T00:00:00.000Z";

const awardPayload = {
  results: [
    {
      "Award ID": "15PBJA22GG04601SCAX",
      "Award Amount": 900000,
      "Recipient Name": "SIOUXLAND HUMAN INVESTMENT PARTNERSHIP",
      "Awarding Agency": "Department of Justice",
      "Start Date": "2022-10-01",
    },
    {
      "Award ID": "15PBJA23GG00001",
      "Award Amount": 100000,
      "Recipient Name": "IOWA DEPARTMENT OF CORRECTIONS",
      "Awarding Agency": "Department of Justice",
      "Start Date": "2023-07-01",
    },
    {
      "Award ID": "15PJDP22GG03256SCAX",
      "Award Amount": 750000,
      "Recipient Name": "SIOUXLAND HUMAN INVESTMENT PARTNERSHIP",
      "Awarding Agency": "Department of Labor",
      "Start Date": "2022-04-01",
    },
    { "Award ID": "BAD", "Award Amount": null, "Awarding Agency": "" },
  ],
};

function situation(key: string) {
  const found = SITUATIONS.find((entry) => entry.key === key);
  if (!found) throw new Error(`missing situation ${key}`);
  return found;
}

const filler =
  "This page explains who may apply, what the money can be used for, and how the review works. ".repeat(
    6,
  );

function funderPage({
  title = "Community Impact Grant",
  body = "",
  links = '<a href="/apply">Apply now</a>',
}: { title?: string; body?: string; links?: string } = {}) {
  return `<html><head><title>${title}</title><meta property="og:site_name" content="Cedar Foundation"></head>
<body><h1>${title}</h1><p>Our foundation awards grant funding to small businesses and nonprofits. ${body} ${filler}</p>${links}</body></html>`;
}

describe("funder discovery situations", () => {
  it("covers every applicant situation the quiz asks about", () => {
    expect(SITUATIONS.length).toBeGreaterThanOrEqual(30);
    const keys = SITUATIONS.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of SITUATIONS) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.keywords.length).toBeGreaterThan(0);
      expect(entry.search.length).toBeGreaterThan(0);
      expect(entry.awardKeyword.length).toBeGreaterThan(0);
      expect(entry.foundationKeyword.length).toBeGreaterThan(0);
    }
  });

  it("searches the missing programs on the whole web, not only .org", () => {
    for (const key of ["agriculture", "childcare", "arts", "local-government", "company-grants"]) {
      expect(situation(key).searchScope, key).toBe("any");
    }
    expect(situation("company-grants").search).toContain("chase.com");
    expect(situation("company-grants").search).toContain("staples.com");
    expect(situation("local-government").keywords.join(" ")).toContain(
      "county small business grant program site:gov",
    );
  });

  it("covers every demographic set-aside the directory supports", () => {
    const tags = SITUATIONS.map((entry) => entry.tag).filter(Boolean);
    for (const tag of [
      "minority_owned",
      "african_diaspora",
      "hispanic_owned",
      "asian_owned",
      "pacific_islander_owned",
      "indigenous_owned",
      "mena_owned",
      "women_owned",
      "lgbtq",
      "veteran_owned",
      "military_spouse_owned",
      "disability_owned",
      "immigrant_owned",
      "rural",
      "hubzone_or_low_income",
      "student_founder",
      "justice_impacted",
    ]) {
      expect(tags, tag).toContain(tag);
    }
  });
});

describe("federal award discovery", () => {
  it("groups awards by awarding agency and sums only real amounts", () => {
    const leads = parseAwardLeads(awardPayload, 5);
    expect(leads.map((lead) => lead.agency)).toEqual([
      "Department of Justice",
      "Department of Labor",
    ]);
    expect(leads[0]?.totalAwarded).toBe(1_000_000);
    expect(leads[0]?.awardCount).toBe(2);
    expect(leads[0]?.latestAwardDate).toBe("2023-07-01");
  });

  it("asks for grants, not contracts or loans", () => {
    const request = usaspendingRequest(situation("justice-impacted"), {
      startDate: "2023-01-01",
      endDate: "2026-01-01",
    });
    const filters = request.body["filters"] as {
      award_type_codes: string[];
      keywords: string[];
    };
    expect(filters.award_type_codes).toEqual(["02", "03", "04", "05"]);
    expect(filters.keywords).toEqual(["reentry"]);
  });

  it("uses the phrase federal award records actually print", () => {
    const request = usaspendingRequest(situation("black-owned"));
    const filters = request.body["filters"] as { keywords: string[] };
    expect(filters.keywords).toEqual(["minority business enterprise"]);
  });

  it("writes directory rows with no invented deadline or award size", () => {
    const rows = buildDiscoveredRows({
      situation: situation("justice-impacted"),
      payload: awardPayload,
      nowIso: NOW,
    });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.directory_only).toBe(true);
      expect(row.status).toBe("unknown");
      expect(row.deadline).toBe("Check Current Cycle");
      expect(row.award_floor).toBe(0);
      expect(row.award_ceiling).toBe(0);
      expect(row.summary_text).toContain("not an open application");
      expect(admissionProblem(row)).toBeNull();
    }
    expect(rows[0]?.id).toBe("discovered-justice-impacted-department-of-justice");
    expect(rows[0]?.demographic_set_asides).toEqual(["justice_impacted"]);
    expect(rows[0]?.requires_strict_demographic).toBe(true);
  });

  it("leaves work situations open to every applicant", () => {
    const [row] = buildDiscoveredRows({
      situation: situation("reentry"),
      payload: awardPayload,
      nowIso: NOW,
    });
    expect(row?.demographic_set_asides).toEqual([]);
    expect(row?.requires_strict_demographic).toBe(false);
  });
});

describe("private foundation discovery", () => {
  const privateFoundation = {
    organization: {
      ein: 923632357,
      name: "Advancing Black Businesses Foundation",
      city: "Chicago",
      state: "IL",
      foundation_code: 2,
      tax_period: "2025-06-01",
      asset_amount: 4200000,
    },
  };
  const publicCharity = {
    organization: {
      ein: 131624102,
      name: "Audubon Society",
      city: "New York",
      state: "NY",
      foundation_code: 15,
    },
    filings_with_data: [{ formtype: 0 }],
  };

  it("only treats IRS grantmakers as foundation leads", () => {
    expect(isGrantmakingFoundation(privateFoundation)).toBe(true);
    expect(isGrantmakingFoundation(publicCharity)).toBe(false);
    expect(isGrantmakingFoundation({ filings_with_data: [{ formtype: 2 }] })).toBe(true);
  });

  it("prefilters by name so a filing lookup is spent on a likely grantmaker", () => {
    expect(foundationNameCandidate({ ein: 1, name: "Cedar Community Foundation" })).toBe(true);
    expect(foundationNameCandidate({ ein: 1, name: "Cedar Youth Soccer League" })).toBe(false);
  });

  it("writes a gated directory row with real filing facts and no deadline", () => {
    const lead = parseFoundationLead(privateFoundation);
    expect(lead?.ein).toBe("923632357");
    const row = foundationLeadToSiteGrant(lead!, situation("black-owned"), NOW);
    expect(row?.id).toBe("foundation-black-owned-923632357");
    expect(row?.deadline).toBe("Check Current Cycle");
    expect(row?.summary_text).toContain("$4,200,000");
    expect(row?.requires_strict_demographic).toBe(true);
    expect(admissionProblem(row!)).toBeNull();
  });
});

describe("live program page discovery", () => {
  it("scopes the keyless search to funder sites", () => {
    expect(webSearchUrl(situation("women-owned"))).toContain("site%3A.org");
  });

  it("searches city and CDFI hostnames for storefront microgrants", () => {
    const streets = SITUATIONS.find((entry) => entry.key === "main-street");
    expect(streets).toBeTruthy();
    expect(streets!.keywords.join(" ")).toMatch(
      /facade|equipment|storefront|financial institution/u,
    );
    expect(streets!.searchScope).toBe("any");
    const url = webSearchUrl(streets!);
    expect(url).not.toContain("site%3A.org");
    expect(decodeURIComponent(url)).toContain("facade improvement grant");
  });

  it("decodes result links and drops noise and article paths", () => {
    const html = `
      <a href="//duckduckgo.com/l/?uddg=${encodeURIComponent("https://www.naacp.org/grants/")}">1</a>
      <a href="//duckduckgo.com/l/?uddg=${encodeURIComponent("https://www.naacp.org/grants/")}">dup</a>
      <a href="//duckduckgo.com/l/?uddg=${encodeURIComponent("https://grantking.net/blog/black-owned-grants")}">2</a>
      <a href="//duckduckgo.com/l/?uddg=${encodeURIComponent("https://www.facebook.com/somepage")}">3</a>
      <a href="//duckduckgo.com/l/?uddg=${encodeURIComponent("https://usblackchambers.org/funding/apply/")}">4</a>`;
    const links = parseSearchLinks(html);
    expect(links.map((link) => link.host)).toEqual(["naacp.org", "usblackchambers.org"]);
    expect(isNoiseSearchHost("facebook.com")).toBe(true);
    expect(isNoiseSearchHost("nav.com")).toBe(true);
    expect(isNoiseSearchHost("godaddy.com")).toBe(true);
    expect(isNoiseSearchHost("thegrantportal.com")).toBe(true);
    expect(isArticleUrl("https://example.org/blog/a-post")).toBe(true);
  });

  it("reads a labelled closing date and an award range off the page", () => {
    expect(deadlineFromPage("Application deadline: December 18, 2026", NOW)).toBe("2026-12-18");
    expect(deadlineFromPage("Applications are due 1/15/2027", NOW)).toBe("2027-01-15");
    // A date the page prints without an application label is not a deadline.
    expect(deadlineFromPage("The city council met on March 3, 2026.", NOW)).toBeNull();
    // An already-passed date is never published as open.
    expect(deadlineFromPage("Application deadline: January 5, 2020", NOW)).toBeNull();

    expect(amountFromPage("Awards up to $50,000 for equipment.")).toEqual({ min: 0, max: 50_000 });
    expect(amountFromPage("Grants of $5,000 to $25,000 are available.")).toEqual({
      min: 5_000,
      max: 25_000,
    });
    expect(amountFromPage("The program has a budget of $2,000,000.")).toEqual({ min: 0, max: 0 });
  });

  it("reads ordinals, weekday phrases, application windows and current grant wording", () => {
    expect(deadlineFromPage("Deadline is January 31st, 2027 & winner(s) are announced later.", NOW)).toBe(
      "2027-01-31",
    );
    expect(deadlineFromPage("Apply by Friday, January 15, 2027. Apply by Jan 15.", NOW)).toBe(
      "2027-01-15",
    );
    expect(
      deadlineFromPage(
        "The Spring 2027 cycle opens October 1, 2026 and closes January 15, 2027 at 11:59 pm Eastern Time.",
        NOW,
      ),
    ).toBe("2027-01-15");
    expect(
      deadlineFromPage(
        "The application window for this program is from May 1, 2026, until April 30, 2027.",
        NOW,
      ),
    ).toBe("2027-04-30");
    // An opening date in a future window is not a passed deadline.
    expect(
      pastDeadlineFromPage(
        "The application window for this program is from May 1, 2026, until April 30, 2027.",
        NOW,
      ),
    ).toBeNull();

    expect(amountFromPage("Current Grant: $3,500. Don't miss out.")).toEqual({ min: 0, max: 3_500 });
    expect(amountFromPage("Apply for a chance to win our $3,500 Galaxy Grant today.")).toEqual({
      min: 0,
      max: 3_500,
    });
    expect(amountFromPage("Spark Grant ($5,000 to $25,000): proposal required.")).toEqual({
      min: 5_000,
      max: 25_000,
    });
    expect(amountFromPage("Spark Grant\n$5K – $25K")).toEqual({ min: 5_000, max: 25_000 });
    expect(amountFromPage("We award $1,000 grants every month.")).toEqual({ min: 0, max: 1_000 });
  });

  it("rejects a page that lists several grant tracks as one program", () => {
    const tracks = funderPage({
      title: "Grant programs",
      body: "Three grants for three stages of business. Spark Grant ($5,000 to $25,000). Each grant also has its own requirements. We award grants to for-profit businesses.",
    });
    const verdict = verifyProgramPage(tracks, "https://saffrongrants.com/rules");
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/hub/u);
  });

  it("writes a page-read deadline and amount as an applicable program", () => {
    const page = funderPage({
      body: "Application deadline: December 18, 2026. Awards up to $50,000 for equipment and signage.",
    });
    const row = programPageToSiteGrant({
      page,
      url: "https://cedarfoundation.org/community-impact-grant",
      host: "cedarfoundation.org",
      situation: situation("black-owned"),
      nowIso: NOW,
    });
    expect(row?.deadline).toBe("2026-12-18");
    expect(row?.close_date).toBe("2026-12-18");
    expect(row?.award_ceiling).toBe(50_000);
    expect(row?.directory_only).toBe(false);
    expect(admissionProblem(row!)).toBeNull();
  });

  it("accepts a funder page that offers its own application route", () => {
    const page = funderPage();
    const verdict = verifyProgramPage(page, "https://cedarfoundation.org/community-impact-grant");
    expect(verdict.ok).toBe(true);
    expect(verdict.title).toBe("Community Impact Grant");

    const row = programPageToSiteGrant({
      page,
      url: "https://cedarfoundation.org/community-impact-grant",
      host: "cedarfoundation.org",
      situation: situation("black-owned"),
      nowIso: NOW,
    });
    expect(row?.funder_name).toBe("Cedar Foundation");
    expect(row?.deadline).toBe("Check Current Cycle");
    expect(row?.summary_text).toContain("checked 2026-12-06");
    expect(admissionProblem(row!)).toBeNull();
  });

  it("rejects an article listing other people's grants", () => {
    const listicle = funderPage({
      title: "Grants for Black-Owned Businesses: 8 Options (2026)",
      links: [
        '<a href="https://a.org/apply">Apply at A</a>',
        '<a href="https://b.org/apply">Apply at B</a>',
        '<a href="https://c.com/apply">Apply at C</a>',
      ].join(""),
    });
    expect(verifyProgramPage(listicle, "https://grantking.net/black-owned").ok).toBe(false);

    const roundup = funderPage({
      title: "Small Business Grants in New York: State, NYC, and County Programs",
      links: '<a href="/apply">Apply now</a>',
    });
    expect(verifyProgramPage(roundup, "https://nav.com/resource/new-york").ok).toBe(false);

    const guide = funderPage({
      title: "How to Get a Small Business Grant",
      links: '<a href="/apply">Apply now</a>',
    });
    expect(verifyProgramPage(guide, "https://example.com/how-to-get").ok).toBe(false);

    for (const title of [
      "All Grants - WomensNet",
      "Small Business Grants for Women in New York",
      "Home - WomensNet",
      "How Do I Get a Small Business Grant?",
    ]) {
      const page = funderPage({ title, links: '<a href="/apply">Apply now</a>' });
      expect(verifyProgramPage(page, "https://example.com/grant").ok).toBe(false);
    }
  });

  it("rejects a directory that links out to several funders", () => {
    const directory = funderPage({
      title: "Funding Opportunities Directory",
      links: [
        '<a href="https://a.org/apply">Apply at A</a>',
        '<a href="https://b.org/apply">Apply at B</a>',
        '<a href="https://c.com/apply">Apply at C</a>',
      ].join(""),
    });
    const routes = applicationRouteSummary(directory, "https://directory.example/funding");
    expect(routes.own).toBe(false);
    expect(routes.distinctDomains).toBe(3);
    expect(hasOwnApplicationRoute(directory, "https://directory.example/funding")).toBe(false);
    expect(verifyProgramPage(directory, "https://directory.example/funding").ok).toBe(false);
  });

  it("accepts a funder that applies through a submission platform", () => {
    const page = funderPage({
      links:
        '<a href="https://cedarfoundation.submittable.com/submit">Apply through Submittable</a>',
    });
    expect(verifyProgramPage(page, "https://cedarfoundation.org/community-impact-grant").ok).toBe(
      true,
    );
  });

  it("rejects privacy, sign-in, help, certification and article pages", () => {
    expect(
      verifyProgramPage(
        funderPage({ title: "Privacy Policy" }),
        "https://artscouncil.org/privacy-policy",
      ).ok,
    ).toBe(false);
    expect(
      verifyProgramPage(
        funderPage({ title: "HUBZone Program By SBA Sign In Privacy Policy Help" }),
        "https://grantaura.example/sign-in",
      ).ok,
    ).toBe(false);
    expect(
      verifyProgramPage(
        funderPage({ title: "SBA Certifications" }),
        "https://sba.gov/certifications",
      ).ok,
    ).toBe(false);
    expect(
      verifyProgramPage(
        funderPage({ title: "15 Federal and State Programs for Immigrant Business Owners" }),
        "https://beyondborders.org/blog/federal-state-programs",
      ).ok,
    ).toBe(false);
    expect(isJunkProgramPage("https://example.org/privacy_policy", "Real Grant")).toBe(true);
    expect(isJunkProgramPage("https://example.org/privacy-statement", "Real Grant")).toBe(true);
    expect(isJunkProgramPage("https://example.org/apply", "Privacy Statement")).toBe(true);
    expect(isJunkProgramPage("https://example.org/apply", "HUBZone Program By SBA")).toBe(true);
    expect(isJunkProgramPage("https://example.org/blog/a-post", "Real Grant")).toBe(false);
    expect(isArticleUrl("https://example.org/blog/a-post")).toBe(true);
    expect(isJunkProgramPage("https://example.org/apply", "Real Grant")).toBe(false);
    // A real program page can name an application form in its own heading;
    // only a page whose title is just an application guide is junk.
    expect(
      isJunkProgramPage(
        "https://wilmingtondowntown.com/business/apply-for-fig-program",
        "WDI Facade Improvement Grant (FIG) Program Application Form",
      ),
    ).toBe(false);
    expect(isJunkProgramPage("https://example.org/apply", "Grant Application Guide")).toBe(true);
  });

  it("does not hide a real grant with Home in the title or a news-page source", () => {
    const homeGrant = funderPage({
      title: "Home Repair Grant Program",
      links: '<a href="/apply">Apply now</a>',
    });
    expect(verifyProgramPage(homeGrant, "https://example.org/home-repair-grant").ok).toBe(true);
    expect(
      verifyProgramPage(homeGrant, "https://example.org/news/important-dates-grant-cycle").ok,
    ).toBe(false);

    expect(
      isJunkProgramPage(
        "https://tnartscommission.org/news/important-dates-for-fy28-annual-grant-application-cycle/",
        "Partnership Support",
      ),
    ).toBe(false);
  });

  it("rejects a closed cycle, a loan program and a stub page", () => {
    expect(
      verifyProgramPage(
        funderPage({ body: "Applications are closed for this cycle." }),
        "https://cedarfoundation.org/grant",
      ).ok,
    ).toBe(false);
    expect(
      verifyProgramPage(
        funderPage({ body: "The fund provides loans to small businesses at 4% interest." }),
        "https://cedarfoundation.org/grant",
      ).ok,
    ).toBe(false);
    expect(verifyProgramPage("<html><body>hi</body></html>", "https://x.org/g").ok).toBe(false);
  });

  it("never reads a script body as the application route or as the summary", () => {
    const scriptOnly = funderPage({
      links: '<script>var fbq=function(){n.callMethod.apply(n,arguments)};apply("now");</script>',
    });
    const rejected = verifyProgramPage(scriptOnly, "https://cedarfoundation.org/grant");
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toMatch(/no application route/u);

    const page = funderPage({
      links: '<a href="/apply">Apply now</a><script>fbq("apply", "track");</script>',
    });
    const row = programPageToSiteGrant({
      page,
      url: "https://cedarfoundation.org/community-impact-grant",
      host: "cedarfoundation.org",
      situation: situation("black-owned"),
      nowIso: NOW,
    });
    expect(row?.summary_text).not.toMatch(/fbq|function\(|callMethod/u);
  });
});

describe("Newburgh and Amber page checks", () => {
  const NEWBURGH_HTML = `<html><head><title>Small Business Grant Program | Newburgh, NY</title><meta property="og:site_name" content="cityofnewburgh ny"></head><body>
<h1>Small Business Grant Program</h1>
<p>The City of Newburgh supports small businesses as the backbone of the community and has allocated up to $200,000 of its federal American Rescue Plan Act award to support small businesses affected by COVID-19.</p>
<p>Grant awards of up to $10,000 will help businesses keep their doors open, protect local jobs, support community recovery, and increase resiliency.</p>
<p>Eligibility: Be a for-profit business based within City of Newburgh limits; have 50 or fewer employees; be registered to do business in the State of New York; be independently owned and operated.</p>
<p>Application Packets must be delivered no later than 4pm, Friday July 28, 2023 to: City of Newburgh, Office of Planning and Development.</p>
<a href="/apply">Apply now</a>
</body></html>`;

  const AMBER_HTML = `<html><head><title>APPLY NOW FOR AN AMBER GRANT - WomensNet | Grants for Women in Business | Small Business Grants</title><meta property="og:site_name" content="WomensNet | Grants for Women in Business | Small Business Grants"></head><body>
<h1>APPLY NOW FOR AN AMBER GRANT</h1>
<p>Note: One application covers every Amber Grant for which you're eligible.</p>
<p>What matters is YOU — the woman (or women) behind the business.</p>
<p>Tell us what you would do with the money if awarded a grant. Please be specific about your plans if you won the $15,000 and the $75,000 year end grant.</p>
<p>There is a standard $15 application fee payable via secure checkout.</p>
<a href="/apply">Apply Now</a>
<footer>© 2026 WomensNet all rights reserved</footer>
</body></html>`;

  it("rejects Newburgh's 2023 deadline as closed", () => {
    const verdict = verifyProgramPage(
      NEWBURGH_HTML,
      "https://www.cityofnewburgh-ny.gov/626/Small-Business-Grant-Program",
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/deadline has passed|closed/u);
  });

  it("reads Newburgh's per-business award, not the total allocation", () => {
    expect(
      amountFromPage(
        "The City allocated up to $200,000. Grant awards of up to $10,000 will help businesses.",
      ),
    ).toEqual({ min: 0, max: 10_000 });
    expect(eligibilityFromPage("Be a for-profit business based within City limits.")).toEqual([
      "for_profit",
    ]);
    expect(programTitleFromPage(NEWBURGH_HTML)).toBe("Small Business Grant Program");
    expect(funderNameFromPage(NEWBURGH_HTML, "cityofnewburgh-ny.gov")).toMatch(/City of Newburgh/u);
  });

  it("reads Amber's year-end award, title and funder", () => {
    expect(amountFromPage("the $15,000 and the $75,000 year end grant")).toEqual({
      min: 15_000,
      max: 75_000,
    });
    expect(programTitleFromPage(AMBER_HTML)).toBe("APPLY NOW FOR AN AMBER GRANT");
    expect(funderNameFromPage(AMBER_HTML, "ambergrantsforwomen.com")).toBe("WomensNet");
  });

  it("rejects Amber as a paid page", () => {
    const row = programPageToSiteGrant({
      page: AMBER_HTML,
      url: "https://ambergrantsforwomen.com/get-an-amber-grant/apply-now",
      host: "ambergrantsforwomen.com",
      situation: situation("company-grants"),
      nowIso: NOW,
    });
    expect(row).not.toBeNull();
    expect(row?.is_free_to_apply).toBe(false);
    expect(row?.demographic_set_asides).toEqual(["women_owned"]);
    expect(row?.requires_strict_demographic).toBe(true);
    expect(row?.award_ceiling).toBe(75_000);
    expect(row?.title).toBe("APPLY NOW FOR AN AMBER GRANT");
    expect(row?.funder_name).toBe("WomensNet");
    expect(admissionProblem(row!)).toMatch(/fee/u);
  });

  it("rejects a known paid host even when the landing page hides the fee", () => {
    const landing = AMBER_HTML.replace(
      /<p>There is a standard \$15 application fee[\s\S]*?<\/p>/u,
      "",
    );
    const row = programPageToSiteGrant({
      page: landing,
      url: "https://ambergrantsforwomen.com/all-grants",
      host: "ambergrantsforwomen.com",
      situation: situation("company-grants"),
      nowIso: NOW,
    });
    expect(row).not.toBeNull();
    expect(row?.is_free_to_apply).toBe(false);
    expect(admissionProblem(row!)).toMatch(/fee/u);
  });

  it("rejects Newburgh as a closed page", () => {
    const row = programPageToSiteGrant({
      page: NEWBURGH_HTML,
      url: "https://www.cityofnewburgh-ny.gov/626/Small-Business-Grant-Program",
      host: "cityofnewburgh-ny.gov",
      situation: situation("local-government"),
      nowIso: NOW,
    });
    expect(row).toBeNull();
  });

  it("rejects a fund page that lists several sub-programs", () => {
    const HUB_HTML = `<html><head><title>Small Business Resiliency Fund - City of Minneapolis</title></head><body>
<h1>Small Business Resiliency Fund</h1>
<p>The City created a fund to support small businesses in the recovery from a major disruption.</p>
<p>The fund includes license fee relief, free event permits and grants for cultural market operators.</p>
<p>Business support programs include consulting, marketing and activation funding for local businesses.</p>
<p>Coming soon: venue and music activation grants for independent music venues.</p>
<a href="/apply">Apply now</a>
</body></html>`;
    const verdict = verifyProgramPage(
      HUB_HTML,
      "https://www.minneapolismn.gov/business-services/business-assistance/resiliency-fund",
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/hub/u);
  });

  it("keeps only the city name, not the skip link", () => {
    const html = `<html><body><h1>Small Business Resiliency Fund</h1>
<p>The City of Minneapolis Skip Navigation Skip, MN created a fund for small businesses.</p>
</body></html>`;
    expect(funderNameFromPage(html, "minneapolismn.gov")).toBe("City of Minneapolis, MN");
  });

  it("does not gate a program that is open to all small businesses", () => {
    expect(
      demographicFromPage(
        "The program assists small, women and minority-owned, for-profit Newport News companies.",
      ),
    ).toBeNull();
  });
});

describe("admission gate", () => {
  const [baseRow] = buildDiscoveredRows({
    situation: situation("reentry"),
    payload: awardPayload,
    nowIso: NOW,
  });

  it("passes a generated row and rejects every rule break", () => {
    expect(admissionProblem(baseRow)).toBeNull();
    expect(admissionProblem({ ...baseRow!, deadline: "March 1, 2027" })).toMatch(/deadline/);
    expect(admissionProblem({ ...baseRow!, award_ceiling: 50000 })).toMatch(/amount/);
    expect(admissionProblem({ ...baseRow!, directory_only: false })).toMatch(/directory/);
    expect(admissionProblem({ ...baseRow!, portal_url: "http://x.test/g" })).toMatch(/https/);
    expect(admissionProblem({ ...baseRow!, funder_name: "" })).toMatch(/funder/);
    expect(admissionProblem({ ...baseRow!, prerequisites: [] })).toMatch(/caveats/);
    expect(
      admissionProblem({
        ...baseRow!,
        demographic_set_asides: ["women_owned"],
        requires_strict_demographic: false,
      }),
    ).toMatch(/strict/);
    expect(
      admissionProblem({ ...baseRow!, title: "Forgivable Loan Program for Founders" }),
    ).toMatch(/repayable/);
    expect(
      admissionProblem({
        ...baseRow!,
        summary_text: "The fund provides loans to small businesses.",
      }),
    ).toMatch(/repayable/);
    expect(admissionProblem({ ...baseRow!, title: "Arts Council Privacy Policy" })).toMatch(
      /privacy/,
    );
    expect(
      admissionProblem({
        ...baseRow!,
        portal_url: "https://example.org/sign-in",
      }),
    ).toMatch(/privacy|sign-in/);
  });
});

describe("discovered-page geography", () => {
  it("reads a city program as a city program, not a national one", () => {
    const scope = deriveGeographicScope({
      url: "https://www.cityofmadison.com/dpced/economic-development/funding/facade-improvement-grant-program",
      host: "cityofmadison.com",
      title: "Facade Improvement Grant Program",
      funder: "City of Madison Economic Development",
      text: "Matching grants for facade work by businesses in the City of Madison.",
    });
    expect(scope.restriction).toBe("city");
    expect(scope.states).toEqual(["WI"]);
    expect(scope.scope.allowedCities).toEqual(["Madison"]);
  });

  it("reads a state agency page as that state, including from its host", () => {
    const scope = deriveGeographicScope({
      url: "https://dhcd.maryland.gov/neighborhood-revitalization/community-development-funding/state-revitalization-programs/maryland-facade-improvement-program",
      host: "dhcd.maryland.gov",
      title:
        "Maryland Facade Improvement Program | Maryland Department of Housing and Community Development",
      funder: "Maryland Department of Housing and Community Development",
      text: "The program serves businesses in the State of Maryland.",
    });
    expect(scope.restriction).toBe("state");
    expect(scope.states).toEqual(["MD"]);
  });

  it("keeps a foundation filing address from becoming a state restriction", () => {
    const scope = deriveGeographicScope({
      url: "https://projects.propublica.org/nonprofits/organizations/520591859",
      host: "propublica.org",
      title: "Black and African American founders: Some Family Foundation",
      funder: "Some Family Foundation",
      text: "Private grantmaking foundation in Baltimore, MD, matched by name. Its IRS filing is a historical tax return.",
    });
    expect(scope.restriction).toBeNull();
    expect(scope.states).toEqual([]);
  });

  it("makes a row national only when the page says so", () => {
    const nationwide = deriveGeographicScope({
      url: "https://www.somefoundation.org/grants",
      host: "somefoundation.org",
      title: "Founder Grant",
      funder: "Some Foundation",
      text: "Open to for-profit founders nationwide.",
    });
    expect(nationwide.restriction).toBe("national");

    const unstated = deriveGeographicScope({
      url: "https://www.somefoundation.org/grants",
      host: "somefoundation.org",
      title: "Founder Grant",
      funder: "Some Foundation",
      text: "Open to for-profit founders with a working prototype.",
    });
    expect(unstated.restriction).toBeNull();
  });
});
