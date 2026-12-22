import { describe, expect, it } from "vitest";

import {
  buildPortalSiteScanScript,
  buildPortalScanSiteGrantRows,
  parsePortalSiteScanResult,
  PORTAL_SITE_SCAN_MAX_PAGES,
  PORTAL_SITE_SCAN_MAX_TEXT,
  PORTAL_SITE_SCAN_TIME_BUDGET_MS,
  type PortalSiteScanPage,
} from "@/lib/grants/portal-site-scan";
import {
  parsePortalConnectionRecords,
  parsePortalScanCadence,
  portalConnectionSummary,
  portalScanIsDue,
  portalScanNextAt,
} from "@/lib/grants/portal-browser";

const NOW = new Date("2026-12-21T12:00:00.000Z");
const LOGIN = "https://portal.example.com/login";
const LIST = "https://portal.example.com/grants";

function page(input: {
  url?: string;
  title?: string;
  heading?: string;
  siteName?: string;
  description?: string;
  text?: string;
  fields?: PortalSiteScanPage["fields"];
}): PortalSiteScanPage {
  return {
    url: input.url ?? "https://portal.example.com/grants/growth",
    title: input.title ?? "Small Business Growth Grant",
    heading: input.heading ?? "Small Business Growth Grant",
    siteName: input.siteName ?? "Example Community Foundation",
    description: input.description ?? "",
    text: input.text ?? "",
    fields: input.fields ?? [],
  };
}

const GROWTH_TEXT = `Small Business Growth Grant
Offered by Example Community Foundation
Eligibility: For-profit small businesses located in Iowa may apply.
Awards range from $5,000 to $25,000.
Applications are due March 15, 2027.
No application fee is required.
Review criteria
1. Business need (30 points)
2. Use of funds (30 points)
3. Community impact (40 points)`;

const GROWTH_DETAILS: PortalSiteScanPage = page({
  url: "https://portal.example.com/grants/growth",
  text: GROWTH_TEXT,
  fields: [
    {
      label: "Describe how you will use the grant.",
      help: "Up to 250 words.",
      required: true,
      maxLength: 2000,
    },
  ],
});

