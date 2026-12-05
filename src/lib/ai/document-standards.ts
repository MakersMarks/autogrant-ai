import { documentSpecs, wordCount, type DocumentType } from "./proposal-policy";
import type { GrantRequirementBOM } from "./rfp-parser";

type NoticeDocument = GrantRequirementBOM["aiDraftableDocuments"][number];
type Section = { title: string; body: string };

/**
 * The notice vocabulary and the studio vocabulary are not identical: a notice
 * asks for a "project narrative" or "short answers", which the generator drafts
 * as an Institutional Proposal and Portal Short Answers.
 */
const NOTICE_TO_DOCUMENT: Record<NoticeDocument["documentType"], DocumentType> = {
  executive_summary: "executive_summary",
  institutional: "institutional",
  portal_answers: "portal_answers",
  project_narrative: "institutional",
  letter_of_inquiry: "letter_of_inquiry",
  budget_justification: "budget_justification",
  short_answers: "portal_answers",
  federal_biosketch: "federal_biosketch",
  facilities_resources: "facilities_resources",
  letter_commitment_template: "letter_commitment_template",
  ai_use_disclosure: "ai_use_disclosure",
  data_management_plan: "data_management_plan",
  commercialization_roadmap: "commercialization_roadmap",
  financial_projections: "financial_projections",
  video_pitch_script: "video_pitch_script",
  cover_letter: "cover_letter",
  project_abstract: "project_abstract",
  statement_of_need: "statement_of_need",
  scope_of_work: "scope_of_work",
  logic_model: "logic_model",
  evaluation_plan: "evaluation_plan",
  sustainability_plan: "sustainability_plan",
  risk_management_plan: "risk_management_plan",
  timeline_workplan: "timeline_workplan",
  key_personnel: "key_personnel",
  organizational_capacity: "organizational_capacity",
  letter_of_support_template: "letter_of_support_template",
  dissemination_plan: "dissemination_plan",
  funder_requested: "funder_requested",
};

const GENERATED_FORMATS = new Set(["pdf", "docx", "doc", "txt", "md"]);
const PLACEHOLDER = /\[(?:needs?|tbd|insert|confirm|todo)\b[^\]]*\]|\b(?:TODO|TBD)\b/iu;
const MARKDOWN = /\*\*|^#{1,6}\s|\|/mu;
const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "your",
  "our",
  "per",
  "one",
  "two",
  "all",
  "any",
]);

export type RequiredDocument = {
  type: DocumentType;
  label: string;
  noticeTitle?: string;
  headings: string[];
  wordLimits: Record<string, number>;
  pageLimits: Record<string, number>;
  fileFormats: string[];
  /** True when the notice named nothing and this is the usual document for the program type. */
  assumed: boolean;
};

export type StandardsIssue = {
  code: string;
  message: string;
  severity: "blocking" | "warning";
};

export type DocumentCheck = {
  type: DocumentType;
  label: string;
  words: number;
  sections: number;
  issues: StandardsIssue[];
  /** No blocking issue remains. Warnings do not stop an export. */
  passes: boolean;
};

export type PackageReadiness = {
  ready: boolean;
  missing: RequiredDocument[];
  documents: DocumentCheck[];
  blocking: string[];
  warnings: string[];
};

const normalizeHeading = (value: string) =>
  value
    .toLowerCase()
    .replace(/^\s*\d+[.)]\s*/u, "")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();

const significantWords = (value: string) =>
  normalizeHeading(value)
    .split(" ")
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));

/**
 * A funder's heading and the generated heading often differ by a word
 * ("Community Need" vs "Community & Market Need"), so a heading counts as
 * present when every significant word of the required heading appears in a
 * section title.
 */
const headingMatches = (sectionTitle: string, requiredHeading: string) => {
  const section = normalizeHeading(sectionTitle);
  const required = normalizeHeading(requiredHeading);
  if (!section || !required) return false;
  if (section === required || section.includes(required) || required.includes(section)) return true;
  const words = significantWords(requiredHeading);
  return words.length > 0 && words.every((word) => section.includes(word));
};

