import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FunderRubricPanel } from "@/components/autogrant/FunderRubricPanel";

const criteria = [
  {
    criterion: "Nature of the venture",
    weightPercent: 30,
    evidenceQuote: "Nature of the venture (30 points)",
  },
  {
    criterion: "Work plan and budget",
    weightPercent: 20,
    evidenceQuote: "Work plan and budget (20 points)",
  },
];

describe("FunderRubricPanel", () => {
  it("shows the stated period of performance even when the notice has no rubric", () => {
    render(<FunderRubricPanel read criteria={[]} periodMonths={36} />);

    expect(screen.getByText(/Period of performance: 36 months/u)).toBeInTheDocument();
  });

  it("offers a re-read on a saved read that found no criteria", () => {
    const onRead = vi.fn();
    render(
      <FunderRubricPanel
        read
        criteria={[]}
        fromSavedRead
        canRead
        onRead={onRead}
        periodMonths={12}
      />,
    );

    expect(screen.getByRole("button", { name: "Read the notice again" })).toBeInTheDocument();
  });

  it("shows a failed re-read next to the rubric instead of hiding it", () => {
    render(
      <FunderRubricPanel
        read
        criteria={criteria}
        periodMonths={12}
        readError="The funder's page did not answer."
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("did not answer");
  });

  it("does not show a period before the notice is read", () => {
    render(<FunderRubricPanel read={false} periodMonths={12} />);

    expect(screen.queryByText(/Period of performance/u)).toBeNull();
  });
});
