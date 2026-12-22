import { describe, expect, it } from "vitest";
import {
  extractSectionRequirements,
  findLimitsInText,
  findPerQuestionLimits,
  findPeriodOfPerformance,
} from "@/lib/grants/section-requirements";

const NOTICE = `PROJECT NARRATIVE
Describe the need for your project and the population you serve. No more than 500 words.
How will you measure outcomes for participants? (maximum 300 words)

BUDGET JUSTIFICATION
Provide a line-item budget narrative. Limit 750 words.

HOW TO APPLY
Applications must be submitted through Grants.gov by March 3, 2027.
`;

describe("findPerQuestionLimits", () => {
  it("reads one limit stated for every question", () => {
    expect(findPerQuestionLimits("Each question has a 400-word limit.")).toEqual({ maxWords: 400 });
    expect(findPerQuestionLimits("All responses must be no more than 2,500 characters.")).toEqual({
      maxCharacters: 2500,
    });
    expect(findPerQuestionLimits("Describe your project.")).toEqual({});
  });
});

describe("findLimitsInText", () => {
  it("reads word, character, and page limits", () => {
    expect(findLimitsInText("No more than 500 words.")).toEqual({ maxWords: 500 });
    expect(findLimitsInText("up to 2,500 words total")).toEqual({ maxWords: 2500 });
    expect(findLimitsInText("maximum of 1,000 characters")).toEqual({ maxCharacters: 1000 });
    expect(findLimitsInText("not to exceed 12 pages")).toEqual({ maxPages: 12 });
  });

  it("returns nothing when no limit is stated", () => {
    expect(findLimitsInText("Describe your project.")).toEqual({});
  });
});

describe("findPeriodOfPerformance", () => {
  it("reads the stated window and quotes the sentence", () => {
    const period = findPeriodOfPerformance(
      "The period of performance is 12 months from the award date. Reports are due quarterly.",
    );
    expect(period?.months).toBe(12);
    expect(period?.evidenceQuote).toContain("period of performance is 12 months");
  });

  it("converts a stated project period in years to months", () => {
    expect(findPeriodOfPerformance("This is a 2-year project period.")?.months).toBe(24);
  });

  it("returns nothing when the notice states no window", () => {
    expect(findPeriodOfPerformance("Describe your project.")).toBeUndefined();
  });
});

