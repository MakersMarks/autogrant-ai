import { describe, expect, it } from "vitest";
import {
  READER_LIMITS,
  detectOpenProposalAllowed,
  detectRubricExpected,
  evaluateDossier,
  readerLimitReport,
} from "@/lib/grants/dossier-state";

const fullCoverage = {
  documents: 3,
  characters: 37_229,
  sections: 20,
  chunks: 4,
  aiChunks: 4,
  fullyRead: true,
  truncatedCharacters: 0,
  notes: [] as string[],
};

const found = {
  extractedPrompts: [{ question: "Describe your business and the problem it solves." }],
  rubricCriteria: [{ criterion: "Community impact" }],
  aiDraftableDocuments: [{ requiredHeadings: ["Community Need"] }],
  formatting: { submissionMedium: "pdf_upload" },
};

describe("evaluateDossier", () => {
  it("marks a fully read notice with its parts found as verified even when legacy notes say partial", () => {
    const result = evaluateDossier({
      extractionStatus: "partial",
      extractionNotes: [
        "Full-text pass: all 3 document(s) (20 section(s)) were read end to end without the AI and yielded 4 response prompt(s), 3 required section heading(s), and 3 scoring criterion/criteria.",
        "2 additional section(s) were read in full and scanned for administrative rules, prompts, headings, and limits, but were not sent to the AI within the per-request limit.",
      ],
      coverage: fullCoverage,
      sourceText: "Applications are scored on community impact and feasibility.",
      ...found,
    });

    expect(result.state).toBe("verified");
    expect(result.missing).toEqual([]);
    expect(result.rubricPublished).toBe(true);
    expect(result.openProposalAllowed).toBe(false);
  });

  it("records a rubric that is not published as not published, not partial", () => {
    const result = evaluateDossier({
      extractionStatus: "partial",
      extractionNotes: [],
      coverage: fullCoverage,
      sourceText: "Describe your project and submit the narrative as a PDF.",
      extractedPrompts: [{ question: "Describe your project and submit the narrative as a PDF." }],
      rubricCriteria: [],
      formatting: { submissionMedium: "pdf_upload" },
    });

    expect(result.state).toBe("verified");
    expect(result.rubricPublished).toBe(false);
    expect(result.missing).toEqual([]);
  });

  it("names the missing rubric when the notice publishes scoring criteria", () => {
    const result = evaluateDossier({
      extractionStatus: "partial",
      coverage: fullCoverage,
      sourceText: "Applications will be scored using the evaluation criteria in this notice.",
      extractedPrompts: [{ question: "Describe your project and the people you serve." }],
      rubricCriteria: [],
      formatting: { submissionMedium: "pdf_upload" },
    });

    expect(result.state).toBe("partial");
    expect(result.rubricPublished).toBe(false);
    expect(result.missing.join(" ")).toMatch(/scoring criteria.*rubric/iu);
  });

  it("names reading caps, unread links, conflicts, and omitted items", () => {
    const result = evaluateDossier({
      extractionStatus: "full",
      extractionNotes: [
        "The notice states more than one page limit (10, 12); confirm which applies.",
        "This page links 50 guideline documents; AutoGrant read the first 25. Open the remaining links or upload them for a complete check.",
        "3 additional application prompt(s) were found and are listed in the source document but not in this checklist.",
      ],
      coverage: { ...fullCoverage, fullyRead: false, truncatedCharacters: 5000 },
      ...found,
    });

    expect(result.state).toBe("partial");
    expect(result.missing.join(" ")).toMatch(/reading limit/iu);
    expect(result.missing.join(" ")).toContain("5,000");
    expect(result.missing.join(" ")).toMatch(/more than one page limit/iu);
    expect(result.missing.join(" ")).toMatch(/read the first 25/iu);
    expect(result.missing.join(" ")).toMatch(/additional application prompt/iu);
    expect(result.readerLimits.limitHits?.join(" ")).toMatch(/first 25/iu);
    expect(result.readerLimits.maxLinkedDocuments).toBe(READER_LIMITS.linkedDocuments);
  });

  it("marks captcha, 403, login, and JavaScript-only pages as blocked, never verified", () => {
    for (const sourceText of [
      "Access Denied. Radware Bot Manager captcha challenge.",
      "The grant webpage returned HTTP 403.",
      "Sign in required. Portal access only.",
      "This portal loads its form with JavaScript. Enable JavaScript to continue.",
    ]) {
      const result = evaluateDossier({
        extractionStatus: "portal_only",
        coverage: fullCoverage,
        sourceText,
      });
      expect(result.state).toBe("blocked");
      expect(result.missing.length).toBeGreaterThan(0);
    }
  });

  it("marks a blocked linked document from a note as blocked", () => {
    const result = evaluateDossier({
      extractionStatus: "partial",
      extractionNotes: [
        "Could not read linked grant document https://funder.gov/rules: The grant webpage returned HTTP 403.",
      ],
      coverage: { ...fullCoverage, fullyRead: false },
      ...found,
    });

    expect(result.state).toBe("blocked");
    expect(result.missing.join(" ")).toMatch(/HTTP 403|refused access/iu);
  });

  it("marks portal-only and empty notices as blocked with a plain reason", () => {
    const result = evaluateDossier({
      extractionStatus: "portal_only",
      extractionNotes: [
        "The public source was readable, but no exact application prompt or scoring criterion could be verified.",
      ],
      coverage: fullCoverage,
      extractedPrompts: [],
      rubricCriteria: [],
      formatting: { submissionMedium: "not_stated" },
    });

    expect(result.state).toBe("blocked");
    expect(result.missing.join(" ")).toMatch(/Funder portal|verifiable application questions/iu);
  });

  it("allows a verified open proposal only when the notice explicitly permits it", () => {
    const sourceText =
      "Open proposal: applicants may submit a proposal in their own format and describe their priorities.";
    expect(detectOpenProposalAllowed(sourceText)).toBe(true);
    expect(detectOpenProposalAllowed("Describe your project.")).toBe(false);

    const result = evaluateDossier({
      extractionStatus: "partial",
      coverage: fullCoverage,
      sourceText,
      extractedPrompts: [],
      rubricCriteria: [],
      formatting: { submissionMedium: "portal_text_fields" },
    });

    expect(result.state).toBe("verified");
    expect(result.openProposalAllowed).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it("marks a notice with no structure at all as partial", () => {
    const result = evaluateDossier({
      extractionStatus: "partial",
      coverage: fullCoverage,
      sourceText: "A general program overview with no questions or required files.",
      extractedPrompts: [],
      rubricCriteria: [],
      formatting: { submissionMedium: "not_stated" },
    });

    expect(result.state).toBe("partial");
    expect(result.missing.join(" ")).toMatch(/did not give verifiable application questions/iu);
  });

  it("reports narrative prompts over the drafting desk cap instead of calling it full", () => {
    const prompts = Array.from({ length: 41 }, (_, index) => ({
      question: `Describe your plan for project ${index}?`,
    }));
    const result = evaluateDossier({
      extractionStatus: "full",
      coverage: fullCoverage,
      extractedPrompts: prompts,
      rubricCriteria: [],
      formatting: { submissionMedium: "pdf_upload" },
    });

    expect(result.state).toBe("partial");
    expect(result.missing.join(" ")).toContain("41 narrative prompts");
    expect(result.missing.join(" ")).toContain("40");
  });
});

describe("rubric and limit helpers", () => {
  it("reads an explicit rubric signal and leaves an ordinary notice alone", () => {
    expect(detectRubricExpected("Reviewers score each proposal using the rubric.")).toBe(true);
    expect(detectRubricExpected("Describe your business and upload your financials.")).toBe(false);
  });

  it("returns every reader cap and only real limit notes", () => {
    const report = readerLimitReport([
      "Full-text pass: all documents were read.",
      "AutoGrant read the first 25 documents within the 25-document limit.",
    ]);
    expect(report.maxPrompts).toBe(250);
    expect(report.maxCriteria).toBe(150);
    expect(report.maxNarrativePrompts).toBe(40);
    expect(report.maxSourceCharacters).toBe(3_000_000);
    expect(report.limitHits).toEqual([
      "AutoGrant read the first 25 documents within the 25-document limit.",
    ]);
  });
});
