import { describe, expect, it } from "vitest";
import {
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
});

describe("merge caps", () => {
  it("keeps a merged checklist schema-valid when one grant holds more findings than the caps", () => {
    const part: GrantRequirementBOM = {
      ...base,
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
});

describe("merge sanitizing", () => {
  it("truncates overlong notes so the checklist still validates", () => {
    const merged = mergeRequirementBOMs({
      grantId: "g",
      grantTitle: "T",
      parts: [{ ...base, formatting: { submissionMedium: "not_stated" } }],
      notes: [`One section could not be analyzed by the AI: ${"x".repeat(600)}`],
    });

    expect(merged.extractionNotes?.every((note) => note.length <= 500)).toBe(true);
    expect(grantRequirementBOMSchema.safeParse(merged).success).toBe(true);
  });
});
