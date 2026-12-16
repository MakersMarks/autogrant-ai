import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFn: unknown) => serverFn,
}));

vi.mock("@/lib/vault-intake.functions", () => ({
  analyzeVaultIntake: vi.fn(),
  saveVaultIntake: vi.fn(),
}));

vi.mock("@/lib/vault-intake", () => ({
  discardVaultIntakeFile: vi.fn(async () => {}),
  stageVaultIntakeFile: vi.fn(),
}));

import { DocumentIntakeDialog } from "@/components/autogrant/DocumentIntakeDialog";
import { analyzeVaultIntake, saveVaultIntake } from "@/lib/vault-intake.functions";
import { discardVaultIntakeFile, stageVaultIntakeFile } from "@/lib/vault-intake";
import type { IntakeAnalysis } from "@/lib/ai/intake-classification";

const staged = {
  storagePath: "user-id/intake/11111111-1111-4111-8111-111111111111.txt",
  fileName: "EIN letter.txt",
  mimeType: "text/plain",
  sizeBytes: 20,
};

const analysis: IntakeAnalysis = {
  relevant: true,
  confidence: 0.9,
  documentType: "EIN confirmation",
  slotKey: "ein",
  destinationLabel: "EIN / Tax ID",
  categoryTag: "legal_tax",
  purpose: "Proves the business tax ID.",
  summary: "This is the business EIN confirmation letter.",
  charactersRead: 120,
  textTruncated: false,
  method: "rules",
};

describe("DocumentIntakeDialog", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("recovers when the staging upload stalls", async () => {
    vi.useFakeTimers();
    vi.mocked(stageVaultIntakeFile).mockReturnValue(new Promise(() => {}));

    render(
      <DocumentIntakeDialog
        request={{ file: new File(["EIN confirmation"], "EIN letter.txt", { type: "text/plain" }) }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(
      screen.getByLabelText("What is this document, and what should it be used for?"),
      { target: { value: "This is our EIN confirmation letter." } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Read & check document" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(screen.getByRole("alert").textContent).toMatch(/Uploading the document took too long/);
    expect(screen.getByRole("button", { name: "Read & check document" })).toBeEnabled();
  });

  it("recovers when analysis stalls and cleans up the staged file", async () => {
    vi.useFakeTimers();
    vi.mocked(stageVaultIntakeFile).mockResolvedValue(staged);
    vi.mocked(analyzeVaultIntake).mockReturnValue(new Promise(() => {}));

    render(
      <DocumentIntakeDialog
        request={{ file: new File(["EIN confirmation"], "EIN letter.txt", { type: "text/plain" }) }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(
      screen.getByLabelText("What is this document, and what should it be used for?"),
      { target: { value: "This is our EIN confirmation letter." } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Read & check document" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });

    expect(screen.getByRole("alert").textContent).toMatch(/Reading the document took too long/);
    expect(discardVaultIntakeFile).toHaveBeenCalledWith(staged.storagePath);
  });

  it("shows a plain message when analysis comes back with no body", async () => {
    vi.mocked(stageVaultIntakeFile).mockResolvedValue(staged);
    vi.mocked(analyzeVaultIntake).mockResolvedValue(undefined as never);

    render(
      <DocumentIntakeDialog
        request={{ file: new File(["EIN confirmation"], "EIN letter.txt", { type: "text/plain" }) }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(
      screen.getByLabelText("What is this document, and what should it be used for?"),
      { target: { value: "This is our EIN confirmation letter." } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Read & check document" }));

    await vi.waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert").textContent).toMatch(/could not read that document/iu);
    expect(screen.getByRole("alert").textContent).not.toMatch(/Cannot read properties/iu);
    expect(discardVaultIntakeFile).toHaveBeenCalledWith(staged.storagePath);
  });

  it("turns a Worker 1102 error into a plain server message", async () => {
    vi.mocked(stageVaultIntakeFile).mockResolvedValue(staged);
    vi.mocked(analyzeVaultIntake).mockRejectedValue(
      new Error("Error 1102: Worker exceeded resource limits"),
    );

    render(
      <DocumentIntakeDialog
        request={{ file: new File(["EIN confirmation"], "EIN letter.txt", { type: "text/plain" }) }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(
      screen.getByLabelText("What is this document, and what should it be used for?"),
      { target: { value: "This is our EIN confirmation letter." } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Read & check document" }));

    await vi.waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert").textContent).toMatch(/server is busy right now/iu);
    expect(screen.getByRole("alert").textContent).not.toMatch(/1102|Worker exceeded/iu);
  });

  it("stops a stalled save from hanging and blocks a duplicate retry", async () => {
    vi.useFakeTimers();
    vi.mocked(stageVaultIntakeFile).mockResolvedValue(staged);
    vi.mocked(analyzeVaultIntake).mockResolvedValue({ analysis });
    vi.mocked(saveVaultIntake).mockReturnValue(new Promise(() => {}));

    render(
      <DocumentIntakeDialog
        request={{ file: new File(["EIN confirmation"], "EIN letter.txt", { type: "text/plain" }) }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(
      screen.getByLabelText("What is this document, and what should it be used for?"),
      { target: { value: "This is our EIN confirmation letter." } },
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Read & check document" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText(/aligns with your business or grant work/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save to Vault" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(screen.getByText(/Saving is taking longer than expected/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save status unknown" })).toBeDisabled();
    expect(discardVaultIntakeFile).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(discardVaultIntakeFile).not.toHaveBeenCalled();
  });
});
