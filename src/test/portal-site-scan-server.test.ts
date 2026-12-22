import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configured: vi.fn(() => true),
  runScan: vi.fn(async (): Promise<unknown> => ({
    status: "ok",
    pages: [],
    pagesVisited: 0,
    linksFound: 0,
    truncated: false,
    message: "Read 0 pages.",
  })),
  claim: vi.fn(async (): Promise<unknown> => ({
    loginUrl: "https://portal.example.com/login",
    username: "owner",
    password: "secret",
  })),
  record: vi.fn(async () => ({})),
  upsert: vi.fn(async (..._args: unknown[]) => ({ error: null })),
  readPublicUrl: vi.fn(async (): Promise<unknown> => ({
    documents: [],
    notes: [],
    complete: true,
  })),
}));

vi.mock("@/lib/grants/portal-browser.server", () => ({
  portalBrowserConfigured: mocks.configured,
  runPortalSiteScan: mocks.runScan,
}));
vi.mock("@/lib/grants/portal-credentials.server", () => ({
  claimPortalLogin: mocks.claim,
  recordPortalScanOutcome: mocks.record,
}));
vi.mock("@/lib/ai/grant-source.server", () => ({
  readGrantDocumentFromUrl: mocks.readPublicUrl,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({ upsert: mocks.upsert }),
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { email: "magoneesupport@gmail.com" } } }),
      },
    },
  },
}));

import { executePortalSiteScan } from "@/lib/grants/portal-site-scan.server";

const NOW = new Date("2026-12-21T12:00:00.000Z");
const INPUT = {
  ownerUserId: "owner-1",
  connectionId: "11111111-1111-4111-8111-111111111111",
  now: NOW,
};