describe("portal site scan script", () => {
  it("is a valid function expression, accepts a same-site list link and escapes secrets", () => {
    const script = buildPortalSiteScanScript({
      loginUrl: LOGIN,
      scanUrl: LIST,
      username: "owner@example.com",
      password: "p<ss>word\"'\n",
    });
    expect(() => new Function(`return (${script});`)).not.toThrow();
    expect(script.startsWith("async ({ page }) =>")).toBe(true);
    expect(script).toContain(LIST);
    expect(script).not.toContain("p<ss>");
    expect(script).toContain("p\\u003css");
    expect(script).not.toMatch(/solveCaptchas|2captcha|anticaptcha/iu);
    expect(script).toContain("marketingWords");
    expect(script).toContain("newsletter|subscribe");
    expect(script).toContain("subscribe|unsubscribe|newsletter");
    expect(script).toContain('[role="switch"]');
    expect(script).toContain("The scan reached its page or time limit.");
    expect(PORTAL_SITE_SCAN_MAX_PAGES).toBe(60);
    expect(PORTAL_SITE_SCAN_TIME_BUDGET_MS).toBeGreaterThan(95_000);
    expect(() =>
      buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: "https://other.example.net/grants",
        username: "owner",
        password: "secret",
      }),
    ).toThrow(/same website/iu);
  });

  it("follows same-site grant links, captures pages and reports a page limit honestly", async () => {
    const run = await runScanScriptWithFakePage(
      buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: LIST,
        username: "owner",
        password: "secret",
      }),
      {
        loginUrl: LOGIN,
        landingUrl: "https://portal.example.com/dashboard",
        snapshots: {
          [LIST]: {
            url: LIST,
            title: "Grants | Example Foundation",
            heading: "Grants",
            siteName: "Example Community Foundation",
            description: "",
            text: "Available grants",
            fields: [],
            links: [
              { href: LIST, text: "Grants", kind: "grant" },
              { href: "https://other.example.net/grants/evil", text: "Evil grant", kind: "grant" },
              {
                href: "https://portal.example.com/grants/growth",
                text: "Small Business Growth Grant",
                kind: "grant",
              },
              { href: "https://portal.example.com/logout", text: "Log out", kind: "grant" },
              {
                href: "https://portal.example.com/newsletter",
                text: "Subscribe to our newsletter",
                kind: "grant",
              },
            ],
          },
          "https://portal.example.com/grants/growth": {
            url: "https://portal.example.com/grants/growth",
            title: "Small Business Growth Grant",
            heading: "Small Business Growth Grant",
            siteName: "Example Community Foundation",
            description: "",
            text: GROWTH_TEXT,
            fields: [],
            links: [],
          },
        },
      },
    );
    expect(run.result).toMatchObject({ status: "ok", pagesVisited: 2, truncated: false });
    const pages = run.result["pages"] as PortalSiteScanPage[];
    expect(pages.map((entry) => entry.url)).toEqual([
      LIST,
      "https://portal.example.com/grants/growth",
    ]);
    expect(run.navigations).not.toContain("https://other.example.net/grants/evil");
    expect(run.navigations).not.toContain("https://portal.example.com/logout");
    expect(run.navigations).not.toContain("https://portal.example.com/newsletter");
    expect(pages.some((entry) => /newsletter/iu.test(entry.url))).toBe(false);
  }, 20_000);

  it("reads page headers and skips account or settings pages and their links", async () => {
    const settingsUrl = "https://portal.example.com/menu/options";
    const hiddenGrantUrl = "https://portal.example.com/grants/hidden";
    const grantPage = (url: string) => ({
      url,
      title: "Small Business Growth Grant",
      heading: "Small Business Growth Grant",
      siteName: "Example Community Foundation",
      description: "",
      text: GROWTH_TEXT,
      fields: [],
      links: [],
    });
    const run = await runScanScriptWithFakePage(
      buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: LIST,
        username: "owner",
        password: "secret",
      }),
      {
        loginUrl: LOGIN,
        landingUrl: "https://portal.example.com/dashboard",
        snapshots: {
          [LIST]: {
            url: LIST,
            title: "Grants",
            heading: "Grants",
            siteName: "Example Community Foundation",
            description: "",
            text: "Available grants",
            fields: [],
            links: [
              { href: settingsUrl, text: "Grant settings", kind: "grant" },
              {
                href: "https://portal.example.com/grants/growth",
                text: "Small Business Growth Grant",
                kind: "grant",
              },
            ],
          },
          [settingsUrl]: {
            url: settingsUrl,
            title: "Account Settings",
            heading: "Notifications",
            siteName: "Example Community Foundation",
            description: "",
            text: "Turn email notifications on or off.",
            fields: [],
            links: [{ href: hiddenGrantUrl, text: "Hidden grant", kind: "grant" }],
          },
          "https://portal.example.com/grants/growth": grantPage(
            "https://portal.example.com/grants/growth",
          ),
          [hiddenGrantUrl]: grantPage(hiddenGrantUrl),
        },
      },
    );
    expect(run.result).toMatchObject({ status: "ok", pagesVisited: 2 });
    const pages = run.result["pages"] as PortalSiteScanPage[];
    expect(pages.map((entry) => entry.url)).toEqual([
      LIST,
      "https://portal.example.com/grants/growth",
    ]);
    expect(run.navigations).not.toContain(hiddenGrantUrl);
  }, 20_000);

  it("keeps grant pages whose path starts with about or contact and skips newsletter links", async () => {
    const grantPage = (url: string) => ({
      url,
      title: "Small Business Growth Grant",
      heading: "Small Business Growth Grant",
      siteName: "Example Community Foundation",
      description: "",
      text: GROWTH_TEXT,
      fields: [],
      links: [],
    });
    const aboutUrl = "https://portal.example.com/grants/about-our-fund";
    const contactUrl = "https://portal.example.com/grants/contactless-payment-upgrade";
    const loginSubUrl = "https://login.portal.example.com/grants/growth";
    const run = await runScanScriptWithFakePage(
      buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: LIST,
        username: "owner",
        password: "secret",
      }),
      {
        loginUrl: LOGIN,
        landingUrl: "https://portal.example.com/dashboard",
        snapshots: {
          [LIST]: {
            url: LIST,
            title: "Grants",
            heading: "Grants",
            siteName: "Example Community Foundation",
            description: "",
            text: "Available grants",
            fields: [],
            links: [
              { href: aboutUrl, text: "About our fund grant", kind: "grant" },
              { href: contactUrl, text: "Contactless payment upgrade grant", kind: "grant" },
              { href: loginSubUrl, text: "Growth grant", kind: "grant" },
              { href: "https://portal.example.com/newsletter", text: "Newsletter", kind: "grant" },
            ],
          },
          [aboutUrl]: grantPage(aboutUrl),
          [contactUrl]: grantPage(contactUrl),
          [loginSubUrl]: grantPage(loginSubUrl),
        },
      },
    );
    expect(run.result).toMatchObject({ status: "ok" });
    expect(run.navigations).toContain(aboutUrl);
    expect(run.navigations).toContain(contactUrl);
    expect(run.navigations).toContain(loginSubUrl);
    expect(run.navigations).not.toContain("https://portal.example.com/newsletter");
  }, 20_000);

  it("stops on a CAPTCHA or verification code instead of trying to get past it", async () => {
    const captcha = await runScanScriptWithFakePage(
      buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: LIST,
        username: "owner",
        password: "secret",
      }),
      {
        loginUrl: LOGIN,
        landingUrl: "https://portal.example.com/dashboard",
        snapshots: {},
        captcha: true,
      },
    );
    expect(captcha.navigations).toEqual([LOGIN]);
    expect(captcha.result).toMatchObject({ status: "needs_user" });
    expect(String(captcha.result["message"])).toMatch(/CAPTCHA/iu);

    const mfa = await runScanScriptWithFakePage(
      buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: LIST,
        username: "owner",
        password: "secret",
      }),
      {
        loginUrl: LOGIN,
        landingUrl: "https://portal.example.com/dashboard",
        snapshots: {},
        mfaOnList: true,
      },
    );
    expect(mfa.result).toMatchObject({ status: "needs_user" });
    expect(String(mfa.result["message"])).toMatch(/verification code/iu);
  });

  it("parses only recognized replies and keeps https pages", () => {
    const parsed = parsePortalSiteScanResult({
      status: "ok",
      message: "Read 1 page.",
      pages: [
        {
          url: "https://portal.example.com/grants/growth",
          title: "Growth Grant",
          heading: "Growth Grant",
          text: "A grant page.",
          fields: [],
        },
        { url: "javascript:alert(1)", text: "bad", fields: [] },
      ],
      pagesVisited: 1,
      linksFound: 2,
      truncated: false,
    });
    expect(parsed?.status).toBe("ok");
    if (parsed?.status === "ok") {
      expect(parsed.pages).toHaveLength(1);
      expect(parsed.pages[0]?.text.length).toBeLessThanOrEqual(PORTAL_SITE_SCAN_MAX_TEXT);
    }
    expect(parsePortalSiteScanResult({ status: "other" })).toBeNull();
    expect(parsePortalSiteScanResult({ status: "needs_user", message: "Sign in." })).toMatchObject({
      status: "needs_user",
      message: "Sign in.",
    });
  });
});

