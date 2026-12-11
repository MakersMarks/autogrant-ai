import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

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

describe("Smart Match quiz for a signed-out visitor", () => {
  it("asks for a state and a business type instead of a sign-in screen", async () => {
    render(<SmartMatchQuiz />);

    expect(await screen.findByLabelText("Your state")).toBeTruthy();
    expect(screen.getByLabelText("Kind of business")).toBeTruthy();
    expect(screen.queryByText(/Continue with Google/)).toBeNull();
    expect(screen.getByRole("link", { name: "Leave quiz" }).getAttribute("href")).toBe("/");
  });

  it("answers, counts real checked programs and links to the directory with the picks", async () => {
    render(<SmartMatchQuiz />);

    fireEvent.change(await screen.findByLabelText("Your state"), { target: { value: "IA" } });
    fireEvent.change(screen.getByLabelText("Kind of business"), {
      target: { value: "bakery" },
    });

    const yes = await screen.findByRole("button", { name: "Yes" });
    fireEvent.click(yes);
    fireEvent.click(screen.getByRole("button", { name: "Finish now and see my matches" }));

    const link = screen.getByRole("link", { name: "See these programs" });
    expect(link.getAttribute("href")).toBe("/?try=1&business=bakery&state=IA");
    await waitFor(() =>
      expect(
        screen.getByText(/\d+ checked non-federal programs match your answers/),
      ).toBeTruthy(),
    );
    expect(screen.getByRole("link", { name: "Make a free account" }).getAttribute("href")).toBe(
      "/?signin=1",
    );
  });
});