describe("portal site scan outcome records", () => {
  beforeEach(() => {
    mocks.configured.mockReset().mockReturnValue(true);
    mocks.runScan.mockReset().mockResolvedValue({
      status: "ok",
      pages: [],
      pagesVisited: 0,
      linksFound: 0,
      truncated: false,
      message: "Read 0 pages.",
    });
    mocks.claim.mockReset().mockResolvedValue({
      loginUrl: "https://portal.example.com/login",
      username: "owner",
      password: "secret",
    });
    mocks.record.mockReset().mockResolvedValue({});
    mocks.upsert.mockReset().mockResolvedValue({ error: null });
    mocks.readPublicUrl.mockReset().mockResolvedValue({ documents: [], notes: [], complete: true });
  });

  it("records a missing browser setup instead of retrying every tick with no status", async () => {
    mocks.configured.mockReturnValue(false);
    const report = await executePortalSiteScan(INPUT);
    expect(report.status).toBe("not_configured");
    expect(mocks.record).toHaveBeenCalledWith(
      "owner-1",
      INPUT.connectionId,
      expect.objectContaining({ status: "not_configured", saved: 0 }),
    );
  });

  it("records a login that cannot be read so it does not stay due every ten minutes", async () => {
    mocks.claim.mockRejectedValueOnce(
      new Error("One saved portal login could not be read. Save it again."),
    );
    const report = await executePortalSiteScan(INPUT);
    expect(report.status).toBe("needs_user");
    expect(report.message).toMatch(/Save it again/iu);
    expect(mocks.record).toHaveBeenCalledWith(
      "owner-1",
      INPUT.connectionId,
      expect.objectContaining({
        status: "needs_user",
        message: "One saved portal login could not be read. Save it again.",
      }),
    );
  });

  it("does not record a quick double-click cooldown as a scan failure", async () => {
    mocks.claim.mockRejectedValueOnce(
      new Error("Wait a few seconds before reading this portal again."),
    );
    const report = await executePortalSiteScan(INPUT);
    expect(report.status).toBe("error");
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("reads a public outside application form and saves its questions with the grant", async () => {
    mocks.runScan.mockResolvedValueOnce({
      status: "ok",
      pages: [
        {
          url: "https://portal.example.com/grants/growth",
          title: "Small Business Growth Grant",
          heading: "Small Business Growth Grant",
          siteName: "Example Community Foundation",
          description: "",
          text: "Offered by Example Community Foundation\nEligibility: For-profit small businesses located in Iowa may apply.\nAwards range from $5,000 to $25,000.\nApplications are due March 15, 2027.\nNo application fee is required.",
          fields: [],
          applyLinks: ["https://forms.example.net/growth-apply"],
        },
      ],
      pagesVisited: 1,
      linksFound: 1,
      truncated: false,
      message: "Read 1 page.",
    });
    mocks.readPublicUrl.mockResolvedValueOnce({
      documents: [{ text: "Form question: Describe how you will use the grant." }],
      notes: [],
      complete: true,
    });
    const report = await executePortalSiteScan(INPUT);
    expect(report).toMatchObject({ status: "ok", ok: true });
    expect(report.message).toMatch(/Saved 1 eligible grant/u);
    const savedRows = mocks.upsert.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(savedRows[0]).toMatchObject({
      official_application_url: "https://forms.example.net/growth-apply",
    });
    expect(JSON.stringify(savedRows[0]?.["extracted_prompts"])).toMatch(
      /Describe how you will use the grant/u,
    );
  });

  it("tries the next outside apply link when the first one has no public form", async () => {
    mocks.runScan.mockResolvedValueOnce({
      status: "ok",
      pages: [
        {
          url: "https://portal.example.com/grants/growth",
          title: "Small Business Growth Grant",
          heading: "Small Business Growth Grant",
          siteName: "Example Community Foundation",
          description: "",
          text: "Offered by Example Community Foundation\nEligibility: For-profit small businesses located in Iowa may apply.\nAwards range from $5,000 to $25,000.\nApplications are due March 15, 2027.\nNo application fee is required.",
          fields: [],
          applyLinks: [
            "https://forms.example.net/login-wall",
            "https://forms.example.net/real-form",
          ],
        },
      ],
      pagesVisited: 1,
      linksFound: 1,
      truncated: false,
      message: "Read 1 page.",
    });
    mocks.readPublicUrl
      .mockResolvedValueOnce({
        documents: [{ text: "Sign in to your account to continue." }],
        notes: [],
        complete: true,
      })
      .mockResolvedValueOnce({
        documents: [{ text: "Form question: Tell us how the grant will help your business." }],
        notes: [],
        complete: true,
      });
    const report = await executePortalSiteScan(INPUT);
    expect(report).toMatchObject({ status: "ok", ok: true });
    expect(mocks.readPublicUrl).toHaveBeenCalledTimes(2);
    const savedRows = mocks.upsert.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(savedRows[0]).toMatchObject({
      official_application_url: "https://forms.example.net/real-form",
    });
    expect(JSON.stringify(savedRows[0]?.["extracted_prompts"])).toMatch(
      /Tell us how the grant will help your business/u,
    );
  });

  it("reads a linked official guidelines file and saves its required documents", async () => {
    mocks.runScan.mockResolvedValueOnce({
      status: "ok",
      pages: [
        {
          url: "https://portal.example.com/grants/growth",
          title: "Small Business Growth Grant",
          heading: "Small Business Growth Grant",
          siteName: "Example Community Foundation",
          description: "",
          text: "Offered by Example Community Foundation\nEligibility: For-profit small businesses located in Iowa may apply.\nAwards range from $5,000 to $25,000.\nApplications are due March 15, 2027.\nNo application fee is required.",
          fields: [],
          documentLinks: [
            {
              url: "https://portal.example.com/files/guidelines.pdf",
              text: "Program guidelines (PDF)",
            },
          ],
        },
      ],
      pagesVisited: 1,
      linksFound: 1,
      truncated: false,
      message: "Read 1 page.",
    });
    mocks.readPublicUrl.mockResolvedValueOnce({
      documents: [
        {
          text: "2027 Small Business Growth Grant Guidelines. Required documents:\n- Business plan\n- Copy of your W-9\nSubmit two years of financial statements with your application.",
        },
      ],
      notes: [],
      complete: true,
    });
    const report = await executePortalSiteScan(INPUT);
    expect(report).toMatchObject({ status: "ok", ok: true });
    expect(report.message).toMatch(/Saved 1 eligible grant/u);
    const savedRows = mocks.upsert.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    const docs = savedRows[0]?.["required_documents"] as string[];
    expect(docs).toEqual(expect.arrayContaining(["Business plan", "Copy of your W-9"]));
    expect(JSON.stringify(savedRows[0]?.["prerequisites"])).toMatch(
      /Official document: .*guidelines\.pdf/u,
    );
  });

  it("reports when the official document read limit is reached", async () => {
    const grantPage = (slug: string, title: string, links: number[][]) => ({
      url: `https://portal.example.com/grants/${slug}`,
      title,
      heading: title,
      siteName: "Example Community Foundation",
      description: "",
      text: "Offered by Example Community Foundation\nEligibility: For-profit small businesses located in Iowa may apply.\nAwards range from $5,000 to $25,000.\nApplications are due March 15, 2027.\nNo application fee is required.",
      fields: [],
      documentLinks: [links[0] ?? []].flatMap((indexes) =>
        indexes.map((index) => ({
          url: `https://portal.example.com/files/doc-${index}.pdf`,
          text: `Guidelines ${index} (PDF)`,
        })),
      ),
    });
    mocks.runScan.mockResolvedValueOnce({
      status: "ok",
      pages: [
        grantPage("growth-a", "Small Business Growth Grant A", [[1, 2, 3]]),
        grantPage("growth-b", "Small Business Growth Grant B", [[4, 5, 6]]),
      ],
      pagesVisited: 2,
      linksFound: 2,
      truncated: false,
      message: "Read 2 pages.",
    });
    mocks.readPublicUrl.mockResolvedValue({
      documents: [
        {
          text: "2027 Small Business Growth Grant Guidelines. Required documents:\n- Business plan\n- Copy of your W-9.\nApplications are reviewed each month by the funder.",
        },
      ],
      notes: [],
      complete: true,
    });
    const report = await executePortalSiteScan(INPUT);
    expect(report).toMatchObject({ status: "ok", ok: true });
    expect(mocks.readPublicUrl).toHaveBeenCalledTimes(5);
    expect(report.message).toMatch(
      /AutoGrant stopped after reading 5 official documents, so open any unread document links yourself\./u,
    );
    const savedRows = mocks.upsert.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(savedRows).toHaveLength(2);
    expect(JSON.stringify(savedRows)).toMatch(/did not read this file/u);
  });

  it("reads guidelines linked only from a same-site application page", async () => {
    const guidelinesUrl = "https://portal.example.com/files/apply-guidelines.pdf";
    mocks.runScan.mockResolvedValueOnce({
      status: "ok",
      pages: [
        {
          url: "https://portal.example.com/grants/growth",
          title: "Small Business Growth Grant",
          heading: "Small Business Growth Grant",
          siteName: "Example Community Foundation",
          description: "",
          text: "Offered by Example Community Foundation\nEligibility: For-profit small businesses located in Iowa may apply.\nAwards range from $5,000 to $25,000.\nApplications are due March 15, 2027.\nNo application fee is required.",
          fields: [],
          applyLinks: ["https://portal.example.com/grants/growth/apply"],
        },
        {
          url: "https://portal.example.com/grants/growth/apply",
          title: "Start your application",
          heading: "Start your application",
          siteName: "Example Community Foundation",
          description: "",
          text: "Tell us about the project you want to fund.",
          fields: [],
          applicationFor: "https://portal.example.com/grants/growth",
          documentLinks: [{ url: guidelinesUrl, text: "Application guidelines (PDF)" }],
        },
      ],
      pagesVisited: 2,
      linksFound: 2,
      truncated: false,
      message: "Read 2 pages.",
    });
    mocks.readPublicUrl.mockResolvedValueOnce({
      documents: [
        {
          text: "Application guidelines. Required documents:\n- Business plan\n- Signed W-9\nApplications are reviewed each month by the grant team.",
        },
      ],
      notes: [],
      complete: true,
    });
    const report = await executePortalSiteScan(INPUT);
    expect(report).toMatchObject({ status: "ok", ok: true });
    expect(mocks.readPublicUrl).toHaveBeenCalledTimes(1);
    expect(mocks.readPublicUrl).toHaveBeenCalledWith(guidelinesUrl);
    const savedRows = mocks.upsert.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(savedRows[0]?.["required_documents"]).toEqual(["Business plan", "Signed W-9"]);
    expect(JSON.stringify(savedRows[0]?.["prerequisites"])).toMatch(
      /Official document: .*apply-guidelines\.pdf/u,
    );
  });

  it("continues a cut-off scan from the next link queue and merges both rounds", async () => {
    mocks.runScan
      .mockResolvedValueOnce({
        status: "ok",
        pages: [
          {
            url: "https://portal.example.com/grants/first",
            title: "First Grant",
            heading: "First Grant",
            siteName: "Example Foundation",
            description: "",
            text: "No amount is listed here.",
            fields: [],
          },
        ],
        pagesVisited: 1,
        linksFound: 2,
        truncated: true,
        unreadPages: 1,
        stopReason: "page_limit",
        pagesTextTrimmed: 0,
        nextQueue: [
          { url: "https://portal.example.com/grants/second", from: "", application: false },
        ],
        visitedUrls: ["https://portal.example.com/grants/first"],
        message: "Read 1 page from the grant site. The scan reached its page or time limit.",
      })
      .mockResolvedValueOnce({
        status: "ok",
        pages: [
          {
            url: "https://portal.example.com/grants/second",
            title: "Second Grant",
            heading: "Second Grant",
            siteName: "Example Foundation",
            description: "",
            text: "No amount is listed here.",
            fields: [],
          },
        ],
        pagesVisited: 1,
        linksFound: 0,
        truncated: false,
        unreadPages: 0,
        stopReason: "",
        pagesTextTrimmed: 0,
        visitedUrls: [
          "https://portal.example.com/grants/first",
          "https://portal.example.com/grants/second",
        ],
        message: "Read 1 page from the grant site.",
      });
    const report = await executePortalSiteScan(INPUT);
    expect(mocks.runScan).toHaveBeenCalledTimes(2);
    expect(mocks.runScan).toHaveBeenLastCalledWith(expect.any(Object), {
      queue: [{ url: "https://portal.example.com/grants/second", from: "", application: false }],
      visited: ["https://portal.example.com/grants/first"],
    });
    expect(report).toMatchObject({
      ok: true,
      status: "ok",
      pagesVisited: 2,
      linksFound: 2,
      truncated: false,
      unreadPages: 0,
      stopReason: "",
      saved: 0,
    });
    expect(report.message).toContain("Read 2 pages from the grant site.");
    expect(report.message).not.toContain("page or time limit");
    expect(report.continueQueued).toBe(false);
    expect(report.skipped).toHaveLength(2);
    expect(mocks.record).toHaveBeenCalledWith(
      "owner-1",
      INPUT.connectionId,
      expect.objectContaining({ resume: null }),
    );
  });

  it("reports unread pages and pages cut at the character cap when the limit remains", async () => {
    mocks.runScan
      .mockResolvedValueOnce({
        status: "ok",
        pages: [
          {
            url: "https://portal.example.com/grants/first",
            title: "First Grant",
            heading: "First Grant",
            siteName: "Example Foundation",
            description: "",
            text: "First page text.",
            fields: [],
            textTruncated: true,
          },
        ],
        pagesVisited: 1,
        linksFound: 3,
        truncated: true,
        unreadPages: 3,
        droppedPages: 2,
        stopReason: "page_limit",
        pagesTextTrimmed: 1,
        nextQueue: [
          { url: "https://portal.example.com/grants/second", from: "", application: false },
        ],
        visitedUrls: ["https://portal.example.com/grants/first"],
        message: "Read 1 page from the grant site. The scan reached its page or time limit.",
      })
      .mockResolvedValueOnce({
        status: "ok",
        pages: [
          {
            url: "https://portal.example.com/grants/second",
            title: "Second Grant",
            heading: "Second Grant",
            siteName: "Example Foundation",
            description: "",
            text: "Second page text.",
            fields: [],
          },
        ],
        pagesVisited: 1,
        linksFound: 1,
        truncated: true,
        stopReason: "time_limit",
        pagesTextTrimmed: 0,
        pagesFieldsTrimmed: 1,
        pagesLinksTrimmed: 2,
        droppedPages: 0,
        unreadPages: 4,
        nextQueue: [
          { url: "https://portal.example.com/grants/third", from: "", application: false },
        ],
        visitedUrls: ["https://portal.example.com/grants/second"],
        message: "Read 1 page from the grant site. The scan reached its page or time limit.",
      });
    const report = await executePortalSiteScan(INPUT);
    expect(mocks.runScan).toHaveBeenCalledTimes(2);
    expect(report).toMatchObject({
      ok: true,
      pagesVisited: 2,
      truncated: true,
      unreadPages: 6,
      droppedPages: 2,
      stopReason: "time_limit",
      pagesTextTrimmed: 1,
      pagesFieldsTrimmed: 1,
      pagesLinksTrimmed: 2,
      continueQueued: true,
    });
    expect(report.message).toContain("The scan reached its page or time limit.");
    expect(report.message).toContain(
      "This run reached its page or time limit, so some pages were not read.",
    );
    expect(report.message).toContain("AutoGrant left 6 pages unread.");
    expect(report.message).toContain("AutoGrant also skipped 2 page links");
    expect(report.message).toContain("AutoGrant cut 1 page at the 28,000-character page cap.");
    expect(report.message).toContain(
      "AutoGrant cut form fields on 1 page at the 160-field page cap.",
    );
    expect(report.message).toContain(
      "AutoGrant cut candidate links on 2 pages at the 200-link page cap.",
    );
    expect(report.message).toContain(
      "AutoGrant saved the remaining pages and will continue from there on the next scan.",
    );
    expect(mocks.record).toHaveBeenCalledWith(
      "owner-1",
      INPUT.connectionId,
      expect.objectContaining({
        resume: {
          queue: [{ url: "https://portal.example.com/grants/third", from: "", application: false }],
          visited: ["https://portal.example.com/grants/second"],
        },
      }),
    );
  });

  it("starts from a saved page queue and keeps all 650 queued links", async () => {
    const queue = Array.from({ length: 650 }, (_, index) => ({
      url: `https://portal.example.com/grants/item-${index}`,
      from: "",
      application: false,
    }));
    mocks.claim.mockResolvedValueOnce({
      loginUrl: "https://portal.example.com/login",
      username: "owner",
      password: "secret",
      scanResume: { queue, visited: ["https://portal.example.com/grants"] },
    });
    mocks.runScan.mockResolvedValueOnce({
      status: "ok",
      pages: [
        {
          url: "https://portal.example.com/grants/item-0",
          title: "Grant 0",
          heading: "Grant 0",
          siteName: "Example Foundation",
          description: "",
          text: "No amount is listed here.",
          fields: [],
        },
      ],
      pagesVisited: 1,
      linksFound: 0,
      truncated: true,
      unreadPages: 649,
      droppedPages: 0,
      stopReason: "page_limit",
      pagesTextTrimmed: 0,
      pagesFieldsTrimmed: 0,
      pagesLinksTrimmed: 0,
      nextQueue: queue.slice(1),
      visitedUrls: [
        "https://portal.example.com/grants",
        "https://portal.example.com/grants/item-0",
      ],
      message: "Read 1 page from the grant site. The scan reached its page or time limit.",
    });
    mocks.runScan.mockResolvedValueOnce({
      status: "ok",
      pages: [],
      pagesVisited: 0,
      linksFound: 0,
      truncated: true,
      unreadPages: 649,
      droppedPages: 0,
      stopReason: "time_limit",
      pagesTextTrimmed: 0,
      pagesFieldsTrimmed: 0,
      pagesLinksTrimmed: 0,
      nextQueue: queue.slice(1),
      visitedUrls: ["https://portal.example.com/grants"],
      message: "Read 0 pages from the grant site. The scan reached its page or time limit.",
    });
    const report = await executePortalSiteScan(INPUT);
    const runCalls = mocks.runScan.mock.calls as unknown[][];
    expect(runCalls[0]?.[1]).toEqual({
      queue,
      visited: ["https://portal.example.com/grants"],
    });
    const recordCalls = mocks.record.mock.calls as unknown[][];
    const recordInput = recordCalls.at(-1)?.[2] as {
      resume?: { queue?: unknown[] };
    };
    expect(recordInput.resume?.queue).toHaveLength(649);
    expect(report).toMatchObject({ truncated: true, unreadPages: 649, continueQueued: true });
  });

  it("records a browser error so the scan retries in one hour", async () => {
    mocks.runScan.mockResolvedValueOnce({
      status: "error",
      message: "The browser reader is busy right now. Try again in a minute.",
      pageUrl: "https://portal.example.com/login",
    });
    const report = await executePortalSiteScan(INPUT);
    expect(report.status).toBe("error");
    expect(mocks.record).toHaveBeenCalledWith(
      "owner-1",
      INPUT.connectionId,
      expect.objectContaining({ status: "error", saved: 0 }),
    );
  });
});
