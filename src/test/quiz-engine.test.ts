import { describe, expect, it } from "vitest";
import { deriveQuizOutcome } from "@/lib/quiz/derive";
import {
  MAX_QUESTIONS,
  buildPath,
  isAnswered,
  nextQuestion,
  visibleQuestions,
} from "@/lib/quiz/engine";
import { questions } from "@/lib/quiz/question-bank";
import type { QuizAnswers } from "@/lib/quiz/types";

const byId = new Map(questions.map((question, index) => [question.id, { question, index }]));
const RACE_QUESTION_IDS = ["i_ownership", "i_ownership_extra", "i_tribal"];

function answers(values: QuizAnswers): QuizAnswers {
  return values;
}

/** A Black woman starting a catering business who immigrated to the US. */
const blackImmigrantFounder = answers({
  i_ownership: "black",
  i_woman: true,
  i_woman_cert: "not_certified",
  i_veteran: false,
  i_immigrant: true,
  i_work_auth: "permanent_resident",
  i_first_gen: true,
  i_lgbtq: false,
  i_disability: false,
  i_age_band: "25_39",
  i_primary_language: "English",
  i_household_income: "prefer_not",
  i_credit: "fair",
  i_prior_bankruptcy: false,
  b_business_name: "Cedar & Sage Catering",
  b_entity: "not_registered",
  b_stage: "pre_launch",
  b_industry: "Commercial food service",
  b_city: "Des Moines",
  b_state: "IA",
  b_rural: false,
  b_hubzone: false,
  b_opportunity_zone: false,
  b_business_model: "retail",
  b_customers: "Small offices ordering catered lunches",
  c_goal: 25000,
  c_use: ["equipment", "working_capital"],
});

/** A white service-disabled veteran running an established rural business. */
const ruralVeteran = answers({
  i_ownership: "white",
  i_woman: false,
  i_veteran: true,
  i_veteran_disabled: true,
  i_veteran_era: "post_911",
  i_veteran_cert: "certified",
  i_immigrant: false,
  i_lgbtq: false,
  i_disability: false,
  i_age_band: "40_54",
  i_primary_language: "English",
  i_household_income: "above_lmi",
  i_credit: "strong",
  i_prior_bankruptcy: false,
  b_business_name: "Prairie Machine Works",
  b_entity: "llc",
  b_stage: "established",
  b_months: 84,
  b_industry: "Machining and fabrication",
  b_city: "Osceola",
  b_state: "IA",
  b_rural: true,
  b_hubzone: false,
  b_opportunity_zone: false,
  b_business_model: "product",
  b_customers: "Regional equipment manufacturers",
  b_employees: 6,
  f_federal: true,
});

/** A 501(c)(3) applying for community funding. */
const nonprofit = answers({
  i_ownership: "prefer_not",
  i_woman: false,
  i_veteran: false,
  i_immigrant: false,
  i_lgbtq: false,
  i_disability: false,
  i_age_band: "prefer_not",
  i_primary_language: "English",
  i_household_income: "prefer_not",
  i_credit: "unsure",
  i_prior_bankruptcy: false,
  b_business_name: "Eastside Food Pantry",
  b_entity: "501c3",
  b_stage: "established",
  b_months: 60,
  b_industry: "Food security",
  b_city: "Davenport",
  b_state: "IA",
  b_rural: false,
  b_hubzone: false,
  b_opportunity_zone: false,
  b_business_model: "service",
  b_customers: "Neighbors facing food insecurity",
  b_employees: 3,
  b_revenue: 180000,
});