describe("extractSectionRequirements", () => {
  it("does not turn program FAQ or attestations into drafting prompts", () => {
    const report = extractSectionRequirements(
      [
        "What kinds of projects are supported?",
        "What can we help you find?",
        "What are the largest industries in South Carolina?",
        "Please provide certification",
        "I certify that I have received and read the information packet.",
        "Are you a SC-based organization with an applied research idea?",
        "Describe your project and the technical challenge you want to solve.",
      ].join("\n"),
    );
    expect(report.prompts.map((prompt) => prompt.question)).toEqual([
      "Describe your project and the technical challenge you want to solve.",
    ]);
  });

  it("finds question and imperative prompts with their stated limits", () => {
    const report = extractSectionRequirements(NOTICE, { sourceUrl: "https://example.gov/nofo" });

    const describe = report.prompts.find((prompt) => /^Describe the need/u.test(prompt.question));
    expect(describe?.maxWords).toBe(500);
    expect(describe?.evidenceQuote).toContain("Describe the need");
    expect(describe?.sourceUrl).toBe("https://example.gov/nofo");

    const question = report.prompts.find((prompt) => prompt.question.includes("measure outcomes"));
    expect(question?.maxWords).toBe(300);
  });

  it("drops page junk under a criteria heading and reads a point rubric as weights", () => {
    const report = extractSectionRequirements(
      [
        "REVIEW CRITERIA",
        "Nature of the venture (30 points).",
        "Key personnel and qualifications (20 points).",
        "Work plan and budget (20 points).",
        "Priority (10 points).",
        "11 | P a g e",
        "a.",
      ].join("\n"),
    );
    expect(report.criteria.map((item) => item.criterion)).toEqual([
      "Nature of the venture",
      "Key personnel and qualifications",
      "Work plan and budget",
      "Priority",
    ]);
    const weights = report.criteria.map((item) => item.weightPercent ?? 0);
    expect(weights.reduce((sum, value) => sum + value, 0)).toBeGreaterThanOrEqual(99);
    expect(weights[0]).toBeGreaterThan(weights[1] ?? 0);
  });

  it("skips paperwork instructions that the administrative scan already covers", () => {
    const report = extractSectionRequirements(NOTICE);
    expect(report.prompts.some((prompt) => /Grants\.gov/u.test(prompt.question))).toBe(false);
  });

  it("maps required headings to a document with per-section limits", () => {
    const report = extractSectionRequirements(NOTICE);
    const narrative = report.documents.find((doc) => doc.documentType === "project_narrative");
    expect(narrative?.requiredHeadings).toContain("PROJECT NARRATIVE");

    const budget = report.documents.find((doc) => doc.documentType === "budget_justification");
    expect(budget?.wordLimitsPerSection?.["BUDGET JUSTIFICATION"]).toBe(750);
  });

  it("routes reviewer questions to the rubric instead of the application prompts", () => {
    const report = extractSectionRequirements(`REVIEW CRITERIA
Does the project address an important problem or a critical barrier to progress?
How will the aims change the concepts and methods in the field?

PROJECT NARRATIVE
Describe the population you will serve and how they will be recruited.
`);
    expect(report.criteria).toHaveLength(2);
    expect(report.criteria[0]?.criterion).toContain("important problem");
    expect(report.prompts.some((prompt) => /important problem/u.test(prompt.question))).toBe(false);
    expect(
      report.prompts.some((prompt) => /population you will serve/u.test(prompt.question)),
    ).toBe(true);
  });

  it("captures page limits stated next to a prompt", () => {
    const report = extractSectionRequirements(
      `PROJECT NARRATIVE\nDescribe the project plan and timeline. Not to exceed 5 pages.\n`,
    );
    const plan = report.prompts.find((prompt) => /project plan/u.test(prompt.question));
    expect(plan?.maxPages).toBe(5);
  });

  it("keeps narrative prompts that mention timing or equipment, and drops budget-line instructions", () => {
    const report = extractSectionRequirements(`PROJECT NARRATIVE
Include a timeline showing each milestone.
Describe the equipment you will purchase and why.
Include budget support for personnel and travel.
`);
    const questions = report.prompts.map((prompt) => prompt.question.toLowerCase());
    expect(questions.some((question) => /timeline showing/u.test(question))).toBe(true);
    expect(questions.some((question) => /equipment you will purchase/u.test(question))).toBe(true);
    expect(questions.some((question) => /budget support/u.test(question))).toBe(false);
    const budget = extractSectionRequirements(
      "Your budget narrative must describe personnel costs.\n",
    );
    expect(budget.prompts).toHaveLength(0);
  });

  it("never returns duplicates or more prompts than requested", () => {
    const repeated = `${NOTICE}\n${NOTICE}`;
    const report = extractSectionRequirements(repeated, { maxPrompts: 2 });
    expect(report.prompts).toHaveLength(2);
    const keys = report.prompts.map((prompt) => prompt.question.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("table-shaped rubrics", () => {
  it("reads a weight that sits at the end of a table row, not in the sentence", () => {
    const report = extractSectionRequirements(
      [
        "SCORING CRITERIA MAXIMUM SCORE",
        "Describe your project in detail and how it addresses the goals of the grant",
        "- Increases sales of the product.",
        "- Increases market access. 20 points",
        "Describe the budget and how you will fund the private match",
        "- Budget details every cost. 20 points",
        "Describe the timeline for the project",
        "- Work plan is realistic. 15 points",
        "TOTAL 55 POINTS",
      ].join("\n"),
    );
    expect(report.criteria.map((item) => item.criterion)).toEqual([
      "Describe your project in detail and how it addresses the goals of the grant",
      "Describe the budget and how you will fund the private match",
      "Describe the timeline for the project",
    ]);
    const weights = report.criteria.map((item) => item.weightPercent ?? 0);
    expect(weights.reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(weights[0]).toBeGreaterThan(weights[2] ?? 0);
  });

  it("reads a numbered row that states its weight as points possible", () => {
    const report = extractSectionRequirements(
      [
        "SCORING RUBRIC",
        "1 — GRANTSMANSHIP AND CASE FOR SUPPORT: 5 points possible",
        "5",
        "Application is clear, concise and well-composed.",
        "3",
        "Application is clear.",
        "2 — APPLICANT PROFILE: 5 points possible",
        "5",
        "Applicant identifies strategic priorities.",
      ].join("\n"),
    );
    expect(report.criteria.map((item) => item.criterion)).toEqual([
      "GRANTSMANSHIP AND CASE FOR SUPPORT",
      "APPLICANT PROFILE",
    ]);
    expect(report.criteria.map((item) => item.weightPercent)).toEqual([50, 50]);
  });

  it("does not report rejected lines as criteria that were omitted", () => {
    const report = extractSectionRequirements(
      "REVIEW CRITERIA\n11 | P a g e\na.\nNot a scored row\n",
    );
    expect(report.omitted.criteria).toBe(0);
  });
});

describe("real-world reading", () => {
  it("joins a prompt that a PDF wrapped across two lines", () => {
    const report = extractSectionRequirements(
      `PROJECT NARRATIVE\nDescribe any unique traditions, practices, menu items, merchandise, or\nservice offerings the business is known for.\n`,
    );
    expect(report.prompts[0]?.question).toContain(
      "merchandise, or service offerings the business is known for.",
    );
  });

  it("does not turn the funder's FAQ into drafting tasks", () => {
    const report = extractSectionRequirements(
      `Frequently Asked Questions\nWhat is the goal of the Property Investment Grant?\nThe goal of the grant is to improve blighted property.\nHow much funding does the grant provide?\nThe grant covers up to 50% of the total investment.\nHow do I apply for the grant?\nEmail the application to the office.\n`,
    );
    expect(report.prompts).toHaveLength(0);
  });

  it("skips federal paperwork boilerplate and website feedback forms", () => {
    const report = extractSectionRequirements(
      `According to the Paperwork Reduction Act of 1995, an agency may not conduct a collection of information unless it displays a valid OMB control number.\nWhat did you like?\nWhat needs to be improved?\nLeave this field blank\n`,
    );
    expect(report.prompts).toHaveLength(0);
  });

  it("captures narrative labels on a portal application form", () => {
    const report = extractSectionRequirements(
      `Application Form\nBrief Description of Business:\nPlease list the business's owners, officers, and directors:\nBusiness Name:\n`,
    );
    const questions = report.prompts.map((prompt) => prompt.question);
    expect(questions).toContain("Brief Description of Business:");
    expect(questions).toContain("Please list the business's owners, officers, and directors:");
    expect(questions.some((question) => /Business Name/u.test(question))).toBe(false);
  });

  it("keeps a numbered multi-sentence question as one prompt in order", () => {
    const report = extractSectionRequirements(
      [
        "Section A: Business Description",
        "Each question has a 400-word limit.",
        "1. Business Description",
        "In the first sentence, please describe your business. Then elaborate to include the product or service you deliver.",
        "2. Use of Funds",
        "What are the items you will purchase with the grant. Below in Section D, you will upload evidence.",
        "3. Grant request",
        "How much are you requesting?",
      ].join("\n"),
    );
    expect(report.prompts.map((prompt) => prompt.question)).toEqual([
      "In the first sentence, please describe your business. Then elaborate to include the product or service you deliver.",
      "What are the items you will purchase with the grant. Below in Section D, you will upload evidence.",
      "How much are you requesting?",
    ]);
    expect(report.prompts.map((prompt) => prompt.maxWords)).toEqual([400, 400, 400]);
  });

  it("applies a document-wide per-question limit without overriding a prompt's own limit", () => {
    const report = extractSectionRequirements(
      [
        "Section A: Business Description",
        "Each question has a 400-word limit.",
        "1. Business Description",
        "Describe your business and the problem you solve for customers.",
        "2. Grant request",
        "How much are you requesting? (maximum 100 words)",
      ].join("\n"),
    );
    expect(report.prompts.map((prompt) => prompt.maxWords)).toEqual([400, 100]);
  });

  it("gives a prompt the character limit printed in its portal heading", () => {
    const report = extractSectionRequirements(
      `5. ORGANIZATION BACKGROUND* (2,500-character limit, including spaces)\nDescribe your organization's history, mission, and operations.\n`,
    );
    expect(report.prompts[0]?.maxCharacters).toBe(2500);
  });

  it("reads a numbered portal notice and a PDF narrative notice without mixing them", () => {
    const portal = extractSectionRequirements(
      [
        "Section A: Business Description",
        "Each question has a 400-word limit.",
        "1. Business Description",
        "Describe your business and the customers you serve.",
        "2. Use of Funds",
        "How will you use the funds in the first year?",
        "REVIEW CRITERIA",
        "Business case (40 points).",
        "Use of funds (60 points).",
      ].join("\n"),
      { sourceUrl: "https://portal.example/apply" },
    );
    const pdf = extractSectionRequirements(
      [
        "PROJECT NARRATIVE",
        "Statement of Need",
        "Describe the need for the project in the community. Not to exceed 5 pages.",
        "Work Plan",
        "Describe the work plan and milestones. Not to exceed 5 pages.",
        "REVIEW CRITERIA",
        "Statement of need (30 points).",
        "Work plan (70 points).",
      ].join("\n"),
      { sourceUrl: "https://funder.example/nofo.pdf" },
    );

    expect(portal.prompts.map((item) => item.question)).toEqual([
      "Describe your business and the customers you serve.",
      "How will you use the funds in the first year?",
    ]);
    expect(portal.prompts.map((item) => item.maxWords)).toEqual([400, 400]);
    expect(portal.prompts.every((item) => item.sourceUrl === "https://portal.example/apply")).toBe(
      true,
    );
    expect(portal.criteria.map((item) => item.criterion)).toEqual([
      "Business case",
      "Use of funds",
    ]);

    expect(pdf.prompts.map((item) => item.question)).toEqual([
      "Describe the need for the project in the community.",
      "Describe the work plan and milestones.",
    ]);
    expect(pdf.prompts.map((item) => item.maxPages)).toEqual([5, 5]);
    expect(pdf.prompts.every((item) => item.sourceUrl === "https://funder.example/nofo.pdf")).toBe(
      true,
    );
    expect(pdf.criteria.map((item) => item.criterion)).toEqual(["Statement of need", "Work plan"]);
    expect(pdf.prompts.some((item) => /business and the customers/u.test(item.question))).toBe(
      false,
    );
    expect(portal.criteria.some((item) => /Work plan/u.test(item.criterion))).toBe(false);
  });
});

describe("section page limits", () => {
  it("records the page limit stated for a required section", () => {
    const report = extractSectionRequirements(
      `APPENDIX B. TIMELINE
No more than 2 pages.
`,
    );
    const timeline = report.documents.find((doc) =>
      doc.requiredHeadings.includes("APPENDIX B. TIMELINE"),
    );
    expect(timeline?.pageLimitsPerSection?.["APPENDIX B. TIMELINE"]).toBe(2);
  });
});

describe("bulleted narrative requirements", () => {
  it("records a Written Concept Narrative, its page range, and the Introductory Video", () => {
    const report = extractSectionRequirements(
      `Submission Round Requirements
- Written Concept Narrative:
- The narrative is limited to 3-5 pages, double-spaced, utilizing a 12-point font and a 1-inch (2.54 cm) margin.

- Introductory Video:
- The video is strictly limited to 60 seconds.
`,
    );
    const narrative = report.documents.find((doc) => doc.documentType === "project_narrative");

    expect(narrative?.requiredHeadings).toContain("Written Concept Narrative");
    expect(narrative?.pageLimitsPerSection?.["Written Concept Narrative"]).toBe(5);
    expect(
      report.documents.some(
        (doc) =>
          doc.documentType === "video_pitch_script" &&
          doc.requiredHeadings.includes("Introductory Video"),
      ),
    ).toBe(true);
  });
});

describe("page-limit tables", () => {
  const notice = `PROJECT NARRATIVE
Describe the governance structure for the project.

Project Management Plan
A Project Management Plan must be provided as a separate PDF and must not exceed 3 pages.

"CCC Milestone Plan1.pdf", "CCC Milestone Plan 2.pdf", etc.) and must not exceed 5 pages.
`;

  it("joins limits listed away from the heading to the document they name", () => {
    const report = extractSectionRequirements(notice);
    const limits = report.documents.flatMap((doc) =>
      Object.entries(doc.pageLimitsPerSection ?? {}),
    );
    expect(limits).toEqual(
      expect.arrayContaining([
        ["Project Management Plan", 3],
        ["CCC Milestone Plan", 5],
      ]),
    );
    // Attachments belong to the document that gets drafted, not portal answers.
    const narrative = report.documents.find((doc) => doc.documentType === "project_narrative");
    expect(narrative?.pageLimitsPerSection?.["CCC Milestone Plan"]).toBe(5);
  });

  it("gives a prompt the page limit of the section it sits in", () => {
    const report = extractSectionRequirements(notice);
    const prompt = report.prompts.find((item) => /governance structure/u.test(item.question));
    expect(prompt?.maxPages).toBeUndefined();
    const plan = extractSectionRequirements(
      `Project Management Plan\nDescribe the governance structure for the project.\n\nProject Management Plan must not exceed 3 pages.\n`,
    );
    expect(plan.prompts[0]?.maxPages).toBe(3);
  });

  it("does not treat a sentence ending in a colon as a required heading", () => {
    const report = extractSectionRequirements(
      `PROJECT NARRATIVE\nThe letter of intent should be sent to:\nDescribe your project.\n`,
    );
    const headings = report.documents.flatMap((doc) => doc.requiredHeadings);
    expect(headings.some((heading) => /should be sent to/u.test(heading))).toBe(false);
  });
});

describe("limits that name no section", () => {
  it("does not invent a section from a package-wide page limit", () => {
    const report = extractSectionRequirements(
      `PROJECT NARRATIVE\nDescribe the project.\n\nProposals must be no more than 20 pages, single-sided.\n`,
    );
    const headings = report.documents.flatMap((doc) => doc.requiredHeadings);
    expect(headings.some((heading) => /^Proposals$/u.test(heading))).toBe(false);
  });

  it("does not turn a lowercase phrase from a sentence into a section", () => {
    const report = extractSectionRequirements(
      `PROJECT NARRATIVE\nDescribe the project.\n\nRolling audits of the grant must be no more than 5 pages.\n`,
    );
    const headings = report.documents.flatMap((doc) => doc.requiredHeadings);
    expect(headings.some((heading) => /^audits$/u.test(heading))).toBe(false);
    expect(headings.some((heading) => /Rolling audits/u.test(heading))).toBe(false);
  });
});

describe("Official Rules eligibility bullets", () => {
  it("does not turn a truthful-information rule into a written prompt", () => {
    const report = extractSectionRequirements(
      `ELIGIBILITY\n* Have an existing business or a clear business idea.\n* Provide accurate and truthful information in the Application.\n`,
    );
    expect(report.prompts).toEqual([]);
  });
});

describe("placeholder sections", () => {
  it("never invents a section for an unnamed page limit", () => {
    const report = extractSectionRequirements(
      `PROJECT NARRATIVE\nNo more than 12 pages for the Project Narrative.\n`,
    );
    const headings = report.documents.flatMap((doc) => doc.requiredHeadings);
    expect(headings).not.toContain("Document");
    expect(headings.some((heading) => /project narrative/iu.test(heading))).toBe(true);
  });
});

describe("scoring rubric formats", () => {
  const read = (text: string) =>
    extractSectionRequirements(text, { maxPrompts: 5, maxDocuments: 1 }).criteria.map((item) => ({
      criterion: item.criterion,
      weightPercent: item.weightPercent,
    }));

  it("reads a how-we-score bullet list and turns points into shares", () => {
    expect(
      read(
        "How we score your application\n- Business need – 30 points\n- Use of funds – 30 points\n- Community impact – 40 points",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: 30 },
      { criterion: "Community impact", weightPercent: 40 },
    ]);
  });

  it("reads percent tables, bare-number weight tables, leading weights and inline lists", () => {
    expect(
      read(
        "Evaluation Criteria\nCriteria | Weight\nBusiness need | 30%\nUse of funds | 30%\nCommunity impact | 40%",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: 30 },
      { criterion: "Community impact", weightPercent: 40 },
    ]);
    expect(
      read(
        "Evaluation Criteria\nCriteria | Weight (%)\nBusiness need | 30\nUse of funds | 30\nCommunity impact | 40",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: 30 },
      { criterion: "Community impact", weightPercent: 40 },
    ]);
    expect(
      read(
        "Evaluation criteria\n30 points Business need\n30 points Use of funds\n40 points Community impact",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: 30 },
      { criterion: "Community impact", weightPercent: 40 },
    ]);
    expect(
      read(
        "Scoring Rubric: Business need (30 points), Financial plan (30 points), Impact (40 points)",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Financial plan", weightPercent: 30 },
      { criterion: "Impact", weightPercent: 40 },
    ]);
    expect(
      read("Reviewers score: 30% community impact, 30% business need, 40% financial plan"),
    ).toEqual([
      { criterion: "community impact", weightPercent: 30 },
      { criterion: "business need", weightPercent: 30 },
      { criterion: "financial plan", weightPercent: 40 },
    ]);
  });

  it("keeps a partial point rubric partial when a stated total is larger", () => {
    expect(
      read(
        "Review Criteria\nTotal possible points: 100\n1. Business need (30 points)\n2. Use of funds (20 points)",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: 20 },
    ]);
  });

  it("reads mixed percent and point rows only when they add up to 100", () => {
    expect(
      read("Review criteria\nBusiness need: 30%\nUse of funds — 30 points\nCommunity impact | 40%"),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: 30 },
      { criterion: "Community impact", weightPercent: 40 },
    ]);
    expect(
      read("Review criteria\nBusiness need: 30%\nUse of funds — 20 points\nCommunity impact | 40%"),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: undefined },
      { criterion: "Community impact", weightPercent: 40 },
    ]);
  });

  it("keeps short criterion names instead of dropping or renormalizing them", () => {
    expect(read("Review criteria\nTeam 20%\nPlan 30%\nNeed 50%")).toEqual([
      { criterion: "Team", weightPercent: 20 },
      { criterion: "Plan", weightPercent: 30 },
      { criterion: "Need", weightPercent: 50 },
    ]);
    expect(read("Review criteria\nTeam | 20%\nPlan | 30%\nNeed | 50%")).toEqual([
      { criterion: "Team", weightPercent: 20 },
      { criterion: "Plan", weightPercent: 30 },
      { criterion: "Need", weightPercent: 50 },
    ]);
  });

  it("does not use the review heading as the first criterion", () => {
    expect(
      read(
        "Review criteria\nDescribe your market opportunity. 25 points\nTeam 25 points\nNeed 50 points",
      ),
    ).toEqual([
      { criterion: "Describe your market opportunity", weightPercent: 25 },
      { criterion: "Team", weightPercent: 25 },
      { criterion: "Need", weightPercent: 50 },
    ]);
    expect(
      read(
        "Review criteria\nHow well does the project serve the community? (25 points)\nDoes the plan show a clear budget? (25 points)\nTeam 50 points",
      ),
    ).toEqual([
      { criterion: "How well does the project serve the community?", weightPercent: 25 },
      { criterion: "Does the plan show a clear budget?", weightPercent: 25 },
      { criterion: "Team", weightPercent: 50 },
    ]);
  });

  it("reads a weight inside a rubric bullet before its explanation", () => {
    expect(
      read(
        "How we score applications\n- Business need — 30 points. Reviewers look for a clear market.\n- Use of funds — 30 points.\n- Impact — 40 points.",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Use of funds", weightPercent: 30 },
      { criterion: "Impact", weightPercent: 40 },
    ]);
  });

  it("keeps unweighted review questions under a mixed-case heading", () => {
    expect(
      read(
        "Review criteria\nHow well does the project serve the community?\nDoes the plan show a clear budget?",
      ),
    ).toEqual([
      { criterion: "How well does the project serve the community?", weightPercent: undefined },
      { criterion: "Does the plan show a clear budget?", weightPercent: undefined },
    ]);
  });

  it("reads multi-column pipe tables and slash tables without leaking weights into names", () => {
    expect(
      read("Review criteria\nBusiness need | 30% | 30 points\nImpact | 70% | 70 points"),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Impact", weightPercent: 70 },
    ]);
    expect(read("Review criteria\nBusiness need / Impact / Team — 30 / 30 / 40 points")).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Impact", weightPercent: 30 },
      { criterion: "Team", weightPercent: 40 },
    ]);
  });

  it("keeps unweighted criteria under rating headings and skips budget slash splits", () => {
    expect(read("Assessment criteria\n- Business need\n- Impact\n- Team")).toEqual([
      { criterion: "Business need", weightPercent: undefined },
      { criterion: "Impact", weightPercent: undefined },
      { criterion: "Team", weightPercent: undefined },
    ]);
    expect(read("Scoring criteria\nBusiness need\nImpact")).toEqual([
      { criterion: "Business need", weightPercent: undefined },
      { criterion: "Impact", weightPercent: undefined },
    ]);
    expect(
      read(
        "Budget breakdown\nPersonnel / Travel — 50 / 50%\nCost share: equipment / staff — 50 / 50%",
      ),
    ).toEqual([]);
  });

  it("reads a weight followed by a dash explanation", () => {
    expect(
      read(
        "Review criteria\n1. Business need — 30 points — reviewers check market fit.\n2. Impact — 70 points — reviewers check reach.",
      ),
    ).toEqual([
      { criterion: "Business need", weightPercent: 30 },
      { criterion: "Impact", weightPercent: 70 },
    ]);
  });

  it("does not turn budget percentages or ordinary prose into a rubric", () => {
    expect(
      read(
        "Budget breakdown\nPersonnel 40%, supplies 30%, marketing 30%.\nAwards cover 50% of costs, up to $10,000, and 30% of training.",
      ),
    ).toEqual([]);
  });

  it("reads a PDF rubric table with wrapped labels, prose cells and a page reference", () => {
    expect(
      read(
        [
          "ASSESSMENT",
          "CRITERIA",
          "Eligible applications will be reviewed against the weighted assessment criteria outlined below.",
          "CRITERIA CONSIDERATION WEIGHTING",
          "Business",
          "proposal",
          "Does the business clearly outline its core purpose with a realistic proposal and an innovative solution?",
          "20%",
          "Strategic",
          "alignment",
          "Does the business clearly demonstrate alignment with the City's strategic direction. 20%",
          "Stream specific Refer to page 11 20%",
          "TOTAL 100%",
        ].join("\n"),
      ),
    ).toEqual([
      { criterion: "Business proposal", weightPercent: 20 },
      { criterion: "Strategic alignment", weightPercent: 20 },
      { criterion: "Stream specific", weightPercent: 20 },
    ]);
  });

  it("reads a PDF rubric table with own-line weights and skips bonus points", () => {
    expect(
      read(
        [
          "Direct Grant Scoring Rubric",
          "Category Possible Points",
          "Clearly defined and focused project goals, timelines, and",
          "benchmarks. 15",
          "The overall impact of the project drives stabilization or increases",
          "revenue. (impacts the business’s ability to grow its customer base, or better sustains the business in some",
          "way).",
          "30",
          "The proposed project is sound, sufficiently detailed, and",
          "realistically achievable before September 30, 2026.",
          "Up to 10 pts for sound and",
          "sufficiently detailed project and up",
          "to 10 pts for achievable by",
          "9/30/2026. Up to 20 pts total.",
          "The business has adapted or attempted to adapt to adverse",
          "economic impacts/circumstances; OR the requested project is a",
          "way to adapt. (e.g. introduce new products and/or services,",
          "adapt existing product or service offerings, automate business",
          "processes, or improve efficiency of staffing or processes to",
          "maintain or increase revenue.",
          "If no attempt to adapt, 0 pts. Up to",
          "10 pts total if has adapted, or if",
          "project is a way to adapt.",
          "Total Rubric Points Score: ___/65",
          "Bonus Points",
          "Category Possible Points",
          "6",
          "Is the business SEDI-owned? Owner self-certifies access to credit is diminished.",
          "If yes, 1 point for each of the 7",
          "listed circumstances that",
          "apply.",
          "Total Bonus Points: ___/7",
        ].join("\n"),
      ),
    ).toEqual([
      {
        criterion: "Clearly defined and focused project goals, timelines, and benchmarks",
        weightPercent: 20,
      },
      {
        criterion: "The overall impact of the project drives stabilization or increases revenue",
        weightPercent: 40,
      },
      {
        criterion:
          "The proposed project is sound, sufficiently detailed, and realistically achievable before September 30, 2026",
        weightPercent: 27,
      },
      {
        criterion:
          "The business has adapted or attempted to adapt to adverse economic impacts/circumstances; OR the requested project is a way to adapt",
        weightPercent: 13,
      },
    ]);
  });

  it("does not read a table-of-contents page list as a rubric", () => {
    expect(
      read(
        [
          "Contents",
          "Assessment criteria 10",
          "Key performance measures 12",
          "Application process 13",
          "Funding agreements 15",
          "Support and assistance 16",
          "Child safe standards 16",
        ].join("\n"),
      ),
    ).toEqual([]);
  });
});

describe("scan limits", () => {
  it("counts questions over the scan limit instead of dropping them silently", () => {
    const notice = Array.from(
      { length: 5 },
      (_, index) =>
        `Describe your project for community group ${index + 1} and explain who benefits from the work.`,
    ).join("\n");
    const report = extractSectionRequirements(notice, { maxPrompts: 2 });

    expect(report.prompts).toHaveLength(2);
    expect(report.omitted.prompts).toBe(3);
  });

  it("counts criteria over the 150-row scan limit", () => {
    const criteria = Array.from(
      { length: 155 },
      (_, index) => `Scored subject ${index + 1} (1 point).`,
    ).join("\n");
    const report = extractSectionRequirements(`REVIEW CRITERIA\n${criteria}`);

    expect(report.criteria).toHaveLength(150);
    expect(report.omitted.criteria).toBe(5);
  });
});
