import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/lovable-error-reporting", () => ({ trackLovableEvent: vi.fn() }));
vi.mock("@/lib/analytics/tracker", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/grants-gov/grants.functions", () => ({ getMultiPoolRegistry: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
}));

import { SmartMatchQuiz } from "@/components/autogrant/SmartMatchQuiz";
import { trackEvent } from "@/lib/analytics/tracker";

/** Pick a state and a trade on the two setup steps and start the questions. */
async function walkSetup() {
  const state = await screen.findByLabelText("Your state");
  fireEvent.change(state, { target: { value: "IA" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  fireEvent.click(await screen.findByRole("radio", { name: "Bakery or cafe" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

beforeEach(() => {
  // Each test starts with no saved setup or sitting.
  window.sessionStorage.clear();
  window.history.pushState({}, "", "/discover-profile");
  vi.mocked(trackEvent).mockClear();
});

describe("Smart Match quiz for a signed-out visitor", () => {
  it("asks for a state and a trade as two quiz steps, not a gate with no action", async () => {
    render(<SmartMatchQuiz />);

    expect(
      await screen.findByRole("heading", { name: "Where is your business located?" }),
    ).toBeTruthy();
    const firstContinue = screen.getByRole("button", { name: "Continue" });
    expect(firstContinue).toBeDisabled();
    expect(screen.queryByText(/Continue with Google/)).toBeNull();
    expect(screen.getByRole("link", { name: "Leave quiz" }).getAttribute("href")).toBe("/");

    fireEvent.change(screen.getByLabelText("Your state"), { target: { value: "IA" } });
    expect(firstContinue).toBeEnabled();
    fireEvent.click(firstContinue);

    expect(
      await screen.findByRole("heading", { name: "What kind of business do you run?" }),
    ).toBeTruthy();
    const tradeContinue = screen.getByRole("button", { name: "Continue" });
    expect(tradeContinue).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Bakery or cafe" }));
    expect(tradeContinue).toBeEnabled();
    // The real match count shows at once, before the questions start.
    expect(screen.getByText(/checked programs match so far/)).toBeTruthy();
    fireEvent.click(tradeContinue);

    // The first question is the legal setup. It replaces the old nonprofit-only
    // starter and the redundant pre-launch question.
    expect(
      await screen.findByRole("heading", { name: "How is the business set up today?" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not registered yet" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sole proprietor or DBA" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
  });

  it("starts with the trade from the home page and skips its setup step", async () => {
    window.history.pushState({}, "", "/discover-profile?trade=bakery");
    render(<SmartMatchQuiz />);

    expect(await screen.findByText(/Industry matched: Bakery or cafe/)).toBeTruthy();
    // Only the state is left to choose, so no empty setup screen appears.
    expect(screen.getByLabelText("Your state")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your state"), { target: { value: "IA" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(
      await screen.findByRole("heading", { name: "How is the business set up today?" }),
    ).toBeTruthy();
    expect(trackEvent).toHaveBeenCalledWith("quiz_setup_complete", {
      properties: { state: "IA", business: "bakery", business_label: "Bakery or cafe" },
    });
  });

  it("opens the typed trade field when the home page sends another trade", async () => {
    window.history.pushState({}, "", "/discover-profile?trade=other");
    render(<SmartMatchQuiz />);

    fireEvent.change(await screen.findByLabelText("Your state"), { target: { value: "IA" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByLabelText("Your business, in your own words")).toBeTruthy();
  });

  it("records the picked state and trade once when setup ends", async () => {
    render(<SmartMatchQuiz />);
    await walkSetup();

    expect(trackEvent).toHaveBeenCalledWith("quiz_setup_complete", {
      properties: { state: "IA", business: "bakery", business_label: "Bakery or cafe" },
    });
  });

  it("shows the matches after ten questions, not thirty", async () => {
    render(<SmartMatchQuiz />);
    await walkSetup();

    for (let step = 0; step < 12; step += 1) {
      if (screen.queryByRole("heading", { name: "Your matches" })) break;
      if (screen.queryByRole("button", { name: "Yes" })) {
        fireEvent.click(screen.getByRole("button", { name: "Prefer not to say" }));
        continue;
      }
      const fixed =
        /^(Back|Continue|Finish & View My Matches Now|Prefer not to say|Skip these questions|Change my state or business type)$/u;
      const option = screen
        .getAllByRole("button")
        .find((button) => !fixed.test(button.textContent?.trim() ?? ""));
      expect(option).toBeTruthy();
      if (!option) return;
      fireEvent.click(option);
      const next = screen.queryByRole("button", { name: "Continue" });
      if (next && !(next as HTMLButtonElement).disabled) fireEvent.click(next);
    }

    expect(await screen.findByRole("heading", { name: "Your matches" })).toBeTruthy();
    expect(screen.getByText(/checked programs fit your answers/)).toBeTruthy();
    // Reaching the matches after ten answers counts as a finish.
    expect(trackEvent).toHaveBeenCalledWith("quiz_finished", {
      properties: { guest: true, automatic: true },
    });
    // The whole sitting is two setup steps and ten questions.
    expect(screen.getAllByText("Step 12 of 12").length).toBeGreaterThan(0);
  }, 20_000);

  it("answers, counts real checked programs and links to the directory with the picks", async () => {
    render(<SmartMatchQuiz />);
    await walkSetup();

    // Answer legal setup, age, and capital use, then reach a Yes/No question.
    fireEvent.click(await screen.findByRole("button", { name: "LLC" }));
    fireEvent.click(await screen.findByRole("button", { name: "Less than 1 year" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Equipment, machinery or a build-out/u }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes" }));
    fireEvent.click(screen.getByRole("button", { name: "Finish & View My Matches Now" }));

    // An early finish still fills the bar, so no step looks skipped.
    expect(screen.getByTestId("quiz-progress")).toHaveStyle({ width: "100%" });
    const link = screen.getByRole("link", { name: "See federal and state programs" });
    expect(link.getAttribute("href")).toBe("/?try=1&business=bakery&state=IA");
    await waitFor(() =>
      expect(screen.getByText(/\d+ checked programs fit your answers/)).toBeTruthy(),
    );
    expect(screen.getByRole("link", { name: "Save my matches" }).getAttribute("href")).toBe(
      "/?signin=1&mode=signup&next=%2Fdiscover-profile",
    );
    expect(screen.getByText(/Free to use\. No card needed\./)).toBeTruthy();
  }, 15_000);
});
