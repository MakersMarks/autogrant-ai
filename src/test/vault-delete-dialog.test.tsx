import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VaultDeleteDialog } from "@/components/autogrant/VaultDeleteDialog";

describe("VaultDeleteDialog", () => {
  it("names the file and requires an explicit choice", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <VaultDeleteDialog
        fileName="EIN-Letter.pdf"
        deleting={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Delete this Vault file?" })).toBeInTheDocument();
    expect(screen.getByText("EIN-Letter.pdf")).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Keep file" }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("disables both actions while the delete is running", () => {
    render(
      <VaultDeleteDialog
        fileName="EIN-Letter.pdf"
        deleting
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Keep file" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
  });

  it("cancels on Escape when it is not deleting", () => {
    const onCancel = vi.fn();
    render(
      <VaultDeleteDialog
        fileName="EIN-Letter.pdf"
        deleting={false}
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