describe("question bank", () => {
  it("holds exactly 100 questions with unique ids", () => {
    expect(questions).toHaveLength(100);
    expect(new Set(questions.map((question) => question.id)).size).toBe(100);
  });

  it("assigns a unique priority in ask order", () => {
    expect(questions.map((question) => question.priority)).toEqual(
      Array.from({ length: 100 }, (_, index) => index + 1),
    );
  });

  it("branches on at least 25 earlier answers", () => {
    const conditional = questions.filter((question) => question.showIf);
    expect(conditional.length).toBeGreaterThanOrEqual(25);
    for (const question of conditional) {
      expect(question.dependsOn?.length ?? 0).toBeGreaterThan(0);
      for (const dependency of question.dependsOn ?? []) {
        const target = byId.get(dependency);
        const current = byId.get(question.id);
        expect(target, `${question.id} depends on unknown ${dependency}`).toBeDefined();
        expect(current).toBeDefined();
        expect(
          target!.index,
          `${question.id} depends on a later question ${dependency}`,
        ).toBeLessThan(current!.index);
      }
    }
  });

  it("declares a dependency list for every condition and no condition without one", () => {
    for (const question of questions) {
      expect(Boolean(question.showIf)).toBe(Boolean(question.dependsOn));
    }
  });

  it("asks about 51% ownership once, with a percentage-summing multi-group follow-up", () => {
    // Gender ownership is a separate axis and may also ask 51%; race ownership
    // is asked once, as a single mutually exclusive choice.
    const raceOwnershipQuestions = questions.filter((question) =>
      /which group owns 51%/iu.test(question.prompt),
    );
    expect(raceOwnershipQuestions.map((question) => question.id)).toEqual(["i_ownership"]);
    expect(questions.filter((question) => /51%/u.test(question.prompt))).toHaveLength(2);
    const followUp = questions.find((question) => question.id === "i_ownership_extra");
    expect(followUp?.kind).toBe("multi");
    expect(followUp?.help ?? "").toMatch(/must add to 100%/u);
  });

  it("does not ask a second 51% question for any individual race", () => {
    for (const race of ["Asian", "Hispanic", "White", "Black"]) {
      expect(questions.some((question) => question.prompt === `${race} 51%`)).toBe(false);
    }
  });
});

describe("question paths", () => {
  it("never asks more than 25 questions for any persona", () => {
    for (const persona of [blackImmigrantFounder, ruralVeteran, nonprofit]) {
      expect(buildPath(persona).length).toBeLessThanOrEqual(MAX_QUESTIONS);
    }
  });

  it("takes an immigrant founder down the work-authorization path", () => {
    const path = buildPath(blackImmigrantFounder);
    expect(path).toContain("i_immigrant");
    expect(path).toContain("i_work_auth");
    expect(path).toContain("i_first_gen");
    // The visa question only appears for a work visa, not for a green card.
    expect(path).not.toContain("i_visa_type");
  });

  it("never surfaces a second 51% race question on the Black path", () => {
    const path = buildPath(blackImmigrantFounder);
    const raceQuestions = path.filter((id) => RACE_QUESTION_IDS.includes(id));
    expect(raceQuestions).toEqual(["i_ownership"]);
    expect(path).not.toContain("i_ownership_extra");
    expect(path).not.toContain("i_tribal");
  });

  it("asks a veteran about service disability and era, and a rural business about its county", () => {
    const path = buildPath(ruralVeteran);
    expect(path).toContain("i_veteran_disabled");
    expect(path).toContain("i_veteran_era");
    expect(path).toContain("b_rural");
    expect(path).not.toContain("i_work_auth");
    expect(path).not.toContain("i_visa_type");
  });

  it("branches a nonprofit into nonprofit-only funder questions", () => {
    const visible = visibleQuestions(nonprofit).map((question) => question.id);
    expect(visible).toContain("f_nonprofit_status");
    expect(visible).toContain("f_board");
    expect(visible).toContain("f_volunteers");
    expect(visible).not.toContain("f_fiscal_sponsor");
    // A for-profit gets none of those.
    const forProfit = visibleQuestions({ ...nonprofit, b_entity: "llc" }).map((q) => q.id);
    expect(forProfit).not.toContain("f_board");
    expect(forProfit).not.toContain("f_nonprofit_status");
  });

  it("stops asking once a question is answered and offers the next unanswered one", () => {
    expect(nextQuestion({})?.id).toBe("i_ownership");
    const second = nextQuestion({ i_ownership: "black" }, ["i_ownership"]);
    expect(second?.id).toBe("i_woman");
    // A fully answered persona is offered only the questions it has not reached.
    expect(nextQuestion(blackImmigrantFounder)?.id).toBe("b_employees");
  });

  it("treats false as answered but an empty multi-select as unanswered", () => {
    const veteran = byId.get("i_veteran")!.question;
    expect(isAnswered(veteran, { i_veteran: false })).toBe(true);
    const uses = byId.get("c_use")!.question;
    expect(isAnswered(uses, { c_use: [] })).toBe(false);
    expect(isAnswered(uses, { c_use: ["equipment"] })).toBe(true);
  });
});

