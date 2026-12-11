import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

import { StarkInterview } from "@/components/autogrant/StarkInterview";

afterEach(() => {
  vi.clearAllMocks();
});

describe("StarkInterview", () => {
  it("asks the first question and saves a real answer as a fact", () => {
    const onSaveFact = vi.fn();
    render(<StarkInterview track="new" factsText="" onSaveFact={onSaveFact} />);

    expect(screen.getByText("Stark's questions before you draft")).toBeInTheDocument();
    expect(screen.getByText(/Legal status and EIN/)).toBeInTheDocument();
    expect(screen.getByText(/Why reviewers care:/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/What is your legal status/), {
      target: { value: "Iowa LLC, registered May 2026, EIN received" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save answer" }));

    expect(onSaveFact).toHaveBeenCalledWith(
      "Legal status and EIN",
      "Iowa LLC, registered May 2026, EIN received",
    );
  });

  it("pushes back on a vague answer before saving it", () => {
    const onSaveFact = vi.fn();
    render(
      <StarkInterview
        track="new"
        factsText={[
          "Legal status and EIN: Iowa LLC, registered May 2026",
          "Trading history: first sale June 2026",
          "Early customer evidence: 20 orders from September to December 2026",
        ].join("\n")}
        onSaveFact={onSaveFact}
      />,
    );

    expect(screen.getByText(/Local need evidence/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/What local data/), {
      target: { value: "We serve many people" },
    });

    expect(screen.getByText(/Add the number/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save anyway" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/What local data/), {
      target: { value: "We turn away 12 clients a week, from our booking log" },
    });

    expect(screen.queryByText(/Add the number/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save answer" }));

    expect(onSaveFact).toHaveBeenCalledWith(
      "Local need evidence",
      "We turn away 12 clients a week, from our booking log",
    );
  });
});
