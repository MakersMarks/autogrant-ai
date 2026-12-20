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

const blockingIssues = (
  issues: { code?: string; severity: "blocking" | "warning"; message: string }[],
) => issues.filter((issue) => issue.severity === "blocking");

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

  it("builds the document from a single extracted question when the notice has no headings", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("portal_answers", [])], {
        formatting: { submissionMedium: "portal_text_fields" },
        extractedPrompts: [
          {
            question: "Describe your target market and how this $10,000 will increase capacity.",
            evidenceQuote:
              "Describe your target market and how this $10,000 will increase capacity.",
            maxWords: 200,
            maxCharacters: 1200,
          },
          {
            question: "Primary Client Contact (Full Name)",
            evidenceQuote: "Primary Client Contact (Full Name)",
          },
        ],
      }),
      "executive_summary",
    );

    expect(required).toHaveLength(1);
    expect(required[0]?.type).toBe("portal_answers");
    expect(required[0]?.assumed).toBe(false);
    expect(required[0]?.headings).toEqual([
      "Describe your target market and how this $10,000 will increase capacity.",
    ]);
    expect(required[0]?.wordLimits).toEqual({
      "Describe your target market and how this $10,000 will increase capacity.": 200,
    });
    expect(required[0]?.characterLimits).toEqual({
      "Describe your target market and how this $10,000 will increase capacity.": 1200,
    });
  });

  it("prefers the notice's questions over default headings when the notice lists empty headings", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("project_narrative", [])], {
        extractedPrompts: [
          {
            question: "What problem does your business solve for local customers?",
            evidenceQuote: "What problem does your business solve for local customers?",
          },
        ],
      }),
      "executive_summary",
    );

    expect(required).toHaveLength(1);
    expect(required[0]?.headings).toEqual([
      "What problem does your business solve for local customers?",
    ]);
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

  it("uses separate questions as answer boxes when their wording does not match the headings", () => {
    const questions = [
      "What will you buy with the award?",
      "Who will do the work?",
      "How will you measure success?",
    ];
    const required = requiredDocumentsFromNotice(
      bom(
        [
          noticeDocument("project_narrative", ["Use of Funds", "Team Overview", "Evaluation"]),
          noticeDocument("letter_of_support_template", ["Partner Letter", "Signature"]),
        ],
        {
          formatting: { submissionMedium: "portal_text_fields" },
          extractedPrompts: [
            {
              question: questions[0]!,
              evidenceQuote: questions[0]!,
              maxWords: 250,
            },
            {
              question: questions[1]!,
              evidenceQuote: questions[1]!,
              maxCharacters: 1200,
            },
            {
              question: questions[2]!,
              evidenceQuote: questions[2]!,
              maxPages: 2,
            },
          ],
        },
      ),
      "executive_summary",
    );

    expect(required.map((document) => document.type)).toEqual([
      "portal_answers",
      "letter_of_support_template",
    ]);
    const answers = required[0]!;
    expect(answers.headings).toEqual(questions);
    expect(answers.prompts).toEqual({});
    expect(answers.wordLimits).toEqual({ [questions[0]!]: 250 });
    expect(answers.characterLimits).toEqual({ [questions[1]!]: 1200 });
    expect(answers.pageLimits).toEqual({ [questions[2]!]: 2 });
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

  it("blocks a section over the funder's character limit", () => {
    const result = checkDocument({
      type: "portal_answers",
      sections: [{ title: "Community need", body: "One two three four five" }],
      required: requiredFor("portal_answers", {
        headings: ["Community need"],
        characterLimits: { "Community need": 20 },
      }),
      bom: null,
    });

    const issues = blockingIssues(result.issues);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.code).toBe("section-character-limit");
    expect(issues[0]?.message).toContain("23 characters; the limit is 20");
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

  it("does not accept a short generic title for a fuller required heading", () => {
    const result = checkDocument({
      type: "statement_of_need",
      sections: [{ title: "Need", body: prose(30) }],
      required: requiredFor("statement_of_need", {
        headings: ["Community & Market Need"],
      }),
      bom: null,
    });

    expect(result.passes).toBe(false);
    expect(
      blockingIssues(result.issues).some((issue) => issue.code === "missing-required-section"),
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

  it("blocks export when the Funder dossier is partial or blocked", () => {
    const required = requiredDocumentsFromNotice(
      bom([noticeDocument("statement_of_need", ["Community Need"])]),
      "executive_summary",
    );
    const documents = {
      statement_of_need: { sections: completeSections("statement_of_need") },
    };

    const partial = checkPackage({
      documents,
      required,
      bom: bom([noticeDocument("statement_of_need", ["Community Need"])], {
        dossierState: "partial",
        dossierMissing: ["A linked guideline page could not be read."],
      }),
      hasValidBudget: false,
    });
    expect(partial.ready).toBe(false);
    expect(partial.blocking.join(" ")).toMatch(/dossier is partial.*could not be read/iu);

    const blocked = checkPackage({
      documents,
      required,
      bom: null,
      dossierState: "blocked",
      dossierMissing: ["The Funder page is behind a captcha."],
      hasValidBudget: false,
    });
    expect(blocked.ready).toBe(false);
    expect(blocked.blocking.join(" ")).toMatch(/dossier is blocked.*captcha/iu);

    const verified = checkPackage({
      documents,
      required,
      bom: bom([noticeDocument("statement_of_need", ["Community Need"])], {
        dossierState: "verified",
      }),
      hasValidBudget: false,
    });
    expect(verified.ready).toBe(true);
    expect(verified.blocking).toEqual([]);
  });
});
