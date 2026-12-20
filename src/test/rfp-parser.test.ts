import { describe, expect, it } from "vitest";
import {
  grantRequirementBOMSchema,
  parseGrantRequirementResponse,
  requirementChecklistFileName,
  verifyExtractedRequirements,
} from "@/lib/ai/rfp-parser";

describe("grant requirement checklist naming", () => {
  it("does not call a portal-only extraction verified", () => {
    expect(
      requirementChecklistFileName({
        grantTitle: "Verizon Small Business Digital Ready Grant",
        extractionStatus: "portal_only",
      }),
    ).toBe(
      "Source Checklist (portal-only) Grant Requirements - Verizon Small Business Digital Ready Grant.txt",
    );
    expect(
      requirementChecklistFileName({
        grantTitle: "Verified Grant",
        extractionStatus: "full",
      }),
    ).toBe("Verified Grant Requirements - Verified Grant.txt");
    expect(
      requirementChecklistFileName({
        grantTitle: "Partial Grant",
        extractionStatus: "partial",
      }),
    ).toBe("Partially Verified Grant Requirements - Partial Grant.txt");
  });
});

describe("grant requirement checklist validation", () => {
  it("accepts supported document types and explicitly unknown submission formats", () => {
    const result = grantRequirementBOMSchema.safeParse({
      grantId: "grant-1",
      grantTitle: "Innovation Grant",
      formatting: { submissionMedium: "not_stated" },
      aiDraftableDocuments: [
        {
          documentType: "institutional",
          requiredHeadings: ["Project Need", "Work Plan"],
          wordLimitsPerSection: { "Project Need": 250 },
          fileFormats: ["PDF"],
        },
      ],
      userRequiredEvidence: [
        {
          evidenceId: "sam-registration",
          name: "SAM.gov registration",
          category: "legal_tax",
          isMandatory: true,
          reason: "The solicitation requires current registration.",
          autoMatchVaultTag: "sam_registration_record",
          fileFormats: ["PDF"],
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.aiDraftableDocuments[0]?.fileFormats).toEqual(["PDF"]);
      expect(result.data.userRequiredEvidence[0]?.fileFormats).toEqual(["PDF"]);
    }
  });

  it("rejects malformed or unsupported evidence requirements", () => {
    const result = grantRequirementBOMSchema.safeParse({
      grantId: "grant-1",
      grantTitle: "Innovation Grant",
      formatting: { submissionMedium: "email" },
      aiDraftableDocuments: [],
      userRequiredEvidence: [
        {
          evidenceId: "",
          name: "Required form",
          category: "unknown",
          isMandatory: true,
          reason: "Required",
          autoMatchVaultTag: "form",
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it("keeps extracted prompts and criteria only when exact source quotes verify", () => {
    const bom = grantRequirementBOMSchema.parse({
      grantId: "grant-1",
      grantTitle: "Rural Innovation Grant",
      formatting: { submissionMedium: "portal_text_fields" },
      aiDraftableDocuments: [
        {
          documentType: "institutional",
          requiredHeadings: ["Unverified heading"],
        },
      ],
      userRequiredEvidence: [
        {
          evidenceId: "quote",
          name: "Vendor quote",
          category: "vendor_quote",
          isMandatory: true,
          reason: "A vendor quote is required.",
          evidenceQuote: "Applicants must upload a signed vendor quote.",
          sourceUrl: "https://funder.gov/nofo",
          autoMatchVaultTag: "vendor_quote",
        },
        {
          evidenceId: "unsupported",
          name: "Unsupported document",
          category: "legal_tax",
          isMandatory: true,
          reason: "Unsupported claim.",
          autoMatchVaultTag: "unsupported",
        },
      ],
      extractedPrompts: [
        {
          question: "How will the project improve rural access?",
          evidenceQuote: "Applicants must describe measurable improvements to rural access.",
          sourceUrl: "https://funder.gov/nofo",
          maxWords: 200,
        },
        {
          question: "Invented question",
          evidenceQuote: "This quote does not occur in the notice.",
          sourceUrl: "https://funder.gov/nofo",
        },
      ],
      rubricCriteria: [
        {
          criterion: "Measurable project outcomes",
          evidenceQuote: "Projects are scored on measurable project outcomes.",
          sourceUrl: "https://funder.gov/nofo",
          weightPercent: 30,
        },
      ],
    });
    const result = verifyExtractedRequirements(bom, [
      {
        url: "https://funder.gov/nofo",
        text: "Applicants must describe measurable improvements to rural access. Applicants must upload a signed vendor quote. Projects are scored on measurable project outcomes.",
      },
    ]);

    expect(result.extractionStatus).toBe("partial");
    expect(result.extractedPrompts).toHaveLength(1);
    expect(result.rubricCriteria).toHaveLength(1);
    expect(result.userRequiredEvidence.map((item) => item.name)).toEqual(["Vendor quote"]);
    expect(result.aiDraftableDocuments).toEqual([]);
    expect(result.formatting.submissionMedium).toBe("not_stated");
    expect(result.extractionNotes?.[0]).toContain("omitted because their supporting quote");
  });

  it("retains document instructions and formatting only when their evidence quotes support them", () => {
    const bom = grantRequirementBOMSchema.parse({
      grantId: "grant-1",
      grantTitle: "Innovation Grant",
      formatting: {
        submissionMedium: "portal_text_fields",
        wordCountLimit: 500,
        evidenceQuote: "Submit your 500-word narrative through the application portal.",
        sourceUrl: "https://funder.gov/nofo",
      },
      aiDraftableDocuments: [
        {
          documentType: "institutional",
          requiredHeadings: ["Project Need"],
          wordLimitsPerSection: { "Project Need": 250 },
          fileFormats: ["PDF"],
          evidenceQuote:
            "Include a Project Need section of 250 words and upload the statement as PDF.",
          sourceUrl: "https://funder.gov/nofo",
        },
      ],
      userRequiredEvidence: [],
    });
    const result = verifyExtractedRequirements(bom, [
      {
        url: "https://funder.gov/nofo",
        text: "Submit your 500-word narrative through the application portal. Include a Project Need section of 250 words and upload the statement as PDF.",
      },
    ]);

    expect(result.aiDraftableDocuments).toHaveLength(1);
    expect(result.formatting.wordCountLimit).toBe(500);
    expect(result.formatting.submissionMedium).toBe("portal_text_fields");
  });

  it("marks portal-gated instructions as unavailable instead of inventing prompts or criteria", () => {
    const bom = grantRequirementBOMSchema.parse({
      grantId: "grant-1",
      grantTitle: "Rural Innovation Grant",
      formatting: { submissionMedium: "portal_text_fields" },
      aiDraftableDocuments: [],
      userRequiredEvidence: [],
      extractedPrompts: [],
      rubricCriteria: [],
    });
    const result = verifyExtractedRequirements(bom, [
      {
        url: "https://funder.gov/apply",
        text: "Sign in required. Portal access only.",
      },
    ]);

    expect(result.extractionStatus).toBe("portal_only");
    expect(result.extractedPrompts).toEqual([]);
    expect(result.rubricCriteria).toEqual([]);
    expect(result.extractionNotes?.join(" ")).toContain("require portal access");
  });

  it("falls back to portal-only requirements when parser output is invalid or source text is unreadable", () => {
    const invalidJson = parseGrantRequirementResponse({
      grantId: "grant-1",
      grantTitle: "Portal-Gated Grant",
      raw: "not valid JSON",
      sources: [
        {
          url: "https://funder.gov/apply",
          text: "Sign in required. Full instructions are available after creating an applicant account. Contact support for assistance accessing the program application.",
        },
      ],
    });
    const unreadableSource = parseGrantRequirementResponse({
      grantId: "grant-2",
      grantTitle: "Unreadable Grant",
      raw: "",
      sources: [],
    });

    expect(invalidJson.extractionStatus).toBe("portal_only");
    expect(invalidJson.extractedPrompts).toEqual([]);
    expect(invalidJson.extractionNotes?.[0]).toContain("invalid JSON");
    expect(unreadableSource.extractionStatus).toBe("portal_only");
    expect(unreadableSource.extractionNotes?.[0]).toContain("No readable public");
  });

  it("normalizes a wrapped checklist with omitted arrays, display labels, and string limits", () => {
    const url = "https://funder.gov/nofo";
    const sourceText = [
      "Describe the project impact.",
      "Applications are scored on community impact.",
      "Provide an Executive Summary with an Overview section.",
      "Upload a W-9.",
      "Submit through the online portal.",
    ].join(" ");
    const result = parseGrantRequirementResponse({
      grantId: "grant-5",
      grantTitle: "Wrapped Grant",
      raw: JSON.stringify({
        checklist: {
          formatting: {
            submissionMedium: "online portal",
            evidenceQuote: "Submit through the online portal.",
            sourceUrl: url,
          },
          extractedPrompts: [
            {
              question: "Describe the project impact.",
              evidenceQuote: "Describe the project impact.",
              sourceUrl: url,
              maxWords: "250",
            },
          ],
          rubricCriteria: [
            {
              criterion: "Community impact",
              evidenceQuote: "Applications are scored on community impact.",
              sourceUrl: url,
              weightPercent: "30%",
            },
          ],
          aiDraftableDocuments: [
            {
              documentType: "Executive Summary",
              requiredHeadings: ["Overview"],
              evidenceQuote: "Provide an Executive Summary with an Overview section.",
              sourceUrl: url,
            },
          ],
          userRequiredEvidence: [
            {
              name: "W-9",
              category: "Legal / Tax",
              isMandatory: true,
              reason: "A W-9 is required.",
              evidenceQuote: "Upload a W-9.",
              sourceUrl: url,
            },
          ],
        },
      }),
      sources: [{ url, text: sourceText }],
    });

    expect(result.extractionStatus).toBe("full");
    expect(result.extractedPrompts?.[0]?.maxWords).toBe(250);
    expect(result.rubricCriteria?.[0]?.weightPercent).toBe(30);
    expect(result.formatting.submissionMedium).toBe("portal_text_fields");
    expect(result.aiDraftableDocuments[0]?.documentType).toBe("executive_summary");
    expect(result.userRequiredEvidence[0]?.category).toBe("legal_tax");
  });

  it("keeps grounded items when a sibling item is malformed", () => {
    const url = "https://funder.gov/nofo";
    const result = parseGrantRequirementResponse({
      grantId: "grant-6",
      grantTitle: "Partially Malformed Grant",
      raw: JSON.stringify({
        formatting: { submissionMedium: "not_stated" },
        aiDraftableDocuments: [],
        userRequiredEvidence: [],
        extractedPrompts: [
          {
            question: "Describe the project impact.",
            evidenceQuote: "Describe the project impact.",
            sourceUrl: url,
          },
          { question: "This item has no supporting quote" },
        ],
        rubricCriteria: [],
      }),
      sources: [
        {
          url,
          text: "Describe the project impact. This notice also explains eligibility, submission steps, review timing, and contact information for applicants.",
        },
      ],
    });

    expect(result.extractionStatus).not.toBe("portal_only");
    expect(result.extractedPrompts).toHaveLength(1);
    expect(result.extractionNotes?.join(" ")).not.toContain("unsupported checklist shape");
  });

  it("falls back explicitly when the parser returns an unsupported checklist shape", () => {
    const result = parseGrantRequirementResponse({
      grantId: "grant-3",
      grantTitle: "Malformed Grant",
      raw: JSON.stringify({ grantId: "grant-3", invalid: true }),
      sources: [
        {
          url: "https://funder.gov/nofo",
          text: "The public notice describes application requirements, deadlines, eligibility rules, an evaluation process, required supporting documents, and submission procedures through the official portal.",
        },
      ],
    });

    expect(result.extractionStatus).toBe("portal_only");
    expect(result.extractionNotes?.[0]).toContain("unsupported checklist shape");
  });

  it("does not call an empty parser result partial just because the source was readable", () => {
    const result = parseGrantRequirementResponse({
      grantId: "grant-empty",
      grantTitle: "Readable But Empty Grant",
      raw: JSON.stringify({ formatting: {} }),
      sources: [
        {
          url: "https://funder.gov/program",
          text: "This public program overview explains who the funder is, the purpose of the program, and the general application process without listing an exact application prompt or scoring criterion.",
        },
      ],
    });

    expect(result.extractionStatus).toBe("portal_only");
    expect(result.extractedPrompts).toHaveLength(0);
    expect(result.rubricCriteria).toHaveLength(0);
    expect(result.extractionNotes?.join(" ")).toMatch(/no exact application prompt/i);
  });

  it("keeps successfully parsed requirements only when their source quote verifies", () => {
    const url = "https://funder.gov/nofo";
    const result = parseGrantRequirementResponse({
      grantId: "grant-4",
      grantTitle: "Verified Grant",
      raw: JSON.stringify({
        grantId: "untrusted-id",
        grantTitle: "Untrusted title",
        formatting: { submissionMedium: "not_stated" },
        aiDraftableDocuments: [],
        userRequiredEvidence: [],
        extractedPrompts: [
          {
            question: "Describe the project impact.",
            evidenceQuote: "Applicants must describe the project impact.",
            sourceUrl: url,
            maxWords: 120,
          },
        ],
        rubricCriteria: [],
      }),
      sources: [
        {
          url,
          text: "Applicants must describe the project impact. Reviewers will consider the expected results, the population served, and the proposed measurement approach.",
        },
      ],
    });

    expect(result.grantId).toBe("grant-4");
    expect(result.grantTitle).toBe("Verified Grant");
    expect(result.extractionStatus).toBe("partial");
    expect(result.extractedPrompts).toHaveLength(1);
    expect(result.guidelinesUrl).toBe(url);
  });

  it("records an open proposal only when the notice explicitly permits it", () => {
    const url = "https://funder.gov/open";
    const empty = {
      formatting: { submissionMedium: "not_stated" },
      aiDraftableDocuments: [],
      userRequiredEvidence: [],
      extractedPrompts: [],
      rubricCriteria: [],
    };
    const open = parseGrantRequirementResponse({
      grantId: "grant-open",
      grantTitle: "Open Proposal Grant",
      raw: JSON.stringify(empty),
      sources: [
        {
          url,
          text: "Open proposal: applicants may submit a proposal in their own format and describe the priorities they will address.",
        },
      ],
    });
    const closed = parseGrantRequirementResponse({
      grantId: "grant-closed",
      grantTitle: "Closed Format Grant",
      raw: JSON.stringify(empty),
      sources: [
        {
          url,
          text: "The program overview describes who the funder is and the general application process for local businesses.",
        },
      ],
    });

    expect(open.openProposalAllowed).toBe(true);
    expect(open.dossierState).toBe("verified");
    expect(closed.openProposalAllowed).toBe(false);
    expect(closed.dossierState).toBe("blocked");
  });

  it("marks a portal-only fallback blocked with a plain reason", () => {
    const result = parseGrantRequirementResponse({
      grantId: "grant-portal",
      grantTitle: "Portal Grant",
      raw: "not valid JSON",
      sources: [
        {
          url: "https://funder.gov/apply",
          text: "Sign in required. Full instructions are available after creating an applicant account on the portal.",
        },
      ],
    });

    expect(result.dossierState).toBe("blocked");
    expect(result.dossierMissing?.join(" ")).toMatch(/account|portal|invalid JSON/iu);
  });
});
