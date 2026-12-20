import { describe, expect, it } from "vitest";
import {
  assertRequirementsForGrant,
  carrySavedSummary,
  grantRequirementBOMSchema,
  mergeRequirementBOMs,
  type GrantRequirementBOM,
} from "@/lib/ai/rfp-parser";

const base = {
  grantId: "grant-1",
  grantTitle: "Community Business Grant",
  aiDraftableDocuments: [],
  userRequiredEvidence: [],
} satisfies Omit<GrantRequirementBOM, "formatting"> & {
  formatting?: GrantRequirementBOM["formatting"];
};

const first: GrantRequirementBOM = {
  ...base,
  extractionStatus: "full",
  formatting: {
    submissionMedium: "portal_text_fields",
    pageLimit: 10,
    evidenceQuote: "The narrative must be no more than 10 pages.",
  },
  extractedPrompts: [
    {
      question: "Describe your business.",
      evidenceQuote: "Describe your business in the space provided.",
      maxWords: 250,
    },
    {
      question: "How will you use the funds?",
      evidenceQuote: "How will you use the funds?",
    },
  ],
  rubricCriteria: [
    { criterion: "Community impact", evidenceQuote: "Community impact (40%)", weightPercent: 40 },
  ],
};

const second: GrantRequirementBOM = {
  ...base,
  extractionStatus: "partial",
  formatting: {
    submissionMedium: "pdf_upload",
    pageLimit: 12,
    wordCountLimit: 5000,
    fontFamilyRequired: "Times New Roman",
    evidenceQuote: "Upload a PDF of no more than 12 pages in Times New Roman.",
  },
  extractedPrompts: [
    {
      question: "Describe your business.",
      evidenceQuote: "Describe your business in the space provided.",
    },
  ],
  rubricCriteria: [
    { criterion: "Feasibility", evidenceQuote: "Feasibility (30%)", weightPercent: 30 },
  ],
  extractionNotes: [
    "2 extracted item(s) were omitted because their supporting quote could not be verified in the fetched source text.",
  ],
};

