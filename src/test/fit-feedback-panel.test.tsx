import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FitFeedbackPanel } from "@/components/analytics/FitFeedbackPanel";
import type { FitFeedbackReport } from "@/lib/grants/fit-feedback";

describe("FitFeedbackPanel", () => {
  it("shows the empty state before any reason is recorded", () => {
    render(
      <FitFeedbackPanel
        report={{ responses: 0, people: 0, reasons: [], grants: [], headline: null }}
      />,
    );
    expect(screen.getByRole("region", { name: "Why grants do not fit" })).toBeInTheDocument();
    expect(screen.getByText(/No “Not a fit” reason recorded/)).toBeInTheDocument();
  });

  it("shows the headline, reason counts and top programs", () => {
    const report: FitFeedbackReport = {
      responses: 4,
      people: 3,
      headline: "3 people gave a reason for 4 “Not a fit” clicks.",
      reasons: [
        { code: "trade", label: "Not my type of work", people: 2 },
        { code: "location", label: "Wrong place or area", people: 1 },
      ],
      grants: [
        {
          grantId: "grant-a",
          grantName: "Grant A",
          people: 3,
          reasons: [
            { code: "trade", label: "Not my type of work", people: 2 },
            { code: "location", label: "Wrong place or area", people: 1 },
          ],
        },
      ],
    };
    render(<FitFeedbackPanel report={report} />);
    expect(
      screen.getByText("3 people gave a reason for 4 “Not a fit” clicks."),
    ).toBeInTheDocument();
    expect(screen.getByText("Not my type of work")).toBeInTheDocument();
    expect(screen.getByText("Grant A")).toBeInTheDocument();
    expect(screen.getByText("Not my type of work: 2 · Wrong place or area: 1")).toBeInTheDocument();
  });
});