describe("portal scan schedule", () => {
  it("computes weekly and monthly due times and ignores off or unknown values", () => {
    expect(portalScanNextAt("weekly", "2026-12-01T10:00:00.000Z", NOW)).toBe(
      "2026-12-08T10:00:00.000Z",
    );
    expect(portalScanNextAt("monthly", "2026-01-31T10:00:00.000Z", NOW)).toBe(
      "2026-02-28T10:00:00.000Z",
    );
    expect(portalScanNextAt("off", "2026-12-01T10:00:00.000Z", NOW)).toBeUndefined();
    expect(
      portalScanIsDue(
        { scanCadence: "weekly", lastScanAt: "2026-12-01T10:00:00.000Z" },
        new Date("2026-12-08T09:59:59.000Z"),
      ),
    ).toBe(false);
    expect(
      portalScanIsDue(
        { scanCadence: "weekly", lastScanAt: "2026-12-01T10:00:00.000Z" },
        new Date("2026-12-08T10:00:00.000Z"),
      ),
    ).toBe(true);
    expect(
      portalScanIsDue(
        { scanCadence: "monthly", lastScanAt: "2026-12-01T10:00:00.000Z" },
        new Date("2026-12-31T09:00:00.000Z"),
      ),
    ).toBe(false);
    expect(
      portalScanIsDue(
        { scanCadence: "monthly", lastScanAt: "2026-12-01T10:00:00.000Z" },
        new Date("2027-01-01T10:00:00.000Z"),
      ),
    ).toBe(true);
    expect(portalScanIsDue({ scanCadence: "off" }, NOW)).toBe(false);
    expect(portalScanIsDue({ scanCadence: "weekly" }, NOW)).toBe(true);
    expect(portalScanNextAt("weekly", "2026-12-01T10:00:00.000Z", NOW, "error")).toBe(
      "2026-12-01T11:00:00.000Z",
    );
    expect(
      portalScanIsDue(
        { scanCadence: "weekly", lastScanAt: "2026-12-01T10:00:00.000Z", lastScanStatus: "error" },
        new Date("2026-12-01T10:59:00.000Z"),
      ),
    ).toBe(false);
    expect(
      portalScanIsDue(
        { scanCadence: "weekly", lastScanAt: "2026-12-01T10:00:00.000Z", lastScanStatus: "error" },
        new Date("2026-12-01T11:00:00.000Z"),
      ),
    ).toBe(true);
    expect(
      portalScanIsDue(
        {
          scanCadence: "weekly",
          lastScanAt: "2026-12-01T10:00:00.000Z",
          lastScanStatus: "needs_user",
        },
        new Date("2026-12-01T11:00:00.000Z"),
      ),
    ).toBe(false);
    expect(parsePortalScanCadence("weekly")).toBe("weekly");
    expect(parsePortalScanCadence("daily")).toBe("off");
  });

  it("keeps the scan schedule and last result on the saved login summary", () => {
    const records = parsePortalConnectionRecords([
      {
        id: "one",
        loginUrl: LOGIN,
        scanUrl: LIST,
        credential: "cipher",
        updatedAt: "2026-12-01T10:00:00.000Z",
        scanCadence: "weekly",
        lastScanAt: "2026-12-01T10:00:00.000Z",
        lastScanStatus: "ok",
        lastScanMessage: "Saved 2 grants.",
        lastScanSaved: 2,
      },
      { id: "two", loginUrl: LOGIN, credential: "cipher" },
    ]);
    expect(records).toHaveLength(2);
    const summary = portalConnectionSummary(records[0]!, new Date("2026-12-02T00:00:00.000Z"));
    expect(summary).toMatchObject({
      scanUrl: LIST,
      scanCadence: "weekly",
      scanNextAt: "2026-12-08T10:00:00.000Z",
      lastScanAt: "2026-12-01T10:00:00.000Z",
      lastScanStatus: "ok",
      lastScanMessage: "Saved 2 grants.",
      lastScanSaved: 2,
    });
    expect(portalConnectionSummary(records[1]!, NOW).scanCadence).toBe("off");
  });
});