describe("mergeRequirementBOMs", () => {
  const merged = mergeRequirementBOMs({
    grantId: "grant-1",
    grantTitle: "Community Business Grant",
    parts: [first, second],
    administrativeRequirements: [
      {
        id: "deadline-1",
        category: "deadline",
        label: "Submission deadline",
        requirement: "Applications are due March 15, 2027.",
        evidenceQuote: "Applications are due March 15, 2027.",
        offset: 10,
      },
    ],
    coverage: {
      documents: 2,
      characters: 180_000,
      sections: 42,
      chunks: 9,
      aiChunks: 8,
      fullyRead: true,
      truncatedCharacters: 0,
      notes: [],
    },
    sourceDocuments: [
      { label: "NOFO", url: "https://example.gov/nofo", kind: "pdf", characters: 170_000 },
      { label: "FAQs", kind: "html", characters: 10_000 },
    ],
  });

  it("deduplicates prompts and criteria across sections", () => {
    expect(merged.extractedPrompts).toHaveLength(2);
    expect(merged.rubricCriteria).toHaveLength(2);
    expect(merged.rubricCriteria?.map((item) => item.criterion)).toEqual([
      "Community impact",
      "Feasibility",
    ]);
  });

  it("keeps one row per rubric subject and leaves bonus points out of the percentage total", () => {
    const result = mergeRequirementBOMs({
      grantId: "grant-1",
      grantTitle: "Community Business Grant",
      parts: [
        {
          ...base,
          extractionStatus: "full",
          formatting: { submissionMedium: "portal_text_fields" },
          rubricCriteria: [
            {
              criterion: "Clarity of business idea",
              evidenceQuote: "Clarity of business idea — 3 points",
              weightPercent: 30,
            },
          ],
          userRequiredEvidence: [
            {
              evidenceId: "checking",
              name: "Verified business checking account",
              category: "financial",
              isMandatory: true,
              reason: "Winner must verify a business checking account.",
              evidenceQuote: "Winner must verify a business checking account.",
              autoMatchVaultTag: "bank_statement",
            },
          ],
        },
        {
          ...base,
          extractionStatus: "full",
          formatting: { submissionMedium: "portal_text_fields" },
          rubricCriteria: [
            {
              criterion: "Clarity of Business Idea",
              evidenceQuote: "Clarity of Business Idea (3 points)",
              weightPercent: 3,
            },
            {
              criterion: "Extra Credit (Bonus Points)",
              evidenceQuote: "Join Business Freedom Club for 2 bonus points.",
              weightPercent: 2,
            },
          ],
          userRequiredEvidence: [
            {
              evidenceId: "checking-2",
              name: "Verification of a business checking account",
              category: "financial",
              isMandatory: true,
              reason: "Selected winner must provide verification.",
              evidenceQuote: "Selected winner must provide verification.",
              autoMatchVaultTag: "bank_statement",
            },
          ],
        },
      ],
    });
    expect(result.rubricCriteria).toHaveLength(2);
    expect(
      result.rubricCriteria?.find((item) => /^clarity of business idea$/iu.test(item.criterion))
        ?.weightPercent,
    ).toBe(30);
    expect(
      result.rubricCriteria?.find((item) => /extra credit/iu.test(item.criterion))?.weightPercent,
    ).toBeUndefined();
    expect(result.userRequiredEvidence).toHaveLength(1);
  });

  it("drops profile and choice fields from form text and AI output", () => {
    const formFields = [
      "First Name",
      "IG Handle",
      "What Year Was Your Business Established? (If Applicable)",
      "What City Do You Currently Reside In?",
      "What Is Your Current Monthly Revenue?",
      "Which Of The Below Describes You Best?",
      "How Did You Hear About The Legacy Grant?",
      "Select Your Business Industry:",
    ];
    const merged = mergeRequirementBOMs({
      grantId: "grant-1",
      grantTitle: "Community Business Grant",
      parts: [
        {
          ...base,
          formatting: { submissionMedium: "portal_text_fields" },
          extractedPrompts: [
            ...formFields.map((question) => ({ question, evidenceQuote: question })),
            {
              question: "What Will You Use This Grant For?",
              evidenceQuote: "What Will You Use This Grant For?",
            },
            {
              question: "Describe the customers you serve and where they live.",
              evidenceQuote: "Describe the customers you serve and where they live.",
            },
          ],
        },
      ],
    });
    expect(merged.extractedPrompts?.map((item) => item.question)).toEqual([
      "What Will You Use This Grant For?",
      "Describe the customers you serve and where they live.",
    ]);
  });

  it("merges the same question from two sources and keeps its stated limit", () => {
    const mergedPrompt = mergeRequirementBOMs({
      grantId: "grant-1",
      grantTitle: "Community Business Grant",
      parts: [
        {
          ...base,
          formatting: { submissionMedium: "pdf_upload" },
          extractedPrompts: [
            {
              question: "Provide a concise overview of the proposed project, including:",
              evidenceQuote: "Provide a concise overview of the proposed project, including:",
              maxPages: 1,
            },
          ],
        },
        {
          ...base,
          formatting: { submissionMedium: "pdf_upload" },
          extractedPrompts: [
            {
              question:
                "Provide a concise overview of the proposed project, including: • Company name and location • Summary of the innovation • Expected outcomes",
              evidenceQuote:
                "Provide a concise overview of the proposed project, including: Company name and location.",
            },
          ],
        },
      ],
    });

    expect(mergedPrompt.extractedPrompts).toHaveLength(1);
    expect(mergedPrompt.extractedPrompts?.[0]?.question).toContain("Company name and location");
    expect(mergedPrompt.extractedPrompts?.[0]?.maxPages).toBe(1);
  });

  it("keeps the most specific formatting and flags conflicting limits", () => {
    expect(merged.formatting.pageLimit).toBe(10);
    expect(merged.formatting.wordCountLimit).toBe(5000);
    expect(merged.formatting.fontFamilyRequired).toBe("Times New Roman");
    expect(merged.formatting.submissionMedium).toBe("portal_text_fields");
    // The values came from different sections, so no single quote supports them.
    expect(merged.formatting.evidenceQuote).toBeUndefined();
    expect(merged.extractionNotes?.join(" ")).toContain("more than one page limit (10, 12)");
    expect(merged.extractionNotes?.join(" ")).toContain("more than one submission method");
  });

  it("combines omitted-item counts into one note", () => {
    const notes = merged.extractionNotes ?? [];
    expect(notes.filter((note) => /extracted item/u.test(note))).toHaveLength(1);
    expect(notes.join(" ")).toContain("2 extracted item(s) were omitted");
  });

  it("carries the administrative scan, coverage, and source documents", () => {
    expect(merged.administrativeRequirements).toHaveLength(1);
    expect(merged.coverage?.characters).toBe(180_000);
    expect(merged.coverage?.aiChunks).toBe(8);
    expect(merged.sourceDocuments).toHaveLength(2);
  });

  it("does not claim a full extraction when any section is partial", () => {
    expect(merged.extractionStatus).toBe("partial");
  });

  it("names the dossier as partial with the real missing parts and limits", () => {
    expect(merged.dossierState).toBe("partial");
    expect(merged.dossierMissing?.join(" ")).toMatch(/more than one page limit/iu);
    expect(merged.dossierMissing?.join(" ")).toMatch(/omitted/iu);
    expect(merged.readerLimits?.maxPrompts).toBe(250);
    expect(merged.readerLimits?.maxCriteria).toBe(150);
    expect(merged.readerLimits?.maxNarrativePrompts).toBe(40);
    expect(merged.readerLimits?.limitHits?.join(" ")).toMatch(/omitted/iu);
  });

  it("carries an explicit open-proposal permission without inventing a structure", () => {
    const open = mergeRequirementBOMs({
      grantId: "open-proposal",
      grantTitle: "Open Proposal",
      parts: [
        {
          ...base,
          grantId: "open-proposal",
          extractionStatus: "partial",
          formatting: { submissionMedium: "not_stated" },
          openProposalAllowed: true,
        },
      ],
    });

    expect(open.openProposalAllowed).toBe(true);
    expect(open.dossierState).toBe("verified");
    expect(open.rubricPublished).toBe(false);
  });
});

