import { describe, expect, it } from "vitest";
import {
  answersWithQuizPrefills,
  businessAnswersFromMetadata,
  businessFactLines,
  businessFollowUpQuestionsFor,
  quizAnswersFromProfile,
  quizPrefillFor,
} from "@/lib/business-interview";

describe("business interview", () => {
  it("asks a pre-launch food founder for a legal route, a test, and kitchen access", () => {
    const questions = businessFollowUpQuestionsFor({
      story: "I want to start a catering business and sell meals at markets.",
      industry: "catering",
      stage: "Idea / Pre-Launch",
    });
    const labels = questions.map((question) => question.label);
    expect(labels).toContain("Legal route and fiscal sponsor");
    expect(labels).toContain("Pilot or test evidence");
    expect(labels).toContain("Licenses and permits");
    expect(labels).toContain("Kitchen access");
    expect(labels).toContain("Equipment and quotes");
    expect(labels).not.toContain("Financial documents");
    expect(questions.find((question) => question.id === "permits")?.question).toMatch(
      /food-service license/,
    );
  });

  it("asks an established operator for financials, not a fiscal sponsor", () => {
    const questions = businessFollowUpQuestionsFor({
      story: "We run a bakery and wholesale bread business.",
      industry: "bakery",
      stage: "Established Business (1+ Years)",
    });
    const labels = questions.map((question) => question.label);
    expect(labels).toContain("Operating history and financials");
    expect(labels).toContain("Financial documents");
    expect(labels).not.toContain("Legal route and fiscal sponsor");
    expect(questions.find((question) => question.id === "documents")?.choices).toContain(
      "Audited financial statements",
    );
  });

  it("uses a generic question set for an industry with no special rule", () => {
    const labels = businessFollowUpQuestionsFor({
      story: "I run a small consulting practice.",
      stage: "New Startup / Creator (Under 1 Year)",
    }).map((question) => question.label);
    expect(labels).toContain("Legal status and EIN");
    expect(labels).toContain("People served and delivery");
    expect(labels).toContain("Use of funds and quotes");
  });

  it("turns answers into deduplicated fact lines under the studio limit", () => {
    const long = "a".repeat(500);
    const lines = businessFactLines([
      { id: "a", label: "Trading history", question: "Q", answer: long },
      { id: "b", label: "Trading history", question: "Q2", answer: "second" },
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Trading history: /);
    expect(lines[0]!.length).toBeLessThanOrEqual(300);
  });

  it("seeds the quiz from the profile so the same facts are not asked twice", () => {
    expect(
      quizAnswersFromProfile({
        entity_type: "501(c)(3) Nonprofit",
        project_name: "Northside Kitchen",
        location: "Des Moines, IA 50309",
        industry: "Food service",
        lifecycle_stage: "Established Business (1+ Years)",
      }),
    ).toMatchObject({
      b_entity: "501c3",
      b_business_name: "Northside Kitchen",
      b_city: "Des Moines",
      b_state: "IA",
      b_industry: "Food service",
      b_stage: "established",
    });
  });

  it("prefills funding goal, capital use, and guest identity answers", () => {
    expect(
      quizAnswersFromProfile({
        entity_type: "Sole Proprietor / Creator",
        funding_goal: "25000",
        funding_purpose: "Equipment & Machinery",
        demographics: ["Women-Owned", "black_owned", "rural_business"],
      }),
    ).toMatchObject({
      b_entity: "sole_proprietor",
      c_goal: 25000,
      c_use: ["equipment"],
      i_ownership: "black",
      i_woman: true,
      b_rural: true,
    });
  });

  it("uses a quiz answer instead of asking the same permit or document question", () => {
    const questions = businessFollowUpQuestionsFor({
      story: "I run a bakery and want to open a second location.",
      industry: "bakery",
      stage: "Established Business (1+ Years)",
    });
    const permits = questions.find((question) => question.id === "permits")!;
    const documents = questions.find((question) => question.id === "documents")!;
    expect(quizPrefillFor(permits, { e_permits: true })).toMatch(/in hand/);
    expect(quizPrefillFor(documents, { e_license: true, e_ein: true })).toBe(
      "Registration and EIN",
    );
    expect(
      quizPrefillFor(documents, {
        e_license: false,
        e_ein: false,
        e_bank: false,
        e_insurance: false,
      }),
    ).toBe("None yet");
    expect(
      answersWithQuizPrefills([], questions, { e_permits: true, e_ein: true }).map(
        (answer) => answer.id,
      ),
    ).toEqual(expect.arrayContaining(["permits", "documents"]));
  });

  it("reads only well-formed saved answers", () => {
    const answers = businessAnswersFromMetadata([
      { id: "a", label: "Trading history", question: "Q", answer: " 8 months " },
      { id: "a", label: "Duplicate", question: "Q", answer: "ignored" },
      { id: "b", label: "", question: "Q", answer: "ignored" },
      "not an object",
    ]);
    expect(answers).toEqual([
      { id: "a", label: "Trading history", question: "Q", answer: "8 months" },
    ]);
  });
});
