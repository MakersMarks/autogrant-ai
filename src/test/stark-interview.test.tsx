import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

import { StarkInterview } from "@/components/autogrant/StarkInterview";

afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("StarkInterview", () => {
  it("asks the funder's own question and shows its limit", () => {
    const onSaveFact = vi.fn();
    render(
      <StarkInterview
        track="new"
        factsText="Legal status and EIN: Iowa LLC, registered May 2026"
        prompts={[
          {
            question: "Describe your target market and how this $10,000 will increase capacity.",
            evidenceQuote:
              "Describe your target market and how this $10,000 will increase capacity.",
            maxWords: 4,
          },
        ]}
        onSaveFact={onSaveFact}
      />,
    );

    expect(screen.getByText(/Funder question 1/)).toBeInTheDocument();
    expect(
      screen.getByText("Describe your target market and how this $10,000 will increase capacity."),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/4 words/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Local need evidence/)).toBeNull();

    fireEvent.change(screen.getByLabelText(/Describe your target market/), {
      target: { value: "We serve 40 shops in Ames and will buy one oven." },
    });
    expect(screen.getByText(/over the funder's limit/i)).toBeInTheDocument();
    const blocked = screen.getByRole("button", { name: /^Save (?:answer|anyway)$/ });
    expect(blocked).toBeDisabled();
    fireEvent.click(blocked);
    expect(onSaveFact).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Describe your target market/), {
      target: { value: "We serve 40 shops." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Save (?:answer|anyway)$/ }));
    expect(onSaveFact).toHaveBeenCalledWith("Funder question 1", "We serve 40 shops.");
  });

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

  it("keeps asking past three questions until each high-weight area has a Not sure", () => {
    render(
      <StarkInterview
        track="new"
        factsText=""
        criteria={[
          { criterion: "Personnel and management capacity", weightPercent: 40 },
          { criterion: "Community need and data", weightPercent: 30 },
          { criterion: "Legal eligibility", weightPercent: 25 },
          { criterion: "Budget and match", weightPercent: 20 },
          { criterion: "Innovation and creativity", weightPercent: 20 },
        ]}
        onSaveFact={vi.fn()}
      />,
    );

    let clicks = 0;
    let sawInnovation = false;
    while (clicks < 15) {
      const button = screen.queryByRole("button", { name: "Not sure" });
      if (!button) break;
      if (screen.queryAllByText(/Innovation and creativity/).length > 0) sawInnovation = true;
      fireEvent.click(button);
      clicks += 1;
    }

    expect(clicks).toBeGreaterThan(3);
    expect(sawInnovation).toBe(true);
    expect(screen.queryByRole("button", { name: "Not sure" })).toBeNull();
    expect(screen.getByText(/now has a saved answer or a Not sure/)).toBeInTheDocument();
  });

  it("keeps Draft locked until the legal status fact is saved", () => {
    const onDraft = vi.fn();
    const view = (factsText: string) => (
      <StarkInterview
        track="new"
        factsText={factsText}
        criteria={[{ criterion: "Innovation and creativity", weightPercent: 40 }]}
        onSaveFact={vi.fn()}
        onDraft={onDraft}
      />
    );

    const viewport = render(view(""));
    expect(
      screen.queryByRole("button", { name: "Draft with these answers" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/What is your legal status/)).toBeInTheDocument();
    expect(onDraft).not.toHaveBeenCalled();

    viewport.rerender(
      view(
        "Legal status and EIN: Iowa LLC, registered May 2026\nCriterion evidence — Innovation and creativity: We won a local award in 2026.",
      ),
    );
    const open = screen.getByRole("button", { name: "Draft with these answers" });
    expect(open).toBeEnabled();
    fireEvent.click(open);
    expect(onDraft).toHaveBeenCalledTimes(1);
  });

  it("shows a second question that challenges a weak answer", () => {
    render(<StarkInterview track="new" factsText="" onSaveFact={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/What is your legal status/), {
      target: {
        value: "Iowa LLC, registered May 2026. Everyone knows this town needs more child care.",
      },
    });

    expect(screen.getByText(/Stark asks:/)).toBeInTheDocument();
    expect(
      screen.getByText(/Name the study or the place that publishes the number/),
    ).toBeInTheDocument();
  });

  it("shows the notice reviewer instructions for a high-weight criterion", () => {
    render(
      <StarkInterview
        track="new"
        factsText="Legal status and EIN: Iowa LLC, registered May 2026"
        criteria={[
          {
            criterion: "Community need and data",
            weightPercent: 20,
            reviewerInstructions: "Reviewers score local data from a named source.",
          },
        ]}
        onSaveFact={vi.fn()}
      />,
    );
    expect(screen.getByText(/The notice says:/)).toBeInTheDocument();
    expect(screen.getByText(/Reviewers score local data from a named source/)).toBeInTheDocument();
  });

  it("challenges a vague adjective answer and marks save as an override", () => {
    const onSaveFact = vi.fn();
    render(
      <StarkInterview
        track="new"
        factsText="Legal status and EIN: Iowa LLC, registered May 2026"
        criteria={[{ criterion: "Community need and data", weightPercent: 20 }]}
        onSaveFact={onSaveFact}
      />,
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "We have top-tier customer service." },
    });
    expect(screen.getByText(/Stark asks:/)).toBeInTheDocument();
    expect(screen.getByText(/will not count as proof/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save anyway" }));
    expect(onSaveFact).toHaveBeenCalledWith(
      expect.any(String),
      "We have top-tier customer service.",
    );
  });

  it("remembers a Not sure for the grant after the panel closes", () => {
    const view = () => (
      <StarkInterview
        track="new"
        factsText="Legal status and EIN: Iowa LLC, registered May 2026"
        storageKey="grant-1"
        criteria={[
          { criterion: "Personnel and management capacity", weightPercent: 40 },
          { criterion: "Community need and data", weightPercent: 30 },
        ]}
        onSaveFact={vi.fn()}
      />
    );

    const first = render(view());
    expect(screen.getByText(/People served and delivery/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not sure" }));
    first.unmount();

    render(view());
    expect(screen.queryByText(/People served and delivery/)).toBeNull();
    expect(screen.getByRole("button", { name: "Not sure" })).toBeInTheDocument();
  });
});