describe("merge caps", () => {
  it("keeps a merged checklist schema-valid when one grant holds more findings than the caps", () => {
    const part: GrantRequirementBOM = {
      ...base,
      grantId: "g",
      formatting: { submissionMedium: "not_stated" },
      extractedPrompts: Array.from({ length: 300 }, (_, index) => ({
        question: `Question ${index}?`,
        evidenceQuote: `Question ${index}? Answer it in the narrative.`,
      })),
      rubricCriteria: Array.from({ length: 200 }, (_, index) => ({
        criterion: `Criterion ${index}`,
        evidenceQuote: `Criterion ${index} applies to review.`,
      })),
    };

    const merged = mergeRequirementBOMs({
      grantId: "g",
      grantTitle: "T",
      parts: [part],
      sourceDocuments: Array.from({ length: 45 }, (_, index) => ({
        label: `Document ${index}`,
        kind: "pdf",
        characters: 1000,
      })),
    });

    expect(merged.extractedPrompts).toHaveLength(250);
    expect(merged.rubricCriteria).toHaveLength(150);
    expect(merged.sourceDocuments).toHaveLength(40);
    expect(merged.extractionNotes?.join(" ")).toContain("additional application prompt(s)");
    expect(merged.dossierState).toBe("partial");
    expect(merged.dossierMissing?.join(" ")).toContain("additional application prompt(s)");
    expect(grantRequirementBOMSchema.safeParse(merged).success).toBe(true);
  });
});

