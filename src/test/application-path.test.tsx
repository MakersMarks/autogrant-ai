import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ApplicationPath } from "@/components/autogrant/ApplicationPath";
import { buildApplicationPath } from "@/lib/application-path";

describe("ApplicationPath", () => {
  it("names the next step, opens it, and marks what is done", () => {
    const onOpen = vi.fn();
    const steps = buildApplicationPath({
      hasProfile: true,
      hasGrant: false,
      hasApplication: false,
      hasSummary: false,
      hasSubmitted: false,
      hasOutcome: false,
    });

    render(<ApplicationPath steps={steps} onOpen={onOpen} />);

    expect(
      screen.getByRole("heading", { name: "Next: Choose a grant that fits" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/checks the funder history for you/)).toBeInTheDocument();
    expect(screen.getByText(/you submit in the funder's portal/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onOpen).toHaveBeenCalledWith("grant");
  });

  it("does not let a future step jump ahead, but a done step can be reopened", () => {
    const onOpen = vi.fn();
    const steps = buildApplicationPath({
      hasProfile: true,
      hasGrant: true,
      hasApplication: true,
      hasSummary: false,
      hasSubmitted: false,
      hasOutcome: false,
    });

    render(<ApplicationPath steps={steps} onOpen={onOpen} />);

    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Track" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    expect(onOpen).toHaveBeenCalledWith("profile");
  });

  it("names the grant already chosen on the later steps", () => {
    const steps = buildApplicationPath({
      hasProfile: true,
      hasGrant: true,
      hasApplication: false,
      hasSummary: false,
      hasSubmitted: false,
      hasOutcome: false,
    });

    render(
      <ApplicationPath steps={steps} onOpen={() => {}} activeGrantTitle="Community Grant" />,
    );

    expect(screen.getByRole("heading", { name: "Next: Build the application" })).toBeInTheDocument();
    expect(screen.getByText("Grant: Community Grant")).toBeInTheDocument();
  });

  it("keeps the grant name off the step where the grant is chosen", () => {
    const steps = buildApplicationPath({
      hasProfile: true,
      hasGrant: false,
      hasApplication: false,
      hasSummary: false,
      hasSubmitted: false,
      hasOutcome: false,
    });

    render(
      <ApplicationPath steps={steps} onOpen={() => {}} activeGrantTitle="Community Grant" />,
    );

    expect(screen.queryByText("Grant: Community Grant")).not.toBeInTheDocument();
  });

  it("offers the tracker when the application is complete", () => {
    const onOpen = vi.fn();
    const steps = buildApplicationPath({
      hasProfile: true,
      hasGrant: true,
      hasApplication: true,
      hasSummary: true,
      hasSubmitted: true,
      hasOutcome: true,
    });

    render(<ApplicationPath steps={steps} onOpen={onOpen} />);

    expect(screen.getByRole("heading", { name: "Application complete" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open tracker" }));
    expect(onOpen).toHaveBeenCalledWith("track");
  });
});
