import { describe, expect, it } from "vitest";
import { documentSpecs, type DocumentType } from "./proposal-policy";
import type { GrantRequirementBOM } from "./rfp-parser";
import {
  checkDocument,
  checkPackage,
  requiredDocumentsFromNotice,
  type RequiredDocument,
} from "./document-standards";

type NoticeDocument = GrantRequirementBOM["aiDraftableDocuments"][number];
type Section = { title: string; body: string };

const noticeDocument = (
  documentType: NoticeDocument["documentType"],
  requiredHeadings: string[],
  extra: Partial<NoticeDocument> = {},
): NoticeDocument => ({
  documentType,
  requiredHeadings,
  evidenceQuote: `${requiredHeadings.join(", ") || documentType} must be submitted.`,
  ...extra,
});

const bom = (
  documents: NoticeDocument[],
  overrides: Partial<GrantRequirementBOM> = {},
): GrantRequirementBOM => ({
  grantId: "test-grant",
  grantTitle: "Test Grant",
  formatting: { submissionMedium: "not_stated" },
  aiDraftableDocuments: documents,
  userRequiredEvidence: [],
  ...overrides,
});

const prose = (wordTotal: number): string =>
  Array.from({ length: wordTotal }, (_, index) => `word${index}`).join(" ");

const requiredFor = (
  type: DocumentType,
  overrides: Partial<RequiredDocument> = {},
): RequiredDocument => ({
  type,
  label: documentSpecs[type].label,
  headings: documentSpecs[type].sections.map((section) => section.title),
  wordLimits: {},
  characterLimits: {},
  prompts: {},
  pageLimits: {},
  fileFormats: [],
  assumed: false,
  ...overrides,
});

const completeSections = (type: DocumentType, wordsPerSection = 60): Section[] =>
  documentSpecs[type].sections.map((section) => ({
    title: section.title,
    body: prose(wordsPerSection),
  }));

const blockingIssues = (issues: { severity: "blocking" | "warning"; message: string }[]) =>
  issues.filter((issue) => issue.severity === "blocking");

