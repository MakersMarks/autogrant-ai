import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/grants-gov/grants.functions", () => ({
  previewGrantRequirements: vi.fn(async () => ({
    grantId: "grant-1",
    readStatus: "unreadable",
    prompts: [],
    criteria: [],
    administrativeItems: [],
    notes: [],
  })),
}));

import { GrantNoticeDialog, type NoticeTarget } from "@/components/autogrant/GrantNoticeDialog";
import type { Grant } from "@/lib/grants";
import type { NeedNotice } from "@/lib/grants/notices";

const notice: NeedNotice = {
  id: "notice:saved:grant-1",
  kind: "saved",
  title: "Main Street grant",
  detail: "Saved grant closes 2026-12-20",
  date: "2026-12-20",
  days: 6,
  grantId: "grant-1",
};

const grant: Grant = {
  id: "grant-1",
  title: "Main Street grant",
  funder: "Example Foundation",
  amount: "$25,000",
  fit: "",
  tier: "[Saved]",
  categoryCode: "BC",
  eligibilityReason: "For-profit small businesses in Iowa.",
  deadline: "2026-12-20",
  closeDate: "2026-12-20",
  summaryText: "A non-dilutive grant for small businesses.",
  officialUrl: "https://example.org/program",
};

const target: NoticeTarget = { kind: "grant", notice, grant };

describe("GrantNoticeDialog", () => {
  it("shows the saved grant and starts a proposal", () => {
    const onStartProposal = vi.fn();
    render(
      <GrantNoticeDialog
        target={target}
        onClose={() => undefined}
        onStartProposal={onStartProposal}
        onOpenGrants={() => undefined}
        onOpenTracker={() => undefined}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Main Street grant" })).toBeInTheDocument();
    expect(screen.getByText("Example Foundation")).toBeInTheDocument();
    expect(screen.getByText("$25,000")).toBeInTheDocument();

    const link = screen.getByRole("link", { name: /Open the funder's official page/ });
    expect(link).toHaveAttribute("href", "https://example.org/program");

    fireEvent.click(screen.getByRole("button", { name: "Start proposal" }));
    expect(onStartProposal).toHaveBeenCalledWith(grant);
  });

  it("opens an application in the tracker instead of starting a second draft", () => {
    const onOpenTracker = vi.fn();
    render(
      <GrantNoticeDialog
        target={{ kind: "application", notice: { ...notice, kind: "application" } }}
        onClose={() => undefined}
        onStartProposal={() => undefined}
        onOpenGrants={() => undefined}
        onOpenTracker={onOpenTracker}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open application in tracker" }));
    expect(onOpenTracker).toHaveBeenCalledTimes(1);
  });
});
