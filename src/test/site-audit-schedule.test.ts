import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER_ID = "owner-account";
const SECOND_OWNER_ID = "second-owner";
const SITE = "https://www.autogrant.ai";

const state = vi.hoisted(() => ({
  users: [] as Array<{ id: string; email?: string; user_metadata?: Record<string, unknown> }>,
  listUsers: vi.fn(),
  getUserById: vi.fn(),
  updateUserById: vi.fn(),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    auth: {
      admin: {
        listUsers: state.listUsers,
        getUserById: state.getUserById,
        updateUserById: state.updateUserById,
      },
    },
  },
}));

import {
  clearSiteAuditOwnerCache,
  markSiteAuditFailure,
  runScheduledSiteAuditTick,
  saveSiteAuditCheckpoint,
  saveSiteAuditReport,
  type OwnerSiteAuditStep,
} from "@/lib/site-audit/site-audit.server";

const PATHS = ["/", "/page-1", "/page-2"];
const LONG_TEXT =
  "Our team helps small businesses find grants and write clear plans for growth. ".repeat(18);

function pageHtml(index: number): string {
  return [
    "<!doctype html><html><head>",
    `<title>Grant guide page ${index}</title>`,
    `<meta name="description" content="Learn how our team checks grant eligibility and drafts clear answers for small teams, page ${index}.">`,
    "</head><body>",
    "<h1>Grant guide</h1>",
    `<p>${LONG_TEXT}</p>`,
    "</body></html>",
  ].join("");
}

function fakeResponse(status: number, body: string, contentType: string) {
  const headers: Record<string, string> = { "content-type": contentType };
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
    text: async () => body,
    body: null,
  };
}

function storedAudit() {
  return state.users[0]?.user_metadata?.["autogrant_site_audit"] as
    Record<string, unknown> | undefined;
}

function auditOf(user: { user_metadata?: Record<string, unknown> } | undefined) {
  return user?.user_metadata?.["autogrant_site_audit"] as Record<string, unknown> | undefined;
}

