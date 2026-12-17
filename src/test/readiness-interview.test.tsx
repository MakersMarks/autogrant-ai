import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

import { ReadinessInterview } from "@/components/autogrant/ReadinessInterview";

afterEach(() => {
  vi.clearAllMocks();
});

describe("ReadinessInterview", () => {
  it("asks the pre-launch legal question and saves the answer as a fact", () => {
    const onSaveFact = vi.fn();
    render(
      <ReadinessInterview
        stage="Idea / Pre-Launch"
        entityType="Not registered yet"
        factsText=""
        onSaveFact={onSaveFact}
      />,
    );

    expect(screen.getByText(/Pre-launch track/)).toBeInTheDocument();
    const answer = screen.getByLabelText(/How will you apply/);
    fireEvent.change(answer, { target: { value: "Example Community Foundation" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and next" }));

    expect(onSaveFact).toHaveBeenCalledWith(
      "Legal route and fiscal sponsor",
      "Example Community Foundation",
    );
  });

  it("uses a different first question for an established business", () => {
    render(
      <ReadinessInterview
        stage="Established Business (1+ Years)"
        factsText=""
        onSaveFact={vi.fn()}
      />,
    );

    expect(screen.getByText(/Established Business \(more than 1 year\) track/)).toBeInTheDocument();
    expect(screen.getByLabelText(/How many years have you operated/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/How will you apply/)).toBeNull();
  });

  it("shows a saved answer and allows a choice question", () => {
    const onSaveFact = vi.fn();
    render(
      <ReadinessInterview
        stage="Established Business (1+ Years)"
        factsText="Operating history and financials: 8 years of books"
        onSaveFact={onSaveFact}
      />,
    );

    expect(screen.getByLabelText(/How many years have you operated/)).toHaveValue(
      "8 years of books",
    );
    expect(screen.getByText(/Saved\. You can change the answer/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    const choice = screen.getByLabelText(/Which financial documents can you provide/);
    fireEvent.change(choice, { target: { value: "Audited financial statements" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and next" }));

    expect(onSaveFact).toHaveBeenCalledWith("Financial documents", "Audited financial statements");
  });
});
