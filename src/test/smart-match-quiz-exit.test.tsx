import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  finish: vi.fn(),
}));

vi.mock("@/hooks/useSmartYesNoQuiz", () => ({
  useSmartYesNoQuiz: () => ({
    answer: vi.fn(),
    currentQuestion: {
      id: "q1",
      category: "Ownership",
      question: "Do you own the business?",
      helper: "This decides who the funder is asked to fund.",
    },
    finish: mocks.finish,
    goBack: vi.fn(),
    index: 5,
    loading: false,
    matchCount: 3,
    matchCountError: "",
    needsAuth: false,
    questionCount: 6,
    answeredCount: 5,
    coreAnswered: 5,
    coreTotal: 8,
    extraAnswered: 1,
    extraTotal: 2,
    guest: false,
    guestReady: false,
    guestMatches: [],
    guestSetup: { state: "", businessKey: "", businessDescription: "" },
    chooseGuestSetup: vi.fn(),
    saving: false,
  }),
}));

vi.mock("@/lib/lovable-error-reporting", () => ({ trackLovableEvent: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

import { SmartMatchQuiz } from "@/components/autogrant/SmartMatchQuiz";

describe("Smart Match quiz route exits", () => {
  it("offers a quiet exit while a question is showing", () => {
    render(<SmartMatchQuiz />);
    expect(screen.getByRole("link", { name: "Leave quiz" }).getAttribute("href")).toBe("/");
    // The loud "Leave" pill is gone; only the close icon is left.
    expect(screen.queryByText("Leave")).toBeNull();
  });

  it("ends the sitting with a full-width button instead of a small text link", () => {
    render(<SmartMatchQuiz />);
    const finish = screen.getByRole("button", { name: "Finish & View My Matches Now" });
    expect(finish.className).toContain("w-full");
    fireEvent.click(finish);
    expect(mocks.finish).toHaveBeenCalledTimes(1);
  });

  it("counts the deeper questions in the progress instead of saying Extra", () => {
    render(<SmartMatchQuiz />);
    // 5 core answered + 1 deeper answered + 1 step now = step 7.
    // 8 core + 2 deeper = 10 steps in all.
    expect(screen.getAllByText("Step 7 of 10").length).toBeGreaterThan(0);
    expect(screen.queryByText("Extra")).toBeNull();
  });
});