function applyMetadataUpdate(id: string, input: { user_metadata: Record<string, unknown> }) {
  const user = state.users.find((entry) => entry.id === id);
  if (user) user.user_metadata = input.user_metadata;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  clearSiteAuditOwnerCache();
  vi.stubEnv("SEO_AUDIT_SITE_URL", SITE);
  vi.stubEnv("ANALYTICS_OWNER_EMAIL", "");
  vi.stubEnv("ANALYTICS_OWNER_EMAILS", "");
  vi.stubEnv("SEO_AUDIT_OWNER_ID", "");
  state.users = [{ id: OWNER_ID, email: "magoneesupport@gmail.com", user_metadata: {} }];
  state.listUsers.mockImplementation(async ({ page }: { page: number }) => ({
    data: { users: page === 1 ? state.users : [] },
    error: null,
  }));
  state.getUserById.mockImplementation(async (id: string) => ({
    data: { user: state.users.find((user) => user.id === id) ?? null },
    error: null,
  }));
  state.updateUserById.mockImplementation(
    async (id: string, input: { user_metadata: Record<string, unknown> }) => {
      applyMetadataUpdate(id, input);
      return { error: null };
    },
  );

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?><urlset>${PATHS.map(
    (path) => `<url><loc>${SITE}${path}</loc></url>`,
  ).join("")}</urlset>`;
  const routes = new Map<string, { status: number; body: string; contentType: string }>([
    [
      `${SITE}/robots.txt`,
      {
        status: 200,
        contentType: "text/plain",
        body: `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`,
      },
    ],
    [`${SITE}/sitemap.xml`, { status: 200, contentType: "application/xml", body: sitemap }],
  ]);
  PATHS.forEach((path, index) => {
    routes.set(`${SITE}${path}`, {
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: pageHtml(index),
    });
  });

  fetchMock = vi.fn(async (input: unknown) => {
    const route = routes.get(String(input));
    if (!route) return fakeResponse(404, "Not found", "text/html");
    return fakeResponse(route.status, route.body, route.contentType);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearSiteAuditOwnerCache();
});

async function finishThreePageAudit() {
  await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
  await runScheduledSiteAuditTick(new Date("2026-12-17T17:27:00.000Z"));
  return runScheduledSiteAuditTick(new Date("2026-12-17T17:37:00.000Z"));
}

describe("scheduled SEO site audit", () => {
  it("finds the owner and checks one page per tick without the owner page open", async () => {
    const first = await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));

    expect(first).toMatchObject({
      ok: true,
      ran: true,
      inProgress: true,
      ownerFound: true,
      pagesChecked: 1,
      pagesTotal: PATHS.length,
    });
    // robots.txt + sitemap.xml + 1 page fetch: far inside the 50 subrequest limit.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(storedAudit()?.["checkpoint"]).toBeTruthy();
    expect(storedAudit()?.["report"]).toBeNull();
  });

  it("finishes a saved chunk on later ticks even after the retry wait starts", async () => {
    await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
    fetchMock.mockClear();

    const second = await runScheduledSiteAuditTick(new Date("2026-12-17T17:27:00.000Z"));
    expect(second).toMatchObject({
      ok: true,
      ran: true,
      inProgress: true,
      pagesChecked: 2,
      pagesTotal: PATHS.length,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockClear();
    const third = await runScheduledSiteAuditTick(new Date("2026-12-17T17:37:00.000Z"));
    expect(third).toMatchObject({
      ok: true,
      ran: true,
      inProgress: false,
      pagesChecked: PATHS.length,
      pagesTotal: PATHS.length,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const stored = storedAudit();
    expect(stored?.["checkpoint"]).toBeNull();
    expect(stored?.["report"]).toMatchObject({
      auditedAt: "2026-12-17T17:37:00.000Z",
      pagesCrawled: PATHS.length,
      sitemapUrls: PATHS.length,
      complete: true,
      counts: { critical: 0, warning: 0, info: 0 },
    });
    expect(stored?.["runs"]).toHaveLength(1);
    expect(stored?.["previousAt"]).toBeNull();
  });

  it("stays idle while the report is fresh, caches the owner, and starts again after 7 days", async () => {
    await finishThreePageAudit();
    fetchMock.mockClear();
    state.listUsers.mockClear();

    const fresh = await runScheduledSiteAuditTick(new Date("2026-12-17T17:47:00.000Z"));
    expect(fresh).toMatchObject({ ok: true, ran: false, inProgress: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.listUsers).not.toHaveBeenCalled();

    const weekly = await runScheduledSiteAuditTick(new Date("2026-12-24T18:17:00.000Z"));
    expect(weekly).toMatchObject({ ok: true, ran: true, inProgress: true, pagesChecked: 1 });
    expect(fetchMock).toHaveBeenCalled();
    expect(storedAudit()?.["checkpoint"]).toBeTruthy();
  });

  it("uses the main owner account by default and honors ANALYTICS_OWNER_EMAIL", async () => {
    state.users = [
      { id: SECOND_OWNER_ID, email: "jeremiahdaniels95@gmail.com", user_metadata: {} },
      { id: OWNER_ID, email: "magoneesupport@gmail.com", user_metadata: {} },
    ];

    const mainTick = await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
    expect(mainTick.ok).toBe(true);
    expect(auditOf(state.users[1])?.["checkpoint"]).toBeTruthy();
    expect(auditOf(state.users[0])).toBeUndefined();

    clearSiteAuditOwnerCache();
    state.users = [
      { id: SECOND_OWNER_ID, email: "jeremiahdaniels95@gmail.com", user_metadata: {} },
      { id: OWNER_ID, email: "magoneesupport@gmail.com", user_metadata: {} },
    ];
    vi.stubEnv("ANALYTICS_OWNER_EMAIL", "jeremiahdaniels95@gmail.com");

    const preferredTick = await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
    expect(preferredTick.ok).toBe(true);
    expect(auditOf(state.users[0])?.["checkpoint"]).toBeTruthy();
    expect(auditOf(state.users[1])).toBeUndefined();
    expect(state.updateUserById.mock.calls.at(-1)?.[0]).toBe(SECOND_OWNER_ID);
  });

  it("reports a missing owner instead of writing to another account", async () => {
    state.users = [{ id: "founder-1", email: "founder@example.com", user_metadata: {} }];

    const result = await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));

    expect(result).toMatchObject({ ok: false, ran: false, ownerFound: false });
    expect(result.reason).toContain("owner");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.updateUserById).not.toHaveBeenCalled();
  });

  it("waits 24 hours after a failed tick, then resumes the crawl", async () => {
    let failedSave = false;
    state.updateUserById.mockImplementation(
      async (id: string, input: { user_metadata: Record<string, unknown> }) => {
        const audit = auditOf({ user_metadata: input.user_metadata });
        if (!failedSave && audit?.["checkpoint"]) {
          failedSave = true;
          return { error: new Error("save failed") };
        }
        applyMetadataUpdate(id, input);
        return { error: null };
      },
    );

    const failed = await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
    expect(failed).toMatchObject({ ok: false, ran: false, inProgress: false });
    expect(failed.reason).toContain("could not be saved");
    expect(storedAudit()?.["checkpoint"]).toBeNull();
    expect(storedAudit()?.["attemptedAt"]).toBe("2026-12-17T17:17:00.000Z");

    fetchMock.mockClear();
    const waiting = await runScheduledSiteAuditTick(new Date("2026-12-17T17:27:00.000Z"));
    expect(waiting).toMatchObject({ ok: true, ran: false, inProgress: false });
    expect(waiting.reason).toContain("did not finish");
    expect(fetchMock).not.toHaveBeenCalled();

    const retry = await runScheduledSiteAuditTick(new Date("2026-12-18T18:00:00.000Z"));
    expect(retry).toMatchObject({ ok: true, ran: true, inProgress: true, pagesChecked: 1 });
  });

  it("does not let a stale writer overwrite a newer report or checkpoint", async () => {
    await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
    const staleCheckpoint = storedAudit()?.["checkpoint"] as Parameters<
      typeof saveSiteAuditCheckpoint
    >[1];
    await runScheduledSiteAuditTick(new Date("2026-12-17T17:27:00.000Z"));
    await runScheduledSiteAuditTick(new Date("2026-12-17T17:37:00.000Z"));
    const completed = storedAudit();
    const completedReport = completed?.["report"] as Parameters<typeof saveSiteAuditReport>[1];

    const staleCheckpointWrite = await saveSiteAuditCheckpoint(OWNER_ID, staleCheckpoint);
    expect(staleCheckpointWrite.applied).toBe(false);
    expect(storedAudit()?.["checkpoint"]).toBeNull();

    const duplicateReportWrite = await saveSiteAuditReport(
      OWNER_ID,
      { ...completedReport, auditedAt: "2026-12-17T17:47:00.000Z" },
      "2026-12-17T17:17:00.000Z",
    );
    expect(duplicateReportWrite.applied).toBe(false);
    expect(storedAudit()?.["runs"]).toHaveLength(1);
    expect(storedAudit()?.["previousAt"]).toBeNull();
    expect((storedAudit()?.["report"] as { auditedAt: string }).auditedAt).toBe(
      "2026-12-17T17:37:00.000Z",
    );

    const staleFailure = await markSiteAuditFailure(
      OWNER_ID,
      "2026-12-17T18:00:00.000Z",
      "2026-12-17T17:17:00.000Z",
    );
    expect(staleFailure.applied).toBe(false);
    expect(storedAudit()?.["report"]).toBeTruthy();
  });

  it("starts a new audit when the site address changes instead of trusting the old site's report", async () => {
    await finishThreePageAudit();
    const newSite = "https://new-site.example";
    vi.stubEnv("SEO_AUDIT_SITE_URL", newSite);
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input);
      if (url === `${newSite}/robots.txt`) return fakeResponse(404, "Not found", "text/plain");
      if (url === `${newSite}/sitemap.xml`) {
        return fakeResponse(
          200,
          `<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>${newSite}/</loc></url></urlset>`,
          "application/xml",
        );
      }
      if (url === `${newSite}/`) return fakeResponse(200, pageHtml(0), "text/html; charset=utf-8");
      return fakeResponse(404, "Not found", "text/html");
    });

    const switched = await runScheduledSiteAuditTick(new Date("2026-12-17T17:47:00.000Z"));

    expect(switched).toMatchObject({ ok: true, ran: true, inProgress: false, pagesChecked: 1 });
    expect(storedAudit()?.["report"]).toMatchObject({ siteUrl: newSite, pagesCrawled: 1 });
    expect(storedAudit()?.["previousAt"]).toBeNull();
    expect(storedAudit()?.["runs"]).toHaveLength(1);
  });

  it("drops an interrupted crawl from another site address and starts on the new site", async () => {
    await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
    expect(storedAudit()?.["checkpoint"]).toMatchObject({ origin: SITE });

    const newSite = "https://new-site.example";
    vi.stubEnv("SEO_AUDIT_SITE_URL", newSite);
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>${newSite}/</loc></url><url><loc>${newSite}/page-1</loc></url></urlset>`;
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input);
      if (url === `${newSite}/robots.txt`) return fakeResponse(404, "Not found", "text/plain");
      if (url === `${newSite}/sitemap.xml`) {
        return fakeResponse(200, sitemap, "application/xml");
      }
      if (url.startsWith(`${newSite}/`)) {
        return fakeResponse(200, pageHtml(0), "text/html; charset=utf-8");
      }
      return fakeResponse(404, "Not found", "text/html");
    });

    const switched = await runScheduledSiteAuditTick(new Date("2026-12-17T17:27:00.000Z"));

    expect(switched).toMatchObject({ ok: true, ran: true, inProgress: true, pagesChecked: 1 });
    expect(storedAudit()?.["checkpoint"]).toMatchObject({ origin: newSite, fetchedCount: 1 });
  });

  it("rejects the stale report when two steps finish the same run at once", async () => {
    await runScheduledSiteAuditTick(new Date("2026-12-17T17:17:00.000Z"));
    await runScheduledSiteAuditTick(new Date("2026-12-17T17:27:00.000Z"));
    const { runOwnerSiteAuditStep } = await import("@/lib/site-audit/site-audit.server");

    const pageGate: { release?: () => void } = {};
    let pageFetches = 0;
    const baseFetch = fetchMock.getMockImplementation() as (input: unknown) => Promise<unknown>;
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).endsWith("/page-2")) {
        pageFetches += 1;
        if (pageFetches === 1) {
          await new Promise<void>((resolve) => {
            pageGate.release = resolve;
          });
        }
      }
      return baseFetch(input);
    });

    const staleStepPromise = runOwnerSiteAuditStep(OWNER_ID, {
      now: new Date("2026-12-17T17:37:00.000Z"),
      chunkSize: 1,
    });
    await vi.waitFor(() => expect(pageGate.release).toBeTypeOf("function"));

    const freshStep = await runOwnerSiteAuditStep(OWNER_ID, {
      now: new Date("2026-12-17T17:37:00.000Z"),
      chunkSize: 1,
    });
    expect(freshStep.ran).toBe(true);
    expect(freshStep.inProgress).toBe(false);
    expect(freshStep.state.report?.auditedAt).toBe("2026-12-17T17:37:00.000Z");

    pageGate.release?.();
    const staleStep: OwnerSiteAuditStep = await staleStepPromise;
    expect(staleStep.ran).toBe(false);
    expect(staleStep.inProgress).toBe(false);
    expect(staleStep.failed).toBe(false);
    expect(storedAudit()?.["runs"]).toHaveLength(1);
    expect((storedAudit()?.["report"] as { auditedAt: string }).auditedAt).toBe(
      "2026-12-17T17:37:00.000Z",
    );
    expect(storedAudit()?.["previousAt"]).toBeNull();
  });
});
