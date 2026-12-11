import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/ai/ai.functions", () => ({
  generateExecutiveSummary: vi.fn(),
}));

import { FinalSummaryPanel } from "@/components/autogrant/FinalSummaryPanel";
import { generateExecutiveSummary } from "@/lib/ai/ai.functions";

const grant = {
  id: "grant-main",
  title: "Main Street Grant",
  funder: "City Fund",
  amount: "$10,000",
};

const budget = {
  total: 12000,
  grantRequest: 10000,
  match: 2000,
  lines: [{ label: "Oven", amount: 10000 }],
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("FinalSummaryPanel", () => {
  it("blocks the summary until the budget and narrative are complete", () => {
    render(
      <FinalSummaryPanel
        grant={grant}
        budget={null}
        draft=""
        onOpenBudget={vi.fn()}
        onOpenDocuments={vi.fn()}
      />,
    );

    expect(screen.getByText("Budget is not complete yet.")).toBeInTheDocument();
    expect(screen.getByText("The proposal narrative is not drafted yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Write executive summary" })).toBeNull();
  });

  it("blocks the summary until the narrative is drafted", () => {
    render(
      <FinalSummaryPanel
        grant={grant}
        budget={budget}
        draft=""
        onOpenBudget={vi.fn()}
        onOpenDocuments={vi.fn()}
      />,
    );

    expect(screen.getByText("The proposal narrative is not drafted yet.")).toBeInTheDocument();
    expect(screen.queryByText("Budget is not complete yet.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Write executive summary" })).toBeNull();
  });

  it("does not write the summary before the legal status is confirmed", () => {
    render(
      <FinalSummaryPanel
        grant={grant}
        budget={budget}
        draft="WHO WE ARE\nWe make bread."
        legalBlockedReason="Answer the legal status question before drafting."
        onOpenBudget={vi.fn()}
        onOpenDocuments={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Write executive summary" })).toBeDisabled();
    expect(
      screen.getByText("Answer the legal status question before drafting."),
    ).toBeInTheDocument();
  });

  it("does not write the summary after the stated deadline", () => {
    render(
      <FinalSummaryPanel
        grant={{ ...grant, deadline: "2020-01-01" }}
        budget={budget}
        draft="WHO WE ARE\nWe make bread."
        onOpenBudget={vi.fn()}
        onOpenDocuments={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Write executive summary" })).toBeDisabled();
    expect(screen.getByText(/deadline \(2020-01-01\) has passed/)).toBeInTheDocument();
  });

  it("uses the finished budget and shows the plain-text summary", async () => {
    const onSummarySaved = vi.fn();
    vi.mocked(generateExecutiveSummary).mockResolvedValue({
      narrative: "WHO WE ARE\nWe make bread.\n\nNEED\nMore ovens.",
      document: {},
    } as unknown as Awaited<ReturnType<typeof generateExecutiveSummary>>);

    render(
      <FinalSummaryPanel
        grant={grant}
        budget={budget}
        draft={"WHO WE ARE\nWe make bread."}
        onOpenBudget={vi.fn()}
        onOpenDocuments={vi.fn()}
        onSummarySaved={onSummarySaved}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Write executive summary" }));

    expect(await screen.findByText(/WHO WE ARE/)).toBeInTheDocument();
    expect(screen.getByText(/Saved in your Vault as a PDF/)).toBeInTheDocument();
    expect(onSummarySaved).toHaveBeenCalledTimes(1);
    expect(vi.mocked(generateExecutiveSummary).mock.calls[0]?.[0]).toMatchObject({
      data: {
        grantId: "grant-main",
        grantTitle: "Main Street Grant",
        funder: "City Fund",
        requestedAmount: "$10,000",
        narrative: "WHO WE ARE\nWe make bread.",
        budget: { grantRequest: 10000, total: 12000, match: 2000 },
      },
    });
  });
});