describe("derived outcome", () => {
  it("reads a Black woman immigrant's identity into matching tags and factual notes", () => {
    const outcome = deriveQuizOutcome(blackImmigrantFounder);
    expect(outcome.demographics).toEqual(
      expect.arrayContaining(["black_owned", "minority_owned", "women_owned", "immigrant_owned"]),
    );
    expect(outcome.demographics).not.toContain("veteran_owned");
    expect(outcome.documentNotes.join(" ")).toMatch(/Black or African American/u);
    expect(outcome.documentNotes.join(" ")).toMatch(/authorized to work/u);
    expect(outcome.profilePatch.lifecycle_stage).toBe("Idea / Pre-Launch");
    expect(outcome.profilePatch.location).toBe("Des Moines, IA");
    expect(outcome.profilePatch.funding_goal).toBe("25000");
    expect(outcome.profilePatch.entity_type).toBe("Not registered yet");
    expect(outcome.missingEvidence).toContain("Business registration");
  });

  it("does not tag a white veteran business as minority-owned", () => {
    const outcome = deriveQuizOutcome(ruralVeteran);
    expect(outcome.demographics).toContain("veteran_owned");
    expect(outcome.demographics).toContain("rural_business");
    expect(outcome.demographics).not.toContain("minority_owned");
    expect(outcome.demographics).not.toContain("black_owned");
    expect(outcome.documentNotes.join(" ")).toMatch(/service-disabled veteran/u);
  });

  it("tags a tribally owned business and asks the tribal follow-up only for a Native owner", () => {
    expect(visibleQuestions({ i_ownership: "native" }).map((q) => q.id)).toContain("i_tribal");
    expect(visibleQuestions({ i_ownership: "black" }).map((q) => q.id)).not.toContain("i_tribal");
    const outcome = deriveQuizOutcome({ i_ownership: "native", i_tribal: true });
    expect(outcome.demographics).toContain("indigenous_owned");
    expect(outcome.documentNotes.join(" ")).toMatch(/tribally owned/u);
  });

  it("adds every additional group only when the owner chose more than one group", () => {
    const multi = deriveQuizOutcome({
      i_ownership: "multi",
      i_ownership_extra: ["black", "hispanic"],
    });
    expect(multi.demographics).toEqual(
      expect.arrayContaining(["black_owned", "hispanic_owned", "minority_owned"]),
    );
    expect(multi.documentNotes.join(" ")).toMatch(/together they hold 51%/u);
  });

  it("flags a nonprofit's missing sponsor agreement instead of inventing one", () => {
    const outcome = deriveQuizOutcome({ ...nonprofit, b_entity: "fiscal_sponsorship" });
    expect(outcome.documentNotes.join(" ")).toMatch(/fiscal sponsor/u);
    expect(outcome.missingEvidence).toContain("Fiscal sponsor agreement");
  });

  it("reports evidence the applicant said they do not have", () => {
    const outcome = deriveQuizOutcome({ e_license: false, e_tax: false, e_ein: true });
    expect(outcome.missingEvidence).toContain("Business license or registration");
    expect(outcome.missingEvidence).toContain("Business tax returns");
    expect(outcome.missingEvidence).not.toContain("EIN confirmation letter");
  });
});
