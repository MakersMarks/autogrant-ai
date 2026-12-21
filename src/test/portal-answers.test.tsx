import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PortalAnswers } from "@/components/autogrant/PortalAnswers";

describe("portal answers", () => {
  it("counts words and characters and warns over a published limit", () => {
    render(
      <PortalAnswers
        sections={[{ title: "Community need", body: "One two three four five" }]}
        limits={{ "Community need": { maxWords: 4, maxCharacters: 20 } }}
        onChange={() => {}}
      />,
    );

    expect(screen.getByText(/5 \/ 4 words/)).toBeTruthy();
    expect(screen.getByText(/23 \/ 20 characters/)).toBeTruthy();
    expect(screen.getByText(/1 words over the published limit/)).toBeTruthy();
    expect(screen.getByText(/3 characters over the published limit/)).toBeTruthy();
  });

  it("shows the funder's own question and limit when the notice states one", () => {
    render(
      <PortalAnswers
        sections={[{ title: "Use of funds", body: "Buy two ovens." }]}
        limits={{ "Use of funds": { maxCharacters: 900, maxPages: 2 } }}
        prompts={{ "Use of funds": "How will you spend the award?" }}
        onChange={() => {}}
      />,
    );

    expect(screen.getByText(/The notice asks: “How will you spend the award\?”/)).toBeTruthy();
    expect(screen.getByText(/14 \/ 900 characters/)).toBeTruthy();
    expect(screen.getByText(/limit: 2 pages/)).toBeTruthy();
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

  it("uses the notice's character count rule when spaces are excluded", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { unmount } = render(
      <PortalAnswers
        sections={[{ title: "Use of funds", body: "One two" }]}
        limits={{ "Use of funds": { maxCharacters: 6 } }}
        characterCountMode="excluding_spaces"
        onChange={() => {}}
      />,
    );

    expect(screen.getByText(/Limit: 6 characters \(spaces not counted\)/)).toBeTruthy();
    expect(screen.getByText(/6 \/ 6 characters \(spaces not counted\)/)).toBeTruthy();
    const allowed = screen.getByRole("button", { name: "Copy answer" }) as HTMLButtonElement;
    expect(allowed.disabled).toBe(false);
    fireEvent.click(allowed);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("One two"));
    unmount();

    render(
      <PortalAnswers
        sections={[{ title: "Use of funds", body: "One two" }]}
        limits={{ "Use of funds": { maxCharacters: 6 } }}
        characterCountMode="including_spaces"
        onChange={() => {}}
      />,
    );
    expect(screen.getByText(/7 \/ 6 characters \(spaces counted\)/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Copy answer" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("blocks copying while an answer is over a published limit", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <PortalAnswers
        sections={[{ title: "Use of funds", body: "One two three four five" }]}
        limits={{ "Use of funds": { maxWords: 4 } }}
        onChange={() => {}}
      />,
    );

    const blocked = screen.getByRole("button", { name: "Copy answer" }) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    expect(screen.getByText("Shorten this answer before you copy.")).toBeTruthy();
    fireEvent.click(blocked);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("blocks copying while the answer still has a bracket", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { rerender } = render(
      <PortalAnswers
        sections={[{ title: "Use of funds", body: "Buy [X] ovens." }]}
        onChange={() => {}}
      />,
    );

    const blocked = screen.getByRole("button", { name: "Copy answer" }) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    expect(screen.getByText("Fill [X] before you copy.")).toBeTruthy();
    fireEvent.click(blocked);
    expect(writeText).not.toHaveBeenCalled();

    rerender(
      <PortalAnswers
        sections={[{ title: "Use of funds", body: "Buy two ovens." }]}
        onChange={() => {}}
      />,
    );

    const open = screen.getByRole("button", { name: "Copy answer" }) as HTMLButtonElement;
    expect(open.disabled).toBe(false);
    expect(screen.queryByText(/before you copy/)).toBeNull();
  });
});
