import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@/lib/ai/ai.functions", () => ({
  listPortalLogins: mocks.list,
  savePortalLogin: mocks.save,
}));
vi.mock("@/lib/grants/portal-site-scan.functions", () => ({
  runPortalSiteScan: vi.fn(),
  setPortalScanSchedule: vi.fn(),
}));

import { PortalSiteScanPanel } from "@/components/analytics/PortalSiteScanPanel";

describe("owner analytics portal site scan panel", () => {
  beforeEach(() => {
    mocks.list.mockReset();
    mocks.save.mockReset();
    mocks.list.mockResolvedValue({ configured: false, isOwner: true, connections: [] });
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
});
