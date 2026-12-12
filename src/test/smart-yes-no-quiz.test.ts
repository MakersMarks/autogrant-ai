import { describe, expect, it } from "vitest";
import {
  FOLLOW_UP_QUESTION_BANK,
  STARTER_QUESTIONS,
  YES_NO_QUESTION_BANK,
} from "@/data/yesNoQuestionBank";
import {
  MAX_FOLLOW_UPS,
  applyChoiceAnswer,
  buildQuestionSequence,
} from "@/hooks/useSmartYesNoQuiz";

describe("Smart Match question bank", () => {
  it("asks who owns 51% once, not once per group", () => {
    const ownership = YES_NO_QUESTION_BANK.filter((question) =>
      /owns 51% or more/u.test(question.question),
    );
    expect(ownership).toHaveLength(1);
    const values = ownership[0]?.options?.map((option) => option.value) ?? [];
    expect(values).toEqual(
      expect.arrayContaining(["black", "hispanic", "asian", "native", "pacific", "mena", "white"]),
    );
    // The other protected groups are a second, multi-answer question, so none
    // of them is asked as another 51% question.
    const traits = STARTER_QUESTIONS.find((question) => question.tag === "owner_traits");
    expect(traits?.maxSelections).toBeGreaterThan(1);
    expect(traits?.options?.some((option) => option.tags?.includes("women_owned"))).toBe(true);
    expect(traits?.options?.some((option) => option.tags?.includes("veteran_owned"))).toBe(true);
  });

  it("keeps sixteen shared questions and three deeper questions per path", () => {
    expect(STARTER_QUESTIONS).toHaveLength(16);
    expect(FOLLOW_UP_QUESTION_BANK).toHaveLength(75);
    expect(new Set(YES_NO_QUESTION_BANK.map((question) => question.id)).size).toBe(
      YES_NO_QUESTION_BANK.length,
    );
  });

  it("points every deeper question at a tag the bank can produce", () => {
    const tags = new Set([
      ...STARTER_QUESTIONS.map((question) => question.tag),
      ...STARTER_QUESTIONS.flatMap((question) =>
        (question.options ?? []).flatMap((option) => [...(option.tags ?? [])]),
      ),
    ]);
    expect(
      FOLLOW_UP_QUESTION_BANK.every(
        (question) => question.parentTag && tags.has(question.parentTag),
      ),
    ).toBe(true);
  });

  it("gives an answer only the tags of the options chosen", () => {
    const ownership = STARTER_QUESTIONS.find((question) => question.tag === "minority_owned")!;
    const traits = STARTER_QUESTIONS.find((question) => question.tag === "owner_traits")!;
    expect(applyChoiceAnswer([], ownership, ["black"])).toEqual(["black_owned"]);
    expect(applyChoiceAnswer(["black_owned"], ownership, ["white"])).toEqual([]);
    expect(applyChoiceAnswer(["black_owned"], ownership, ["multi"])).toEqual(["minority_owned"]);
    expect(applyChoiceAnswer([], traits, ["woman", "veteran"])).toEqual([
      "women_owned",
      "veteran_owned",
    ]);
    expect(applyChoiceAnswer(["women_owned", "veteran_owned"], traits, ["woman"])).toEqual([
      "women_owned",
    ]);
  });

  it("asks every shared question before any deeper question", () => {
    const sequence = buildQuestionSequence(new Set(["black_owned", "women_owned"]), new Set(), {});
    expect(sequence).toHaveLength(STARTER_QUESTIONS.length + 4);
    const firstDeeper = sequence.findIndex((question) => question.parentTag);
    expect(firstDeeper).toBe(STARTER_QUESTIONS.length);
    expect(sequence.slice(firstDeeper).every((question) => question.parentTag)).toBe(true);
  });

  it("caps the deeper questions at six, however many paths match", () => {
    const tags = new Set(FOLLOW_UP_QUESTION_BANK.map((question) => question.parentTag!));
    const sequence = buildQuestionSequence(tags, new Set(), {});
    expect(sequence.filter((question) => question.parentTag)).toHaveLength(MAX_FOLLOW_UPS);
  });

  it("starts with the business, not with who the founder is", () => {
    expect(STARTER_QUESTIONS[0]?.tag).toBe("pre_launch");
    const tags = STARTER_QUESTIONS.map((question) => question.tag);
    expect(tags.indexOf("minority_owned")).toBeGreaterThan(tags.indexOf("hiring_workers"));
    expect(tags.indexOf("owner_traits")).toBeGreaterThan(tags.indexOf("minority_owned"));
  });

  it("never asks an answered question twice", () => {
    const ownership = STARTER_QUESTIONS.find((question) => question.tag === "minority_owned")!;
    const traits = STARTER_QUESTIONS.find((question) => question.tag === "owner_traits")!;
    const sequence = buildQuestionSequence(new Set(["black_owned"]), new Set(), {
      [ownership.id]: "black",
      [traits.id]: ["woman"],
    });
    expect(sequence.some((question) => question.id === ownership.id)).toBe(false);
    expect(sequence.some((question) => question.id === traits.id)).toBe(false);
  });

  it("skips a shared question the profile or a Vault document already answers", () => {
    const sequence = buildQuestionSequence(
      new Set(["ein_ready", "student_founder"]),
      new Set(["ein_letter"]),
      {},
    );
    const shared = sequence.filter((question) => !question.parentTag);
    expect(shared.some((question) => question.tag === "ein_ready")).toBe(false);
    expect(shared.some((question) => question.tag === "student_founder")).toBe(false);
    expect(shared).toHaveLength(14);
  });

  it("maps EIN and SAM Vault evidence to auto-skip rules", () => {
    const einQuestion = STARTER_QUESTIONS.find((question) => question.tag === "ein_ready");
    const samQuestion = STARTER_QUESTIONS.find((question) => question.tag === "sam_ready");
    expect(einQuestion?.satisfiedByDocument).toContain("ein_letter");
    expect(samQuestion?.satisfiedByDocument).toContain("sam_gov_registration");
  });
});