describe("portal site scan grant rows", () => {
  it("turns a complete grant page into a shared feed row with prompts and criteria", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: LIST,
          title: "Grants | Example Foundation",
          heading: "Grants",
          text: "Available grants. Small businesses can apply. Awards up to $25,000. Deadline March 15, 2027.",
        }),
        GROWTH_DETAILS,
      ],
      now: NOW,
    });
    expect(result.admitted).toHaveLength(1);
    expect(result.skipped.some((item) => /grant list page/iu.test(item.reason))).toBe(true);
    const row = result.rows[0]!;
    expect(row).toMatchObject({
      title: "Small Business Growth Grant",
      funder: "Example Community Foundation",
      funder_type: "private_foundation",
      pool_tier: "foundation",
      grant_tier: "Foundation",
      amount_min: 5000,
      amount_max: 25000,
      award_floor: 5000,
      award_ceiling: 25000,
      status: "open",
      deadline: "2027-03-15",
      close_date: "2027-03-15",
      is_rolling: false,
      eligible_entity_types: ["for_profit"],
      states: ["IA"],
      eligible_states: ["IA"],
      geographic_restriction: "state",
      directory_only: false,
      is_free_to_apply: true,
      source_system: "owner_portal_scan",
      extraction_status: "portal_scan",
      direct_apply_url: "https://portal.example.com/grants/growth",
    });
    expect(String(row["id"])).toMatch(/^portal-scan-portal-example-com-growth-/u);
    expect(String(row["summary_text"])).toMatch(/Live page checked 2026-12-21/u);
    const prompts = row["extracted_prompts"] as Array<Record<string, unknown>>;
    expect(
      prompts.some((prompt) =>
        /Describe how you will use the grant/iu.test(String(prompt["question"])),
      ),
    ).toBe(true);
    const criteria = row["rubric_criteria"] as Array<Record<string, unknown>>;
    expect(criteria.some((item) => /Business need/iu.test(String(item["criterion"])))).toBe(true);
    expect(Array.isArray(row["prerequisites"])).toBe(true);
  });

  it("accepts a rolling national program with a floor-less award and explicit business wording", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/rolling",
          title: "Main Street Microgrant",
          heading: "Main Street Microgrant",
          text: `Main Street Microgrant
Provided by Main Street Fund
Open to small businesses across the United States.
Awards up to $10,000.
Applications are accepted on a rolling basis.
No application fee.`,
          fields: [],
        }),
      ],
      now: NOW,
    });
    expect(result.admitted).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      amount_min: 0,
      amount_max: 10000,
      is_rolling: true,
      deadline: "Rolling",
      close_date: null,
      states: ["ALL"],
      geographic_restriction: null,
    });
  });

  it("saves live-style pages whose amount follows the words, tags women-owned limits and keeps US-wide scope", () => {
    const helen = page({
      url: "https://portal.example.com/grants/hey-helen",
      title: "Hey Helen Grant",
      heading: "Hey Helen Grant",
      siteName: "Visionaries",
      text: `Presented by Visionaries
$10,000 to fund your vision and fuel your future.
The Hey Helen Grant gives $10,000 in financial support each month to women founders building mission-driven businesses in the USA.
Open to US-based, women-owned businesses making less than $1,000,000 per year.
This grant is open to businesses that are at least 50% or more women-owned, generate less than $1M in annual revenue, and are legally registered in the United States.
The deadline to apply for the next $10,000 Hey Helen Grant is December 31, 2026.
How will you use the $10,000 grant?
What Is the Hey Helen Grant?
How It Works
Who Should Apply`,
    });
    const skip = page({
      url: "https://portal.example.com/grants/skip-1k",
      title: "Skip $1,000 Instant Grants",
      heading: "Skip $1,000 Instant Grants",
      siteName: "Skip",
      text: `Eligible Geography US-wide
Current Status Open
Typical Amount $1,000 x 6
Apply Now
The Skip Instant Grants are recurring $1,000 grants awarded to small business owners through live drawings held multiple times each week.
Applicants must be U.S.-based entrepreneurs aged 18 or older and complete the required questions before entering a live drawing. No purchase is necessary.
You May Also Be Interested In
$10,000 Growth Grants
Verizon $10,000 Grants`,
    });
    const closedStatus = page({
      url: "https://portal.example.com/grants/closed-status",
      title: "Skip $10,000 Grants",
      heading: "$10,000 Grants Open to All US Entrepreneurs",
      siteName: "Skip",
      description: "Apply for Skip's $10,000 small business grants.",
      text: `Current Status
Closed
Typical Amount $10,000 x 2
Get Notified`,
    });
    const result = buildPortalScanSiteGrantRows({ pages: [helen, skip, closedStatus], now: NOW });
    expect(result.admitted).toHaveLength(2);
    expect(result.skipped.map((item) => item.reason)).toContain(
      "The page says this grant is closed.",
    );
    const helenRow = result.rows.find((row) => /Hey Helen/iu.test(String(row["title"])))!;
    expect(helenRow).toMatchObject({
      funder: "Visionaries",
      amount_min: 0,
      amount_max: 10000,
      eligible_states: ["ALL"],
      geographic_restriction: null,
      demographic_set_asides: ["women_owned"],
      requires_strict_demographic: true,
    });
    expect(JSON.stringify(helenRow["prerequisites"])).toMatch(/Size limit/);
    const helenPrompts = (helenRow["extracted_prompts"] as Array<Record<string, unknown>>).map(
      (prompt) => String(prompt["question"]),
    );
    expect(helenPrompts.some((question) => /How will you use/iu.test(question))).toBe(true);
    expect(
      helenPrompts.some((question) =>
        /What Is the Hey Helen Grant|How It Works|Who Should Apply/iu.test(question),
      ),
    ).toBe(false);
    const skipRow = result.rows.find((row) => /Instant Grants/iu.test(String(row["title"])))!;
    expect(skipRow).toMatchObject({
      amount_min: 0,
      amount_max: 1000,
      eligible_states: ["ALL"],
      deadline: "Check current cycle",
      is_rolling: false,
    });
  });

  it("skips a grant limited to a city or county instead of offering it nationwide", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/la-relief",
          title: "Local Relief Grant",
          heading: "Local Relief Grant",
          text: `Offered by Example Fund
Open to small businesses in the city of Los Angeles.
Awards up to $5,000.
Applications are due March 15, 2027.`,
        }),
      ],
      now: NOW,
    });
    expect(result.rows).toHaveLength(0);
    expect(result.skipped[0]?.reason).toMatch(/city, county or local area/iu);
  });

  it("skips nonprofit-only, repayable, closed, future and incomplete pages with plain reasons", () => {
    const base = {
      title: "Test Grant",
      heading: "Test Grant",
      text: `Offered by Example Fund
For-profit small businesses in Iowa may apply.
Awards up to $10,000.
Applications are due March 15, 2027.`,
    };
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          ...base,
          url: "https://portal.example.com/grants/nonprofit",
          heading: "Nonprofit Grant",
          title: "Nonprofit Grant",
          text: `For nonprofit organizations only. Awards up to $10,000. Deadline March 15, 2027.`,
        }),
        page({
          ...base,
          url: "https://portal.example.com/grants/loan",
          heading: "Loan Fund",
          title: "Loan Fund",
          text: `For-profit small businesses in Iowa may apply. A repayable loan up to $10,000. Deadline March 15, 2027.`,
        }),
        page({
          ...base,
          url: "https://portal.example.com/grants/closed",
          heading: "Closed Grant",
          title: "Closed Grant",
          text: `${base.text} This program is closed.`,
        }),
        page({
          ...base,
          url: "https://portal.example.com/grants/future",
          heading: "Future Grant",
          title: "Future Grant",
          text: `${base.text} Applications open April 1, 2027.`,
        }),
        page({
          ...base,
          url: "https://portal.example.com/grants/no-amount",
          heading: "No Amount Grant",
          title: "No Amount Grant",
          text: `Offered by Example Fund. For-profit small businesses in Iowa may apply. Applications are due March 15, 2027.`,
        }),
        page({
          ...base,
          url: "https://portal.example.com/grants/no-eligibility",
          heading: "No Eligibility Grant",
          title: "No Eligibility Grant",
          text: `Offered by Example Fund. Awards up to $10,000. Applications are due March 15, 2027.`,
        }),
        page({
          ...base,
          url: "https://portal.example.com/grants/fee",
          heading: "Fee Grant",
          title: "Fee Grant",
          text: `${base.text} A $50 application fee is required.`,
        }),
      ],
      now: NOW,
    });
    expect(result.rows).toHaveLength(0);
    expect(result.skipped.map((item) => item.reason)).toEqual(
      expect.arrayContaining([
        "This grant is limited to nonprofit organizations.",
        expect.stringMatching(/loan, equity or other repayable/iu),
        "The page says this grant is closed.",
        "The application window has not opened yet.",
        "No usable award amount was found on the page.",
        "The page does not clearly say a for-profit business can apply.",
        "The page mentions an application fee.",
      ]),
    );
  });

  it("skips past deadlines, junk pages and duplicate listings", () => {
    const expired = page({
      url: "https://portal.example.com/grants/expired",
      title: "Expired Grant",
      heading: "Expired Grant",
      text: `For-profit small businesses in Iowa may apply. Awards up to $10,000. Deadline January 15, 2026.`,
    });
    const duplicate = page({
      ...GROWTH_DETAILS,
      url: "https://portal.example.com/grants/growth-copy",
    });
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({ url: LIST, title: "Grants", heading: "Grants", text: "Available grants." }),
        expired,
        GROWTH_DETAILS,
        duplicate,
      ],
      now: NOW,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.skipped.map((item) => item.reason)).toEqual(
      expect.arrayContaining([
        "The grant deadline has passed.",
        "Another page in this scan already covered this grant.",
      ]),
    );
  });

  it("drops private owner login terms from prompts and criteria", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          ...GROWTH_DETAILS,
          fields: [
            {
              label: "Describe the owner@example.com account growth plan.",
              help: "",
              required: true,
            },
          ],
        }),
      ],
      now: NOW,
      privateTerms: ["owner@example.com"],
    });
    expect(result.admitted).toHaveLength(1);
    const prompts = result.rows[0]?.["extracted_prompts"] as Array<Record<string, unknown>>;
    expect(
      prompts.every((prompt) => !String(prompt["question"]).includes("owner@example.com")),
    ).toBe(true);
  });
});

