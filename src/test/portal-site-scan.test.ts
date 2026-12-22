import { describe, expect, it } from "vitest";

import {
  buildPortalSiteScanScript,
  buildPortalScanSiteGrantRows,
  buildPublicApplicationPage,
  buildPublicDocumentPage,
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

  it("continues a long scan from a saved link queue and returns the links left over", async () => {
    const grantUrl = "https://portal.example.com/grants/second";
    const run = await runScanScriptWithFakePage(
      buildPortalSiteScanScript({
        loginUrl: LOGIN,
        scanUrl: LIST,
        username: "owner",
        password: "secret",
        resume: {
          queue: [{ url: grantUrl, from: "", application: false }],
          visited: [LIST],
        },
      }),
      {
        loginUrl: LOGIN,
        landingUrl: "https://portal.example.com/dashboard",
        snapshots: {
          [grantUrl]: {
            url: grantUrl,
            title: "Small Business Growth Grant",
            heading: "Small Business Growth Grant",
            siteName: "Example Community Foundation",
            description: "",
            text: GROWTH_TEXT,
            fields: [],
            links: [],
          },
          [LIST]: {
            url: LIST,
            title: "Grants",
            heading: "Grants",
            siteName: "Example Community Foundation",
            description: "",
            text: "Available grants",
            fields: [],
            links: [],
          },
        },
      },
    );
    expect(run.result).toMatchObject({
      status: "ok",
      pagesVisited: 1,
      truncated: false,
      unreadPages: 0,
      stopReason: "",
    });
    expect(run.navigations).toContain(grantUrl);
    expect(run.navigations).not.toContain(LIST);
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

  it("keeps reading other grants when an application page lands on a sign-in wall", async () => {
    const grantA = "https://portal.example.com/grants/growth-a";
    const grantB = "https://portal.example.com/grants/growth-b";
    const applyWall = "https://portal.example.com/grants/growth-a/apply";
    const applyB = "https://portal.example.com/grants/growth-b/apply";
    const grantText = (name: string) =>
      `${name}\nOffered by Example Community Foundation\nFor-profit small businesses in Iowa may apply.\nAwards up to $10,000.\nApplications are due March 15, 2027.\nNo application fee is required.`;
    const detail = (
      url: string,
      name: string,
      links: FakeSnapshot["links"] = [],
    ): FakeSnapshot => ({
      url,
      title: name,
      heading: name,
      siteName: "Example Community Foundation",
      description: "",
      text: grantText(name),
      fields: [],
      links,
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
        signInAgainUrls: [applyWall],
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
              { href: grantA, text: "Growth Grant A", kind: "grant" },
              { href: grantB, text: "Growth Grant B", kind: "grant" },
            ],
          },
          [grantA]: detail(grantA, "Growth Grant A", [
            { href: applyWall, text: "Start your application", kind: "application" },
          ]),
          [grantB]: detail(grantB, "Growth Grant B", [
            { href: applyB, text: "Apply now", kind: "application" },
          ]),
          [applyWall]: {
            url: applyWall,
            title: "Start your application",
            heading: "Start your application",
            siteName: "Example Community Foundation",
            description: "",
            text: "Sign in to continue your application.",
            fields: [],
            links: [],
          },
          [applyB]: {
            url: applyB,
            title: "Account Settings",
            heading: "Start your application",
            siteName: "Example Community Foundation",
            description: "",
            text: "Tell us about the project you want to fund.",
            fields: [
              {
                label: "Describe the project you want to fund.",
                help: "",
                required: true,
                kind: "long",
              },
            ],
            links: [],
          },
        },
      },
    );
    expect(run.result["status"]).toBe("ok");
    const pages = run.result["pages"] as Array<Record<string, unknown>>;
    expect(pages.map((entry) => entry["url"])).toEqual([LIST, grantA, grantB, applyB]);
    expect(pages[3]).toMatchObject({ applicationFor: grantB });
    expect(pages.map((entry) => entry["url"])).not.toContain(applyWall);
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
    const partial = parsePortalSiteScanResult({
      status: "ok",
      message: "Read 60 pages. The scan reached its page or time limit.",
      pages: [],
      pagesVisited: 60,
      linksFound: 90,
      truncated: true,
      unreadPages: 30,
      stopReason: "page_limit",
      pagesTextTrimmed: 2,
      nextQueue: [
        { url: "https://portal.example.com/grants/next", from: "", application: false },
        { url: "javascript:alert(1)", from: "", application: false },
      ],
      visitedUrls: ["https://portal.example.com/grants/one", "javascript:alert(1)"],
    });
    expect(partial).toMatchObject({
      status: "ok",
      truncated: true,
      unreadPages: 30,
      stopReason: "page_limit",
      pagesTextTrimmed: 2,
      visitedUrls: ["https://portal.example.com/grants/one"],
      nextQueue: [{ url: "https://portal.example.com/grants/next", from: "", application: false }],
    });
    const trimmed = parsePortalSiteScanResult({
      status: "ok",
      message: "Read 1 page.",
      pages: [
        {
          url: "https://portal.example.com/grants/long",
          text: "x".repeat(PORTAL_SITE_SCAN_MAX_TEXT + 5),
          fields: [],
        },
      ],
      pagesVisited: 1,
      linksFound: 0,
      truncated: false,
    });
    if (trimmed?.status === "ok") expect(trimmed.pages[0]?.textTruncated).toBe(true);
    const longQueue = Array.from({ length: 650 }, (_, index) => ({
      url: `https://portal.example.com/grants/item-${index}`,
      from: "",
      application: false,
    }));
    const queued = parsePortalSiteScanResult({
      status: "ok",
      message: "Read 60 pages. The scan reached its page or time limit.",
      pages: [],
      pagesVisited: 60,
      linksFound: 700,
      truncated: true,
      unreadPages: 650,
      droppedPages: 0,
      stopReason: "page_limit",
      pagesTextTrimmed: 0,
      pagesFieldsTrimmed: 1,
      pagesLinksTrimmed: 2,
      nextQueue: longQueue,
      visitedUrls: ["https://portal.example.com/grants"],
    });
    if (queued?.status === "ok") {
      expect(queued.nextQueue).toHaveLength(650);
      expect(queued.unreadPages).toBe(650);
      expect(queued.pagesFieldsTrimmed).toBe(1);
      expect(queued.pagesLinksTrimmed).toBe(2);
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
        scanResume: {
          queue: [{ url: `${LIST}/next`, from: "", application: false }],
          visited: [LIST],
        },
      },
      { id: "two", loginUrl: LOGIN, credential: "cipher" },
      {
        id: "three",
        loginUrl: LOGIN,
        credential: "cipher",
        scanResume: {
          queue: [{ url: "https://other.example.net/grants/x", from: "", application: false }],
          visited: ["https://other.example.net/"],
        },
      },
    ]);
    expect(records).toHaveLength(3);
    const summary = portalConnectionSummary(records[0]!, new Date("2026-12-02T00:00:00.000Z"));
    expect(summary).toMatchObject({
      scanUrl: LIST,
      scanCadence: "weekly",
      scanNextAt: "2026-12-02T00:00:00.000Z",
      lastScanAt: "2026-12-01T10:00:00.000Z",
      lastScanStatus: "ok",
      lastScanMessage: "Saved 2 grants.",
      lastScanSaved: 2,
      scanHasResume: true,
    });
    expect(portalConnectionSummary(records[1]!, NOW).scanCadence).toBe("off");
    expect(records[2]?.scanResume).toBeUndefined();
    expect(portalScanIsDue(records[0]!, new Date("2026-12-01T10:05:00.000Z"))).toBe(true);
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

  it("captures the exact deadline time and monthly repeat dates from the page", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/monthly",
          title: "Monthly Growth Grant",
          heading: "Monthly Growth Grant",
          text: `Monthly Growth Grant
Provided by Example Community Foundation
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due January 31, 2027 at 5 p.m. Central; applications are accepted monthly on the last day of the month.
No application fee is required.`,
        }),
      ],
      now: NOW,
    });
    expect(result.admitted).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row["geographic_scope"]).toMatchObject({
      deadlineDetail: {
        time: "5 p.m.",
        timeZone: "Central",
        cadence: "monthly",
        repeatLastDay: true,
      },
    });
    expect(JSON.stringify(row["prerequisites"])).toContain("Deadline time: 5 p.m. Central.");
    expect(JSON.stringify(row["prerequisites"])).toContain(
      "Deadline repeats monthly (last day of each month).",
    );
    expect(JSON.stringify(row["summary_text"])).not.toContain("next expected");
  });

  it("keeps the time zone on a plain deadline sentence and closes it after the stated time", () => {
    const plain = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/plain-time",
          title: "Plain Time Grant",
          heading: "Plain Time Grant",
          text: `Plain Time Grant
Provided by Example Community Foundation
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027 at 5 p.m. Eastern.
No application fee is required.`,
        }),
      ],
      now: new Date("2027-03-15T20:00:00.000Z"),
    });
    expect(plain.admitted).toHaveLength(1);
    expect(plain.rows[0]?.["geographic_scope"]).toMatchObject({
      deadlineDetail: { time: "5 p.m.", timeZone: "Eastern" },
    });
    expect(JSON.stringify(plain.rows[0]?.["prerequisites"])).toContain(
      "Deadline time: 5 p.m. Eastern.",
    );
    const after = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/plain-time",
          title: "Plain Time Grant",
          heading: "Plain Time Grant",
          text: `Plain Time Grant
Provided by Example Community Foundation
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027 at 5 p.m. Eastern.
No application fee is required.`,
        }),
      ],
      now: new Date("2027-03-15T21:05:00.000Z"),
    });
    expect(after.rows).toHaveLength(0);
    expect(after.skipped.map((item) => item.reason)).toContain("The grant deadline has passed.");
    const boundary = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/plain-time",
          title: "Plain Time Grant",
          heading: "Plain Time Grant",
          text: `Plain Time Grant
Provided by Example Community Foundation
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027 at 5 p.m. The office is closed on holidays.
No application fee is required.`,
        }),
      ],
      now: NOW,
    });
    expect(boundary.admitted).toHaveLength(1);
    expect(boundary.rows[0]?.["geographic_scope"]).toMatchObject({
      deadlineDetail: { time: "5 p.m." },
    });
    expect(JSON.stringify(boundary.rows[0]?.["prerequisites"])).not.toContain(
      "The office is closed on holidays.",
    );
  });

  it("keeps a Pacific deadline open after UTC midnight until 5 p.m. Pacific", () => {
    const pacificPage = page({
      url: "https://portal.example.com/grants/pacific-time",
      title: "Pacific Time Grant",
      heading: "Pacific Time Grant",
      text: `Pacific Time Grant
Provided by Example Community Foundation
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due January 15, 2027 at 5 p.m. Pacific.
No application fee is required.`,
    });
    const open = buildPortalScanSiteGrantRows({
      pages: [pacificPage],
      now: new Date("2027-01-16T00:30:00.000Z"),
    });
    expect(open.admitted).toHaveLength(1);
    expect(open.rows[0]?.["geographic_scope"]).toMatchObject({
      deadlineDetail: { time: "5 p.m.", timeZone: "Pacific" },
    });
    const closed = buildPortalScanSiteGrantRows({
      pages: [pacificPage],
      now: new Date("2027-01-16T01:05:00.000Z"),
    });
    expect(closed.rows).toHaveLength(0);
    expect(closed.skipped.map((item) => item.reason)).toContain("The grant deadline has passed.");
  });

  it("admits a recurring due day with no single close date and stores its repeat rule", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/recurring",
          title: "Monthly Micro Grant",
          heading: "Monthly Micro Grant",
          text: `Monthly Micro Grant
Provided by Example Community Foundation
For-profit small businesses in Iowa may apply.
Awards up to $2,000.
Applications are due on the 15th of each month at 5 p.m. Central.
No application fee is required.`,
        }),
      ],
      now: NOW,
    });
    expect(result.admitted).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row["deadline"]).toBe("Repeats monthly");
    expect(row["geographic_scope"]).toMatchObject({
      deadlineDetail: {
        time: "5 p.m.",
        timeZone: "Central",
        cadence: "monthly",
        repeatRule: "due the 15th of each month",
        repeatDayOfMonth: 15,
      },
    });
    expect(JSON.stringify(row["prerequisites"])).toContain(
      "Deadline repeats monthly (due the 15th of each month).",
    );
  });

  it("stores the funder identity, role and sponsor type and keeps an administrator separate", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/funder-identity",
          title: "Main Street Foundation Grant",
          heading: "Main Street Foundation Grant",
          text: `Main Street Foundation Grant
Offered by Example Community Foundation
Administered by Iowa Economic Development Authority
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027.
No application fee is required.`,
        }),
      ],
      now: NOW,
    });
    expect(result.admitted).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row).toMatchObject({
      funder_name: "Example Community Foundation",
      funder_type: "private_foundation",
      pool_tier: "foundation",
      grant_tier: "Foundation",
    });
    expect(row["geographic_scope"]).toMatchObject({
      funderIdentity: {
        name: "Example Community Foundation",
        role: "funder",
        sponsorType: "community_foundation",
        source: "page",
        organizations: [
          {
            name: "Iowa Economic Development Authority",
            role: "administrator",
            sponsorType: "state_agency",
          },
        ],
      },
    });
    expect(JSON.stringify(row["prerequisites"])).toContain(
      "Funder identity: Example Community Foundation (community foundation); Administrator: Iowa Economic Development Authority (state agency).",
    );
  });

  it("uses a stated administrator or sponsor instead of the site name and keeps a long funder name", () => {
    const body =
      "For-profit small businesses in Iowa may apply.\nAwards up to $5,000.\nApplications are due March 15, 2027.\nNo application fee is required.";
    const admin = buildPortalScanSiteGrantRows({
      pages: [
        page({
          siteName: "Example Portal",
          title: "Main Street Grant",
          heading: "Main Street Grant",
          text: `Main Street Grant\nAdministered by Iowa Economic Development Authority\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(admin.admitted).toHaveLength(1);
    expect(admin.rows[0]).toMatchObject({
      funder_name: "Iowa Economic Development Authority",
      funder_type: "government",
    });
    expect(admin.rows[0]?.["geographic_scope"]).toMatchObject({
      funderIdentity: {
        name: "Iowa Economic Development Authority",
        role: "administrator",
        sponsorType: "state_agency",
        source: "page",
      },
    });
    const sponsor = buildPortalScanSiteGrantRows({
      pages: [
        page({
          siteName: "Example Portal",
          title: "Main Street Grant",
          heading: "Main Street Grant",
          text: `Main Street Grant\nSponsored by Acme Bank\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(sponsor.admitted).toHaveLength(1);
    expect(sponsor.rows[0]).toMatchObject({ funder_name: "Acme Bank", funder_type: "corporate" });
    expect(sponsor.rows[0]?.["geographic_scope"]).toMatchObject({
      funderIdentity: { name: "Acme Bank", role: "sponsor", sponsorType: "corporation" },
    });
    const longName =
      "The Community Foundation of the Greater Cedar Rapids and East Central Iowa Region for Small Business Development and Growth";
    const long = buildPortalScanSiteGrantRows({
      pages: [
        page({
          siteName: "Example Portal",
          title: "Main Street Grant",
          heading: "Main Street Grant",
          text: `Main Street Grant\nOffered by ${longName}\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(long.admitted).toHaveLength(1);
    expect(long.rows[0]).toMatchObject({
      funder_name: longName,
      funder_type: "private_foundation",
    });
    expect(long.rows[0]?.["geographic_scope"]).toMatchObject({
      funderIdentity: { name: longName, sponsorType: "community_foundation" },
    });
    const split = buildPortalScanSiteGrantRows({
      pages: [
        page({
          siteName: "Example Portal",
          title: "Main Street Grant",
          heading: "Main Street Grant",
          text: `Main Street Grant\nOffered by\nIowa Department of Agriculture\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(split.admitted).toHaveLength(1);
    expect(split.rows[0]).toMatchObject({
      funder_name: "Iowa Department of Agriculture",
      funder_type: "government",
    });
    expect(split.rows[0]?.["geographic_scope"]).toMatchObject({
      funderIdentity: { name: "Iowa Department of Agriculture", sponsorType: "state_agency" },
    });
  });

  it("captures scoring weights from a plain page outline and its official guidelines file", () => {
    const grantUrl = "https://portal.example.com/grants/score";
    const grant = page({
      url: grantUrl,
      title: "Main Street Growth Grant",
      heading: "Main Street Growth Grant",
      text: `Main Street Growth Grant
Provided by Example Community Foundation
For-profit small businesses in Iowa may apply.
Awards range from $5,000 to $25,000.
Applications are due March 15, 2027.
No application fee is required.
Review criteria
1. Business need
2. Use of funds
3. Community impact`,
    });
    const guide: PortalSiteScanPage = {
      url: "https://portal.example.com/guidelines.pdf",
      title: "Official guidelines",
      heading: "",
      siteName: "portal.example.com",
      description: "",
      text: `Official Guidelines
How we score your application
- Business need – 30 points
- Use of funds – 30 points
- Community impact – 40 points`,
      fields: [],
      documentFor: grantUrl,
      documentSource: "public",
    };
    const result = buildPortalScanSiteGrantRows({ pages: [grant, guide], now: NOW });
    expect(result.admitted).toHaveLength(1);
    const criteria = result.rows[0]?.["rubric_criteria"] as Array<Record<string, unknown>>;
    expect(criteria.map((item) => [item["criterion"], item["weightPercent"]])).toEqual([
      ["Business need", 30],
      ["Use of funds", 30],
      ["Community impact", 40],
    ]);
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

  it("captures a city or county program with its local fence instead of calling it national", () => {
    const body =
      "Offered by Example Fund\nAwards up to $5,000.\nApplications are due March 15, 2027.\nNo application fee is required.";
    const city = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/davenport-relief",
          title: "Local Relief Grant",
          heading: "Local Relief Grant",
          text: `Local Relief Grant\nOpen to small businesses in the city of Davenport, Iowa.\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(city.admitted).toHaveLength(1);
    expect(city.rows[0]).toMatchObject({
      geographic_restriction: "city",
      eligible_states: ["IA"],
      geographic_scope: {
        level: "local_county",
        allowedStates: ["IA"],
        allowedCities: ["Davenport"],
      },
    });
    expect(JSON.stringify(city.rows[0]?.["prerequisites"])).toContain(
      "Location: open to applicants in Davenport, IA.",
    );
    const cityNoState = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/la-relief",
          title: "Local Relief Grant",
          heading: "Local Relief Grant",
          text: `Local Relief Grant\nOpen to small businesses in the city of Los Angeles.\nAwards up to $5,000.\nApplications are due March 15, 2027.`,
        }),
      ],
      now: NOW,
    });
    expect(cityNoState.admitted).toHaveLength(1);
    expect(cityNoState.rows[0]?.["geographic_scope"]).toMatchObject({
      level: "local_county",
      allowedCities: ["Los Angeles"],
    });
    const county = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/linn-county",
          title: "County Growth Grant",
          heading: "County Growth Grant",
          text: `County Growth Grant\nOpen to small businesses in Linn County, Iowa.\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(county.admitted).toHaveLength(1);
    expect(county.rows[0]).toMatchObject({
      geographic_restriction: "county",
      geographic_scope: {
        level: "local_county",
        allowedStates: ["IA"],
        allowedCounties: ["Linn County"],
      },
    });
    expect(JSON.stringify(county.rows[0]?.["prerequisites"])).toContain(
      "Location: open to applicants in Linn County, IA.",
    );
    const unnamed = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/local-area",
          title: "Local Relief Grant",
          heading: "Local Relief Grant",
          text: `Local Relief Grant\nOpen to small businesses within the local area.\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(unnamed.rows).toHaveLength(0);
    expect(unnamed.skipped[0]?.reason).toMatch(/does not name the city or county/iu);
  });

  it("reads located-in, based-in and serving wording and keeps St. place names whole", () => {
    const body =
      "Offered by Example Fund\nFor-profit small businesses may apply.\nAwards up to $5,000.\nApplications are due March 15, 2027.\nNo application fee is required.";
    for (const sentence of [
      "Open to small businesses located in Davenport, Iowa.",
      "Eligible businesses must be based in Davenport, Iowa.",
      "Serving small businesses in Davenport, Iowa.",
    ]) {
      const result = buildPortalScanSiteGrantRows({
        pages: [
          page({
            url: "https://portal.example.com/grants/davenport",
            title: "Local Relief Grant",
            heading: "Local Relief Grant",
            text: `Local Relief Grant\n${sentence}\n${body}`,
          }),
        ],
        now: NOW,
      });
      expect(result.admitted, sentence).toHaveLength(1);
      expect(result.rows[0]?.["geographic_scope"], sentence).toMatchObject({
        level: "local_county",
        allowedStates: ["IA"],
        allowedCities: ["Davenport"],
      });
    }
    const saint = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/st-paul",
          title: "Local Relief Grant",
          heading: "Local Relief Grant",
          text: `Local Relief Grant\nCity of St. Paul, Minnesota.\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(saint.admitted).toHaveLength(1);
    expect(saint.rows[0]?.["geographic_scope"]).toMatchObject({
      level: "local_county",
      allowedStates: ["MN"],
      allowedCities: ["St. Paul"],
    });
    expect(JSON.stringify(saint.rows[0]?.["prerequisites"])).toContain(
      "Location: open to applicants in St. Paul, MN.",
    );
    const saintLouis = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/st-louis",
          title: "Local Relief Grant",
          heading: "Local Relief Grant",
          text: `Local Relief Grant\nCity of St. Louis, Missouri.\n${body}`,
        }),
      ],
      now: NOW,
    });
    expect(saintLouis.admitted).toHaveLength(1);
    expect(saintLouis.rows[0]?.["geographic_scope"]).toMatchObject({
      allowedStates: ["MO"],
      allowedCities: ["St. Louis"],
    });
  });

  it("merges same-site application page questions into the grant and records outside apply links", () => {
    const applyPage = {
      ...page({
        url: "https://portal.example.com/grants/growth/apply",
        title: "Start your application",
        heading: "Start your application",
        text: "Tell us about your business goals.\nWhat Is the Growth Grant?\nHow will you use the grant?",
        fields: [
          {
            label: "Describe how you will use the grant.",
            help: "Up to 250 words.",
            required: true,
          },
        ],
      }),
      applicationFor: "https://portal.example.com/grants/growth",
    };
    const result = buildPortalScanSiteGrantRows({ pages: [GROWTH_DETAILS, applyPage], now: NOW });
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row).toMatchObject({
      direct_apply_url: "https://portal.example.com/grants/growth/apply",
      official_application_url: "https://portal.example.com/grants/growth/apply",
      source_solicitation_url: "https://portal.example.com/grants/growth",
    });
    const prompts = (row["extracted_prompts"] as Array<Record<string, unknown>>).map((prompt) =>
      String(prompt["question"]),
    );
    expect(prompts).toContain("Describe how you will use the grant.");
    expect(prompts.some((question) => /How will you use the grant/iu.test(question))).toBe(true);
    expect(prompts.some((question) => /What Is the Growth Grant/iu.test(question))).toBe(false);
    expect(JSON.stringify(row["prerequisites"])).toMatch(
      /Application page: .*apply \(questions read from this page\)/u,
    );
    expect(result.skipped.map((item) => item.reason)).toContain(
      "This is an application form page, not a grant page.",
    );
  });

  it("keeps an outside application link and an apply button as notes without opening them", () => {
    const external = buildPortalScanSiteGrantRows({
      pages: [{ ...GROWTH_DETAILS, applyLinks: ["https://forms.example.net/growth-apply"] }],
      now: NOW,
    });
    expect(external.rows[0]).toMatchObject({
      direct_apply_url: "https://forms.example.net/growth-apply",
      official_application_url: "https://forms.example.net/growth-apply",
    });
    expect(JSON.stringify(external.rows[0]?.["prerequisites"])).toMatch(
      /another website; AutoGrant did not open it/u,
    );
    const button = buildPortalScanSiteGrantRows({
      pages: [{ ...GROWTH_DETAILS, applyControl: "Start Applying" }],
      now: NOW,
    });
    expect(button.rows[0]).toMatchObject({
      direct_apply_url: "https://portal.example.com/grants/growth",
    });
    expect(JSON.stringify(button.rows[0]?.["prerequisites"])).toMatch(
      /button\. AutoGrant did not click it/u,
    );
  });

  it("reads exact questions from a public outside form and skips administrative fees", () => {
    const formPage = buildPublicApplicationPage({
      url: "https://forms.example.net/growth-apply",
      parentUrl: "https://portal.example.com/grants/growth",
      grantTitle: "Small Business Growth Grant",
      documents: [
        {
          text: `Application form questions (copied from the form): https://forms.example.net/growth-apply
Form question: Describe how you will use the grant.
Form question: Describe how you will use the grant.
Form question: What is your business revenue?
Just page text`,
        },
        { text: "Form question: Tell us about the customers you serve today." },
      ],
    });
    expect(formPage).toMatchObject({
      applicationFor: "https://portal.example.com/grants/growth",
      applicationSource: "public",
    });
    expect(formPage?.fields.map((field) => field.label)).toEqual([
      "Describe how you will use the grant.",
      "What is your business revenue?",
      "Tell us about the customers you serve today.",
    ]);
    expect(
      buildPublicApplicationPage({
        url: "https://forms.example.net/empty",
        parentUrl: "https://portal.example.com/grants/growth",
        documents: [{ text: "Sign in to continue." }],
      }),
    ).toBeNull();
    const grant = { ...GROWTH_DETAILS, applyLinks: ["https://forms.example.net/growth-apply"] };
    const result = buildPortalScanSiteGrantRows({ pages: [grant, formPage!], now: NOW });
    const row = result.rows[0]!;
    expect(row).toMatchObject({
      direct_apply_url: "https://forms.example.net/growth-apply",
      official_application_url: "https://forms.example.net/growth-apply",
    });
    expect(JSON.stringify(row["prerequisites"])).toMatch(
      /Application page: .*growth-apply \(questions read from the public form\)/u,
    );
    expect(JSON.stringify(row["prerequisites"])).not.toMatch(/AutoGrant did not open it/u);
    const prompts = (row["extracted_prompts"] as Array<Record<string, unknown>>).map((prompt) =>
      String(prompt["question"]),
    );
    expect(prompts).toContain("Describe how you will use the grant.");
    expect(prompts).toContain("Tell us about the customers you serve today.");

    const fee = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/admin-fee",
          title: "Admin Fee Grant",
          heading: "Admin Fee Grant",
          text: `Offered by Example Fund
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027.
$15 administrative fee applies.`,
        }),
      ],
      now: NOW,
    });
    expect(fee.rows).toHaveLength(0);
    expect(fee.skipped[0]?.reason).toBe("The page mentions an application fee.");
  });

  it("does not turn single-line contact or profile fields into application questions", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/profile-fields",
          title: "Profile Fields Grant",
          heading: "Profile Fields Grant",
          text: `Offered by Example Fund
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027.
No application fee is required.`,
          fields: [
            { label: "Business phone", help: "", required: true, kind: "short" },
            { label: "Business website", help: "", required: false, kind: "short" },
            { label: "Business address", help: "", required: true, kind: "short" },
            { label: "Year founded", help: "", required: false, kind: "short" },
            { label: "EIN number", help: "", required: false, kind: "short" },
            { label: "How many employees do you have?", help: "", required: false, kind: "short" },
            {
              label: "Describe the problem your business solves.",
              help: "",
              required: true,
              kind: "short",
            },
            {
              label: "Describe how the funding will be used.",
              help: "",
              required: true,
              kind: "long",
            },
          ],
        }),
      ],
      now: NOW,
    });
    const prompts = (result.rows[0]?.["extracted_prompts"] as Array<Record<string, unknown>>).map(
      (prompt) => String(prompt["question"]),
    );
    expect(prompts).toEqual([
      "Describe the problem your business solves.",
      "Describe how the funding will be used.",
    ]);
    expect(JSON.stringify(result.rows[0]?.["prerequisites"])).not.toMatch(
      /Business phone|EIN number/u,
    );
  });

  it("validates document links and official document pages in parsed replies", () => {
    const parsed = parsePortalSiteScanResult({
      status: "ok",
      message: "Read 1 page.",
      pages: [
        {
          url: "https://portal.example.com/grants/growth",
          title: "Growth Grant",
          text: "Grant text",
          documentLinks: [
            {
              url: "https://portal.example.com/files/guidelines.pdf",
              text: "Program guidelines (PDF)",
            },
            { url: "http://insecure.example.com/rules.pdf", text: "Rules" },
            { url: "https://portal.example.com/files/guidelines.pdf", text: "Duplicate" },
            { url: "https://portal.example.com/files/rubric.pdf", text: "Scoring rubric" },
          ],
        },
        {
          url: "https://portal.example.com/files/guidelines.pdf",
          title: "Program guidelines (PDF)",
          text: "Full official guidelines text.",
          documentFor: "https://portal.example.com/grants/growth",
          documentLabel: "Program guidelines (PDF)",
          documentSource: "public",
        },
      ],
    });
    expect(parsed?.status).toBe("ok");
    if (!parsed || parsed.status !== "ok") throw new Error("expected an ok reply");
    expect(parsed.pages[0]?.documentLinks).toEqual([
      {
        url: "https://portal.example.com/files/guidelines.pdf",
        text: "Program guidelines (PDF)",
      },
      { url: "https://portal.example.com/files/rubric.pdf", text: "Scoring rubric" },
    ]);
    expect(parsed.pages[1]).toMatchObject({
      documentFor: "https://portal.example.com/grants/growth",
      documentLabel: "Program guidelines (PDF)",
      documentSource: "public",
    });
  });

  it("reads official guidelines files and merges required documents into the grant", () => {
    const parentUrl = "https://portal.example.com/grants/rules";
    const readUrl = "https://portal.example.com/files/2027-guidelines.pdf";
    const unreadUrl = "https://portal.example.com/files/checklist.pdf";
    const docPage = buildPublicDocumentPage({
      url: readUrl,
      parentUrl,
      label: "2027 Program Guidelines (PDF)",
      documents: [
        {
          text: `2027 Small Business Growth Grant Guidelines
Required documents:
- Business plan
- Two years of financial statements
- Copy of your W-9
- Pitch deck (optional)
Applicants must submit a certificate of insurance with the application.
Describe the project you will fund with this grant.`,
        },
      ],
    });
    expect(docPage).toMatchObject({
      documentFor: parentUrl,
      documentLabel: "2027 Program Guidelines (PDF)",
      documentSource: "public",
    });
    expect(
      buildPublicDocumentPage({
        url: readUrl,
        parentUrl,
        documents: [{ text: "Too short." }],
      }),
    ).toBeNull();
    const grant = {
      ...GROWTH_DETAILS,
      url: parentUrl,
      documentLinks: [
        { url: readUrl, text: "2027 Program Guidelines (PDF)" },
        { url: unreadUrl, text: "Application checklist (PDF)" },
      ],
    };
    const result = buildPortalScanSiteGrantRows({ pages: [grant, docPage!], now: NOW });
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row["required_documents"]).toEqual(
      expect.arrayContaining([
        "Business plan",
        "Two years of financial statements",
        "Copy of your W-9",
        "certificate of insurance",
      ]),
    );
    expect(JSON.stringify(row["required_documents"])).not.toMatch(/Pitch deck/iu);
    const notes = (row["prerequisites"] as string[]).join("\n");
    expect(notes).toContain(
      `Official document: ${readUrl} "2027 Program Guidelines (PDF)" (AutoGrant read this file).`,
    );
    expect(notes).toContain(
      `Document link: ${unreadUrl} "Application checklist (PDF)" (AutoGrant did not read this file; open it yourself).`,
    );
    expect(result.skipped).toContainEqual(
      expect.objectContaining({
        url: readUrl,
        reason: "This is an official rules or guidelines file, not a separate grant page.",
      }),
    );
    const prompts = (row["extracted_prompts"] as Array<Record<string, unknown>>).map((prompt) =>
      String(prompt["question"]),
    );
    expect(prompts).toContain("Describe the project you will fund with this grant.");
  });

  it("does not list optional or FAQ-mentioned documents as required", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/docs-filter",
          title: "Docs Filter Grant",
          heading: "Docs Filter Grant",
          text: `Offered by Example Fund
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027.
No application fee is required.
Do I need a W-9 to apply?
Do I need to submit a W-9?
Do I need to submit a business plan?
Is a business license required to apply?
You may need a business license.
A resale certificate is not required.
Business plans are optional and not required.
Required documents:
- Business license
- Resale certificate`,
        }),
      ],
      now: NOW,
    });
    expect(result.rows[0]?.["required_documents"]).toEqual([
      "Business license",
      "Resale certificate",
    ]);
  });

  it("keeps explicit document lists ahead of prose matches and drops near duplicates", () => {
    const result = buildPortalScanSiteGrantRows({
      pages: [
        page({
          url: "https://portal.example.com/grants/ordered-docs",
          title: "Ordered Docs Grant",
          heading: "Ordered Docs Grant",
          text: `Offered by Example Fund
For-profit small businesses in Iowa may apply.
Awards up to $5,000.
Applications are due March 15, 2027.
No application fee is required.
Submit a W-9 with your application.
Submit a business plan with your application.
Required documents:
1. Signed W-9
2. Business plan
3. Commercial lease
4. Written authorization for representatives`,
        }),
      ],
      now: NOW,
    });
    expect(result.rows[0]?.["required_documents"]).toEqual([
      "Signed W-9",
      "Business plan",
      "Commercial lease",
      "Written authorization for representatives",
    ]);
  });

  it("does not admit a same-site guidelines page as a second grant row", () => {
    const guidelinesUrl = "https://portal.example.com/grants/rules/guidelines";
    const grant = {
      ...GROWTH_DETAILS,
      url: "https://portal.example.com/grants/rules",
      documentLinks: [{ url: guidelinesUrl, text: "Program guidelines" }],
    };
    const guidelinesPage = {
      ...GROWTH_DETAILS,
      url: guidelinesUrl,
      title: "2027 Program Guidelines",
      heading: "2027 Program Guidelines",
    };
    const result = buildPortalScanSiteGrantRows({ pages: [grant, guidelinesPage], now: NOW });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.["title"]).toBe("Small Business Growth Grant");
    expect(result.skipped).toContainEqual(
      expect.objectContaining({
        url: guidelinesUrl,
        reason:
          "This page is linked as an official rules or guidelines document, not a separate grant page.",
      }),
    );
  });

  it("applies fee, eligibility, deadline and award rules from a guidelines file to the grant gates", () => {
    const parentUrl = "https://portal.example.com/grants/rules-gate";
    const makeDoc = (url: string, text: string) =>
      buildPublicDocumentPage({
        url,
        parentUrl,
        label: "Official program rules (PDF)",
        documents: [{ text }],
      })!;
    const runWithRules = (doc: PortalSiteScanPage) => {
      const grant = {
        ...GROWTH_DETAILS,
        url: parentUrl,
        documentLinks: [{ url: doc.url, text: "Official program rules (PDF)" }],
      };
      return buildPortalScanSiteGrantRows({ pages: [grant, doc], now: NOW });
    };

    const fee = runWithRules(
      makeDoc(
        "https://portal.example.com/files/fee-rules.pdf",
        "Official program rules. A non-refundable $25 application fee is required for every application. Awards up to $25,000. Applications are due March 15, 2027. For-profit small businesses may apply.",
      ),
    );
    expect(fee.rows).toHaveLength(0);
    expect(
      fee.skipped.some((entry) => entry.reason === "The page mentions an application fee."),
    ).toBe(true);

    const nonprofit = runWithRules(
      makeDoc(
        "https://portal.example.com/files/nonprofit-rules.pdf",
        "Official program rules. Only 501(c)(3) nonprofit organizations may apply. Awards up to $25,000. Applications are due March 15, 2027. No application fee is required.",
      ),
    );
    expect(nonprofit.rows).toHaveLength(0);
    expect(nonprofit.skipped[0]?.reason).toBe("This grant is limited to nonprofit organizations.");

    const openOnly = runWithRules(
      makeDoc(
        "https://portal.example.com/files/open-only-rules.pdf",
        "Official program rules. For-profit businesses are welcome to attend events, but this program is open only to 501(c)(3) nonprofits. Awards up to $25,000. Applications are due March 15, 2027. No application fee is required.",
      ),
    );
    expect(openOnly.rows).toHaveLength(0);
    expect(openOnly.skipped[0]?.reason).toBe("This grant is limited to nonprofit organizations.");

    const past = runWithRules(
      makeDoc(
        "https://portal.example.com/files/past-rules.pdf",
        "Official program rules. For-profit small businesses may apply. Awards up to $25,000. Applications are due January 15, 2026. No application fee is required.",
      ),
    );
    expect(past.rows).toHaveLength(0);
    expect(past.skipped[0]?.reason).toBe("The grant deadline has passed.");

    const amount = runWithRules(
      makeDoc(
        "https://portal.example.com/files/amount-rules.pdf",
        "Official program rules. For-profit small businesses may apply. Awards up to $8,000. Applications are due March 15, 2027. No application fee is required.",
      ),
    );
    expect(amount.rows).toHaveLength(1);
    expect(amount.rows[0]).toMatchObject({ amount_max: 8_000 });
  });

  it("keeps application page links and outside apply links in parsed replies", () => {
    const parsed = parsePortalSiteScanResult({
      status: "ok",
      message: "Read 1 page.",
      pages: [
        {
          url: "https://portal.example.com/grants/growth/apply",
          title: "Start your application",
          text: "Form",
          fields: [],
          applicationFor: "https://portal.example.com/grants/growth",
          applyLinks: [
            "https://forms.example.net/apply",
            "javascript:alert(1)",
            "https://forms.example.net/apply",
          ],
          applyControl: "Start Applying",
        },
      ],
      pagesVisited: 1,
      linksFound: 0,
      truncated: false,
    });
    if (parsed?.status !== "ok") throw new Error("expected an ok reply");
    expect(parsed.pages[0]).toMatchObject({
      applicationFor: "https://portal.example.com/grants/growth",
      applyLinks: ["https://forms.example.net/apply"],
      applyControl: "Start Applying",
    });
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
    signInAgainUrls?: string[];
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
      const wall = Boolean(options.signInAgainUrls?.includes(url));
      return {
        url,
        title: wall ? "Sign in" : "Grants",
        hasPassword: wall,
        hasCaptcha: false,
        hasMfa: Boolean(options.mfaOnList) && url === LIST,
        text: wall ? "sign in" : options.mfaOnList ? "verification code" : "welcome",
      };
    },
  };
  const runner = new Function(`return (${script});`)() as (args: {
    page: typeof page;
  }) => Promise<Record<string, unknown>>;
  return { result: await runner({ page }), navigations };
}
