import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { NextStepMode } from "@/components/autogrant/NextStepMode";
import { WorkspaceRail } from "@/components/autogrant/WorkspaceRail";
import { WORKSPACE_VIEWS } from "@/lib/workspace-views";

describe("WorkspaceRail", () => {
  it("lists every page once, in journey order, using the shared names", () => {
    render(<WorkspaceRail current="Dashboard" onSelect={() => {}} />);

    const labels = screen.getAllByRole("button").map((button) => button.textContent?.trim());

    expect(labels).toEqual(WORKSPACE_VIEWS.map((view) => view.label));
    expect(labels[0]).toBe("Overview");
    expect(labels).toContain("Find grants");
    expect(labels).toContain("Application tracker");
  });

  it("marks the open page and reports the page the applicant picks", () => {
    const onSelect = vi.fn();
    render(<WorkspaceRail current="Vault" onSelect={onSelect} />);

    expect(screen.getByRole("button", { name: "Vault" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Find grants" })).not.toHaveAttribute("aria-current");

    fireEvent.click(screen.getByRole("button", { name: "Application tracker" }));
    expect(onSelect).toHaveBeenCalledWith("Tracker");
  });

  it("counts deadlines on the tracker and says what the number means", () => {
    render(<WorkspaceRail current="Dashboard" onSelect={() => {}} deadlineCount={3} />);

    const tracker = screen.getByRole("button", { name: /Application tracker/ });
    expect(tracker).toHaveTextContent("3");
    expect(tracker).toHaveTextContent("3 deadlines due or overdue");
  });

  it("shows the owner analytics link only when the server says the account owns it", () => {
    const { rerender } = render(<WorkspaceRail current="Dashboard" onSelect={() => {}} />);

    expect(screen.queryByRole("link", { name: "Owner analytics" })).toBeNull();

    rerender(<WorkspaceRail current="Dashboard" onSelect={() => {}} owner />);

    expect(screen.getByRole("link", { name: "Owner analytics" })).toHaveAttribute(
      "href",
      "/admin/analytics",
    );
  });

  it("keeps the smart match quiz reachable beside the pages", () => {
    render(<WorkspaceRail current="Dashboard" onSelect={() => {}} />);

    expect(screen.getByRole("link", { name: "Smart match quiz" })).toHaveAttribute(
      "href",
      "/discover-profile",
    );
  });
});

describe("NextStepMode", () => {
  it("says what Autopilot needs and never claims it submits", () => {
    render(<NextStepMode autopilot={false} signedIn onEnable={() => {}} onDisable={() => {}} />);

    expect(screen.getByText(/never submits an application/)).toBeInTheDocument();
    expect(screen.getByText(/a project name, a Vault item tagged Photo ID/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manual" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Manual mode is on.")).toBeInTheDocument();
  });

  it("tells a signed-out visitor the preference needs a profile", () => {
    render(
      <NextStepMode autopilot={false} signedIn={false} onEnable={() => {}} onDisable={() => {}} />,
    );

    expect(screen.getByText(/Sign in to turn Autopilot on/)).toBeInTheDocument();
  });

  it("calls the handler that matches the mode the applicant picks", () => {
    const onEnable = vi.fn();
    const onDisable = vi.fn();
    render(<NextStepMode autopilot signedIn onEnable={onEnable} onDisable={onDisable} />);

    fireEvent.click(screen.getByRole("button", { name: "Manual" }));
    expect(onDisable).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Autopilot" }));
    expect(onEnable).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Autopilot preference is on.")).toBeInTheDocument();
  });
});
