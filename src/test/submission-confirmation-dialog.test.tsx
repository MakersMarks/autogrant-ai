import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SubmissionConfirmationDialog } from "@/components/autogrant/SubmissionConfirmationDialog";

describe("submission confirmation dialog", () => {
  it("records the portal reference only after the founder confirms filing", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    render(
      <SubmissionConfirmationDialog
        title="Community Grant"
        portalUrl="https://example.gov/apply"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Record your submission")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open the funder's portal" }).getAttribute("href"),
    ).toBe("https://example.gov/apply");
    const confirm = screen.getByRole("button", { name: "Confirm Submission" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Submission confirmation number"), {
      target: { value: "  APP-12345  " },
    });
    fireEvent.click(
      screen.getByLabelText("I submitted this application through the official portal."),
    );
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("APP-12345"));
  });

  it("cancels with Escape and hides an unsafe portal link", () => {
    const onCancel = vi.fn();
    render(
      <SubmissionConfirmationDialog
        title="Community Grant"
        portalUrl="javascript:alert(1)"
        onCancel={onCancel}
        onConfirm={() => undefined}
      />,
    );

    expect(screen.queryByRole("link", { name: "Open the funder's portal" })).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
