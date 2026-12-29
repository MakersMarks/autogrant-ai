import { describe, expect, it } from "vitest";
import {
  allocatePlaybookSpaceBudget,
  buildGrantPlaybook,
  complianceCrosswalk,
  evaluateGrantPlaybook,
  extractCharacterCountMode,
  extractFileNamingRule,
  extractUnallowableCosts,
  safeUploadFileName,
  uploadLeadTime,
} from "@/lib/grants/grant-playbook";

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

  it("crosswalks each prompt to the rubric criteria that grade it", () => {
    const result = complianceCrosswalk(
      [
        {
          question: "Describe your community impact and how you will measure outcomes.",
          evidenceQuote: "Describe your community impact and how you will measure outcomes.",
        },
        { question: "List your team members and their roles.", evidenceQuote: "List your team." },
      ],
      [
        {
          criterion: "Community impact with census-tract poverty rates and a verified partner",
          evidenceQuote: "20 points",
          weightPercent: 20,
        },
        {
          criterion: "Measurable outcomes from the project",
          evidenceQuote: "15 points",
          weightPercent: 15,
        },
        {
          criterion: "Qualified team members with clear roles",
          evidenceQuote: "10 points",
          weightPercent: 10,
        },
        {
          criterion: "Independent financial audit history",
          evidenceQuote: "5 points",
          weightPercent: 5,
        },
      ],
    );
    expect(result.matched[0]?.map((item) => item.criterion)).toEqual([
      "Community impact with census-tract poverty rates and a verified partner",
      "Measurable outcomes from the project",
    ]);
    expect(result.matched[0]?.[0]?.weightPercent).toBe(20);
    expect(result.matched[1]?.map((item) => item.criterion)).toEqual([
      "Qualified team members with clear roles",
    ]);
    expect(result.unmatchedCriteria).toEqual(["Independent financial audit history"]);
  });

  it("splits a stated word or page limit across prompts by rubric weight in the playbook", () => {
    const plan = buildGrantPlaybook({
      grantId: "weighted",
      title: "Weighted Grant",
      bom: {
        grantId: "weighted",
        grantTitle: "Weighted Grant",
        extractionStatus: "full",
        formatting: { wordCountLimit: 2500, submissionMedium: "pdf_upload" },
        extractedPrompts: [
          { question: "Describe technical approach.", evidenceQuote: "Describe technical approach." },
          { question: "Describe community need.", evidenceQuote: "Describe community need." },
          { question: "Describe team capacity.", evidenceQuote: "Describe team capacity." },
          {
            question: "Describe the budget narrative.",
            evidenceQuote: "Describe the budget narrative.",
          },
        ],
        rubricCriteria: [
          { criterion: "Technical approach", evidenceQuote: "40%", weightPercent: 40 },
          { criterion: "Community need", evidenceQuote: "30%", weightPercent: 30 },
          { criterion: "Team capacity", evidenceQuote: "20%", weightPercent: 20 },
          { criterion: "Budget narrative", evidenceQuote: "10%", weightPercent: 10 },
        ],
        aiDraftableDocuments: [],
        userRequiredEvidence: [],
      },
    });
    expect(plan.spaceBudget?.basis).toBe("stated_words");
    expect(plan.spaceBudget?.totalWords).toBe(2500);
    expect(plan.spaceBudget?.sections.map((section) => section.targetWords)).toEqual([
      1000, 750, 500, 250,
    ]);
    expect(plan.questions.map((question) => question.targetWords)).toEqual([1000, 750, 500, 250]);
    expect(plan.questions[0]?.targetSharePercent).toBe(40);
    expect(plan.questions[0]?.matchedCriteria?.[0]?.criterion).toBe("Technical approach");
  });

  it("makes no space budget when the notice states no whole word or page limit", () => {
    const budget = allocatePlaybookSpaceBudget({
      questions: [{ question: "Describe your plan." }],
      criteria: [{ criterion: "Plan quality", evidenceQuote: "20 points", weightPercent: 100 }],
      formatting: {},
    });
    expect(budget).toBeUndefined();
  });

  it("reads the notice's own unallowable costs list", () => {
    const found = extractUnallowableCosts(
      "Grant funds may not be used for debt refinancing, alcohol, lobbying, or owner draws.",
    );
    expect(found?.items).toEqual(["debt refinancing", "alcohol", "lobbying", "owner draws"]);
    expect(found?.evidenceQuote).toMatch(/may not be used/);
    const lettered = extractUnallowableCosts(
      "Grant funds may not be used for: (a) debt refinancing; (b) alcohol; (c) lobbying.",
    );
    expect(lettered?.items).toEqual(["debt refinancing", "alcohol", "lobbying"]);
    expect(
      extractUnallowableCosts("Eligible businesses may use funds for equipment and rent."),
    ).toBeUndefined();
  });

  it("reads the notice's file naming rule and builds a safe file name", () => {
    const naming = extractFileNamingRule(
      "File names may use only letters, numbers and underscores, with no spaces or special characters.",
    );
    expect(naming?.rule).toMatch(/File names/);
    expect(naming?.allowed).toMatch(/underscores/);
    expect(naming?.separator).toBe("_");
    expect(safeUploadFileName("Letter of Commitment & MOU", 1)).toBe(
      "Attachment2_Letter_of_Commitment_MOU.pdf",
    );
    const named = extractFileNamingRule("Files must be named Attachment1_ProjectNarrative.pdf.");
    expect(named?.example).toBe("Attachment1_ProjectNarrative.pdf");
    expect(named?.separator).toBe("_");
    expect(extractFileNamingRule("Submit a PDF in the portal.")).toBeUndefined();
  });

  it("states whether a character cap counts spaces and never assumes it excludes them", () => {
    expect(extractCharacterCountMode("Limit: 500 characters including spaces.")).toBe(
      "including_spaces",
    );
    expect(extractCharacterCountMode("250 words, excluding spaces.")).toBe("excluding_spaces");
    expect(extractCharacterCountMode("Spaces count toward the limit.")).toBe("including_spaces");
    expect(extractCharacterCountMode("Describe your project in 500 characters.")).toBe(
      "not_stated",
    );
  });

  it("sorts required uploads into immediate and long-lead items", () => {
    expect(uploadLeadTime("Letter of Commitment from anchor partner").leadTime).toBe("long_lead");
    expect(uploadLeadTime("Vendor quote for commercial oven").leadTime).toBe("long_lead");
    expect(uploadLeadTime("W-9").leadTime).toBe("immediate");
    const plan = buildGrantPlaybook({
      grantId: "uploads",
      title: "Uploads",
      today: "2026-12-20",
      deadline: "2027-03-15",
      adminItems: [
        {
          id: "a",
          category: "attachment",
          label: "Required document: W-9",
          requirement: "Submit the W-9.",
          evidenceQuote: "Submit the W-9.",
        },
        {
          id: "b",
          category: "attachment",
          label: "Required document: Letter of Commitment",
          requirement: "Submit a letter of commitment from your partner.",
          evidenceQuote: "Submit a letter of commitment from your partner.",
        },
      ],
      section: { prompts: [], criteria: [], documents: [] },
    });
    const letter = plan.uploads.find((upload) => /Letter of Commitment/u.test(upload.name));
    expect(letter?.leadTime).toBe("long_lead");
    expect(letter?.safeFileName).toMatch(/^Attachment\d+_Letter_of_Commitment\.pdf$/u);
    const step = plan.steps.find((item) => /Letter of Commitment/u.test(item.label));
    expect(step?.label).toMatch(/^Request /u);
  });

  it("adds the documents the grant's own page asks for and merges repeats", () => {
    const plan = buildGrantPlaybook({
      grantId: "page-docs",
      title: "Page Documents",
      today: "2026-12-20",
      deadline: "2027-03-15",
      adminItems: [
        {
          id: "a",
          category: "attachment",
          label: "Required document: W-9",
          requirement: "Submit the W-9.",
          evidenceQuote: "Submit the W-9.",
        },
      ],
      requiredDocuments: [
        "business_plan",
        "Copy of your W-9",
        "Certificate of insurance",
        "Copy of the lease",
        "EIN letter",
      ],
      section: { prompts: [], criteria: [], documents: [] },
    });
    expect(plan.uploads.map((upload) => upload.name)).toEqual([
      "W-9",
      "Business plan",
      "Certificate of insurance",
      "Copy of the lease",
      "EIN letter",
    ]);
    expect(plan.uploads.every((upload) => upload.mandatory)).toBe(true);
    expect(plan.uploads.find((upload) => upload.name === "Certificate of insurance")?.leadTime).toBe(
      "long_lead",
    );
    expect(plan.uploads.find((upload) => upload.name === "Copy of the lease")?.leadTime).toBe(
      "long_lead",
    );
    expect(plan.uploads.find((upload) => upload.name === "Business plan")?.leadTime).toBe(
      "immediate",
    );
  });

  it("keeps reviewer instructions written beside a criterion", () => {
    const plan = buildGrantPlaybook({
      grantId: "instructions",
      title: "Instructions",
      today: "2026-12-20",
      section: {
        prompts: [],
        documents: [],
        criteria: [
          {
            criterion: "Community need",
            weightPercent: 20,
            evidenceQuote:
              "Community need (20 points). Reviewers score local data from a named source.",
          },
          {
            criterion: "Budget clarity",
            weightPercent: 30,
            evidenceQuote: "Budget clarity: 30 points",
          },
        ],
      },
    });
    expect(plan.criteria[0]?.reviewerInstructions).toBe(
      "Reviewers score local data from a named source",
    );
    expect(plan.criteria[1]?.reviewerInstructions).toBeUndefined();
  });

  it("reads reviewer instructions from the notice text near a criterion", () => {
    const plan = buildGrantPlaybook({
      grantId: "notice-instructions",
      title: "Notice Instructions",
      today: "2026-12-20",
      noticeText:
        "Scoring rubric. Community need (20 points). Reviewers score local data from a named source.",
      section: {
        prompts: [],
        documents: [],
        criteria: [
          {
            criterion: "Community need",
            weightPercent: 20,
            evidenceQuote: "Community need (20 points)",
          },
        ],
      },
    });
    expect(plan.criteria[0]?.reviewerInstructions).toBe(
      "Reviewers score local data from a named source",
    );
  });

  it("does not promote a low-weight criterion for an appendix instruction", () => {
    const plan = buildGrantPlaybook({
      grantId: "low-weight",
      title: "Low Weight",
      today: "2026-12-20",
      noticeText: "Budget (10 points). Include a budget table in the appendix.",
      section: {
        prompts: [],
        documents: [],
        criteria: [
          { criterion: "Budget", weightPercent: 10, evidenceQuote: "Budget (10 points)" },
        ],
      },
    });
    expect(plan.criteria[0]?.reviewerInstructions).toBeUndefined();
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
