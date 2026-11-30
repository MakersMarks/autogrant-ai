import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BudgetBuilder } from "@/components/autogrant/BudgetBuilder";
import type { BudgetCalculation, BudgetInput } from "@/lib/budget";

describe("BudgetBuilder", () => {
  it("keeps each line item's purpose and milestone when validating the budget", async () => {
    const onChange = vi.fn<(input: BudgetInput, calculation: BudgetCalculation | null) => void>();
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText("Vendor"), {
      target: { value: "Dell Technologies" },
    });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Unit cost ($)"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Freight ($)"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Tax ($)"), { target: { value: "0" } });
    const purposes = screen.getAllByLabelText("What will this cost support?");
    const milestones = screen.getAllByLabelText("Goal or milestone");
    fireEvent.change(purposes[0]!, {
      target: { value: "Build and test the prototype on a development workstation." },
    });
    fireEvent.change(milestones[0]!, {
      target: { value: "Months 1–6: build and test." },
    });

    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "Contract development" },
    });
    fireEvent.change(screen.getByLabelText("Quote or estimate basis"), {
      target: { value: "100 hours at $9 per hour under a fixed-scope contract." },
    });
    fireEvent.change(screen.getByLabelText("Amount ($)"), { target: { value: "900" } });
    fireEvent.change(purposes[1]!, {
      target: { value: "Complete the applicant portal and document export." },
    });
    fireEvent.change(milestones[1]!, {
      target: { value: "Month 3: working prototype." },
    });

    await waitFor(() => {
      const last = onChange.mock.calls.at(-1);
      expect(last?.[1]).toMatchObject({
        valid: true,
        equipmentTotal: 100,
        institutionalTotal: 900,
        totalProjectCost: 1000,
      });
    });
    const lastInput = onChange.mock.calls.at(-1)?.[0];
    expect(lastInput?.equipment[0]?.purpose).toContain("development workstation");
    expect(lastInput?.equipment[0]?.milestone).toContain("Months 1–6");
    expect(lastInput?.institutional[0]?.purpose).toContain("applicant portal");
    expect(lastInput?.institutional[0]?.milestone).toContain("Month 3");
    expect(screen.queryByText(/project purpose is required/i)).not.toBeInTheDocument();
  });

  it("allows removing the only equipment and institutional rows", () => {
    render(<BudgetBuilder awardCeiling={10000} costSharingPercentage={null} />);

    fireEvent.click(screen.getByRole("button", { name: "Remove equipment item 1" }));
    expect(screen.queryByLabelText("Vendor")).not.toBeInTheDocument();
    expect(screen.getByText(/No equipment costs/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove institutional item 1" }));
    expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
    expect(screen.getByText(/No other project costs/i)).toBeInTheDocument();
  });
});
