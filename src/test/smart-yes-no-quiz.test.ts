import { describe, expect, it } from "vitest";
import {
  FOLLOW_UP_QUESTION_BANK,
  STARTER_QUESTIONS,
  YES_NO_QUESTION_BANK,
} from "@/data/yesNoQuestionBank";
import { buildQuestionSequence } from "@/hooks/useSmartYesNoQuiz";

describe("Smart Match yes/no question bank", () => {
  it("provides 25 starter questions and 75 branch follow-ups", () => {
    expect(STARTER_QUESTIONS).toHaveLength(25);
    expect(FOLLOW_UP_QUESTION_BANK).toHaveLength(75);
    expect(YES_NO_QUESTION_BANK).toHaveLength(100);
  });

  it("connects every follow-up to a starter answer and uses unique question ids", () => {
    const starterTags = new Set(STARTER_QUESTIONS.map((question) => question.tag));
    expect(
      FOLLOW_UP_QUESTION_BANK.every(
        (question) => question.parentTag && starterTags.has(question.parentTag),
      ),
    ).toBe(true);
    expect(new Set(YES_NO_QUESTION_BANK.map((question) => question.id)).size).toBe(100);
  });

  it("maps existing EIN and SAM Vault evidence to auto-skip rules", () => {
    const einQuestion = STARTER_QUESTIONS.find((question) => question.tag === "ein_ready");
    const samQuestion = STARTER_QUESTIONS.find((question) => question.tag === "sam_ready");
    expect(einQuestion?.satisfiedByDocument).toContain("ein_letter");
    expect(samQuestion?.satisfiedByDocument).toContain("sam_gov_registration");
  });

  it("adds three relevant follow-ups only after a Yes and skips satisfied profile/document questions", () => {
    const starterQuestion = STARTER_QUESTIONS[0]!;
    const withBranch = buildQuestionSequence(new Set(), new Set(), { [starterQuestion.id]: "yes" });
    // 24 starters still to ask, plus the three follow-ups that Yes opened.
    expect(withBranch).toHaveLength(27);
    // The answered starter is gone, so its first follow-up takes its place.
    expect(withBranch[0]?.parentTag).toBe(starterQuestion.tag);

    const satisfiedParentWithBranch = buildQuestionSequence(
      new Set([starterQuestion.tag]),
      new Set(),
      { [starterQuestion.id]: "yes" },
    );
    expect(satisfiedParentWithBranch).toHaveLength(27);
    expect(satisfiedParentWithBranch[0]?.id).not.toBe(starterQuestion.id);
    expect(satisfiedParentWithBranch[0]?.parentTag).toBe(starterQuestion.tag);

    const noBranch = buildQuestionSequence(new Set(), new Set(), { [starterQuestion.id]: "no" });
    expect(noBranch).toHaveLength(24);
    expect(noBranch.some((question) => question.id === starterQuestion.id)).toBe(false);

    const autoSkipped = buildQuestionSequence(
      new Set(["student_founder"]),
      new Set(["ein_letter"]),
      {},
    );
    expect(autoSkipped).toHaveLength(23);
    expect(autoSkipped.some((question) => question.tag === "ein_ready")).toBe(false);
    expect(autoSkipped.some((question) => question.tag === "student_founder")).toBe(false);
  });

  it("never asks the same question twice in one sitting", () => {
    const starterQuestion = STARTER_QUESTIONS[0]!;
    const followUps = FOLLOW_UP_QUESTION_BANK.filter(
      (question) => question.parentTag === starterQuestion.tag,
    );
    // The founder said No to the first follow-up (the MBE question) and Yes to
    // the second. Neither may come back, and no earlier question may return.
    const sequence = buildQuestionSequence(new Set(), new Set(), {
      [starterQuestion.id]: "yes",
      [followUps[0]!.id]: "no",
      [followUps[1]!.id]: "yes",
    });
    for (const answered of [starterQuestion, followUps[0]!, followUps[1]!]) {
      expect(sequence.some((question) => question.id === answered.id)).toBe(false);
    }
    expect(sequence.some((question) => question.id === followUps[2]!.id)).toBe(true);
  });

  it("keeps the shared questions ahead of a path's later follow-ups", () => {
    const starterQuestion = STARTER_QUESTIONS[0]!;
    const followUps = FOLLOW_UP_QUESTION_BANK.filter(
      (question) => question.parentTag === starterQuestion.tag,
    );
    const sequence = buildQuestionSequence(new Set(), new Set(), {
      [starterQuestion.id]: "yes",
    });
    const laterFollowUp = sequence.findIndex((question) => question.id === followUps[1]!.id);
    const otherPath = sequence.findIndex((question) => question.tag === "women_owned");
    // Only one follow-up of a path is asked before every other path's questions.
    expect(laterFollowUp).toBeGreaterThan(otherPath);
  });

  it("auto-skips a question once new profile or Vault evidence satisfies it, even if it was answered before", () => {
    const einQuestion = STARTER_QUESTIONS.find((question) => question.tag === "ein_ready");
    expect(einQuestion).toBeDefined();

    const sequence = buildQuestionSequence(new Set(), new Set(["ein_letter"]), {
      [einQuestion!.id]: "no",
    });

    expect(sequence.some((question) => question.id === einQuestion!.id)).toBe(false);
  });
});
