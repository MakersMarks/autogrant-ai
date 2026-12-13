import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PortalAnswers } from "@/components/autogrant/PortalAnswers";

describe("portal answers", () => {
  it("counts words and characters and warns over a published limit", () => {
    render(
      <PortalAnswers
        sections={[{ title: "Community need", body: "One two three four five" }]}
        wordLimits={{ "Community need": 4 }}
        onChange={() => {}}
      />,
    );

    expect(screen.getByText(/5 \/ 4 words/)).toBeTruthy();
    expect(screen.getByText(/1 words over the published limit/)).toBeTruthy();
  });

  it("copies the answer and passes edits to the draft", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onChange = vi.fn();
    render(
      <PortalAnswers
        sections={[{ title: "Use of funds", body: "Buy two ovens." }]}
        onChange={onChange}
      />,
    );

    fireEvent.change(screen.getByLabelText("Answer for Use of funds"), {
      target: { value: "Buy two ovens and a mixer." },
    });
    expect(onChange).toHaveBeenCalledWith(0, "Buy two ovens and a mixer.");

    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("Buy two ovens."));
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });
});