describe("requiredDocumentsFromNotice", () => {
  it("falls back to the program's usual document when no notice has been read", () => {
    const required = requiredDocumentsFromNotice(null, "portal_answers");

    expect(required).toHaveLength(1);
    expect(required[0]?.type).toBe("portal_answers");
    expect(required[0]?.assumed).toBe(true);
    expect(required[0]?.headings).toEqual(
      documentSpecs.portal_answers.sections.map((section) => section.title),
    );
    expect(required[0]?.wordLimits).toEqual({});
    expect(required[0]?.fileFormats).toEqual([]);
  });

  it("still falls back when the notice names no draftable document", () => {
    const required = requiredDocumentsFromNotice(bom([]), "executive_summary");

    expect(required).toHaveLength(1);
    expect(required[0]?.type).toBe("executive_summary");
    expect(required[0]?.assumed).toBe(true);
  });

  it("builds the document from the notice's own questions when it names none", () => {
    const required = requiredDocumentsFromNotice(
      bom([], {
        extractedPrompts: [
          {
            question: "Describe your business and its South Carolina presence.",
            evidenceQuote: "Describe your business and its South Carolina presence.",
            maxWords: 150,
          },
          {
            question: "What is the technical challenge you want to solve?",
            evidenceQuote: "What is the technical challenge you want to solve?",
          },
        ],
      }),
      "executive_summary",
    );

    expect(required).toHaveLength(1);
    expect(required[0]?.type).toBe("funder_requested");
    expect(required[0]?.assumed).toBe(false);
    expect(required[0]?.headings).toEqual([
      "Describe your business and its South Carolina presence.",
      "What is the technical challenge you want to solve?",
    ]);
    expect(required[0]?.wordLimits).toEqual({
      "Describe your business and its South Carolina presence.": 150,
    });
  });

  it("quotes the notice's question and limit on the one heading it answers", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("statement_of_need", ["Community Need", "Project Plan"])], {
        extractedPrompts: [
          {
            question: "Describe the community need with one verified figure.",
            evidenceQuote: "Describe the community need with one verified figure.",
            maxCharacters: 1200,
          },
          {
            question: "Describe the project plan and its milestones.",
            evidenceQuote: "Describe the project plan and its milestones.",
            maxWords: 400,
          },
        ],
      }),
      "statement_of_need",
    );

    expect(required[0]?.prompts).toEqual({
      "Community Need": "Describe the community need with one verified figure.",
      "Project Plan": "Describe the project plan and its milestones.",
    });
    expect(required[0]?.characterLimits).toEqual({ "Community Need": 1200 });
    expect(required[0]?.wordLimits).toEqual({ "Project Plan": 400 });
  });

  it("ignores form fields and attestations when deciding what to draft", () => {
    const required = requiredDocumentsFromNotice(
      bom([], {
        extractedPrompts: [
          {
            question: "Primary Client Contact (Full Name)",
            evidenceQuote: "Primary Client Contact (Full Name)",
          },
          {
            question: "I certify that I have received and read the information packet",
            evidenceQuote: "I certify that I have received and read the information packet",
          },
          {
            question: "Are you a SC-based organization with an applied research idea?",
            evidenceQuote: "Are you a SC-based organization with an applied research idea?",
          },
        ],
      }),
      "executive_summary",
    );

    expect(required).toHaveLength(1);
    expect(required[0]?.type).toBe("executive_summary");
    expect(required[0]?.assumed).toBe(true);
  });

  it("maps notice document types to the studio's types and merges duplicates", () => {
    const required = requiredDocumentsFromNotice(
      bom([
        noticeDocument("project_narrative", ["Statement of Need", "Approach"]),
        noticeDocument("institutional", ["Evaluation"]),
      ]),
      "executive_summary",
    );

    expect(required).toHaveLength(1);
    expect(required[0]?.type).toBe("institutional");
    expect(required[0]?.label).toBe(documentSpecs.institutional.label);
    expect(required[0]?.headings).toEqual(["Statement of Need", "Approach", "Evaluation"]);
    expect(required[0]?.assumed).toBe(false);
  });

  it("maps short answers onto portal answers", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("short_answers", ["Why us?"])]),
      "executive_summary",
    );

    expect(required).toHaveLength(1);
    expect(required[0]?.type).toBe("portal_answers");
    expect(required[0]?.headings).toEqual(["Why us?"]);
  });

  it("skips cover letters because every package already contains one", () => {
    const required = requiredDocumentsFromNotice(
      bom([
        noticeDocument("cover_letter", ["Applicant", "Request"]),
        noticeDocument("statement_of_need", ["Community Need"]),
      ]),
      "executive_summary",
    );

    expect(required.map((document) => document.type)).toEqual(["statement_of_need"]);
  });

  it("carries the funder's headings, limits and file formats", () => {
    const required = requiredDocumentsFromNotice(
      bom([
        noticeDocument("project_narrative", ["Need", "Approach"], {
          wordLimitsPerSection: { Need: 500 },
          pageLimitsPerSection: { Approach: 3 },
          fileFormats: ["pdf"],
        }),
      ]),
      "executive_summary",
    );

    expect(required[0]?.wordLimits).toEqual({ Need: 500 });
    expect(required[0]?.pageLimits).toEqual({ Approach: 3 });
    expect(required[0]?.fileFormats).toEqual(["pdf"]);
  });
});