const templateLimit = (type: DocumentType, sectionTitle: string) =>
  documentSpecs[type].sections.find(
    (section) =>
      normalizeHeading(section.title) === normalizeHeading(sectionTitle) ||
      headingMatches(sectionTitle, section.title),
  )?.maxWords;

/**
 * The documents the notice requires, in the order the notice names them.
 * Nothing here is chosen by the applicant: reading the notice is the input.
 */
export function requiredDocumentsFromNotice(
  bom: GrantRequirementBOM | null,
  fallbackType: DocumentType,
): RequiredDocument[] {
  const byType = new Map<DocumentType, RequiredDocument>();
  for (const item of bom?.aiDraftableDocuments ?? []) {
    const type = NOTICE_TO_DOCUMENT[item.documentType];
    if (!type) continue;
    // Every package already contains a tailored cover letter and cover sheet.
    // Drafting another one would put two cover letters in the same zip.
    if (type === "cover_letter") continue;
    const spec = documentSpecs[type];
    const existing = byType.get(type);
    const headings = item.requiredHeadings.length
      ? [...(existing?.headings ?? []), ...item.requiredHeadings]
      : (existing?.headings ?? spec.sections.map((section) => section.title));
    byType.set(type, {
      type,
      label: spec.label,
      ...(item.documentTitle
        ? { noticeTitle: item.documentTitle }
        : existing?.noticeTitle
          ? { noticeTitle: existing.noticeTitle }
          : {}),
      headings: [...new Set(headings)],
      wordLimits: { ...(existing?.wordLimits ?? {}), ...(item.wordLimitsPerSection ?? {}) },
      pageLimits: { ...(existing?.pageLimits ?? {}), ...(item.pageLimitsPerSection ?? {}) },
      fileFormats: [...new Set([...(existing?.fileFormats ?? []), ...(item.fileFormats ?? [])])],
      assumed: false,
    });
  }
  if (byType.size > 0) return [...byType.values()];
  const spec = documentSpecs[fallbackType];
  return [
    {
      type: fallbackType,
      label: spec.label,
      headings: spec.sections.map((section) => section.title),
      wordLimits: {},
      pageLimits: {},
      fileFormats: [],
      assumed: true,
    },
  ];
}

/**
 * Deterministic standards check for one drafted document. It mirrors what a
 * funder rejects at intake: a missing required section, an over-limit section,
 * a leftover placeholder, or a file format AutoGrant cannot produce.
 */
