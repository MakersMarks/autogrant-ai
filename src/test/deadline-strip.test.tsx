import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DeadlineStrip } from "@/components/autogrant/DeadlineStrip";
import type { DeadlineOverview } from "@/hooks/useDeadlineOverview";

const nextItem = {
  id: "application:app-1",
  source: "application" as const,
  title: "Critical minerals study",
  date: "2030-01-15",
  detail: "Example Fund · $25,000",
};

function overview(overrides: Partial<DeadlineOverview> = {}): DeadlineOverview {
  return {
    today: new Date(2029, 11, 2),
    items: [nextItem],
    outlook: { overdue: 0, thisWeek: 0, next30: 1, total: 1 },
    next: nextItem,
    saved: [],
    remove: () => true,
    hiddenOpenings: [],
    removeOpening: () => true,
    restoreHiddenOpenings: () => true,
    storageBlocked: false,
    ...overrides,
  };
}

describe("DeadlineStrip", () => {
  it("shows the next deadline and opens the calendar", () => {
    const onOpenTracker = vi.fn();
    render(<DeadlineStrip overview={overview()} onOpenTracker={onOpenTracker} />);

    expect(screen.getByText("Deadline watch")).toBeInTheDocument();
    expect(screen.getByText(/Critical minerals study/)).toBeInTheDocument();
    expect(screen.getByText(/Next 30 days 1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open deadline calendar" }));
    expect(onOpenTracker).toHaveBeenCalledTimes(1);
  });

  it("shows a due-soon badge for past-due and next-7-day deadlines", () => {
    render(
      <DeadlineStrip
        overview={overview({
          outlook: { overdue: 1, thisWeek: 2, next30: 0, total: 3 },
        })}
        onOpenTracker={() => {}}
      />,
    );

    expect(screen.getByText("3 due soon")).toBeInTheDocument();
  });

  it("explains the empty state instead of showing a fake date", () => {
    render(
      <DeadlineStrip
        overview={overview({
          items: [],
          next: undefined,
          outlook: { overdue: 0, thisWeek: 0, next30: 0, total: 0 },
        })}
        onOpenTracker={() => {}}
      />,
    );

    expect(screen.getByText(/No dated deadlines yet/)).toBeInTheDocument();
  });
});
