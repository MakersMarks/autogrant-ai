import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  review: vi.fn(),
  markDone: vi.fn(),
}));

vi.mock("@/lib/ai/ai.functions", () => ({
  listPortalLogins: mocks.list,
  savePortalLogin: mocks.save,
}));
vi.mock("@/lib/grants/portal-site-scan.functions", () => ({
  runPortalSiteScan: vi.fn(),
  setPortalScanSchedule: vi.fn(),
  loadGrantPageReview: mocks.review,
  markBlockedGrantPageDone: mocks.markDone,
}));

import { PortalSiteScanPanel } from "@/components/analytics/PortalSiteScanPanel";

describe("owner analytics portal site scan panel", () => {
  beforeEach(() => {
    mocks.list.mockReset();
    mocks.save.mockReset();
    mocks.review.mockReset();
    mocks.markDone.mockReset();
    mocks.list.mockResolvedValue({ configured: false, isOwner: true, connections: [] });
    mocks.review.mockResolvedValue({
      ok: true,
      reason: "",
      blocked: [],
      doneIds: [],
      research: [],
    });
    mocks.markDone.mockResolvedValue({ ok: true, reason: "", doneIds: [] });
    mocks.save.mockResolvedValue({
      connection: {
        id: "11111111-1111-4111-8111-111111111111",
        loginUrl: "https://portal.example.com/login",
        scanUrl: "https://portal.example.com/grants",
        scanCadence: "off",
        hostLabel: "portal.example.com",
        usernameHint: "ow…@example.com",
        updatedAt: "2026-12-22T12:00:00.000Z",
      },
    });
  });

  it("shows the add-login form in owner analytics without sending the owner to the studio", async () => {
    render(<PortalSiteScanPanel />);
    expect(await screen.findByText("Add a portal login")).toBeTruthy();
    expect(screen.queryByText(/portal reader in the studio/iu)).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("CLOUDFLARE_BROWSER_TOKEN");
    expect(screen.getByRole("status").textContent).toContain("CLOUDFLARE_ACCOUNT_ID");
    expect(screen.getByLabelText(/Sign-in page link/iu)).toBeTruthy();
    expect(screen.getByLabelText(/Grant list link/iu)).toBeTruthy();
    expect(screen.getByLabelText(/Email or username/iu)).toBeTruthy();
    expect(screen.getByLabelText(/^Password$/u)).toBeTruthy();
  });

  it("saves a portal login from the analytics panel and refreshes the saved list", async () => {
    render(<PortalSiteScanPanel />);
    await screen.findByText("Add a portal login");
    fireEvent.click(screen.getByRole("checkbox", { name: /I own these portal accounts/iu }));
    fireEvent.change(screen.getByLabelText(/Sign-in page link/iu), {
      target: { value: "https://portal.example.com/login" },
    });
    fireEvent.change(screen.getByLabelText(/Grant list link/iu), {
      target: { value: "https://portal.example.com/grants" },
    });
    fireEvent.change(screen.getByLabelText(/Email or username/iu), {
      target: { value: "owner@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/u), {
      target: { value: "secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save login" }));
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        data: {
          loginUrl: "https://portal.example.com/login",
          scanUrl: "https://portal.example.com/grants",
          username: "owner@example.com",
          password: "secret",
        },
      }),
    );
    expect(await screen.findByText("Login saved. You can scan this site now.")).toBeTruthy();
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText(/^Password$/u) as HTMLInputElement).value).toBe("");
  });

  it("shows three blocked pages at a time and pulls in the next when one is marked done", async () => {
    const blocked = ["a", "b", "c", "d"].map((letter, index) => ({
      id: `blocked-${letter}`,
      title: `Blocked Grant ${letter.toUpperCase()}`,
      funderName: "Example Funder",
      url: `https://funder${index}.example/grants/${letter}`,
      status: "open" as const,
      reason: "funder page blocked the automated read (HTTP 403); confirm in a browser",
      httpStatus: 403,
      checkedAt: "2026-12-24",
    }));
    mocks.review.mockResolvedValue({
      ok: true,
      reason: "",
      blocked,
      doneIds: [],
      research: [
        {
          id: "gone-grant",
          title: "Gone Grant",
          funderName: "Gone Funder",
          url: "https://example.org/gone",
          kind: "closed-for-good",
          reason: "funder page says the program is closed for good (discontinued).",
          closedOn: "2026-12-01",
        },
      ],
    });
    mocks.markDone.mockResolvedValue({ ok: true, reason: "", doneIds: ["blocked-a"] });

    render(<PortalSiteScanPanel />);
    expect(await screen.findByText("Blocked Grant A")).toBeTruthy();
    expect(screen.queryByText("Blocked Grant D")).toBeNull();
    expect(screen.getByText("Gone Grant")).toBeTruthy();
    expect(screen.getByText(/Gone Funder · Closed for good/u)).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "Use this page" })[0]!);
    await waitFor(() =>
      expect(
        (screen.getByLabelText(/Grant list link \(optional\)/u) as HTMLInputElement).value,
      ).toBe("https://funder0.example/grants/a"),
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Mark done" })[0]!);
    await waitFor(() => expect(mocks.markDone).toHaveBeenCalledWith({ data: { id: "blocked-a" } }));
    expect(await screen.findByText("Blocked Grant D")).toBeTruthy();
    expect(screen.queryByText("Blocked Grant A")).toBeNull();
  });
});