export function checkDocument(input: {
  type: DocumentType;
  sections: readonly Section[];
  required?: RequiredDocument | undefined;
  bom?: GrantRequirementBOM | null | undefined;
}): DocumentCheck {
  const { type, sections } = input;
  const spec = documentSpecs[type];
  const required = input.required;
  const bom = input.bom ?? null;
  const issues: StandardsIssue[] = [];
  const words = sections.reduce((total, section) => total + wordCount(section.body), 0);

  if (sections.length === 0) {
    issues.push({
      code: "no-sections",
      message: "The document has no sections.",
      severity: "blocking",
    });
  }

  for (const section of sections) {
    if (!section.body.trim()) {
      issues.push({
        code: "empty-section",
        message: `"${section.title}" is empty.`,
        severity: "blocking",
      });
      continue;
    }
    if (PLACEHOLDER.test(section.body)) {
      issues.push({
        code: "unresolved-placeholder",
        message: `"${section.title}" still contains an unresolved placeholder such as [Needs evidence: …].`,
        severity: "blocking",
      });
    }
    if (MARKDOWN.test(section.body)) {
      issues.push({
        code: "markdown-markers",
        message: `"${section.title}" contains markdown markers that will be stripped on export; check the rendered wording.`,
        severity: "warning",
      });
    }
    const funderLimit = Object.entries(required?.wordLimits ?? {}).find(([heading]) =>
      headingMatches(section.title, heading),
    )?.[1];
    const limit = funderLimit ?? templateLimit(type, section.title);
    const sectionWords = wordCount(section.body);
    if (limit !== undefined && sectionWords > limit) {
      issues.push({
        code: "section-word-limit",
        message: `"${section.title}" is ${sectionWords} words; the limit is ${limit}.`,
        severity: "blocking",
      });
    }
  }

  for (const heading of required?.headings ?? []) {
    if (!sections.some((section) => headingMatches(section.title, heading))) {
      issues.push({
        code: "missing-required-section",
        message: `The required section "${heading}" is missing.`,
        severity: "blocking",
      });
    }
  }

  const totalLimit = bom?.formatting.wordCountLimit;
  if (totalLimit !== undefined && words > totalLimit) {
    issues.push({
      code: "total-word-limit",
      message: `The document is ${words} words; the notice limits it to ${totalLimit}.`,
      severity: "blocking",
    });
  }

  const pageLimit = bom?.formatting.pageLimit;
  const estimatedPages = Math.ceil(words / 450);
  if (pageLimit !== undefined && estimatedPages > pageLimit) {
    issues.push({
      code: "page-limit-estimate",
      message: `About ${estimatedPages} pages at 450 words per page; the notice allows ${pageLimit}. Check the rendered PDF.`,
      severity: "warning",
    });
  }

  for (const format of required?.fileFormats ?? []) {
    const clean = format.toLowerCase().replace(/^\./u, "").trim();
    if (clean && !GENERATED_FORMATS.has(clean)) {
      issues.push({
        code: "unsupported-format",
        message: `The notice requires a ${clean} file; AutoGrant exports PDF, DOCX and TXT only. Produce that file in the funder's system.`,
        severity: "blocking",
      });
    }
  }

  if (!spec) {
    issues.push({
      code: "unknown-document",
      message: "That document type is not part of the drafting policy.",
      severity: "blocking",
    });
  }

  return {
    type,
    label: spec.label,
    words,
    sections: sections.length,
    issues,
    passes: !issues.some((issue) => issue.severity === "blocking"),
  };
}

/**
 * Whether the package can be filed as-is. Missing required documents, unresolved
 * placeholders, and over-limit sections stop the export instead of shipping a
 * package a funder would reject.
 */
export function checkPackage(input: {
  documents: Partial<Record<DocumentType, { sections: readonly Section[] }>>;
  required: readonly RequiredDocument[];
  bom?: GrantRequirementBOM | null | undefined;
  hasValidBudget: boolean;
}): PackageReadiness {
  const blocking: string[] = [];
  const warnings: string[] = [];
  const missing: RequiredDocument[] = [];
  const checks: DocumentCheck[] = [];

  for (const document of input.required) {
    const drafted = input.documents[document.type];
    // The budget tab produces the budget and its justification together, so a
    // valid budget satisfies a required budget justification.
    if (!drafted && !(document.type === "budget_justification" && input.hasValidBudget)) {
      missing.push(document);
      blocking.push(`${document.label} has not been drafted.`);
    }
  }

  const checked = new Set<DocumentType>();
  for (const document of input.required) {
    const drafted = input.documents[document.type];
    if (!drafted || checked.has(document.type)) continue;
    checked.add(document.type);
    const check = checkDocument({
      type: document.type,
      sections: drafted.sections,
      required: document,
      bom: input.bom ?? null,
    });
    checks.push(check);
    for (const issue of check.issues) {
      if (issue.severity === "blocking") blocking.push(`${check.label}: ${issue.message}`);
      else warnings.push(`${check.label}: ${issue.message}`);
    }
  }

  for (const [type, drafted] of Object.entries(input.documents)) {
    if (!drafted || checked.has(type as DocumentType)) continue;
    const check = checkDocument({
      type: type as DocumentType,
      sections: drafted.sections,
      bom: input.bom ?? null,
    });
    checks.push(check);
    for (const issue of check.issues) {
      if (issue.severity === "blocking") blocking.push(`${check.label}: ${issue.message}`);
      else warnings.push(`${check.label}: ${issue.message}`);
    }
  }

  if (!input.bom || input.required.every((document) => document.assumed)) {
    warnings.push(
      "The official notice has not been read, so the required document set is the usual one for this program type. Read the notice before filing.",
    );
  }

  return {
    ready: blocking.length === 0,
    missing,
    documents: checks,
    blocking,
    warnings,
  };
}
