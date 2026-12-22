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
}));

vi.mock("@/lib/grants/portal-browser.server", () => ({
  portalBrowserConfigured: mocks.configured,
  runPortalSiteScan: mocks.runScan,
}));
vi.mock("@/lib/grants/portal-credentials.server", () => ({
  claimPortalLogin: mocks.claim,
  recordPortalScanOutcome: mocks.record,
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
    mocks.claim.mockRejectedValueOnce(new Error("Wait a few seconds before reading this portal again."));
    const report = await executePortalSiteScan(INPUT);
    expect(report.status).toBe("error");
    expect(mocks.record).not.toHaveBeenCalled();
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
