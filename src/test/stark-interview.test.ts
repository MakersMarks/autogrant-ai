import { describe, expect, it } from "vitest";
import { starkAnswerPushback, starkQuestionsFor } from "@/lib/drafting/stark-interview";

describe("Stark's pre-draft interview", () => {
  it("asks at most three unanswered questions", () => {
    const questions = starkQuestionsFor({ track: "new", factsText: "" });
    expect(questions).toHaveLength(3);
    expect(questions[0]?.label).toBe("Legal status and EIN");
  });

  it("does not ask a question whose fact is already saved", () => {
    const questions = starkQuestionsFor({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
    });
    expect(questions.map((question) => question.label)).not.toContain("Legal status and EIN");
  });

  it("moves a question up when the funder weights its criterion", () => {
    const questions = starkQuestionsFor({
      track: "new",
      factsText: "",
      criteria: [{ criterion: "Personnel and management capacity", weightPercent: 40 }],
    });
    expect(questions[0]?.label).toBe("People served and delivery");
    expect(questions[0]?.matchedCriteria[0]?.criterion).toBe("Personnel and management capacity");
    expect(questions[0]?.why).toMatch(/capacity test/i);
  });

  it("pushes back on a vague number but accepts a real count or a clear none", () => {
    expect(starkAnswerPushback({ proof: "number" }, "We will grow")).toMatch(/Add the number/);
    expect(starkAnswerPushback({ proof: "number" }, "We turn away 12 clients a week")).toBeNull();
    expect(starkAnswerPushback({ proof: "number" }, "No waitlist yet")).toBeNull();
  });

  it("pushes back on a one-word answer that needs a person and a date", () => {
    expect(starkAnswerPushback({ proof: "detail" }, "Yes")).toMatch(/who, what, and when/);
    expect(
      starkAnswerPushback({ proof: "detail" }, "Example Foundation signed the letter on March 2"),
    ).toBeNull();
  });
});
