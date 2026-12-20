import {
  cleanCriterionText,
  documentSpecs,
  isNarrativeFunderPrompt,
  narrativePromptSections,
  wordCount,
  type DocumentType,
  type SectionSpec,
} from "./proposal-policy";
import type { GrantRequirementBOM } from "./rfp-parser";
import type { DossierState } from "@/lib/grants/dossier-state";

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
/** Funder wording for a file type, mapped to the extension it means. */
const FORMAT_ALIASES: Record<string, string> = {
  excel: "xlsx",
  xls: "xlsx",
  spreadsheet: "xlsx",
  word: "docx",
  "word document": "docx",
  "microsoft word": "docx",
  pdf: "pdf",
  "adobe pdf": "pdf",
  txt: "txt",
  text: "txt",
  docx: "docx",
  xlsx: "xlsx",
};
const formatExtension = (format: string) =>
  FORMAT_ALIASES[format.trim().toLowerCase()] ?? format.trim().toLowerCase().replace(/^\./u, "");
const PLACEHOLDER =
  /\[(?:needs?|tbd|insert|confirm|todo)\b[^\]]*\]|\b(?:TODO|TBD)\b|scaffold: replace this paragraph with your own answer before filing\./iu;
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
  /** Character limits per section, when the notice states them. */
  characterLimits: Record<string, number>;
  /** The funder's own wording for a section, quoted from the notice. */
  prompts: Record<string, string>;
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
  if (section === required) return true;
  // Every meaningful word of the funder's heading must be present. A short
  // generic title ("Need") must not satisfy a fuller required heading
  // ("Community Need and Market Analysis").
  const words = significantWords(requiredHeading);
  if (words.length === 0) return section.includes(required) || required.includes(section);
  return words.every((word) => section.includes(word));
};

const templateLimit = (type: DocumentType, sectionTitle: string) =>
  documentSpecs[type].sections.find(
    (section) =>
      normalizeHeading(section.title) === normalizeHeading(sectionTitle) ||
      headingMatches(sectionTitle, section.title),
  )?.maxWords;

type NoticePrompt = {
  question: string;
  maxWords?: number | undefined;
  maxCharacters?: number | undefined;
  maxPages?: number | undefined;
};

/**
 * A notice often puts the limit on a question instead of on a heading. Attach
 * the funder's question to the one heading its wording answers, and only when
 * that match is unique: two similar questions must never swap their limits.
 * A heading of one meaningful word is too loose to match, so it gets nothing.
 */
function noticeLimitsForHeadings(
  headings: readonly string[],
  prompts: readonly NoticePrompt[],
): {
  wordLimits: Record<string, number>;
  characterLimits: Record<string, number>;
  pageLimits: Record<string, number>;
  wording: Record<string, string>;
} {
  const matched = new Map<number, string[]>();
  for (const heading of headings) {
    if (significantWords(heading).length < 2) continue;
    const indexes = prompts.flatMap((prompt, index) =>
      headingMatches(prompt.question, heading) ? [index] : [],
    );
    if (indexes.length !== 1) continue;
    const index = indexes[0]!;
    matched.set(index, [...(matched.get(index) ?? []), heading]);
  }
  const wordLimits: Record<string, number> = {};
  const characterLimits: Record<string, number> = {};
  const pageLimits: Record<string, number> = {};
  const wording: Record<string, string> = {};
  for (const [index, headingsForPrompt] of matched) {
    // One question that appears to answer two headings is ambiguous, so it
    // keeps its wording and limits out of both.
    if (headingsForPrompt.length !== 1) continue;
    const prompt = prompts[index]!;
    const heading = headingsForPrompt[0]!;
    wording[heading] = prompt.question.trim();
    if (prompt.maxWords !== undefined) wordLimits[heading] = prompt.maxWords;
    if (prompt.maxCharacters !== undefined) characterLimits[heading] = prompt.maxCharacters;
    if (prompt.maxPages !== undefined) pageLimits[heading] = prompt.maxPages;
  }
  return { wordLimits, characterLimits, pageLimits, wording };
}

/**
 * Attachment documents have their own required headings and are not answer
 * boxes. When a notice's written questions do not match its narrative
 * headings, those attachments stay while the questions become the answer
 * boxes.
 */
const ATTACHMENT_DOCUMENT_TYPES = new Set<DocumentType>([
  "federal_biosketch",
  "facilities_resources",
  "letter_commitment_template",
  "letter_of_support_template",
  "ai_use_disclosure",
]);

