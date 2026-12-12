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
    index: 0,
    loading: false,
    matchCount: 3,
    matchCountError: "",
    needsAuth: false,
    questionCount: 6,
    answeredCount: 0,
    coreAnswered: 0,
    coreTotal: 6,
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
  it("offers a way out while a question is showing", () => {
    render(<SmartMatchQuiz />);
    expect(screen.getByRole("link", { name: "Leave" }).getAttribute("href")).toBe("/");
  });

  it("ends the sitting early instead of forcing every remaining question", () => {
    render(<SmartMatchQuiz />);
    fireEvent.click(screen.getByRole("button", { name: "See my matches" }));
    expect(mocks.finish).toHaveBeenCalledTimes(1);
  });
});
