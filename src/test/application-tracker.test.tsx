import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApplicationTracker } from "@/components/ApplicationTracker";
import { applicationPlanStorageKey } from "@/lib/application-plan";
import type { ProposalDraft } from "@/lib/autopilot";

const proposal: ProposalDraft = {
  id: "application-1",
  grantId: "grant-1",
  grantTitle: "Community Grant",
  funder: "Example Foundation",
  amount: "$5,000",
  generatedContent: "A saved narrative.",
  status: "draft",
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("ApplicationTracker", () => {
  it("shows funder, amount, and a concrete next step without hiding the confirmation field", () => {
    render(<ApplicationTracker proposals={[proposal]} />);

    expect(screen.getByText(/Example Foundation/)).toBeTruthy();
    expect(screen.getByText(/\$5,000/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));

    expect(screen.getByText("Next step:")).toBeTruthy();
    expect(screen.getByText(/Finish the narrative/)).toBeTruthy();
    expect(screen.queryByText(/Submission confirmation:/)).toBeNull();
  });

  it("saves a deadline and tasks on this device and clears the next task when done", () => {
    render(<ApplicationTracker proposals={[proposal]} />);
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));

    fireEvent.change(screen.getByLabelText("Application deadline"), {
      target: { value: "2026-12-15" },
    });
    expect(screen.getByText(/Due Dec 15, 2026/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("New task"), {
      target: { value: "Send budget" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getByText("Next: Send budget")).toBeTruthy();
    expect(window.localStorage.getItem(applicationPlanStorageKey("application-1"))).toContain(
      "Send budget",
    );

    fireEvent.click(screen.getByLabelText("Mark Send budget done"));
    expect(screen.queryByText("Next: Send budget")).toBeNull();

    fireEvent.click(screen.getByLabelText("Remove Send budget"));
    expect(screen.getByText("No tasks yet.")).toBeTruthy();
  });

  it("leaves the page title to the workspace heading", () => {
    render(<ApplicationTracker proposals={[proposal]} />);

    // The workspace renders "Application tracker" as the page heading; a second
    // title here is what made the page read as two different places.
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
  });

  it("surfaces a recorded submission confirmation in the list", () => {
    render(
      <ApplicationTracker
        proposals={[
          {
            ...proposal,
            status: "submitted",
            confirmation: "receipt-123",
          },
        ]}
      />,
    );

    expect(screen.getByText("Confirmation: receipt-123")).toBeTruthy();
  });
});