describe("carrySavedSummary", () => {
  const saved: GrantRequirementBOM = {
    ...base,
    formatting: { submissionMedium: "not_stated" },
    summaryText: "Grants for rural food businesses in Iowa.",
  };

  it("keeps the funder's summary when a later read from other sources has none", () => {
    const next = mergeRequirementBOMs({ grantId: "grant-1", grantTitle: "T", parts: [first] });
    expect(next.summaryText).toBeUndefined();
    expect(carrySavedSummary(next, saved).summaryText).toBe(
      "Grants for rural food businesses in Iowa.",
    );
  });

  it("keeps the newer summary when the read supplied one", () => {
    const next = { ...saved, summaryText: "A newer summary." };
    expect(carrySavedSummary(next, saved).summaryText).toBe("A newer summary.");
  });

  it("adds nothing when no earlier summary was saved", () => {
    const next = mergeRequirementBOMs({ grantId: "grant-1", grantTitle: "T", parts: [first] });
    expect(carrySavedSummary(next, null).summaryText).toBeUndefined();
  });

  it("still validates and survives a saved round trip", () => {
    const savedBom = { ...saved };
    const reloaded = grantRequirementBOMSchema.parse(JSON.parse(JSON.stringify(savedBom)));
    const next = mergeRequirementBOMs({ grantId: "grant-1", grantTitle: "T", parts: [first] });
    expect(grantRequirementBOMSchema.parse(carrySavedSummary(next, reloaded)).summaryText).toBe(
      "Grants for rural food businesses in Iowa.",
    );
  });

  it("never carries a summary saved for another grant", () => {
    const next = mergeRequirementBOMs({ grantId: "grant-1", grantTitle: "T", parts: [first] });
    const other = { ...saved, grantId: "grant-2" };
    expect(carrySavedSummary(next, other).summaryText).toBeUndefined();
  });
});

describe("grant separation", () => {
  it("ignores requirements extracted for a different grant", () => {
    const other: GrantRequirementBOM = {
      ...first,
      grantId: "grant-2",
      grantTitle: "Other Grant",
      formatting: { submissionMedium: "pdf_upload", pageLimit: 2 },
      extractedPrompts: [
        {
          question: "Describe the other grant plan.",
          evidenceQuote: "Describe the other grant plan.",
        },
      ],
      rubricCriteria: [
        {
          criterion: "Other grant impact",
          evidenceQuote: "Other grant impact (70%)",
          weightPercent: 70,
        },
      ],
    };
    const merged = mergeRequirementBOMs({
      grantId: "grant-1",
      grantTitle: "Community Business Grant",
      parts: [first, other],
    });
    expect(merged.extractedPrompts?.map((item) => item.question)).not.toContain(
      "Describe the other grant plan.",
    );
    expect(merged.rubricCriteria?.map((item) => item.criterion)).toEqual(["Community impact"]);
    expect(merged.formatting.pageLimit).toBe(10);
    expect(merged.extractionNotes?.join(" ") ?? "").not.toContain("more than one page limit");
  });
});