type FakeSnapshot = {
  url: string;
  title: string;
  heading: string;
  siteName: string;
  description: string;
  text: string;
  fields: unknown[];
  links: Array<{ href: string; text: string; kind: string }>;
};

async function runScanScriptWithFakePage(
  script: string,
  options: {
    loginUrl: string;
    landingUrl: string;
    snapshots: Record<string, FakeSnapshot>;
    captcha?: boolean;
    mfaOnList?: boolean;
  },
): Promise<{ result: Record<string, unknown>; navigations: string[] }> {
  let url = options.loginUrl;
  const navigations: string[] = [];
  let signedIn = false;
  const page = {
    url: () => url,
    goto: async (next: string) => {
      navigations.push(next);
      url = next;
      if (next === options.loginUrl) signedIn = false;
      return null;
    },
    waitForNavigation: async () => {
      signedIn = true;
      url = options.landingUrl;
      return null;
    },
    waitForLoadState: async () => null,
    evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) => {
      const source = String(fn);
      if (arg && typeof arg === "object" && "username" in arg && "password" in arg) {
        return { ok: true };
      }
      if (source.includes("headings")) {
        const snap = options.snapshots[url];
        return {
          url,
          title: snap?.title ?? "Grants",
          path: new URL(url).pathname,
          headings: snap ? [snap.heading].filter(Boolean) : [],
        };
      }
      if (source.includes("loginHost") && source.includes("maxText")) {
        return (
          options.snapshots[url] ?? {
            url,
            title: "Missing",
            heading: "",
            siteName: "",
            description: "",
            text: "",
            fields: [],
            links: [],
          }
        );
      }
      if (!signedIn) {
        return {
          url,
          title: "Sign in",
          hasPassword: true,
          hasCaptcha: Boolean(options.captcha),
          hasMfa: false,
          text: options.captcha ? "complete the captcha" : "sign in",
        };
      }
      return {
        url,
        title: "Grants",
        hasPassword: false,
        hasCaptcha: false,
        hasMfa: Boolean(options.mfaOnList) && url === LIST,
        text: options.mfaOnList ? "verification code" : "welcome",
      };
    },
  };
  const runner = new Function(`return (${script});`)() as (args: {
    page: typeof page;
  }) => Promise<Record<string, unknown>>;
  return { result: await runner({ page }), navigations };
}
