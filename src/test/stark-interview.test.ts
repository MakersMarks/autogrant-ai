import { describe, expect, it } from "vitest";
import {
  HIGH_WEIGHT_PERCENT,
  criterionIsHighWeight,
  playbookInterviewCriteria,
  starkAnswerPushback,
  starkEligibilityGate,
  starkInterviewPlan,
  starkQuestionsFor,
} from "@/lib/drafting/stark-interview";

describe("Stark's pre-draft interview", () => {
  it("asks the funder's exact extracted questions in order instead of the generic bank", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Community impact", weightPercent: 30 }],
      prompts: [
        { question: "Primary Client Contact (Full Name)" },
        {
          question: "Describe your target market and how this $10,000 will increase capacity.",
          maxWords: 200,
          maxCharacters: 1200,
        },
        { question: "I certify that I have read the information packet" },
        { question: "What will you spend the award on?", maxWords: 150 },
      ],
    });

    expect(plan.questions.map((question) => question.label)).toEqual([
      "Funder question 2",
      "Funder question 4",
      "Criterion evidence — Community impact",
    ]);
    expect(plan.questions.map((question) => question.question)).toEqual([
      "Describe your target market and how this $10,000 will increase capacity.",
      "What will you spend the award on?",
      "The funder scores “Community impact”. What real facts or proof from your business answer it?",
    ]);
    expect(plan.questions[0]?.maxWords).toBe(200);
    expect(plan.questions[0]?.maxCharacters).toBe(1200);
    expect(plan.questions[1]?.maxWords).toBe(150);
    expect(plan.questions[2]?.matchedCriteria[0]?.criterion).toBe("Community impact");
    expect(plan.unaskable).toEqual([]);
  });

  it("asks the legal gate before funder questions when it is not confirmed", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "",
      prompts: [
        {
          question: "Describe your target market and how this $10,000 will increase capacity.",
        },
      ],
    });
    expect(plan.questions.map((question) => question.label)).toEqual([
      "Legal status and EIN",
      "Funder question 1",
    ]);
  });

  it("drops a funder question once its fact is saved", () => {
    const questions = starkQuestionsFor({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Funder question 2: We serve 40 shops in Ames and will buy one oven.",
      ].join("\n"),
      prompts: [
        {
          question: "Describe your target market and how this $10,000 will increase capacity.",
        },
        { question: "What will you spend the award on?" },
      ],
    });
    expect(questions.map((question) => question.label)).toEqual(["Funder question 1"]);
  });

  it("asks the top three unanswered questions when no weighted rubric is published", () => {
    const questions = starkQuestionsFor({ track: "new", factsText: "" });
    expect(questions).toHaveLength(3);
    expect(questions[0]?.label).toBe("Legal status and EIN");
  });

  it("keeps asking until every high-weight criterion has a question", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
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
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Local need evidence: 18% of children in Linn County live in poverty (ACS 2023)",
      ].join("\n"),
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

  it("asks a direct question for a high-weight criterion the question bank cannot ask about", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "",
      criteria: [
        { criterion: "Innovation and creativity", weightPercent: 30 },
        { criterion: "Legal eligibility", weightPercent: 25 },
      ],
    });

    expect(plan.unaskable).toEqual([]);
    expect(plan.questions.map((question) => question.id)).toContain("legal-status");
    const direct = plan.questions.find((question) =>
      question.label.includes("Innovation and creativity"),
    );
    expect(direct?.question).toContain("Innovation and creativity");
    expect(direct?.matchedCriteria.map((item) => item.criterion)).toContain(
      "Innovation and creativity",
    );
  });

  it("asks about every unweighted criterion and stops once its fact is saved", () => {
    const criteria = [
      { criterion: "Storytelling and community" },
      { criterion: "Innovation and creativity" },
    ];
    const open = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria,
    });
    const labels = open.questions.map((question) => question.label);
    expect(labels.filter((label) => label.includes("Innovation and creativity"))).toEqual([
      "Criterion evidence — Innovation and creativity",
    ]);
    expect(
      open.questions.some((question) =>
        question.matchedCriteria.some((item) => item.criterion === "Storytelling and community"),
      ),
    ).toBe(true);

    const answered = starkInterviewPlan({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Local need evidence: We serve 40 shops in Ames.",
        "Criterion evidence — Innovation and creativity: We filed a new patent in May 2026.",
      ].join("\n"),
      criteria,
    });
    expect(answered.questions).toEqual([]);
  });

  it("ties each funder prompt to the criteria its words match", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [
        { criterion: "Community impact", weightPercent: 30 },
        { criterion: "Work plan", weightPercent: 20 },
      ],
      prompts: [
        { question: "Describe the community need your business addresses." },
        { question: "What will you spend the award on?" },
      ],
    });
    expect(plan.questions.map((question) => question.matchedCriteria)).toEqual([
      [expect.objectContaining({ criterion: "Community impact" })],
      [],
      [expect.objectContaining({ criterion: "Work plan" })],
    ]);
    expect(plan.questions[2]?.label).toBe("Criterion evidence — Work plan");
  });

  it("does not add a duplicate question when a funder prompt already covers a high-weight criterion", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Community impact", weightPercent: 30 }],
      prompts: [{ question: "Describe the community impact your project will have." }],
    });
    expect(plan.questions.map((question) => question.id)).toEqual(["funder-prompt-1"]);
  });

  it("treats explicit reviewer instructions as high-weight even with no published weight", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [
        {
          criterion: "Regional visibility",
          reviewerInstructions: "Reviewers score named leaders and a dated plan.",
        },
      ],
    });
    expect(
      criterionIsHighWeight({
        criterion: "Leadership",
        reviewerInstructions: "Reviewers check dates.",
      }),
    ).toBe(true);
    expect(criterionIsHighWeight({ criterion: "Community need", weightPercent: 19 })).toBe(false);
    expect(plan.highWeight.map((item) => item.criterion)).toEqual(["Regional visibility"]);
    const direct = plan.questions.find((question) =>
      question.label.includes("Regional visibility"),
    );
    expect(direct?.reviewerInstructions).toBe("Reviewers score named leaders and a dated plan.");
    expect(direct?.help).toContain("Reviewers score named leaders and a dated plan.");
    expect(direct?.why).toContain("reviewer instructions");
  });

  it("skips a high-weight criterion already proven by profile, budget or Vault evidence", () => {
    const proven = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Community need and data", weightPercent: 30 }],
      evidenceText: [
        "Profile: Cedar Rapids, Iowa; auto repair shop",
        "Vault: 2024 Linn County child care needs assessment",
      ].join("\n"),
    });
    expect(proven.questions).toEqual([]);

    const missing = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Community need and data", weightPercent: 30 }],
      evidenceText: "Profile: Cedar Rapids, Iowa; auto repair shop",
    });
    expect(missing.questions.map((question) => question.id)).toContain("need-evidence");

    const budgetProven = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Use of funds", weightPercent: 40 }],
      evidenceText: "Budget: Equipment oven $4,800",
    });
    expect(budgetProven.questions).toEqual([]);
  });

  it("does not count a short or vague answer as proof for a high-weight criterion", () => {
    const criteria = [{ criterion: "Community need and data", weightPercent: 30 }];
    for (const answer of [
      "Good",
      "We have extensive experience and a strong track record of success.",
      "We help families in our area.",
    ]) {
      const plan = starkInterviewPlan({
        track: "new",
        factsText: [
          "Legal status and EIN: Iowa LLC, registered May 2026",
          `Criterion evidence — Community need and data: ${answer}`,
        ].join("\n"),
        criteria,
      });
      expect(
        plan.questions.some((question) =>
          question.matchedCriteria.some(
            (criterion) => criterion.criterion === "Community need and data",
          ),
        ),
      ).toBe(true);
    }
  });

  it("does not read the verb may as proof and accepts an offered choice answer", () => {
    const mayPlan = starkInterviewPlan({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Criterion evidence — Community need and data: We may help families in our area.",
      ].join("\n"),
      criteria: [{ criterion: "Community need and data", weightPercent: 40 }],
    });
    expect(mayPlan.questions.length).toBeGreaterThan(0);

    const picked = starkInterviewPlan({
      track: "established",
      factsText: "Financial documents: Internal profit and loss and bank statements",
      criteria: [{ criterion: "Audit readiness", weightPercent: 30 }],
    });
    expect(picked.questions).toEqual([]);

    const unsure = starkInterviewPlan({
      track: "established",
      factsText: "Financial documents: Not sure",
      criteria: [{ criterion: "Audit readiness", weightPercent: 30 }],
    });
    expect(unsure.questions.map((question) => question.id)).toContain("financial-documents");
  });

  it("accepts a named partner that does not follow a preposition", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Confirmed partners: Acme Community Clinic will host the workshops.",
      ].join("\n"),
      criteria: [{ criterion: "Confirmed partner commitments", weightPercent: 30 }],
    });
    expect(plan.questions).toEqual([]);
  });

  it("closes a prompt with a colon from a fact label that uses a dash", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Plan — describe your business and the customers you serve.: We serve 40 shops in Ames in 2026.",
      ].join("\n"),
      prompts: [{ question: "Plan: describe your business and the customers you serve." }],
    });
    expect(plan.questions).toEqual([]);
  });

  it("does not let a different bank answer close an unrelated high-weight criterion", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Confirmed partners: University of Iowa signed a letter of support, March 2026.",
      ].join("\n"),
      criteria: [{ criterion: "Community need and data", weightPercent: 30 }],
    });
    const ids = plan.questions.map((question) => question.id);
    expect(ids).toContain("need-evidence");
  });

  it("does not treat a business description or a bare budget line as proof", () => {
    const profileOnly = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Child care capacity", weightPercent: 30 }],
      evidenceText: "Profile: Bright Start; child care center; Cedar Rapids, Iowa",
    });
    expect(profileOnly.questions.length).toBeGreaterThan(0);

    const budgetOnly = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Financial management and budget capacity", weightPercent: 35 }],
      evidenceText: "Budget: Equipment oven 1 unit $4800",
    });
    expect(budgetOnly.questions.length).toBeGreaterThan(0);
  });

  it("reads Vault evidence that names the real need in a report title", () => {
    const plan = starkInterviewPlan({
      track: "new",
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
      criteria: [{ criterion: "Community need and data", weightPercent: 30 }],
      evidenceText:
        "Vault: Linn County child poverty profile 2024; 18% of children live below the poverty line",
    });
    expect(plan.questions).toEqual([]);
  });

  it("does not count a vague saved answer as proof for a high-weight criterion", () => {
    const criteria = [{ criterion: "Community need and data", weightPercent: 30 }];
    const vague = starkInterviewPlan({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Local need evidence: We have top-tier customer service.",
      ].join("\n"),
      criteria,
    });
    expect(vague.questions.map((question) => question.id)).toContain("need-evidence");

    const concrete = starkInterviewPlan({
      track: "new",
      factsText: [
        "Legal status and EIN: Iowa LLC, registered May 2026",
        "Local need evidence: 18% of children in Linn County live in poverty (ACS 2023).",
      ].join("\n"),
      criteria,
    });
    expect(concrete.questions).toEqual([]);
  });

  it("reads the playbook's high-weight and reviewer-instruction criteria for the interview", () => {
    const criteria = playbookInterviewCriteria({
      criteria: [
        {
          criterion: "Community need",
          weightPercent: 10,
          reviewerInstructions: "Reviewers score local data.",
        },
        { criterion: "Budget", weightPercent: 25 },
      ],
    });
    expect(criteria).toEqual([
      {
        criterion: "Community need",
        weightPercent: 10,
        reviewerInstructions: "Reviewers score local data.",
      },
      { criterion: "Budget", weightPercent: 25 },
    ]);
    expect(criteria.filter(criterionIsHighWeight).map((item) => item.criterion)).toEqual([
      "Community need",
      "Budget",
    ]);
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
      factsText: "Legal status and EIN: Iowa LLC, registered May 2026",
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

  it("keeps the same 40-prompt ceiling as the studio and the writer", () => {
    const prompts = Array.from({ length: 45 }, (_, index) => ({
      question: `Describe the outcome for question number ${index + 1}.`,
    }));
    const plan = starkInterviewPlan({
      track: "established",
      factsText: "",
      prompts,
    });
    expect(plan.questions).toHaveLength(40);
    expect(plan.questions.at(-1)?.label).toBe("Funder question 40");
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
