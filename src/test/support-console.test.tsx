import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/support-access.functions", () => ({
  openSupportAccount: vi.fn(),
  updateSupportProfile: vi.fn(),
  updateSupportApplication: vi.fn(),
  createSupportApplication: vi.fn(),
  deleteSupportApplication: vi.fn(),
  requestSupportApplicationStatus: vi.fn(),
}));

import { SupportConsole } from "@/components/autogrant/SupportConsole";
import {
  createSupportApplication,
  deleteSupportApplication,
  openSupportAccount,
} from "@/lib/support-access.functions";
import type { SupportAccount } from "@/lib/support-access";

const account: SupportAccount = {
  ownerEmail: "client@example.com",
  profile: {
    project_name: "Bright Path LLC",
    entity_type: "LLC",
    lifecycle_stage: "Growing",
    industry: "Food",
    sector_code: "BC",
    location: "Davenport, IA",
    funding_goal: "25000",
    funding_purpose: "Equipment",
    email: "owner@example.com",
    demographics: ["Woman-owned"],
    autopilot: false,
    onboarded: true,
  },
  account: {
    name: "Client Name",
    phone: "555-0100",
    notificationOptIn: true,
  },
  applications: [
    {
      id: "application-1",
      name: "Community Grant",
      funder: "Example Foundation",
      amount: "$5,000",
      status: "submitted",
      confirmation: "APP-123",
      created_at: "2026-01-01T00:00:00.000Z",
      narrative: "Saved narrative.",
    },
  ],
  statusRequest: null,
  funding: { goal: 25000, awarded: 5000, remaining: 20000, progress: 20 },
  bank: {
    institutionName: "Example Bank",
    accountType: "checking",
    mask: "1234",
    routingLast4: "5678",
    connected: true,
    deposits: [
      { id: "deposit-1", amount: 5000, sourceLabel: "Community Grant", postedAt: "2026-01-02" },
    ],
  },
};

describe("SupportConsole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens a client account without exposing a status editor or Vault controls", async () => {
    vi.mocked(openSupportAccount).mockResolvedValue(account);
    render(<SupportConsole onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Client sign-in email"), {
      target: { value: "client@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open client account" }));

    await screen.findByText("Viewing client@example.com");
    expect(screen.getByDisplayValue("Bright Path LLC")).toBeTruthy();
    expect(screen.getByText(/Woman-owned/)).toBeTruthy();
    expect(screen.getByText("Confirmation: APP-123")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add tracker draft" })).toBeTruthy();
    expect(screen.queryByLabelText("Status")).toBeNull();
    expect(screen.getByText(/Vault documents are never included/)).toBeTruthy();
    expect(screen.queryByText(/Download Vault|Open Vault|Upload Vault/i)).toBeNull();
  });

  it("reuses one idempotency key when a tracker-draft add is retried", async () => {
    vi.mocked(openSupportAccount).mockResolvedValue(account);
    vi.mocked(createSupportApplication)
      .mockRejectedValueOnce(new Error("The support service did not respond in time."))
      .mockResolvedValueOnce(account);
    render(<SupportConsole onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Client sign-in email"), {
      target: { value: "client@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open client account" }));
    await screen.findByText("Viewing client@example.com");

    fireEvent.change(screen.getByLabelText("Application / grant name"), {
      target: { value: "New draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add tracker draft" }));
    await screen.findByText("The support service did not respond in time.");
    fireEvent.click(screen.getByRole("button", { name: "Add tracker draft" }));
    await waitFor(() => expect(createSupportApplication).toHaveBeenCalledTimes(2));

    const calls = vi.mocked(createSupportApplication).mock.calls as unknown as [
      { data: { requestId: string } },
    ][];
    const first = calls[0]?.[0]?.data.requestId;
    const second = calls[1]?.[0]?.data.requestId;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toBe(first);
  });

  it("uses a fresh idempotency key after switching clients", async () => {
    vi.mocked(openSupportAccount).mockResolvedValue(account);
    vi.mocked(createSupportApplication)
      .mockRejectedValueOnce(new Error("The support service did not respond in time."))
      .mockResolvedValueOnce(account);
    render(<SupportConsole onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Client sign-in email"), {
      target: { value: "client@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open client account" }));
    await screen.findByText("Viewing client@example.com");
    fireEvent.change(screen.getByLabelText("Application / grant name"), {
      target: { value: "First draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add tracker draft" }));
    await screen.findByText("The support service did not respond in time.");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add tracker draft" })).toBeEnabled(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Switch client" }));
    fireEvent.click(screen.getByRole("button", { name: "Open client account" }));
    await screen.findByText("Viewing client@example.com");
    expect(screen.getByLabelText("Application / grant name")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Application / grant name"), {
      target: { value: "Second draft" },
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add tracker draft" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add tracker draft" }));
    await waitFor(() => expect(createSupportApplication).toHaveBeenCalledTimes(2));

    const calls = vi.mocked(createSupportApplication).mock.calls as unknown as [
      { data: { requestId: string } },
    ][];
    expect(calls[1]?.[0]?.data.requestId).not.toBe(calls[0]?.[0]?.data.requestId);
  });

  it("requires an in-dialog confirmation before removing a tracker record", async () => {
    const confirm = vi.spyOn(window, "confirm");
    vi.mocked(openSupportAccount).mockResolvedValue(account);
    vi.mocked(deleteSupportApplication).mockResolvedValue({
      ...account,
      applications: [],
    });
    render(<SupportConsole onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Client sign-in email"), {
      target: { value: "client@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open client account" }));
    await screen.findByText("Viewing client@example.com");

    fireEvent.click(screen.getByRole("button", { name: "Remove Community Grant" }));
    expect(deleteSupportApplication).not.toHaveBeenCalled();
    expect(screen.getByText("Remove this record?")).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Remove record" }));
    await waitFor(() => expect(deleteSupportApplication).toHaveBeenCalledOnce());
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});
