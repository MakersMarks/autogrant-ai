import { describe, expect, it } from "vitest";
import { buildGrantPlaybook, evaluateGrantPlaybook } from "@/lib/grants/grant-playbook";

describe("per-grant application playbook", () => {
  it("builds the written documents, uploads and steps from a notice with questions", () => {
    const plan = buildGrantPlaybook({
      grantId: "grant-a",
      title: "Grant A",
      deadline: "2027-03-15",
      today: "2026-12-20",
      noticeText:
        "Submit the W-9 and SF-424 in the portal. This program requires a 20% cost share.",
      section: {
        prompts: [
          {
            question: "Describe your business",
            evidenceQuote: "Describe your business.",
            maxWords: 150,
          },
          {
            question: "Explain how you will use the funds",
            evidenceQuote: "Explain how you will use the funds.",
            maxWords: 250,
          },
        ],
        criteria: [
          {
            criterion: "Business viability",
            evidenceQuote: "Business viability: 40 points",
          },
        ],
        documents: [],
      },
      adminItems: [
        {
          id: "attachment-w9",
          category: "attachment",
          label: "Required document: W-9",
          requirement: "Submit the W-9.",
          evidenceQuote: "Submit the W-9.",
          offset: 0,
        },
        {
          id: "attachment-ein",
          category: "attachment",
          label: "Required document: EIN",
          requirement: "Provide an EIN.",
          evidenceQuote: "Provide an EIN.",
          offset: 1,
        },
        {
          id: "budget-match",
          category: "budget",
          label: "Cost share / matching funds",
          requirement: "This program requires a 20% cost share.",
          evidenceQuote: "This program requires a 20% cost share.",
          offset: 2,
        },
      ],
    });

    expect(plan.documents).toHaveLength(1);
    expect(plan.documents[0]?.type).toBe("funder_requested");
    expect(plan.documents[0]?.assumed).toBe(false);
    expect(plan.documents[0]?.headings).toEqual([
      "Describe your business",
      "Explain how you will use the funds",
    ]);
    expect(plan.documents[0]?.wordLimits["Explain how you will use the funds"]).toBe(250);
    expect(plan.uploads.map((upload) => upload.name)).toEqual(["W-9"]);
    expect(plan.steps.some((step) => step.key === "form:w9")).toBe(true);
    expect(plan.steps.some((step) => step.key === "form:sf424")).toBe(true);
    expect(plan.steps.some((step) => step.key === "evidence:match")).toBe(true);
    expect(plan.steps.some((step) => step.key.startsWith("document:"))).toBe(true);
    expect(plan.steps.some((step) => step.label.includes("Application questions from the notice"))).toBe(
      true,
    );
    expect(plan.rules.some((rule) => rule.category === "budget")).toBe(true);
  });

  it("follows a different notice with its own headings and no borrowed uploads", () => {
    const plan = buildGrantPlaybook({
      grantId: "grant-b",
      title: "Grant B",
      today: "2026-12-20",
      noticeText: "Submit through the state portal. No cost share required.",
      section: {
        prompts: [],
        criteria: [],
        documents: [
          {
            documentType: "project_narrative",
            requiredHeadings: ["Statement of Need", "Project Design", "Evaluation Plan"],
            wordLimitsPerSection: { "Statement of Need": 500 },
          },
          {
            documentType: "budget_justification",
            requiredHeadings: ["Budget Narrative"],
          },
        ],
      },
      adminItems: [
        {
          id: "length-pages",
          category: "length",
          label: "Page limit: 10 pages",
          requirement: "The narrative may not exceed 10 pages.",
          evidenceQuote: "The narrative may not exceed 10 pages.",
          offset: 0,
        },
        {
          id: "format-font",
          category: "format",
          label: "Required font: Arial",
          requirement: "Use Arial 11 point.",
          evidenceQuote: "Use Arial 11 point.",
          offset: 1,
        },
      ],
    });

    expect(plan.documents.map((document) => document.type)).toEqual([
      "institutional",
      "budget_justification",
    ]);
    expect(plan.documents[0]?.headings).toEqual([
      "Statement of Need",
      "Project Design",
      "Evaluation Plan",
    ]);
    expect(plan.documents[0]?.wordLimits["Statement of Need"]).toBe(500);
    expect(plan.uploads).toEqual([]);
    expect(plan.steps.some((step) => step.key === "form:w9")).toBe(false);
    expect(plan.steps.some((step) => step.key === "evidence:match")).toBe(false);
    expect(plan.steps.some((step) => step.key === "budget:main")).toBe(true);
    expect(plan.steps.filter((step) => step.key.startsWith("document:"))).toHaveLength(2);
    expect(plan.rules.map((rule) => rule.category)).toEqual(["length", "format"]);
  });

  it("turns the notice's own eligibility limits into verdict blockers and cautions", () => {
    const plan = buildGrantPlaybook({
      grantId: "job-creation",
      title: "Job Creation Fund",
      noticeText:
        "Businesses engaged in an eligible business activity (manufacturing, warehouse, distribution, information technology, finance, insurance, or professional or technical services). Invest at least $500,000 in real property. Create at least 10 (5 for Targeted Populations) new permanent full-time equivalent jobs. Annual revenue must be $5 million or less. Existing business only. A prior federal award is required. An EIN is required. Cost share: 20% match. Provide a verified business checking account and submit the W-9.",
      adminItems: [
        {
          id: "attachment-w9",
          category: "attachment",
          label: "Required document: W-9",
          requirement: "Submit the W-9.",
          evidenceQuote: "Submit the W-9.",
          offset: 0,
        },
      ],
    });
    const result = evaluateGrantPlaybook(plan, {
      industry: "Auto repair",
      fundingGoal: 30000,
      annualRevenue: 6_000_000,
      lifecycleStage: "Idea / Pre-Launch Founder",
      hasEin: false,
      hasUei: false,
      hasPriorFederalAward: false,
      evidenceNames: [],
    });
    expect(plan.constraints.minInvestment?.amount).toBe(500_000);
    expect(plan.constraints.minJobs?.jobs).toBe(10);
    expect(plan.constraints.maxRevenue?.amount).toBe(5_000_000);
    expect(result.blockers.join(" ")).toMatch(/eligible activities|manufacturing/);
    expect(result.blockers.join(" ")).toMatch(/\$500,000/);
    expect(result.blockers.join(" ")).toMatch(/revenue/i);
    expect(result.blockers.join(" ")).toMatch(/existing operating business/i);
    expect(result.blockers.join(" ")).toMatch(/prior federal award/i);
    expect(result.blockers.join(" ")).toMatch(/EIN/);
    expect(result.cautions.join(" ")).toMatch(/10 new jobs/i);
    expect(result.cautions.join(" ")).toMatch(/Cost share/i);
    expect(result.cautions.join(" ")).toMatch(/checking account/i);
    expect(result.missingUploads).toContain("W-9");
  });

  it("does not block a matching profile and treats no cost share as no cost share", () => {
    const plan = buildGrantPlaybook({
      grantId: "manufacturing",
      title: "Manufacturing Grant",
      noticeText:
        "Eligible business activities (manufacturing, warehouse, distribution). Invest at least $50,000. Create at least 2 new jobs. No cost share required.",
    });
    const result = evaluateGrantPlaybook(plan, {
      industry: "Manufacturing",
      fundingGoal: 100000,
      lifecycleStage: "Established business, 3 years",
      employeeCount: 4,
      evidenceNames: [],
    });
    expect(result.blockers).toEqual([]);
    expect(result.cautions.join(" ")).not.toMatch(/Cost share/i);
    expect(plan.steps.some((step) => step.key === "evidence:match")).toBe(false);
  });

  it("invents no standard documents when the notice gave no application structure", () => {
    const plan = buildGrantPlaybook({
      grantId: "grant-empty",
      title: "Grant Empty",
      today: "2026-12-20",
      section: { prompts: [], criteria: [], documents: [] },
      adminItems: [],
    });
    expect(plan.documents).toEqual([]);
    expect(plan.uploads).toEqual([]);
    expect(plan.steps.map((step) => step.key)).toEqual(["submit:portal"]);
    expect(plan.rules).toEqual([]);
  });
});
