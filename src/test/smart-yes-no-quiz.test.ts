import { describe, expect, it } from "vitest";
import {
  FOLLOW_UP_QUESTION_BANK,
  STARTER_QUESTIONS,
  YES_NO_QUESTION_BANK,
  buildFollowUpQuestionBank,
} from "@/data/yesNoQuestionBank";
import {
  MAX_FOLLOW_UPS,
  MAX_GUEST_QUESTIONS,
  MAX_SITTING_QUESTIONS,
  applyChoiceAnswer,
  buildQuestionSequence,
} from "@/hooks/useSmartYesNoQuiz";

describe("Smart Match question bank", () => {
  it("asks ten shared questions, each one only once", () => {
    expect(STARTER_QUESTIONS).toHaveLength(10);
    const prompts = STARTER_QUESTIONS.map((question) => question.question);
    expect(new Set(prompts).size).toBe(10);
    expect(
      YES_NO_QUESTION_BANK.filter((question) => /owns 51%/u.test(question.question)),
    ).toHaveLength(1);
  });

  it("starts with the business, not with who the founder is", () => {
    expect(STARTER_QUESTIONS[0]?.tag).toBe("pre_launch");
    const tags = STARTER_QUESTIONS.map((question) => question.tag);
    expect(tags.indexOf("minority_owned")).toBeGreaterThanOrEqual(8);
    expect(tags.indexOf("owner_traits")).toBe(tags.indexOf("minority_owned") + 1);
  });

  it("asks ownership once and the other groups as a second multi-answer question", () => {
    const ownership = STARTER_QUESTIONS.find((question) => question.tag === "minority_owned");
    expect(ownership?.options?.map((option) => option.value)).toEqual(
      expect.arrayContaining(["black", "hispanic", "asian", "native", "pacific", "mena", "white"]),
    );
    const traits = STARTER_QUESTIONS.find((question) => question.tag === "owner_traits");
    expect(traits?.maxSelections).toBeGreaterThan(1);
    expect(traits?.options?.some((option) => option.tags?.includes("women_owned"))).toBe(true);
    expect(traits?.options?.some((option) => option.tags?.includes("veteran_owned"))).toBe(true);
  });

  it("keeps a factual deeper question per path, with unique ids", () => {
    // The bank holds facts only. A question about whether help would be nice
    // was cut: it never changed a match.
    expect(buildFollowUpQuestionBank(true)).toHaveLength(40);
    expect(new Set(YES_NO_QUESTION_BANK.map((question) => question.id)).size).toBe(
      YES_NO_QUESTION_BANK.length,
    );
  });

  it("keeps SAM.gov and UEI follow-up questions out of the UI", () => {
    expect(
      FOLLOW_UP_QUESTION_BANK.some((question) => /\bsam\.gov\b|\buei\b/iu.test(question.question)),
    ).toBe(false);
    expect(STARTER_QUESTIONS.find((question) => question.tag === "f_federal")?.helper).not.toMatch(
      /sam\.gov|\buei\b/iu,
    );
  });

  it("keeps the matching-funds question for an established business", () => {
    const prompt = "Can the business provide matching funds if required?";
    const established = buildQuestionSequence(
      new Set(["equipment_purchase", "over_three_years"]),
      new Set(),
      {},
    );
    const newBusiness = buildQuestionSequence(
      new Set(["equipment_purchase", "under_one_year"]),
      new Set(),
      {},
    );

    expect(established.some((question) => question.question === prompt)).toBe(true);
    expect(newBusiness.some((question) => question.question === prompt)).toBe(false);
  });

  it("asks for facts, not whether help would be useful", () => {
    for (const question of FOLLOW_UP_QUESTION_BANK) {
      expect(question.question).not.toMatch(
        /\bwould\b.*\b(help|useful|valuable|fit your plans)\b/iu,
      );
    }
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
    const use = STARTER_QUESTIONS.find((question) => question.tag === "c_use")!;
    expect(applyChoiceAnswer([], ownership, ["black"])).toEqual(["black_owned"]);
    expect(applyChoiceAnswer(["black_owned"], ownership, ["white"])).toEqual([]);
    expect(applyChoiceAnswer(["black_owned"], ownership, ["multi"])).toEqual(["minority_owned"]);
    expect(applyChoiceAnswer([], traits, ["woman", "veteran"])).toEqual([
      "women_owned",
      "veteran_owned",
    ]);
    expect(applyChoiceAnswer([], use, ["equipment", "research"])).toEqual([
      "equipment_purchase",
      "research_development",
    ]);
  });

  it("asks every shared question before any deeper question", () => {
    const sequence = buildQuestionSequence(new Set(["black_owned", "women_owned"]), new Set(), {});
    // Nine shared questions, because the saved Black tag already answers who
    // owns 51% or more, and three deeper ones: the whole tail is capped at three.
    expect(sequence).toHaveLength(12);
    const firstDeeper = sequence.findIndex((question) => question.parentTag);
    expect(firstDeeper).toBe(9);
    expect(sequence.slice(firstDeeper).every((question) => question.parentTag)).toBe(true);
  });

  it("caps the deeper questions at three, however many paths match", () => {
    const tags = new Set(FOLLOW_UP_QUESTION_BANK.map((question) => question.parentTag!));
    const deeper = buildQuestionSequence(tags, new Set(), {}).filter(
      (question) => question.parentTag,
    );
    expect(deeper).toHaveLength(MAX_FOLLOW_UPS);
  });

  it("stops a visitor with no account at ten questions", () => {
    const sequence = buildQuestionSequence(
      new Set(),
      new Set(),
      {},
      new Set(),
      MAX_GUEST_QUESTIONS,
    );
    expect(MAX_GUEST_QUESTIONS).toBe(10);
    expect(sequence).toHaveLength(10);
    // No deeper question: the shared ten fill the sitting.
    expect(sequence.every((question) => !question.parentTag)).toBe(true);
  });

  it("asks no more than 15 questions in one guest sitting", () => {
    const tags = new Set([
      ...STARTER_QUESTIONS.map((question) => question.tag),
      ...FOLLOW_UP_QUESTION_BANK.map((question) => question.parentTag!),
    ]);
    const sequence = buildQuestionSequence(tags, new Set(), {});
    expect(MAX_SITTING_QUESTIONS).toBe(15);
    expect(sequence.length).toBeLessThanOrEqual(MAX_SITTING_QUESTIONS);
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

  it("skips a shared question the profile already answers", () => {
    const sequence = buildQuestionSequence(
      new Set(["rural_business", "pre_launch"]),
      new Set(),
      {},
    );
    const shared = sequence.filter((question) => !question.parentTag);
    expect(shared.some((question) => question.tag === "rural_business")).toBe(false);
    expect(shared.some((question) => question.tag === "pre_launch")).toBe(false);
    expect(shared).toHaveLength(8);
  });

  it("treats a saved demographic label as the ownership answer it means", () => {
    const savedOnly = buildQuestionSequence(
      new Set(["Black or African American", "woman-owned"]),
      new Set(),
      {},
    );
    expect(savedOnly.some((question) => question.tag === "minority_owned")).toBe(false);
    // The saved woman-owned group opens the women's path.
    expect(savedOnly.some((question) => question.parentTag === "women_owned")).toBe(true);
  });

  it("skips a federal readiness question a Vault document already answers", () => {
    const sam = buildFollowUpQuestionBank(true).find((question) =>
      /SAM\.gov/u.test(question.question),
    );
    expect(sam?.satisfiedByDocument).toContain("sam_gov_registration");
    const sequence = buildQuestionSequence(
      new Set(["f_federal"]),
      new Set(["sam_gov_registration"]),
      {},
    );
    expect(sequence.some((question) => question.id === sam!.id)).toBe(false);
    expect(sequence.some((question) => /\bsam\.gov\b|\buei\b/iu.test(question.question))).toBe(
      false,
    );
  });
});
