import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ContinueStrip } from "@/components/autogrant/ContinueStrip";
import { ReviewPrompt } from "@/components/autogrant/ReviewPrompt";
import { StartHere } from "@/components/autogrant/StartHere";

describe("StartHere", () => {
  it("gives a first-time applicant one next step and the shape of the work", () => {
    const onStart = vi.fn();
    const onBrowse = vi.fn();
    render(<StartHere signedIn={false} onStart={onStart} onBrowse={onBrowse} />);

    expect(screen.getByText("Start here")).toBeInTheDocument();
    expect(screen.getByText(/Tell us about your business/)).toBeInTheDocument();
    expect(screen.getByText(/See what you qualify for/)).toBeInTheDocument();
    expect(screen.getByText(/Research the funder/)).toBeInTheDocument();
    expect(screen.getByText(/Build the budget/)).toBeInTheDocument();
    expect(screen.getByText(/Draft, then summarize/)).toBeInTheDocument();
    expect(screen.getByText(/executive summary last/)).toBeInTheDocument();
    expect(screen.getByText(/never submits an application/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sign in and add your profile" }));
    expect(onStart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Browse grants first" }));
    expect(onBrowse).toHaveBeenCalledTimes(1);
  });

  it("drops the sign-in step from the action when the applicant is signed in", () => {
    render(<StartHere signedIn onStart={() => {}} onBrowse={() => {}} />);

    expect(screen.getByRole("button", { name: "Add your business profile" })).toBeInTheDocument();
  });
});

describe("ContinueStrip", () => {
  it("names the last application and opens the tracker", () => {
    const onOpen = vi.fn();
    render(<ContinueStrip title="Community Grant" status="draft" onOpen={onOpen} />);

    expect(screen.getByText("Community Grant")).toBeInTheDocument();
    expect(
      screen.getByText(/Draft · your drafts and budget stay with this application/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open application tracker" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("ReviewPrompt", () => {
  function hrefOf(link: HTMLElement) {
    // URLSearchParams writes spaces as "+"; decode both forms for readability.
    return decodeURIComponent((link.getAttribute("href") ?? "").replace(/\+/g, " "));
  }

  it("does not offer a review link until a rating or a note is written", () => {
    render(<ReviewPrompt page="Overview" />);

    const action = screen.getByText("Send my review");
    expect(action).toHaveAttribute("aria-disabled", "true");
    expect(action).not.toHaveAttribute("href");
  });

  it("prefills a review issue with the rating, the page and the written note", () => {
    render(<ReviewPrompt page="Overview" />);

    fireEvent.click(screen.getByRole("button", { name: "4" }));
    expect(screen.getByText("4 of 5 — Easy")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Tell us what's going on/), {
      target: { value: "The budget screen lost my vendor quote twice." },
    });

    const href = hrefOf(screen.getByRole("link", { name: "Send my review" }));
    expect(href).toContain("github.com/MakersMarks/autogrant-ai/issues/new");
    expect(href).toContain("Ease-of-use rating: 4/5");
    expect(href).toContain("Page: Overview");
    expect(href).toContain("The budget screen lost my vendor quote twice.");
  });

  it("sends a written review without a rating", () => {
    render(<ReviewPrompt page="Overview" />);

    fireEvent.change(screen.getByLabelText(/Tell us what's going on/), {
      target: { value: "Search kept hiding grants I had saved." },
    });

    const link = screen.getByRole("link", { name: "Send my review" });
    const href = hrefOf(link);
    expect(href).toContain("Ease-of-use rating: not given");
    expect(href).toContain("Search kept hiding grants I had saved.");

    fireEvent.click(link);
    expect(screen.getByText(/Thanks/)).toBeInTheDocument();
  });

  it("keeps pasted feedback to 300 words", () => {
    render(<ReviewPrompt page="Overview" />);

    const field = screen.getByLabelText(/Tell us what's going on/);
    const pasted = Array.from({ length: 320 }, (_, i) => `word${i + 1}`).join(" ");
    fireEvent.change(field, { target: { value: pasted } });

    expect(field).toHaveValue(Array.from({ length: 300 }, (_, i) => `word${i + 1}`).join(" "));
    expect(screen.getByText(/300 \/ 300 words/)).toBeInTheDocument();
    expect(hrefOf(screen.getByRole("link", { name: "Send my review" }))).not.toContain("word301");
  });
});