/** One answer box per funder question, with that question's own limit. */
function promptDocumentFromSections(
  bom: GrantRequirementBOM | null,
  sections: readonly SectionSpec[],
): RequiredDocument {
  const type: DocumentType =
    bom?.formatting.submissionMedium === "portal_text_fields"
      ? "portal_answers"
      : "funder_requested";
  const wordLimits: Record<string, number> = {};
  const characterLimits: Record<string, number> = {};
  const pageLimits: Record<string, number> = {};
  for (const section of sections) {
    if (section.maxWords !== undefined) wordLimits[section.title] = section.maxWords;
    if (section.maxCharacters !== undefined) characterLimits[section.title] = section.maxCharacters;
    if (section.maxPages !== undefined) pageLimits[section.title] = section.maxPages;
  }
  return {
    type,
    label: documentSpecs[type].label,
    noticeTitle: "Application questions from the notice",
    headings: sections.map((section) => section.title),
    wordLimits,
    characterLimits,
    pageLimits,
    // The heading is the funder's own question here, so no second copy is needed.
    prompts: {},
    fileFormats: [],
    assumed: false,
  };
}

/**
 * The documents the notice requires, in the order the notice names them.
 * Nothing here is chosen by the applicant: reading the notice is the input.
 */
export function requiredDocumentsFromNotice(
  bom: GrantRequirementBOM | null,
  fallbackType: DocumentType,
  options: { verifiedOnly?: boolean } = {},
): RequiredDocument[] {
  const byType = new Map<DocumentType, RequiredDocument>();
  const noticeDocuments = bom?.aiDraftableDocuments ?? [];
  const hasExplicitHeadings = noticeDocuments.some((item) => item.requiredHeadings.length > 0);
  const promptSections = narrativePromptSections(bom?.extractedPrompts);
  // A notice item with no headings is an attachment, a form or a prompt-only
  // request. Use the headings only when the notice actually states headings;
  // otherwise the funder's extracted questions decide the boxes.
  if (hasExplicitHeadings) {
    for (const item of noticeDocuments) {
      const type = NOTICE_TO_DOCUMENT[item.documentType];
      if (!type) continue;
      // A notice item with no headings is an attachment or form the funder wants
      // ("Excel project budget"), not a narrative. Drafting it would invent a
      // document; checkPackage warns that the applicant must create it instead.
      if (
        item.requiredHeadings.length === 0 &&
        (type === "funder_requested" || options.verifiedOnly)
      )
        continue;
      // Every package already contains a tailored cover letter and cover sheet.
      // Drafting another one would put two cover letters in the same zip.
      if (type === "cover_letter") continue;
      const spec = documentSpecs[type];
      const existing = byType.get(type);
      const headings = item.requiredHeadings.length
        ? [...(existing?.headings ?? []), ...item.requiredHeadings]
        : (existing?.headings ?? spec.sections.map((section) => section.title));
      const noticeLimits = noticeLimitsForHeadings(headings, bom?.extractedPrompts ?? []);
      byType.set(type, {
        type,
        label: spec.label,
        ...(item.documentTitle
          ? { noticeTitle: item.documentTitle }
          : existing?.noticeTitle
            ? { noticeTitle: existing.noticeTitle }
            : {}),
        headings: [...new Set(headings)],
        wordLimits: {
          ...noticeLimits.wordLimits,
          ...(existing?.wordLimits ?? {}),
          ...(item.wordLimitsPerSection ?? {}),
        },
        characterLimits: {
          ...(existing?.characterLimits ?? {}),
          ...noticeLimits.characterLimits,
        },
        prompts: { ...(existing?.prompts ?? {}), ...noticeLimits.wording },
        pageLimits: {
          ...noticeLimits.pageLimits,
          ...(existing?.pageLimits ?? {}),
          ...(item.pageLimitsPerSection ?? {}),
        },
        fileFormats: [...new Set([...(existing?.fileFormats ?? []), ...(item.fileFormats ?? [])])],
        assumed: false,
      });
    }
    // Separate questions often use different words than the notice's headings
    // ("Use of Funds" vs "What will you buy?"). A heading must never hide a
    // question or drop its limit. When any written question has no heading,
    // use the questions themselves as the answer boxes with their own limits.
    if (promptSections.length >= 1) {
      const attachedQuestionWording = new Set(
        [...byType.values()]
          .flatMap((document) => Object.values(document.prompts))
          .map(normalizeHeading),
      );
      const unattached = promptSections.some(
        (section) => !attachedQuestionWording.has(normalizeHeading(section.title)),
      );
      if (unattached) {
        const promptDocument = promptDocumentFromSections(bom, promptSections);
        const attachments = [...byType.values()].filter((document) =>
          ATTACHMENT_DOCUMENT_TYPES.has(document.type),
        );
        return [promptDocument, ...attachments];
      }
    }
  }
  const preferPortal =
    options.verifiedOnly && bom?.formatting.submissionMedium === "portal_text_fields";
  if (byType.size > 0 && !preferPortal) return [...byType.values()];
  // Some notices list the questions to answer without naming a document. Those
  // questions are the document: draft the funder's own prompts instead of
  // inventing a document type the program never asked for. Only written-response
  // prompts count — portal field labels, yes/no eligibility questions and
  // attestations are form fields the applicant fills, not narrative sections.
  const narrativePrompts = (bom?.extractedPrompts ?? []).filter(
    (prompt) => typeof prompt?.question === "string" && isNarrativeFunderPrompt(prompt.question),
  );
  const limit = options.verifiedOnly ? 40 : 8;
  if (
    options.verifiedOnly &&
    (narrativePrompts.length > limit ||
      narrativePrompts.some((item) => item.question.trim().length > 300))
  )
    return [];
  const promptDocumentSections = narrativePromptSections(narrativePrompts)
    .slice(0, limit)
    .map((section) => ({
      ...section,
      title: options.verifiedOnly ? section.title : section.title.slice(0, 220),
    }));
  if (promptDocumentSections.length >= 1) {
    const promptDocument = promptDocumentFromSections(bom, promptDocumentSections);
    return [
      ...(options.verifiedOnly
        ? [...byType.values()].filter((item) => item.type !== promptDocument.type)
        : []),
      promptDocument,
    ];
  }
  // Some notices publish only the funder's scoring criteria. Those criteria
  // still define what the reviewer scores, so draft one document with a
  // section for each scored subject instead of returning an empty packet.
  const criteriaHeadings = [
    ...new Set(
      (bom?.rubricCriteria ?? [])
        .map((criterion) =>
          typeof criterion?.criterion === "string" ? cleanCriterionText(criterion.criterion) : "",
        )
        .filter(Boolean),
    ),
  ].slice(0, 10);
  if (byType.size === 0 && criteriaHeadings.length > 0) {
    const type: DocumentType =
      bom?.formatting.submissionMedium === "portal_text_fields"
        ? "portal_answers"
        : "funder_requested";
    return [
      {
        type,
        label: documentSpecs[type].label,
        noticeTitle: "Application scored on the funder's criteria",
        headings: criteriaHeadings,
        wordLimits: {},
        characterLimits: {},
        prompts: {},
        pageLimits: {},
        fileFormats: [],
        assumed: false,
      },
    ];
  }
  if (options.verifiedOnly) return [...byType.values()];
  const spec = documentSpecs[fallbackType];
  return [
    {
      type: fallbackType,
      label: spec.label,
      headings: spec.sections.map((section) => section.title),
      wordLimits: {},
      characterLimits: {},
      prompts: {},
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
    const characterLimit = Object.entries(required?.characterLimits ?? {}).find(([heading]) =>
      headingMatches(section.title, heading),
    )?.[1];
    const sectionCharacters = section.body.trim().length;
    if (characterLimit !== undefined && sectionCharacters > characterLimit) {
      issues.push({
        code: "section-character-limit",
        message: `"${section.title}" is ${sectionCharacters} characters; the limit is ${characterLimit}.`,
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
    const clean = formatExtension(format);
    if (clean && !GENERATED_FORMATS.has(clean)) {
      const documentName = (required?.noticeTitle ?? spec.label).trim();
      issues.push({
        code: "unsupported-format",
        message: `The notice requires a ${clean} file for ${documentName}. Create "${documentName.replace(/[\\/:*?"<>|]+/gu, "-")}.${clean}" in the funder's system (or with an approved tool); AutoGrant exports PDF, DOCX and TXT only.`,
        severity: "warning",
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
  dossierState?: DossierState | null | undefined;
  dossierMissing?: readonly string[] | undefined;
}): PackageReadiness {
  const blocking: string[] = [];
  const warnings: string[] = [];
  const missing: RequiredDocument[] = [];
  const checks: DocumentCheck[] = [];

  const dossierState = input.dossierState ?? input.bom?.dossierState;
  if (dossierState && dossierState !== "verified") {
    const missingParts = (input.dossierMissing ?? input.bom?.dossierMissing ?? [])
      .map((item) => item.trim())
      .filter(Boolean);
    const detail = missingParts.slice(0, 5).join(" ");
    blocking.push(
      dossierState === "blocked"
        ? `The Funder dossier is blocked: ${detail || "the official notice could not be read."} Open the Funder portal or upload the notice, then read it again.`
        : `The Funder dossier is partial: ${detail || "some required parts were not found."} Upload or paste the missing notice, then read it again.`,
    );
  }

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

  for (const item of input.bom?.aiDraftableDocuments ?? []) {
    if (item.requiredHeadings.length > 0) continue;
    const name = item.documentTitle?.trim();
    if (!name) continue;
    const formats = (item.fileFormats ?? []).map(formatExtension).filter(Boolean);
    warnings.push(
      `The notice also lists ${name}${formats.length ? ` (${formats.join(", ")})` : ""}. Create that file yourself; AutoGrant drafts narratives, not attachment forms.`,
    );
  }

  if (!input.bom) {
    warnings.push(
      "The official notice has not been read, so the required document set is the usual one for this program type. Read the notice before filing.",
    );
  } else if (input.required.every((document) => document.assumed)) {
    warnings.push(
      "The notice stated no application document or question that could be verified, so the usual document for this program type is drafted. Confirm the required documents in the funder's portal.",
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
