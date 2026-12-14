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
  i_spouse: false,
  i_student: false,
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
  b_sector: "72",
  b_city: "Des Moines",
  b_state: "IA",
  b_rural: false,
  b_hubzone: false,
  b_opportunity_zone: false,
  b_business_model: "retail",
  b_customers: "Small offices ordering catered lunches",
  b_employees: 0,
  b_revenue: 0,
  j_justice_impacted: "none",
  j_active_litigation: "none",
  j_tax_debt: "none",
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
  i_spouse: false,
  i_student: false,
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
  b_sector: "31-33",
  b_city: "Osceola",
  b_state: "IA",
  b_rural: true,
  b_hubzone: false,
  b_opportunity_zone: false,
  b_business_model: "product",
  b_customers: "Regional equipment manufacturers",
  b_employees: 6,
  b_revenue: 900000,
  j_justice_impacted: "none",
  j_active_litigation: "none",
  j_tax_debt: "none",
  c_goal: 50000,
  f_federal: true,
});

/** A 501(c)(3) applying for community funding. */
const nonprofit = answers({
  i_ownership: "prefer_not",
  i_woman: false,
  i_veteran: false,
  i_spouse: false,
  i_student: false,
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
  b_sector: "81",
  b_city: "Davenport",
  b_state: "IA",
  b_rural: false,
  b_hubzone: false,
  b_opportunity_zone: false,
  b_business_model: "service",
  b_customers: "Neighbors facing food insecurity",
  b_employees: 3,
  b_revenue: 180000,
  j_justice_impacted: "none",
  j_active_litigation: "none",
  j_tax_debt: "none",
  c_goal: 50000,
});

