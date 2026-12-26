import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ContinueStrip } from "@/components/autogrant/ContinueStrip";
import { StartHere } from "@/components/autogrant/StartHere";

describe("StartHere", () => {
  it("gives a first-time applicant one next step and no long reading list", () => {
    const onStart = vi.fn();
    const onBrowse = vi.fn();
    render(<StartHere signedIn={false} onStart={onStart} onBrowse={onBrowse} />);

    expect(screen.getByText("Start here")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "One profile, then you can start" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/executive summary last/)).toBeNull();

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
