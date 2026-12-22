import { describe, expect, it, vi } from "vitest";

import type { PortalSiteScanReport } from "@/lib/grants/portal-site-scan";

const mocks = vi.hoisted(() => ({
  configured: vi.fn(() => true),
  findDue: vi.fn(
    async (): Promise<{ userId: string; id: string; scanCadence: "weekly" | "monthly" } | null> =>
      null,
  ),
  execute: vi.fn(async (): Promise<PortalSiteScanReport> => ({
    ok: true,
    reason: "",
    status: "ok",
    message: "Saved 2 eligible grants.",
    pagesVisited: 3,
    linksFound: 4,
    truncated: false,
    unreadPages: 0,
    droppedPages: 0,
    stopReason: "",
    pagesTextTrimmed: 0,
    pagesFieldsTrimmed: 0,
    pagesLinksTrimmed: 0,
    unreadApplyLinks: 0,
    unreadDocumentLinks: 0,
    continueQueued: false,
    saved: 2,
    admitted: [],
    skipped: [],
  })),
}));

vi.mock("@/lib/grants/portal-browser.server", () => ({
  portalBrowserConfigured: mocks.configured,
}));
vi.mock("@/lib/grants/portal-credentials.server", () => ({
  findDuePortalScanConnectionForOwners: mocks.findDue,
}));
vi.mock("@/lib/grants/portal-site-scan.server", () => ({
  executePortalSiteScan: mocks.execute,
}));

import { runScheduledPortalSiteScanTick } from "@/lib/grants/portal-site-scan.schedule.server";

const NOW = new Date("2026-12-21T12:00:00.000Z");

describe("scheduled portal site scan tick", () => {
  it("does nothing when the browser is not configured", async () => {
    mocks.configured.mockReturnValueOnce(false);
    const result = await runScheduledPortalSiteScanTick(NOW);
    expect(result).toMatchObject({ ok: false, ran: false });
    expect(mocks.findDue).not.toHaveBeenCalled();
  });

  it("handles an error or no due connection without running a scan", async () => {
    mocks.findDue.mockRejectedValueOnce(new Error("The saved portal logins could not be read."));
    expect(await runScheduledPortalSiteScanTick(NOW)).toMatchObject({ ok: false, ran: false });
    mocks.findDue.mockResolvedValueOnce(null);
    expect(await runScheduledPortalSiteScanTick(NOW)).toMatchObject({ ok: true, ran: false });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("runs one due saved-login scan and reports its result", async () => {
    mocks.findDue.mockResolvedValueOnce({
      userId: "owner-1",
      id: "connection-1",
      scanCadence: "weekly",
    });
    const result = await runScheduledPortalSiteScanTick(NOW);
    expect(mocks.execute).toHaveBeenCalledWith({
      ownerUserId: "owner-1",
      connectionId: "connection-1",
      now: NOW,
    });
    expect(result).toMatchObject({
      ok: true,
      ran: true,
      connectionId: "connection-1",
      status: "ok",
      saved: 2,
    });
  });

  it("reports a failed due scan as attempted, not skipped", async () => {
    mocks.findDue.mockResolvedValueOnce({
      userId: "owner-1",
      id: "connection-2",
      scanCadence: "monthly",
    });
    mocks.execute.mockResolvedValueOnce({
      ok: false,
      reason: "This portal asks for a verification code.",
      status: "needs_user" as const,
      message: "This portal asks for a verification code.",
      pagesVisited: 0,
      linksFound: 0,
      truncated: false,
      unreadPages: 0,
      droppedPages: 0,
      stopReason: "",
      pagesTextTrimmed: 0,
      pagesFieldsTrimmed: 0,
      pagesLinksTrimmed: 0,
      unreadApplyLinks: 0,
      unreadDocumentLinks: 0,
      continueQueued: false,
      saved: 0,
      admitted: [],
      skipped: [],
    });
    const result = await runScheduledPortalSiteScanTick(NOW);
    expect(result).toMatchObject({ ok: false, ran: true, status: "needs_user" });
  });
});
