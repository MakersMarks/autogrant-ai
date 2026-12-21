import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicationTracker } from "@/components/ApplicationTracker";
import type { ProposalDraft } from "@/lib/autopilot";

const { persistApplicationPlan, burstConfetti } = vi.hoisted(() => ({
  persistApplicationPlan: vi.fn(),
  burstConfetti: vi.fn(),
}));
vi.mock("@/lib/application-plan-store", () => ({ persistApplicationPlan }));
vi.mock("@/lib/celebrate", () => ({ burstConfetti }));

beforeEach(() => {
  window.localStorage.clear();
  persistApplicationPlan.mockReset();
  persistApplicationPlan.mockResolvedValue(undefined);
});

const proposal: ProposalDraft = {
  id: "application-1",
  grantId: "grant-1",
  grantTitle: "Community Grant",
  funder: "Example Foundation",
  amount: "$5,000",
  generatedContent: "A saved narrative.",
  status: "draft",
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("ApplicationTracker", () => {
  it("shows funder, amount, and a concrete next step without hiding the confirmation field", () => {
    render(<ApplicationTracker proposals={[proposal]} />);

    expect(screen.getByText(/Example Foundation/)).toBeTruthy();
    const row = screen.getByRole("button", { name: /Community Grant/ });
    expect(within(row).getByText(/\$5,000/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));

    expect(screen.getByText("Next step:")).toBeTruthy();
    expect(screen.getByText(/Finish the narrative/)).toBeTruthy();
    expect(screen.queryByText(/Submission confirmation:/)).toBeNull();
  });

  it("offers a way back into the proposal studio for a saved application", () => {
    const onOpenStudio = vi.fn();
    render(<ApplicationTracker proposals={[proposal]} onOpenStudio={onOpenStudio} />);
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open in Proposal Studio" }));
    expect(onOpenStudio).toHaveBeenCalledWith(proposal);
  });

  it("saves a deadline and tasks to the application and clears the next task when done", () => {
    render(<ApplicationTracker proposals={[proposal]} />);
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));

    fireEvent.change(screen.getByLabelText("Application deadline"), {
      target: { value: "2026-12-15" },
    });
    expect(screen.getByText(/Due Dec 15, 2026/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("New task"), {
      target: { value: "Send budget" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getByText("Next: Send budget")).toBeTruthy();
    expect(persistApplicationPlan).toHaveBeenCalledWith(
      "application-1",
      expect.objectContaining({
        deadline: "2026-12-15",
        tasks: expect.arrayContaining([expect.objectContaining({ label: "Send budget" })]),
      }),
    );

    fireEvent.click(screen.getByLabelText("Mark Send budget done"));
    expect(screen.queryByText("Next: Send budget")).toBeNull();

    fireEvent.click(screen.getByLabelText("Remove Send budget"));
    expect(screen.getByText("No tasks yet.")).toBeTruthy();
  });

  it("takes a failed account save back out of the plan instead of leaving it unsaved", async () => {
    persistApplicationPlan.mockRejectedValueOnce(new Error("The account write failed."));
    render(<ApplicationTracker proposals={[proposal]} />);
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));

    fireEvent.change(screen.getByLabelText("Application deadline"), {
      target: { value: "2026-12-15" },
    });

    expect(await screen.findByText("The account write failed.")).toBeTruthy();
    expect((screen.getByLabelText("Application deadline") as HTMLInputElement).value).toBe("");
  });

  it("shows the saved criteria and the full notice from a draft row", async () => {
    const readGrantDetails = vi.fn().mockResolvedValue({
      criteria: [{ criterion: "Nature of the venture", weightPercent: 30 }],
      summary: "Grants for rural food businesses.",
      text: "FULL NOTICE TEXT",
    });
    render(<ApplicationTracker proposals={[proposal]} readGrantDetails={readGrantDetails} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Read the full grant for Community Grant" }),
    );

    expect(await screen.findByText(/Nature of the venture/)).toBeTruthy();
    expect(screen.getByText(/Grants for rural food businesses/)).toBeTruthy();
    expect(screen.getByText(/Read the full grant text/)).toBeTruthy();
    expect(screen.getByText("FULL NOTICE TEXT")).toBeTruthy();
    expect(readGrantDetails).toHaveBeenCalledWith("grant-1");
  });

  it("says when this grant has no saved read yet", async () => {
    render(
      <ApplicationTracker
        proposals={[proposal]}
        readGrantDetails={async () => ({ criteria: [], summary: null, text: null })}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Read the full grant for Community Grant" }),
    );

    expect(await screen.findByText(/has not read this notice yet/)).toBeTruthy();
  });

  it("blocks submission-ready while the draft still has a bracketed placeholder", () => {
    render(
      <ApplicationTracker
        proposals={[{ ...proposal, generatedContent: "## Need\nWe serve [City] families." }]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));

    expect(screen.getByText(/Fill in \[City\]/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark Submission-Ready" })).toBeDisabled();
  });

  it("blocks submission-ready when a scored criterion is not answered", async () => {
    render(
      <ApplicationTracker
        proposals={[
          {
            ...proposal,
            generatedContent: "## Work plan and timeline\nWe will buy a truck in 2027.",
          },
        ]}
        readGrantDetails={async () => ({
          criteria: [
            { criterion: "Work plan and timeline", weightPercent: 20 },
            { criterion: "Budget and match", weightPercent: 20 },
          ],
          summary: null,
          text: "Notice text",
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Example Foundation/ }));

    await waitFor(() =>
      expect(screen.getAllByText(/No section answers “Budget and match”/).length).toBeGreaterThan(
        0,
      ),
    );
    expect(screen.getByRole("button", { name: "Mark Submission-Ready" })).toBeDisabled();
  });

  it("lets the founder confirm past a criterion with no matching section", async () => {
    render(
      <ApplicationTracker
        proposals={[
          {
            ...proposal,
            generatedContent: "## Work plan and timeline\nWe will buy a truck in 2027.",
          },
        ]}
        readGrantDetails={async () => ({
          criteria: [
            { criterion: "Work plan and timeline", weightPercent: 20 },
            { criterion: "Budget and match", weightPercent: 20 },
          ],
          summary: null,
          text: "Notice text",
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Example Foundation/ }));

    expect(
      (await screen.findAllByText(/No section answers “Budget and match”/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Mark Submission-Ready" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm past this with a note" }));
    fireEvent.change(screen.getByLabelText("Note for Budget and match"), {
      target: { value: "The funder asks this in the portal, not the narrative." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save note and continue" }));

    expect(
      screen.getAllByText(/Your note: The funder asks this in the portal/).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Mark Submission-Ready" })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Remove note" }));
    expect(screen.getByRole("button", { name: "Mark Submission-Ready" })).toBeDisabled();
  });

  it("saves an edited draft and checks it again", async () => {
    const onEditProposal = vi.fn().mockResolvedValue(undefined);
    render(
      <ApplicationTracker
        proposals={[{ ...proposal, generatedContent: "## Need\nWe serve [City] families." }]}
        onEditProposal={onEditProposal}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));

    expect(screen.getByRole("button", { name: "Mark Submission-Ready" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Edit draft text" }));
    fireEvent.change(screen.getByLabelText("Edit draft text"), {
      target: { value: "## Need\nWe serve 240 families in Ames, Iowa." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft text" }));

    await waitFor(() =>
      expect(onEditProposal).toHaveBeenCalledWith(
        "application-1",
        "## Need\nWe serve 240 families in Ames, Iowa.",
      ),
    );
    expect(await screen.findByText(/We serve 240 families in Ames, Iowa\./)).toBeTruthy();
    expect(screen.queryByText(/Fill in \[City\]/)).toBeNull();
    expect(screen.getByRole("button", { name: "Mark Submission-Ready" })).not.toBeDisabled();
  });

  it("edits one section of a saved draft and keeps the other sections in order", async () => {
    const onEditProposal = vi.fn().mockResolvedValue(undefined);
    render(
      <ApplicationTracker
        proposals={[
          {
            ...proposal,
            generatedContent:
              "## Need\n\nWe serve [City] families.\n\n## Budget\n\nWe ask for $5,000.",
          },
        ]}
        onEditProposal={onEditProposal}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit draft text" }));

    expect(screen.getByLabelText("Edit section 1: Need")).toBeTruthy();
    expect(screen.getByLabelText("Edit section 2: Budget")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Edit section 1: Need"), {
      target: { value: "We serve 240 families in Ames." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft text" }));

    await waitFor(() =>
      expect(onEditProposal).toHaveBeenCalledWith(
        "application-1",
        "## Need\n\nWe serve 240 families in Ames.\n\n## Budget\n\nWe ask for $5,000.",
      ),
    );
  });

  it("numbers sections with the same title so each editor is distinct", () => {
    render(
      <ApplicationTracker
        proposals={[
          {
            ...proposal,
            generatedContent: "## Need\n\nFirst need.\n\n## Need\n\nSecond need.",
          },
        ]}
        onEditProposal={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit draft text" }));

    expect(screen.getByLabelText("Edit section 1: Need")).toBeTruthy();
    expect(screen.getByLabelText("Edit section 2: Need")).toBeTruthy();
  });

  it("keeps unsaved section edits when switching is cancelled", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const second = { ...proposal, id: "application-2", grantTitle: "Second Grant" };
    render(
      <ApplicationTracker
        proposals={[
          { ...proposal, generatedContent: "## Need\n\nFirst need.\n\n## Plan\n\nOur plan." },
          second,
        ]}
        onEditProposal={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit draft text" }));
    fireEvent.click(screen.getByRole("button", { name: /Second Grant/ }));

    expect(screen.getByLabelText("Edit section 1: Need")).toBeTruthy();
    confirm.mockRestore();
  });

  it("leaves the page title to the workspace heading", () => {
    render(<ApplicationTracker proposals={[proposal]} />);

    // The workspace renders "Application tracker" as the page heading; a second
    // title here is what made the page read as two different places.
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
  });

  it("marks a finished application submitted with a check and one burst", async () => {
    const onStatusChange = vi.fn().mockResolvedValue(undefined);
    render(
      <ApplicationTracker
        proposals={[{ ...proposal, status: "submission_ready" }]}
        onStatusChange={onStatusChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Community Grant/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm External Submission" }));
    fireEvent.change(screen.getByLabelText("Submission confirmation number"), {
      target: { value: "APP-123" },
    });
    fireEvent.click(
      screen.getByLabelText(/I submitted this application through the official portal/),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm Submission" }));

    await waitFor(() => expect(screen.getByTestId("submission-success")).toBeTruthy());
    expect(screen.getByText("Application marked submitted.")).toBeTruthy();
    expect(burstConfetti).toHaveBeenCalledTimes(1);
    expect(onStatusChange).toHaveBeenCalledWith(
      proposal.id,
      "submitted",
      expect.objectContaining({
        confirmation: "APP-123",
        externalSubmissionConfirmed: true,
      }),
    );
  });

  it("surfaces a recorded submission confirmation in the list", () => {
    render(
      <ApplicationTracker
        proposals={[
          {
            ...proposal,
            status: "submitted",
            confirmation: "receipt-123",
          },
        ]}
      />,
    );

    expect(screen.getByText("Confirmation: receipt-123")).toBeTruthy();
  });
});
