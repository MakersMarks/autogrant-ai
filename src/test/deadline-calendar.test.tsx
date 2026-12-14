import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { DeadlineCalendar } from "@/components/autogrant/DeadlineCalendar";
import { formatDeadline, saveApplicationPlan } from "@/lib/application-plan";
import type { ProposalDraft } from "@/lib/autopilot";
import { saveSavedGrants } from "@/lib/grants/watchlist";

const proposal: ProposalDraft = {
  id: "app-1",
  grantId: "grant-1",
  grantTitle: "Critical minerals study",
  funder: "Example Fund",
  amount: "$25,000",
  generatedContent: "",
  status: "draft",
  createdAt: "2026-11-01T12:00:00.000Z",
};

beforeEach(() => {
  window.localStorage.clear();
});

describe("DeadlineCalendar", () => {
  it("counts tracker deadlines and enables the calendar export", () => {
    saveApplicationPlan("app-1", { deadline: "2030-01-15", tasks: [] });
    render(<DeadlineCalendar proposals={[proposal]} />);

    expect(screen.getByText("Deadline calendar")).toBeInTheDocument();
    expect(screen.getByText("Tracked 1")).toBeInTheDocument();
    expect(screen.getByTestId("opening-check")).toHaveTextContent("next two months");
    expect(screen.getByRole("button", { name: /Download \.ics calendar \(1\)/ })).toBeEnabled();
  });

  it("keeps the selected day inside the month being shown", () => {
    render(<DeadlineCalendar proposals={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));

    const today = new Date();
    const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    const daysInNextMonth = new Date(
      nextMonth.getFullYear(),
      nextMonth.getMonth() + 1,
      0,
    ).getDate();
    const day = Math.min(today.getDate(), daysInNextMonth);
    const expected = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(
      2,
      "0",
    )}-${String(day).padStart(2, "0")}`;

    const cell = screen.getByRole("button", {
      name: new RegExp(`^${formatDeadline(expected)},`),
    });
    expect(cell).toHaveAttribute("aria-pressed", "true");
  });

  it("lists saved opportunities and removes one", () => {
    saveSavedGrants(
      [
        {
          id: "saved-1",
          title: "Saved minerals grant",
          funder: "Example Funder",
          savedAt: new Date().toISOString(),
          deadline: "2030-02-01",
        },
      ],
      { scope: "user-1" },
    );

    render(<DeadlineCalendar proposals={[]} savedScope="user-1" />);

    expect(screen.getByText("Saved minerals grant")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Remove Saved minerals grant from saved opportunities/ }),
    );

    expect(screen.queryByText("Saved minerals grant")).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing saved yet/)).toBeInTheDocument();
  });

  it("keeps undated saved opportunities off the calendar export", () => {
    saveSavedGrants(
      [
        {
          id: "saved-2",
          title: "Rolling program",
          funder: "Example Funder",
          savedAt: new Date().toISOString(),
        },
      ],
      { scope: "user-1" },
    );

    render(<DeadlineCalendar proposals={[]} savedScope="user-1" />);

    expect(screen.getByText("Rolling program")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download \.ics calendar \(0\)/ })).toBeDisabled();
    expect(screen.getByText(/has no machine date/)).toBeInTheDocument();
  });
});
