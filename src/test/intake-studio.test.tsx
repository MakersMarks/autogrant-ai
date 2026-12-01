import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/ai/ai.functions", () => ({
  saveIntake: vi.fn(),
  saveEligibilityFacts: vi.fn(),
  generateExecutiveSummary: vi.fn(),
}));

import { IntakeStudio } from "@/components/autogrant/IntakeStudio";
import { saveEligibilityFacts, saveIntake } from "@/lib/ai/ai.functions";

const initial = {
  project_name: "AutoGrant AI",
  industry: "Software",
  lifecycle_stage: "Idea / Pre-Launch",
  sector_code: "BC",
  entity_type: "Sole Proprietor / Creator",
  funding_goal: "$10,000",
  demographics: [],
  location: "Ames, IA",
  funding_purpose: "Working prototype",
};

describe("IntakeStudio", () => {
  it("saves the legal entity unchanged when the intake form is saved", async () => {
    vi.mocked(saveIntake).mockResolvedValue(
      initial as unknown as Awaited<ReturnType<typeof saveIntake>>,
    );
    render(
      <IntakeStudio initial={initial} onSaved={vi.fn()} onSummary={vi.fn()} onError={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText("Project / venture name"), {
      target: { value: "AutoGrant AI v2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save intake" }));

    await vi.waitFor(() => expect(saveIntake).toHaveBeenCalledOnce());
    expect(vi.mocked(saveIntake).mock.calls[0]?.[0]).toMatchObject({
      data: {
        project_name: "AutoGrant AI v2",
        entity_type: "Sole Proprietor / Creator",
        lifecycle_stage: "Idea / Pre-Launch",
      },
    });
  });

  it("hides the business facts until the profile row has those columns", () => {
    render(
      <IntakeStudio initial={initial} onSaved={vi.fn()} onSummary={vi.fn()} onError={vi.fn()} />,
    );

    expect(screen.queryByLabelText("Employees")).toBeNull();
  });

  it("saves the business facts with the intake when the columns exist", async () => {
    vi.mocked(saveIntake).mockResolvedValue(
      initial as unknown as Awaited<ReturnType<typeof saveIntake>>,
    );
    vi.mocked(saveEligibilityFacts).mockResolvedValue({
      employeeCount: 4,
      monthsInBusiness: 10,
      annualRevenue: 25000,
      incomeBand: "",
    });
    const onFactsSaved = vi.fn();
    render(
      <IntakeStudio
        initial={initial}
        factsSupported
        facts={{
          employeeCount: null,
          monthsInBusiness: null,
          annualRevenue: null,
          incomeBand: "",
        }}
        onFactsSaved={onFactsSaved}
        onSaved={vi.fn()}
        onSummary={vi.fn()}
        onError={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Employees"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Months in business"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Annual revenue (USD)"), {
      target: { value: "25000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save intake" }));

    await vi.waitFor(() => expect(saveEligibilityFacts).toHaveBeenCalledOnce());
    expect(vi.mocked(saveEligibilityFacts).mock.calls[0]?.[0]).toMatchObject({
      data: { employeeCount: 4, monthsInBusiness: 10, annualRevenue: 25000, incomeBand: "" },
    });
    await vi.waitFor(() => expect(onFactsSaved).toHaveBeenCalledOnce());
  });
});