describe("two grants with different formats", () => {
  const portalGrant: GrantRequirementBOM = {
    grantId: "portal-grant",
    grantTitle: "Portal Answers Grant",
    extractionStatus: "full",
    formatting: { submissionMedium: "portal_text_fields" },
    extractedPrompts: [
      {
        question: "Describe your business.",
        evidenceQuote: "Describe your business.",
        maxWords: 400,
      },
      {
        question: "How will you use the funds?",
        evidenceQuote: "How will you use the funds?",
        maxWords: 400,
      },
    ],
    rubricCriteria: [
      { criterion: "Business case", evidenceQuote: "Business case (40 points)", weightPercent: 40 },
      { criterion: "Use of funds", evidenceQuote: "Use of funds (60 points)", weightPercent: 60 },
    ],
    aiDraftableDocuments: [],
    userRequiredEvidence: [],
  };
  const pdfGrant: GrantRequirementBOM = {
    grantId: "pdf-grant",
    grantTitle: "PDF Narrative Grant",
    extractionStatus: "full",
    formatting: {
      submissionMedium: "pdf_upload",
      pageLimit: 10,
      fontFamilyRequired: "Times New Roman",
      evidenceQuote: "Upload a PDF of no more than 10 pages in Times New Roman.",
    },
    extractedPrompts: [],
    rubricCriteria: [
      {
        criterion: "Statement of need",
        evidenceQuote: "Statement of need (30 points)",
        weightPercent: 30,
      },
      { criterion: "Work plan", evidenceQuote: "Work plan (70 points)", weightPercent: 70 },
    ],
    aiDraftableDocuments: [
      {
        documentType: "project_narrative",
        requiredHeadings: ["Statement of Need", "Work Plan"],
        wordLimitsPerSection: { "Statement of Need": 1500, "Work Plan": 2000 },
        evidenceQuote: "Submit a Statement of Need and a Work Plan in the project narrative.",
      },
    ],
    userRequiredEvidence: [],
  };

  it("accepts each checklist only for its own grant", () => {
    expect(() => assertRequirementsForGrant(portalGrant, "portal-grant")).not.toThrow();
    expect(() => assertRequirementsForGrant(pdfGrant, "pdf-grant")).not.toThrow();
    expect(() => assertRequirementsForGrant(portalGrant, "pdf-grant")).toThrow(
      "belongs to a different grant",
    );
    expect(() => assertRequirementsForGrant(pdfGrant, "portal-grant")).toThrow(
      "belongs to a different grant",
    );
    expect(() => assertRequirementsForGrant(portalGrant, undefined)).toThrow(
      "belongs to a different grant",
    );
  });

  it("does not mix criteria, limits or formats when parts cross grants", () => {
    const portalOnly = mergeRequirementBOMs({
      grantId: "portal-grant",
      grantTitle: "Portal Answers Grant",
      parts: [portalGrant, pdfGrant],
    });
    expect(portalOnly.extractedPrompts?.map((item) => item.question)).toEqual([
      "Describe your business.",
      "How will you use the funds?",
    ]);
    expect(portalOnly.rubricCriteria?.map((item) => item.criterion)).toEqual([
      "Business case",
      "Use of funds",
    ]);
    expect(portalOnly.formatting.submissionMedium).toBe("portal_text_fields");
    expect(portalOnly.formatting.pageLimit).toBeUndefined();
    expect(portalOnly.aiDraftableDocuments).toEqual([]);

    const pdfOnly = mergeRequirementBOMs({
      grantId: "pdf-grant",
      grantTitle: "PDF Narrative Grant",
      parts: [pdfGrant, portalGrant],
    });
    expect(pdfOnly.extractedPrompts).toEqual([]);
    expect(pdfOnly.rubricCriteria?.map((item) => item.criterion)).toEqual([
      "Statement of need",
      "Work plan",
    ]);
    expect(pdfOnly.formatting.submissionMedium).toBe("pdf_upload");
    expect(pdfOnly.formatting.pageLimit).toBe(10);
    expect(pdfOnly.formatting.fontFamilyRequired).toBe("Times New Roman");
    expect(pdfOnly.aiDraftableDocuments[0]?.requiredHeadings).toEqual([
      "Statement of Need",
      "Work Plan",
    ]);
  });
});

describe("merge sanitizing", () => {
  it("truncates overlong notes so the checklist still validates", () => {
    const merged = mergeRequirementBOMs({
      grantId: "g",
      grantTitle: "T",
      parts: [{ ...base, grantId: "g", formatting: { submissionMedium: "not_stated" } }],
      notes: [`One section could not be analyzed by the AI: ${"x".repeat(600)}`],
    });

    expect(merged.extractionNotes?.every((note) => note.length <= 500)).toBe(true);
    expect(grantRequirementBOMSchema.safeParse(merged).success).toBe(true);
  });
});