describe("question bank", () => {
  it("holds one pool of at least 100 questions with unique ids", () => {
    expect(questions.length).toBeGreaterThanOrEqual(100);
    expect(new Set(questions.map((question) => question.id)).size).toBe(questions.length);
  });

  it("assigns a unique priority in ask order", () => {
    expect(questions.map((question) => question.priority)).toEqual(
      questions.map((_, index) => index + 1),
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
  it("keeps the cost-share questions on the established path only", () => {
    const ids = (values: QuizAnswers) => visibleQuestions(values).map((question) => question.id);

    expect(ids({ b_stage: "pre_launch" })).not.toContain("c_cost_share");
    expect(ids({ b_stage: "startup" })).not.toContain("c_cost_share");
    expect(ids({ b_stage: "established" })).toContain("c_cost_share");
    expect(ids({ b_stage: "established", c_cost_share: true })).toContain("c_match_funds");
    expect(ids({ b_stage: "established", c_cost_share: false })).not.toContain("c_match_funds");
  });

  it("never asks more than the sitting limit for any persona", () => {
    for (const persona of [blackImmigrantFounder, ruralVeteran, nonprofit]) {
      expect(buildPath(persona).length).toBeLessThanOrEqual(MAX_QUESTIONS);
    }
  });

  it("takes an immigrant founder down the work-authorization path", () => {
    const path = buildPath(blackImmigrantFounder);
    expect(path).toContain("i_immigrant");
    // The work-authorization follow-ups sit past the default 15 questions, so
    // they stay visible on the path and the founder can ask for them.
    const visible = visibleQuestions(blackImmigrantFounder).map((question) => question.id);
    expect(visible).toContain("i_work_auth");
    expect(visible).toContain("i_first_gen");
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
    // Rural is a shared question reached after the core, so check that it is
    // visible on this path rather than that the 25-step walk reached it.
    expect(visibleQuestions(ruralVeteran).map((q) => q.id)).toContain("b_rural");
    expect(path).not.toContain("i_work_auth");
    expect(path).not.toContain("i_visa_type");
  });

  it("branches a nonprofit into nonprofit-only funder questions", () => {
    const visible = visibleQuestions(nonprofit).map((question) => question.id);
    expect(visible).toContain("f_nonprofit_status");
    expect(visible).toContain("f_board_size");
    expect(visible).toContain("f_990");
    expect(visible).toContain("f_volunteers");
    expect(visible).not.toContain("f_fiscal_sponsor");
    // A for-profit gets none of those.
    const forProfit = visibleQuestions({ ...nonprofit, b_entity: "llc" }).map((q) => q.id);
    expect(forProfit).not.toContain("f_board_size");
    expect(forProfit).not.toContain("f_nonprofit_status");
  });

  it("unlocks the reentry questions for a justice-impacted founder, and only then", () => {
    const impacted = visibleQuestions({ j_justice_impacted: "returning_citizen" }).map((q) => q.id);
    expect(impacted).toEqual(
      expect.arrayContaining([
        "j_supervision",
        "j_offense_exclusion",
        "j_reentry_hiring",
        "j_reentry_program",
        "j_licensing_barrier",
        "j_restitution",
        "j_disclosure",
      ]),
    );

    const notImpacted = visibleQuestions({ j_justice_impacted: "none" }).map((q) => q.id);
    expect(notImpacted).toContain("j_justice_impacted");
    expect(notImpacted).not.toContain("j_supervision");
    expect(notImpacted).not.toContain("j_restitution");
  });

  it("asks a family-member answer for no reentry subtree but keeps the shared questions", () => {
    const ids = visibleQuestions({ j_justice_impacted: "family_member", b_entity: "501c3" }).map(
      (q) => q.id,
    );
    expect(ids).not.toContain("j_offense_exclusion");
    expect(ids).toEqual(
      expect.arrayContaining(["c_use", "f_funder_type", "b_rural", "i_age_band", "f_990"]),
    );
  });

  it("does not bury a path's shared questions behind its subtree", () => {
    // The subtree adds questions, it never removes the ones every applicant
    // needs to be matched and drafted for.
    const plain = visibleQuestions({}).map((q) => q.id);
    const justice = visibleQuestions({ j_justice_impacted: "arrest_record" }).map((q) => q.id);
    const immigrant = visibleQuestions({ i_immigrant: true }).map((q) => q.id);
    for (const id of ["c_use", "f_funder_type", "b_rural", "i_age_band", "j_tax_debt"]) {
      expect(plain).toContain(id);
      expect(justice).toContain(id);
      expect(immigrant).toContain(id);
    }
  });

  it("stops asking once a question is answered and offers the next unanswered one", () => {
    expect(nextQuestion({})?.id).toBe("b_entity");
    expect(nextQuestion({ b_entity: "llc" }, ["b_entity"])?.id).toBe("b_stage");
    // A pre-launch founder is never asked the months question, so the walk moves
    // straight to the next shared question instead.
    expect(
      nextQuestion({ b_entity: "llc", b_stage: "pre_launch" }, ["b_entity", "b_stage"])?.id,
    ).toBe("b_industry");
    // A fully answered persona is offered only the questions it has not reached.
    expect(nextQuestion(blackImmigrantFounder)?.id).toBe("f_funder_type");
  });

  it("spends the first sitting on structure, place, money and the triggers", () => {
    const firstSitting = visibleQuestions({})
      .slice(0, MAX_QUESTIONS)
      .map((question) => question.id);
    // Fifteen answers hold the facts that decide matching. The branch
    // follow-ups and the funder questions come after, behind "Answer more".
    expect(firstSitting).toEqual(
      expect.arrayContaining([
        "b_entity",
        "b_stage",
        "b_industry",
        "b_sector",
        "b_city",
        "b_state",
        "b_months",
        "b_employees",
        "b_revenue",
        "c_goal",
        "i_ownership",
        "i_woman",
        "i_veteran",
        "i_immigrant",
      ]),
    );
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

  it("reads the justice answers into a tag, factual notes and missing evidence", () => {
    const outcome = deriveQuizOutcome({
      j_justice_impacted: "returning_citizen",
      j_supervision: "active",
      j_offense_exclusion: "none",
      j_licensing_barrier: "blocked",
      j_restitution: "unresolved",
      j_disclosure: "written_only",
    });
    expect(outcome.demographics).toContain("justice_impacted");
    // The record is a disclosure, not a note every draft may state.
    expect(outcome.documentNotes.join(" ")).not.toMatch(/returning citizen|incarcerat/iu);
    expect(outcome.disclosureNotes).toContainEqual(
      expect.objectContaining({ topic: "justice" }),
    );
    expect(outcome.disclosureNotes.map((note) => note.text).join(" ")).toMatch(/returning citizen/u);
    expect(outcome.missingEvidence).toContain("State occupational license or a written waiver");
    expect(outcome.missingEvidence).toContain(
      "Proof that restitution is resolved or on a payment plan",
    );
  });

  it("does not tag a founder whose family member is justice-impacted", () => {
    const outcome = deriveQuizOutcome({ j_justice_impacted: "family_member" });
    expect(outcome.demographics).not.toContain("justice_impacted");
    expect(outcome.documentNotes.join(" ")).not.toMatch(/immediate family member/u);
    expect(outcome.disclosureNotes.map((note) => note.text).join(" ")).toMatch(
      /immediate family member/u,
    );
  });

  it("honors a founder who prefers not to disclose the record at all", () => {
    const outcome = deriveQuizOutcome({
      j_justice_impacted: "returning_citizen",
      j_supervision: "completed",
      j_disclosure: "avoid",
    });
    // Matching may still use the tag; no draft receives the fact.
    expect(outcome.demographics).toContain("justice_impacted");
    expect(outcome.disclosureNotes).toEqual([]);
    expect(outcome.documentNotes.join(" ")).not.toMatch(/returning citizen|incarcerat/iu);
  });

  it("reads the legal, capital and fit answers that used to be collected and unused", () => {
    const outcome = deriveQuizOutcome({
      j_active_litigation: "judgment",
      j_tax_debt: "delinquent",
      c_reimbursement: "advance",
      c_prohibited_use: "debt_or_tax",
      f_fee_tolerance: "free_only",
      f_pitch_video: "written_only",
      f_tone: "formal",
      i_tax_filing: "itin_only",
    });
    const notes = outcome.documentNotes.join(" ");
    // Litigation and tax debt are disclosures, released only when asked.
    expect(notes).not.toMatch(/judgment, lien, or collection action/u);
    expect(notes).not.toMatch(/back taxes/u);
    const disclosures = outcome.disclosureNotes.map((note) => note.text).join(" ");
    expect(disclosures).toMatch(/judgment, lien, or collection action/u);
    expect(disclosures).toMatch(/back taxes/u);
    expect(notes).toMatch(/advance or upfront disbursement/u);
    expect(notes).toMatch(/free-to-apply/u);
    expect(notes).toMatch(/data-driven and formal/u);
    expect(outcome.missingEvidence).toContain("ITIN letter (CP565) or W-7 confirmation");
  });

  it("reports evidence the applicant said they do not have", () => {
    const outcome = deriveQuizOutcome({ e_license: false, e_tax: false, e_ein: true });
    expect(outcome.missingEvidence).toContain("Business license or registration");
    expect(outcome.missingEvidence).toContain("Business tax returns");
    expect(outcome.missingEvidence).not.toContain("EIN confirmation letter");
  });
});
