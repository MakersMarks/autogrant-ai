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
    expect(screen.getByText(/Draft, review, submit yourself/)).toBeInTheDocument();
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
  it("does not offer a review link until a rating is chosen", () => {
    render(<ReviewPrompt page="Overview" />);

    const action = screen.getByText("Send my review");
    expect(action).toHaveAttribute("aria-disabled", "true");
    expect(action).not.toHaveAttribute("href");
  });

  it("prefills a review issue with the rating and the page", () => {
    render(<ReviewPrompt page="Overview" />);

    fireEvent.click(screen.getByRole("button", { name: "4" }));
    expect(screen.getByText("4 of 5 — Easy")).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "Send my review" });
    // URLSearchParams writes spaces as "+"; decode both forms for readability.
    const href = decodeURIComponent((link.getAttribute("href") ?? "").replace(/\+/g, " "));
    expect(href).toContain("github.com/MakersMarks/autogrant-ai/issues/new");
    expect(href).toContain("Ease-of-use rating: 4/5");
    expect(href).toContain("Page: Overview");

    fireEvent.click(link);
    expect(screen.getByRole("status")).toHaveTextContent(/Thanks/);
  });
});