describe("checkDocument", () => {
  it("passes a document that meets every requirement", () => {
    const result = checkDocument({
      type: "statement_of_need",
      sections: completeSections("statement_of_need"),
      required: requiredFor("statement_of_need", { fileFormats: ["pdf"] }),
      bom: null,
    });

    expect(result.passes).toBe(true);
    expect(blockingIssues(result.issues)).toEqual([]);
    expect(result.words).toBeGreaterThan(0);
    expect(result.label).toBe(documentSpecs.statement_of_need.label);
  });

  it("blocks a document that is missing a required section", () => {
    const sections = completeSections("statement_of_need").slice(0, 2);
    const result = checkDocument({
      type: "statement_of_need",
      sections,
      required: requiredFor("statement_of_need"),
      bom: null,
    });

    expect(result.passes).toBe(false);
    expect(
      blockingIssues(result.issues).some((issue) =>
        /missing|required|section/iu.test(issue.message),
      ),
    ).toBe(true);
  });

  it("blocks a section that exceeds the funder's word limit", () => {
    const result = checkDocument({
      type: "statement_of_need",
      sections: completeSections("statement_of_need"),
      required: requiredFor("statement_of_need", { wordLimits: { "Community & Market Need": 5 } }),
      bom: null,
    });

    expect(result.passes).toBe(false);
    expect(blockingIssues(result.issues).some((issue) => /word/iu.test(issue.message))).toBe(true);
  });

  it("blocks a section that exceeds the document type's own word limit", () => {
    const sections = completeSections("portal_answers", 20).map((section, index) =>
      index === 0 ? { ...section, body: prose(140) } : section,
    );
    const result = checkDocument({
      type: "portal_answers",
      sections,
      required: requiredFor("portal_answers"),
      bom: null,
    });

    expect(result.passes).toBe(false);
    expect(blockingIssues(result.issues).some((issue) => /word/iu.test(issue.message))).toBe(true);
  });

  it("blocks while an unresolved evidence placeholder remains", () => {
    const sections = completeSections("statement_of_need").map((section, index) =>
      index === 0
        ? { ...section, body: `${section.body} [Needs evidence: 2024 revenue]` }
        : section,
    );
    const result = checkDocument({
      type: "statement_of_need",
      sections,
      required: requiredFor("statement_of_need"),
      bom: null,
    });

    expect(result.passes).toBe(false);
    expect(
      blockingIssues(result.issues).some((issue) =>
        /evidence|placeholder|unresolved/iu.test(issue.message),
      ),
    ).toBe(true);
  });

  it("blocks an empty section", () => {
    const sections = completeSections("statement_of_need").map((section, index) =>
      index === 0 ? { ...section, body: "   " } : section,
    );
    const result = checkDocument({
      type: "statement_of_need",
      sections,
      required: requiredFor("statement_of_need"),
      bom: null,
    });

    expect(result.passes).toBe(false);
    expect(blockingIssues(result.issues).length).toBeGreaterThan(0);
  });

  it("warns, without blocking, when a required file format cannot be produced", () => {
    const result = checkDocument({
      type: "statement_of_need",
      sections: completeSections("statement_of_need"),
      required: requiredFor("statement_of_need", { fileFormats: ["xlsx"] }),
      bom: null,
    });

    expect(result.passes).toBe(true);
    expect(blockingIssues(result.issues)).toEqual([]);
    const formatWarning = result.issues.find((issue) => issue.code === "unsupported-format");
    expect(formatWarning?.severity).toBe("warning");
    // The warning names the file the applicant must create outside AutoGrant.
    expect(formatWarning?.message).toMatch(/xlsx/iu);
    expect(formatWarning?.message).toMatch(/\.xlsx/u);
  });

  it("blocks a document over the notice's total word limit", () => {
    const result = checkDocument({
      type: "statement_of_need",
      sections: completeSections("statement_of_need"),
      required: requiredFor("statement_of_need"),
      bom: bom([], { formatting: { submissionMedium: "pdf_upload", wordCountLimit: 10 } }),
    });

    expect(result.passes).toBe(false);
    expect(blockingIssues(result.issues).some((issue) => /word/iu.test(issue.message))).toBe(true);
  });
});

describe("checkPackage", () => {
  it("is not ready when a required document has not been drafted", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("statement_of_need", ["Community Need"])]),
      "executive_summary",
    );

    const readiness = checkPackage({
      documents: {},
      required,
      bom: null,
      hasValidBudget: false,
    });

    expect(readiness.ready).toBe(false);
    expect(readiness.missing.map((document) => document.type)).toEqual(["statement_of_need"]);
    expect(readiness.blocking.length).toBeGreaterThan(0);
  });

  it("treats a required budget justification as covered by a valid budget", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("budget_justification", ["Budget Narrative"])]),
      "executive_summary",
    );

    const readiness = checkPackage({
      documents: {},
      required,
      bom: null,
      hasValidBudget: true,
    });

    expect(readiness.ready).toBe(true);
    expect(readiness.missing).toEqual([]);
    expect(readiness.blocking).toEqual([]);
  });

  it("is ready when every required document passes and the budget is complete", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("statement_of_need", ["Community Need"])]),
      "executive_summary",
    );
    const readiness = checkPackage({
      documents: {
        statement_of_need: { sections: completeSections("statement_of_need") },
      },
      required,
      bom: null,
      hasValidBudget: false,
    });

    expect(readiness.ready).toBe(true);
    expect(readiness.blocking).toEqual([]);
    expect(readiness.documents).toHaveLength(1);
  });
});
