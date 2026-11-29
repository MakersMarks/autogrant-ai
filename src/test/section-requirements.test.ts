import { describe, expect, it } from "vitest";
import { extractSectionRequirements, findLimitsInText } from "@/lib/grants/section-requirements";

const NOTICE = `PROJECT NARRATIVE
Describe the need for your project and the population you serve. No more than 500 words.
How will you measure outcomes for participants? (maximum 300 words)

BUDGET JUSTIFICATION
Provide a line-item budget narrative. Limit 750 words.

HOW TO APPLY
Applications must be submitted through Grants.gov by March 3, 2027.
`;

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

describe("extractSectionRequirements", () => {
  it("finds question and imperative prompts with their stated limits", () => {
    const report = extractSectionRequirements(NOTICE, { sourceUrl: "https://example.gov/nofo" });

    const describe = report.prompts.find((prompt) => /^Describe the need/u.test(prompt.question));
    expect(describe?.maxWords).toBe(500);
    expect(describe?.evidenceQuote).toContain("Describe the need");
    expect(describe?.sourceUrl).toBe("https://example.gov/nofo");

    const question = report.prompts.find((prompt) => prompt.question.includes("measure outcomes"));
    expect(question?.maxWords).toBe(300);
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
