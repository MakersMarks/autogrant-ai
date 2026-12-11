import { describe, expect, it } from "vitest";
import {
  HIGH_WEIGHT_PERCENT,
  starkAnswerPushback,
  starkEligibilityGate,
  starkInterviewPlan,
  starkQuestionsFor,
} from "@/lib/drafting/stark-interview";

describe("Stark's pre-draft interview", () => {
  it("asks the top three unanswered questions when no weighted rubric is published", () => {
    const questions = starkQuestionsFor({ track: "new", factsText: "" });
    expect(questions).toHaveLength(3);
    expect(questions[0]?.label).toBe("Legal status and EIN");
  });

  it("keeps asking until every high-weight criterion has a question", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "",
      criteria: [
        { criterion: "Personnel and management capacity", weightPercent: 40 },
        { criterion: "Community need and data", weightPercent: 30 },
        { criterion: "Budget and match", weightPercent: 20 },
        { criterion: "Innovation", weightPercent: 10 },
      ],
    });

    expect(HIGH_WEIGHT_PERCENT).toBe(20);
    expect(plan.highWeight.map((item) => item.criterion)).toEqual([
      "Personnel and management capacity",
      "Community need and data",
      "Budget and match",
    ]);
    expect(plan.unaskable).toEqual([]);
    expect(plan.questions.length).toBeGreaterThan(3);
    expect(plan.questions[0]?.label).toBe("People served and delivery");

    const ids = plan.questions.map((question) => question.id);
    expect(ids).toContain("people-delivery");
    expect(ids).toContain("need-evidence");
    expect(ids).toContain("budget-capacity");
    expect(ids).not.toContain("legal-status");
  });

  it("drops a question and covers its criterion once the fact is saved", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "Local need evidence: 18% of children in Linn County live in poverty (ACS 2023)",
      criteria: [
        { criterion: "Community need and data", weightPercent: 30 },
        { criterion: "Personnel and management capacity", weightPercent: 20 },
      ],
    });

    expect(plan.questions.map((question) => question.id)).toEqual([
      "people-delivery",
      "trading-history",
    ]);
  });

  it("names a high-weight criterion the question bank cannot ask about", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "",
      criteria: [
        { criterion: "Innovation and creativity", weightPercent: 30 },
        { criterion: "Legal eligibility", weightPercent: 25 },
      ],
    });

    expect(plan.unaskable.map((item) => item.criterion)).toEqual(["Innovation and creativity"]);
    expect(plan.questions.map((question) => question.id)).toContain("legal-status");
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

  it("keeps the draft gate closed until the legal answer is real", () => {
    expect(starkEligibilityGate({ track: "new", factsText: "" }).open).toBe(false);
    expect(
      starkEligibilityGate({ track: "new", factsText: "Legal status and EIN: Not sure" }).open,
    ).toBe(false);
    expect(
      starkEligibilityGate({
        track: "new",
        factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      }).open,
    ).toBe(true);
    expect(starkEligibilityGate({ track: "established", factsText: "" }).open).toBe(true);
    expect(starkEligibilityGate({ track: "pre_launch", factsText: "" }).question?.label).toBe(
      "Legal route and fiscal sponsor",
    );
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
