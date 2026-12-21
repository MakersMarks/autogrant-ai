import { z } from "zod";
import { documentTypes, isRestrictedDocumentRequest } from "./proposal-policy";
import { isProfileOrChoiceField } from "@/lib/grants/application-form";
import {
  detectOpenProposalAllowed,
  detectRubricExpected,
  evaluateDossier,
} from "@/lib/grants/dossier-state";

export const administrativeRequirementSchema = z.object({
  id: z.string().min(1).max(200),
  category: z.enum([
    "deadline",
    "format",
    "length",
    "attachment",
    "eligibility",
    "budget",
    "registration",
    "submission",
    "narrative",
    "other",
  ]),
  label: z.string().min(1).max(200),
  requirement: z.string().min(1).max(600),
  evidenceQuote: z.string().trim().min(5).max(900),
  offset: z.number().int().nonnegative().optional(),
  sourceUrl: z.string().url().max(2048).optional(),
});

export const readCoverageSchema = z.object({
  documents: z.number().int().nonnegative(),
  characters: z.number().int().nonnegative(),
  sections: z.number().int().nonnegative(),
  chunks: z.number().int().nonnegative(),
  aiChunks: z.number().int().nonnegative(),
  fullyRead: z.boolean(),
  truncatedCharacters: z.number().int().nonnegative(),
  notes: z.array(z.string().max(500)).max(30),
});

export const grantSourceDocumentSchema = z.object({
  label: z.string().min(1).max(300),
  url: z.string().url().max(2048).optional(),
  kind: z.string().min(1).max(20),
  characters: z.number().int().nonnegative(),
});

export const grantRequirementBOMSchema = z.object({
  grantId: z.string().min(1).max(200),
  grantTitle: z.string().min(1).max(500),
  guidelinesUrl: z.string().url().max(2048).optional(),
  /** The funder's own summary of the program, saved so the tracker can show it. */
  summaryText: z.string().trim().max(8000).optional(),
  extractionStatus: z.enum(["full", "partial", "portal_only"]).optional(),
  extractionNotes: z.array(z.string().max(500)).max(40).optional(),
  /** One clear state for the whole Funder dossier, with named missing parts. */
  dossierState: z.enum(["verified", "partial", "blocked"]).optional(),
  dossierMissing: z.array(z.string().max(500)).max(40).optional(),
  openProposalAllowed: z.boolean().optional(),
  rubricPublished: z.boolean().optional(),
  readerLimits: z
    .object({
      maxLinkedDocuments: z.number().int().positive(),
      maxDiscoveredLinks: z.number().int().positive(),
      maxSourceCharacters: z.number().int().positive(),
      maxSourceBytes: z.number().int().positive(),
      maxHtmlBytes: z.number().int().positive(),
      maxPrompts: z.number().int().positive(),
      maxCriteria: z.number().int().positive(),
      maxNarrativePrompts: z.number().int().positive(),
      limitHits: z.array(z.string().max(500)).max(30).optional(),
    })
    .optional(),
  extractedPrompts: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(2000),
        evidenceQuote: z.string().trim().min(5).max(1000),
        sourceUrl: z.string().url().max(2048).optional(),
        maxWords: z.number().int().positive().optional(),
        maxCharacters: z.number().int().positive().optional(),
        maxPages: z.number().int().positive().optional(),
        /** True when the applicant pasted the question from the funder portal. */
        userProvided: z.boolean().optional(),
      }),
    )
    .max(250)
    .optional(),
  rubricCriteria: z
    .array(
      z.object({
        criterion: z.string().trim().min(1).max(500),
        evidenceQuote: z.string().trim().min(5).max(1000),
        sourceUrl: z.string().url().max(2048).optional(),
        weightPercent: z.number().min(0).max(100).optional(),
        /** True when the applicant pasted the criterion from the funder portal. */
        userProvided: z.boolean().optional(),
      }),
    )
    .max(150)
    .optional(),
  /** The window the funder gives the work, when the notice states one. */
  periodOfPerformance: z
    .object({
      months: z.number().int().positive().max(120).optional(),
      evidenceQuote: z.string().trim().min(5).max(1000),
      sourceUrl: z.string().url().max(2048).optional(),
    })
    .optional(),
  formatting: z.object({
    pageLimit: z.number().int().positive().optional(),
    wordCountLimit: z.number().int().positive().optional(),
    fontFamilyRequired: z.string().min(1).max(100).optional(),
    fontSizePoints: z.number().int().min(8).max(14).optional(),
    submissionMedium: z.enum(["pdf_upload", "portal_text_fields", "hard_copy_mail", "not_stated"]),
    evidenceQuote: z.string().trim().min(5).max(1000).optional(),
    sourceUrl: z.string().url().max(2048).optional(),
  }),
  aiDraftableDocuments: z
    .array(
      z.object({
        documentTitle: z.string().trim().min(1).max(200).optional(),
        documentType: z.enum([
          "executive_summary",
          "institutional",
          "portal_answers",
          "project_narrative",
          "letter_of_inquiry",
          "budget_justification",
          "short_answers",
          "federal_biosketch",
          "facilities_resources",
          "letter_commitment_template",
          "ai_use_disclosure",
          "data_management_plan",
          "commercialization_roadmap",
          "financial_projections",
          "video_pitch_script",
          "cover_letter",
          "project_abstract",
          "statement_of_need",
          "scope_of_work",
          "logic_model",
          "evaluation_plan",
          "sustainability_plan",
          "risk_management_plan",
          "timeline_workplan",
          "key_personnel",
          "organizational_capacity",
          "letter_of_support_template",
          "dissemination_plan",
          "funder_requested",
        ]),
        requiredHeadings: z.array(z.string().min(1).max(300)).max(30),
        wordLimitsPerSection: z.record(z.string(), z.number().int().positive()).optional(),
        pageLimitsPerSection: z.record(z.string(), z.number().int().positive()).optional(),
        fileFormats: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
        evidenceQuote: z.string().trim().min(5).max(1000).optional(),
        sourceUrl: z.string().url().max(2048).optional(),
      }),
    )
    .max(40),
  userRequiredEvidence: z
    .array(
      z.object({
        evidenceId: z.string().min(1).max(200),
        name: z.string().min(1).max(300),
        category: z.enum(["legal_tax", "license_permit", "financial", "vendor_quote"]),
        isMandatory: z.boolean(),
        reason: z.string().min(1).max(1000),
        evidenceQuote: z.string().trim().min(5).max(1000).optional(),
        sourceUrl: z.string().url().max(2048).optional(),
        autoMatchVaultTag: z.string().min(1).max(200),
        fileFormats: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
      }),
    )
    .max(50),
  administrativeRequirements: z.array(administrativeRequirementSchema).max(300).optional(),
  coverage: readCoverageSchema.optional(),
  sourceDocuments: z.array(grantSourceDocumentSchema).max(40).optional(),
});

export type GrantRequirementBOM = z.infer<typeof grantRequirementBOMSchema>;

/**
 * One checklist belongs to one grant. Refuse it anywhere it arrives for
 * another grant, before it can be saved, loaded or sent to the writer.
 */
export function assertRequirementsForGrant(
  requirements: Pick<GrantRequirementBOM, "grantId">,
  grantId: string | null | undefined,
): void {
  if (!grantId || requirements.grantId !== grantId) {
    throw new Error(
      "The requirements checklist belongs to a different grant. Nothing was saved or drafted.",
    );
  }
}

type RequirementDocumentType = GrantRequirementBOM["aiDraftableDocuments"][number]["documentType"];
type EvidenceCategory = GrantRequirementBOM["userRequiredEvidence"][number]["category"];
type SubmissionMedium = GrantRequirementBOM["formatting"]["submissionMedium"];

// Derive aliases from the canonical catalog so a newly added document type can
// never be silently dropped when a solicitation names it.
const DOCUMENT_TYPES: Record<string, RequirementDocumentType> = {
  ...(Object.fromEntries(documentTypes.map((type) => [type.replace(/_/gu, ""), type])) as Record<
    string,
    RequirementDocumentType
  >),
  executivesummary: "executive_summary",
  summary: "executive_summary",
  institutional: "institutional",
  institutionalproposal: "institutional",
  portalanswers: "portal_answers",
  shortanswers: "short_answers",
  projectnarrative: "project_narrative",
  letterofinquiry: "letter_of_inquiry",
  loi: "letter_of_inquiry",
  budgetjustification: "budget_justification",
  federalbiosketch: "federal_biosketch",
  facilitiesresources: "facilities_resources",
  facilitiesandresources: "facilities_resources",
  lettercommitmenttemplate: "letter_commitment_template",
  letterofcommitment: "letter_commitment_template",
  aiusedisclosure: "ai_use_disclosure",
  datamanagementplan: "data_management_plan",
  commercializationroadmap: "commercialization_roadmap",
  financialprojections: "financial_projections",
  videopitchscript: "video_pitch_script",
};

const EVIDENCE_CATEGORIES: Record<string, EvidenceCategory> = {
  legaltax: "legal_tax",
  legal: "legal_tax",
  tax: "legal_tax",
  licensepermit: "license_permit",
  license: "license_permit",
  permit: "license_permit",
  financial: "financial",
  finance: "financial",
  vendorquote: "vendor_quote",
  quote: "vendor_quote",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function positiveInteger(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value.trim()) : value;
  return typeof parsed === "number" && Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function fontSizePoints(value: unknown): number | undefined {
  const match = /\b(\d{1,2})(?:\s*(?:pt|point))?\b/iu.exec(String(value ?? ""));
  const parsed = match ? Number(match[1]) : NaN;
  return Number.isInteger(parsed) && parsed >= 8 && parsed <= 14 ? parsed : undefined;
}

function weightPercent(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value.replace(/[%\s]/gu, "")) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed >= 0 && parsed <= 100
    ? parsed
    : undefined;
}

function publicHttpUrl(value: unknown): string | undefined {
  const candidate = text(value);
  if (!candidate) return undefined;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map(text).filter((item): item is string => Boolean(item));
}

function positiveIntegerRecord(value: unknown): Record<string, number> | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const entries = Object.entries(record)
    .map(([key, item]) => [key.trim(), positiveInteger(item)] as const)
    .filter(
      (entry): entry is readonly [string, number] => Boolean(entry[0]) && entry[1] !== undefined,
    );
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function documentType(value: unknown): RequirementDocumentType | undefined {
  const candidate = text(value)
    ?.toLowerCase()
    .replace(/[^a-z0-9]/gu, "");
  return candidate ? DOCUMENT_TYPES[candidate] : undefined;
}

function evidenceCategory(value: unknown): EvidenceCategory | undefined {
  const candidate = text(value)
    ?.toLowerCase()
    .replace(/[^a-z0-9]/gu, "");
  return candidate ? EVIDENCE_CATEGORIES[candidate] : undefined;
}

function submissionMedium(value: unknown): SubmissionMedium {
  const candidate = text(value)?.toLowerCase() ?? "";
  if (/pdf|upload/iu.test(candidate)) return "pdf_upload";
  if (/portal|text/iu.test(candidate)) return "portal_text_fields";
  if (/hard|mail/iu.test(candidate)) return "hard_copy_mail";
  return "not_stated";
}

/**
 * Models occasionally return a valid checklist inside a wrapper, omit optional
 * arrays, use a display label for a document type, or write "30%" instead of
 * 30. Those are formatting differences, not reasons to discard an otherwise
 * grounded checklist. This normalizer keeps only recognizable, explicitly
 * supplied items; quote verification still runs afterwards, so no requirement
 * is invented or accepted without source support.
 */
function normalizeRequirementShape(
  value: unknown,
  input: { grantId: string; grantTitle: string },
): unknown {
  const root = Array.isArray(value) && value.length === 1 ? asRecord(value[0]) : asRecord(value);
  if (!root) return value;
  const unwrapped =
    asRecord(root["checklist"]) ?? asRecord(root["requirements"]) ?? asRecord(root["data"]) ?? root;
  const recognized = [
    "extractedPrompts",
    "applicationPrompts",
    "prompts",
    "rubricCriteria",
    "criteria",
    "aiDraftableDocuments",
    "documents",
    "userRequiredEvidence",
    "requiredEvidence",
    "formatting",
  ].some((key) => key in unwrapped);
  if (!recognized) return value;

  const promptSource =
    unwrapped["extractedPrompts"] ?? unwrapped["applicationPrompts"] ?? unwrapped["prompts"];
  const extractedPrompts = Array.isArray(promptSource)
    ? promptSource.flatMap((item) => {
        const record = asRecord(item);
        if (!record) return [];
        const question = text(record["question"]);
        const evidenceQuote = text(record["evidenceQuote"]);
        if (!question || !evidenceQuote || evidenceQuote.length < 5) return [];
        return [
          {
            question,
            evidenceQuote,
            ...(publicHttpUrl(record["sourceUrl"])
              ? { sourceUrl: publicHttpUrl(record["sourceUrl"]) }
              : {}),
            ...(positiveInteger(record["maxWords"])
              ? { maxWords: positiveInteger(record["maxWords"]) }
              : {}),
            ...(positiveInteger(record["maxCharacters"])
              ? { maxCharacters: positiveInteger(record["maxCharacters"]) }
              : {}),
            ...(positiveInteger(record["maxPages"])
              ? { maxPages: positiveInteger(record["maxPages"]) }
              : {}),
          },
        ];
      })
    : [];

  const criteriaSource = unwrapped["rubricCriteria"] ?? unwrapped["criteria"];
  const rubricCriteria = Array.isArray(criteriaSource)
    ? criteriaSource.flatMap((item) => {
        const record = asRecord(item);
        if (!record) return [];
        const criterion = text(record["criterion"]);
        const evidenceQuote = text(record["evidenceQuote"]);
        if (!criterion || !evidenceQuote || evidenceQuote.length < 5) return [];
        return [
          {
            criterion,
            evidenceQuote,
            ...(publicHttpUrl(record["sourceUrl"])
              ? { sourceUrl: publicHttpUrl(record["sourceUrl"]) }
              : {}),
            ...(weightPercent(record["weightPercent"]) !== undefined
              ? { weightPercent: weightPercent(record["weightPercent"]) }
              : {}),
          },
        ];
      })
    : [];

  const documentSource = unwrapped["aiDraftableDocuments"] ?? unwrapped["documents"];
  const aiDraftableDocuments = Array.isArray(documentSource)
    ? documentSource.flatMap((item) => {
        const record = asRecord(item);
        if (!record) return [];
        const rawType = text(record["documentType"]);
        const type =
          documentType(rawType) ??
          (rawType && !isRestrictedDocumentRequest(rawType) ? "funder_requested" : undefined);
        if (!type) return [];
        const documentTitle =
          text(record["documentTitle"]) ??
          (type === "funder_requested" ? (rawType ?? undefined) : undefined);
        const evidenceQuote = text(record["evidenceQuote"]);
        return [
          {
            documentType: type,
            ...(documentTitle ? { documentTitle } : {}),
            requiredHeadings: stringList(record["requiredHeadings"]) ?? [],
            ...(positiveIntegerRecord(record["wordLimitsPerSection"])
              ? { wordLimitsPerSection: positiveIntegerRecord(record["wordLimitsPerSection"]) }
              : {}),
            ...(positiveIntegerRecord(record["pageLimitsPerSection"])
              ? { pageLimitsPerSection: positiveIntegerRecord(record["pageLimitsPerSection"]) }
              : {}),
            ...(stringList(record["fileFormats"])
              ? { fileFormats: stringList(record["fileFormats"]) }
              : {}),
            ...(evidenceQuote && evidenceQuote.length >= 5 ? { evidenceQuote } : {}),
            ...(publicHttpUrl(record["sourceUrl"])
              ? { sourceUrl: publicHttpUrl(record["sourceUrl"]) }
              : {}),
          },
        ];
      })
    : [];

  const evidenceSource = unwrapped["userRequiredEvidence"] ?? unwrapped["requiredEvidence"];
  const userRequiredEvidence = Array.isArray(evidenceSource)
    ? evidenceSource.flatMap((item, index) => {
        const record = asRecord(item);
        if (!record) return [];
        const name = text(record["name"]);
        const category = evidenceCategory(record["category"]);
        if (!name || !category) return [];
        const evidenceQuote = text(record["evidenceQuote"]);
        return [
          {
            evidenceId: text(record["evidenceId"]) ?? `evidence-${index + 1}`,
            name,
            category,
            isMandatory: record["isMandatory"] === true,
            reason: text(record["reason"]) ?? name,
            ...(evidenceQuote && evidenceQuote.length >= 5 ? { evidenceQuote } : {}),
            ...(publicHttpUrl(record["sourceUrl"])
              ? { sourceUrl: publicHttpUrl(record["sourceUrl"]) }
              : {}),
            autoMatchVaultTag:
              text(record["autoMatchVaultTag"]) ??
              name
                .toLowerCase()
                .replace(/[^a-z0-9]+/gu, "_")
                .replace(/^_|_$/gu, ""),
            ...(stringList(record["fileFormats"])
              ? { fileFormats: stringList(record["fileFormats"]) }
              : {}),
          },
        ];
      })
    : [];

  const formattingRecord = asRecord(unwrapped["formatting"]);
  const formattingQuote = formattingRecord ? text(formattingRecord["evidenceQuote"]) : null;
  const formatting = {
    submissionMedium: formattingRecord
      ? submissionMedium(formattingRecord["submissionMedium"])
      : "not_stated",
    ...(formattingRecord && positiveInteger(formattingRecord["pageLimit"])
      ? { pageLimit: positiveInteger(formattingRecord["pageLimit"]) }
      : {}),
    ...(formattingRecord && positiveInteger(formattingRecord["wordCountLimit"])
      ? { wordCountLimit: positiveInteger(formattingRecord["wordCountLimit"]) }
      : {}),
    ...(formattingRecord && text(formattingRecord["fontFamilyRequired"])
      ? { fontFamilyRequired: text(formattingRecord["fontFamilyRequired"]) }
      : {}),
    ...(formattingRecord && fontSizePoints(formattingRecord["fontSizePoints"])
      ? { fontSizePoints: fontSizePoints(formattingRecord["fontSizePoints"]) }
      : {}),
    ...(formattingQuote && formattingQuote.length >= 5 ? { evidenceQuote: formattingQuote } : {}),
    ...(formattingRecord && publicHttpUrl(formattingRecord["sourceUrl"])
      ? { sourceUrl: publicHttpUrl(formattingRecord["sourceUrl"]) }
      : {}),
  };

  return {
    ...unwrapped,
    grantId: input.grantId,
    grantTitle: input.grantTitle,
    ...(publicHttpUrl(unwrapped["guidelinesUrl"])
      ? { guidelinesUrl: publicHttpUrl(unwrapped["guidelinesUrl"]) }
      : {}),
    extractedPrompts,
    rubricCriteria,
    formatting,
    aiDraftableDocuments,
    userRequiredEvidence,
    extractionNotes: stringList(unwrapped["extractionNotes"]) ?? [],
  };
}

function normalizeEvidenceText(value: string) {
  return value
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200d\ufeff]/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}

export function verifyExtractedRequirements(
  bom: GrantRequirementBOM,
  sourceTexts: readonly { url: string; text: string }[],
): GrantRequirementBOM {
  const verifiedSources = sourceTexts.map((source) => ({
    ...source,
    normalizedText: normalizeEvidenceText(source.text),
  }));
  const quoteIsSupported = (quote: string, sourceUrl?: string) =>
    verifiedSources.some(
      (source) =>
        (!sourceUrl || source.url === sourceUrl) &&
        source.normalizedText.includes(normalizeEvidenceText(quote)),
    );
  const prompts = (bom.extractedPrompts ?? []).filter((item) =>
    quoteIsSupported(item.evidenceQuote, item.sourceUrl),
  );
  const criteria = (bom.rubricCriteria ?? []).filter((item) =>
    quoteIsSupported(item.evidenceQuote, item.sourceUrl),
  );
  const evidence = bom.userRequiredEvidence.filter(
    (item) => item.evidenceQuote && quoteIsSupported(item.evidenceQuote, item.sourceUrl),
  );
  const administrativeRequirements = (bom.administrativeRequirements ?? []).filter((item) =>
    quoteIsSupported(item.evidenceQuote, item.sourceUrl),
  );
  const formattingHasRequirements =
    bom.formatting.submissionMedium !== "not_stated" ||
    bom.formatting.pageLimit !== undefined ||
    bom.formatting.wordCountLimit !== undefined ||
    bom.formatting.fontFamilyRequired !== undefined ||
    bom.formatting.fontSizePoints !== undefined;
  const formattingQuote = bom.formatting.evidenceQuote;
  const formattingValuesVerified =
    formattingQuote !== undefined &&
    quoteIsSupported(formattingQuote, bom.formatting.sourceUrl) &&
    (bom.formatting.pageLimit === undefined ||
      normalizeEvidenceText(formattingQuote).includes(String(bom.formatting.pageLimit))) &&
    (bom.formatting.wordCountLimit === undefined ||
      normalizeEvidenceText(formattingQuote).includes(String(bom.formatting.wordCountLimit))) &&
    (bom.formatting.fontFamilyRequired === undefined ||
      normalizeEvidenceText(formattingQuote).includes(
        normalizeEvidenceText(bom.formatting.fontFamilyRequired),
      )) &&
    (bom.formatting.fontSizePoints === undefined ||
      normalizeEvidenceText(formattingQuote).includes(String(bom.formatting.fontSizePoints))) &&
    (bom.formatting.submissionMedium === "not_stated" ||
      (bom.formatting.submissionMedium === "pdf_upload" && /pdf|upload/iu.test(formattingQuote)) ||
      (bom.formatting.submissionMedium === "portal_text_fields" &&
        /portal|text field/iu.test(formattingQuote)) ||
      (bom.formatting.submissionMedium === "hard_copy_mail" &&
        /hard copy|mail/iu.test(formattingQuote)));
  const formatting = formattingValuesVerified
    ? bom.formatting
    : { submissionMedium: "not_stated" as const };
  const verifiedFormattingHasRequirements =
    formatting.submissionMedium !== "not_stated" ||
    formatting.pageLimit !== undefined ||
    formatting.wordCountLimit !== undefined ||
    formatting.fontFamilyRequired !== undefined ||
    formatting.fontSizePoints !== undefined;
  const documents = bom.aiDraftableDocuments.filter((document) => {
    if (!document.evidenceQuote || !quoteIsSupported(document.evidenceQuote, document.sourceUrl)) {
      return false;
    }
    const quote = normalizeEvidenceText(document.evidenceQuote);
    return (
      document.requiredHeadings.every((heading) =>
        quote.includes(normalizeEvidenceText(heading)),
      ) &&
      Object.entries(document.wordLimitsPerSection ?? {}).every(
        ([heading, limit]) =>
          quote.includes(normalizeEvidenceText(heading)) && quote.includes(String(limit)),
      ) &&
      (document.fileFormats ?? []).every((format) => quote.includes(normalizeEvidenceText(format)))
    );
  });
  const rejectedCount =
    (bom.extractedPrompts?.length ?? 0) -
    prompts.length +
    (bom.rubricCriteria?.length ?? 0) -
    criteria.length +
    bom.userRequiredEvidence.length -
    evidence.length +
    bom.aiDraftableDocuments.length -
    documents.length +
    (formattingHasRequirements && !formattingValuesVerified ? 1 : 0);
  const notes = [...(bom.extractionNotes ?? [])];
  const sourceText = verifiedSources.map((source) => source.text).join(" ");
  const openProposalAllowed =
    bom.openProposalAllowed === true || detectOpenProposalAllowed(sourceText);
  const accessLimited =
    /sign[ -]?in required|log[ -]?in required|authentication required|account required|portal access only/iu.test(
      sourceText,
    );
  if (rejectedCount > 0) {
    notes.push(
      `${rejectedCount} extracted item(s) were omitted because their supporting quote could not be verified in the fetched source text.`,
    );
  }
  if (!verifiedSources.length) {
    notes.push(
      "No readable public guidelines text was available; verify prompts and scoring criteria in the funder's portal.",
    );
  }
  if (accessLimited && prompts.length === 0 && criteria.length === 0) {
    notes.push("The public source indicates that full instructions require portal access.");
  }
  const hasActionableFindings =
    prompts.length > 0 ||
    criteria.length > 0 ||
    evidence.length > 0 ||
    documents.length > 0 ||
    administrativeRequirements.length > 0 ||
    verifiedFormattingHasRequirements ||
    openProposalAllowed;
  if (!hasActionableFindings && openProposalAllowed === false && verifiedSources.length > 0 && !accessLimited) {
    notes.push(
      "The public source was readable, but no exact application prompt or scoring criterion could be verified. Read the funder's official application instructions in the portal.",
    );
  }
  const extractionStatus =
    prompts.length > 0 && criteria.length > 0 && rejectedCount === 0 && notes.length === 0
      ? "full"
      : hasActionableFindings
        ? "partial"
        : "portal_only";
  const dossier = evaluateDossier({
    grantTitle: bom.grantTitle,
    extractionStatus,
    extractionNotes: notes,
    coverage: bom.coverage,
    sourceDocuments: bom.sourceDocuments,
    sourceText,
    extractedPrompts: prompts,
    rubricCriteria: criteria,
    aiDraftableDocuments: documents,
    userRequiredEvidence: evidence,
    administrativeRequirements,
    formatting,
    openProposalAllowed,
    rubricExpected: detectRubricExpected(sourceText),
  });

  return {
    ...bom,
    extractedPrompts: prompts,
    rubricCriteria: criteria,
    userRequiredEvidence: evidence,
    aiDraftableDocuments: documents,
    administrativeRequirements,
    formatting,
    extractionStatus,
    extractionNotes: notes,
    openProposalAllowed,
    rubricPublished: dossier.rubricPublished,
    dossierState: dossier.state,
    ...(dossier.missing.length ? { dossierMissing: dossier.missing } : {}),
    readerLimits: dossier.readerLimits,
  };
}

export function requirementChecklistFileName(input: {
  grantTitle: string;
  extractionStatus?: GrantRequirementBOM["extractionStatus"];
  dossierState?: GrantRequirementBOM["dossierState"];
}): string {
  const state =
    input.dossierState ??
    (input.extractionStatus === "full"
      ? "verified"
      : input.extractionStatus === "partial"
        ? "partial"
        : "blocked");
  const status =
    state === "verified"
      ? "Verified"
      : state === "partial"
        ? "Partially Verified"
        : "Source Checklist (portal-only)";
  const title =
    input.grantTitle
      .replace(/[^a-z0-9 -]/giu, "")
      .trim()
      .slice(0, 80) || "Grant";
  return `${status} Grant Requirements - ${title}.txt`;
}

export function portalOnlyRequirements(input: {
  grantId: string;
  grantTitle: string;
  guidelinesUrl?: string;
  note: string;
}): GrantRequirementBOM {
  const extractionNotes = [
    input.note,
    "Verify exact prompt wording and rubric weights directly in the funder's official guidelines before submitting.",
  ];
  const dossier = evaluateDossier({
    grantTitle: input.grantTitle,
    extractionStatus: "portal_only",
    extractionNotes,
    openProposalAllowed: false,
    rubricExpected: false,
  });
  return {
    grantId: input.grantId,
    grantTitle: input.grantTitle,
    ...(input.guidelinesUrl ? { guidelinesUrl: input.guidelinesUrl } : {}),
    extractionStatus: "portal_only",
    extractionNotes,
    extractedPrompts: [],
    rubricCriteria: [],
    formatting: { submissionMedium: "not_stated" },
    aiDraftableDocuments: [],
    userRequiredEvidence: [],
    openProposalAllowed: false,
    rubricPublished: false,
    dossierState: dossier.state,
    ...(dossier.missing.length ? { dossierMissing: dossier.missing } : {}),
    readerLimits: dossier.readerLimits,
  };
}

export function parseGrantRequirementResponse(input: {
  grantId: string;
  grantTitle: string;
  raw: string;
  sources: readonly { url: string; text: string }[];
  extractionNotes?: readonly string[];
}): GrantRequirementBOM {
  const sourceUrl = input.sources.find((source) => source.url.startsWith("https://"))?.url;
  const portalFallback = (note: string) =>
    portalOnlyRequirements({
      grantId: input.grantId,
      grantTitle: input.grantTitle,
      ...(sourceUrl ? { guidelinesUrl: sourceUrl } : {}),
      note: [...(input.extractionNotes ?? []), note].join(" "),
    });
  const solicitationText = input.sources
    .map((source) => source.text)
    .join("\n\n")
    .slice(0, 30000);
  if (solicitationText.trim().length < 100) {
    return portalFallback(
      "No readable public solicitation text was available to verify a checklist.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      input.raw
        .replace(/^```(?:json)?\s*/iu, "")
        .replace(/\s*```$/u, "")
        .trim(),
    );
  } catch {
    return portalFallback(
      "The requirement parser returned invalid JSON; no funder-specific checklist was verified.",
    );
  }
  const result = grantRequirementBOMSchema.safeParse(
    normalizeRequirementShape(parsed, {
      grantId: input.grantId,
      grantTitle: input.grantTitle,
    }),
  );
  if (!result.success) {
    return portalFallback(
      "The requirement parser returned an unsupported checklist shape; no funder-specific checklist was verified.",
    );
  }

  const verified = verifyExtractedRequirements(
    {
      ...result.data,
      grantId: input.grantId,
      grantTitle: input.grantTitle,
      extractionNotes: [...(result.data.extractionNotes ?? []), ...(input.extractionNotes ?? [])],
    },
    input.sources,
  );
  return {
    ...verified,
    ...(sourceUrl ? { guidelinesUrl: sourceUrl } : {}),
  };
}

function normalizeMergeKey(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const item of items) {
    const value = key(item);
    if (seen.has(value)) continue;
    seen.add(value);
    unique.push(item);
  }
  return unique;
}

type RubricCriterion = NonNullable<GrantRequirementBOM["rubricCriteria"]>[number];

/**
 * One criterion can appear in the main page and again in the Official Rules,
 * once as a percent and once as raw points. Keep one row per subject and keep
 * the stated percent. Bonus or extra-credit points are not part of the 100%
 * scoring weight, so they stay as a criterion with no percentage.
 */
function mergeRubricCriteria(items: readonly RubricCriterion[]): RubricCriterion[] {
  const bySubject = new Map<string, RubricCriterion>();
  for (const item of items) {
    const key = normalizeMergeKey(item.criterion).replace(/[.:;]+$/u, "").trim();
    const bonus = /\b(?:extra credit|bonus(?: points?)?)\b/iu.test(
      `${item.criterion} ${item.evidenceQuote}`,
    );
    const candidate: RubricCriterion = { ...item };
    if (bonus) delete candidate.weightPercent;
    const current = bySubject.get(key);
    if (!current) {
      bySubject.set(key, candidate);
      continue;
    }
    const currentWeight = current.weightPercent ?? -1;
    const nextWeight = candidate.weightPercent ?? -1;
    if (nextWeight > currentWeight) bySubject.set(key, candidate);
  }
  return [...bySubject.values()];
}

/** Business checking account verification is one upload, not two wordings. */
function evidenceMergeKey(name: string): string {
  const normalized = normalizeMergeKey(name)
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
  if (
    /\bchecking account\b/u.test(normalized) &&
    /\b(?:business|verif\w*)\b/u.test(normalized)
  ) {
    return "business checking account";
  }
  return normalized;
}

type ExtractedPrompt = NonNullable<GrantRequirementBOM["extractedPrompts"]>[number];

function promptWords(value: string) {
  return normalizeMergeKey(value)
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

/** One prompt repeats another when its wording starts with all of the other wording. */
function promptPrefixPair(first: string, second: string) {
  const a = promptWords(first);
  const b = promptWords(second);
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length < 30 || !longer.startsWith(shorter)) return false;
  return longer.length === shorter.length || longer[shorter.length] === " ";
}

function limitConflict(first: ExtractedPrompt, second: ExtractedPrompt) {
  return (["maxWords", "maxCharacters", "maxPages"] as const).some(
    (key) => first[key] !== undefined && second[key] !== undefined && first[key] !== second[key],
  );
}

/**
 * The same question can come from a portal page and a narrative template, one
 * short and one with its bullet list. Keep one box, keep the fuller wording,
 * and keep the limit stated by either copy. Conflicting limits stay separate.
 */
function mergePromptDuplicates(prompts: readonly ExtractedPrompt[]): ExtractedPrompt[] {
  const kept: ExtractedPrompt[] = [];
  for (const prompt of prompts) {
    const index = kept.findIndex((existing) =>
      promptPrefixPair(existing.question, prompt.question),
    );
    if (index < 0) {
      kept.push(prompt);
      continue;
    }
    const existing = kept[index]!;
    if (limitConflict(existing, prompt)) {
      kept.push(prompt);
      continue;
    }
    const longer =
      promptWords(prompt.question).length > promptWords(existing.question).length
        ? prompt
        : existing;
    const shorter = longer === existing ? prompt : existing;
    kept[index] = {
      ...longer,
      ...((longer.maxWords ?? shorter.maxWords) !== undefined
        ? { maxWords: longer.maxWords ?? shorter.maxWords }
        : {}),
      ...((longer.maxCharacters ?? shorter.maxCharacters) !== undefined
        ? { maxCharacters: longer.maxCharacters ?? shorter.maxCharacters }
        : {}),
      ...((longer.maxPages ?? shorter.maxPages) !== undefined
        ? { maxPages: longer.maxPages ?? shorter.maxPages }
        : {}),
      ...((longer.sourceUrl ?? shorter.sourceUrl)
        ? { sourceUrl: longer.sourceUrl ?? shorter.sourceUrl }
        : {}),
    };
  }
  return kept;
}

/**
 * Combine per-chunk extractions into one checklist.
 *
 * Long solicitations are analyzed in overlapping windows. This merges the
 * results, removes duplicates, surfaces conflicting limits instead of picking
 * one silently, and adds the deterministic administrative findings that were
 * scanned across the entire document.
 */
export function mergeRequirementBOMs(input: {
  grantId: string;
  grantTitle: string;
  parts: readonly GrantRequirementBOM[];
  administrativeRequirements?: GrantRequirementBOM["administrativeRequirements"];
  coverage?: GrantRequirementBOM["coverage"];
  sourceDocuments?: GrantRequirementBOM["sourceDocuments"];
  notes?: readonly string[];
  guidelinesUrl?: string;
  openProposalAllowed?: boolean;
  sourceText?: string;
}): GrantRequirementBOM {
  // Never merge a section extracted for another grant into this checklist.
  const parts = input.parts.filter((part) => part.grantId === input.grantId);
  const extractedPrompts = mergePromptDuplicates(
    uniqueBy(
      parts
        .flatMap((part) => part.extractedPrompts ?? [])
        // The AI pass can repeat profile and choice labels it sees on a form.
        // They are stored facts or options, never narrative sections.
        .filter((item) => !isProfileOrChoiceField(item.question)),
      (item) => normalizeMergeKey(item.question),
    ),
  );
  const rubricCriteria = mergeRubricCriteria(
    parts.flatMap((part) => part.rubricCriteria ?? []),
  );
  const aiDraftableDocuments = uniqueBy(
    parts.flatMap((part) => part.aiDraftableDocuments),
    (item) =>
      `${item.documentType}|${item.documentTitle ?? ""}|${item.requiredHeadings.map(normalizeMergeKey).sort().join("|")}`,
  );
  const userRequiredEvidence = uniqueBy(
    parts.flatMap((part) => part.userRequiredEvidence),
    (item) => evidenceMergeKey(item.name),
  );

  // The schema caps how much one checklist may carry. A grant with more
  // findings than that is real, so the overflow is reported by count instead of
  // being dropped silently, and the returned object always validates.
  const overflowNotes: string[] = [];
  const clamp = <T>(items: T[], max: number, label: string): T[] => {
    if (items.length <= max) return items;
    overflowNotes.push(
      `${items.length - max} additional ${label} were found and are listed in the source document but not in this checklist.`,
    );
    return items.slice(0, max);
  };
  const cappedPrompts = clamp(extractedPrompts, 250, "application prompt(s)");
  const cappedCriteria = clamp(rubricCriteria, 150, "review criterion(s)");
  const cappedDocuments = clamp(aiDraftableDocuments, 40, "required document(s)");
  const cappedEvidence = clamp(userRequiredEvidence, 50, "required evidence item(s)");
  const cappedAdministrative = input.administrativeRequirements
    ? clamp([...input.administrativeRequirements], 300, "administrative requirement(s)")
    : undefined;
  const cappedSourceDocuments = input.sourceDocuments
    ? clamp([...input.sourceDocuments], 40, "source document(s)")
    : undefined;

  const pageLimits = [
    ...new Set(parts.map((part) => part.formatting.pageLimit).filter((v): v is number => !!v)),
  ];
  const wordLimits = [
    ...new Set(parts.map((part) => part.formatting.wordCountLimit).filter((v): v is number => !!v)),
  ];
  const fonts = [
    ...new Set(
      parts.map((part) => part.formatting.fontFamilyRequired).filter((v): v is string => !!v),
    ),
  ];
  const fontSizes = [
    ...new Set(
      parts
        .map((part) => part.formatting.fontSizePoints)
        .filter((v): v is number => v !== undefined),
    ),
  ];
  const mediums = [
    ...new Set(
      parts
        .map((part) => part.formatting.submissionMedium)
        .filter((value) => value !== "not_stated"),
    ),
  ] as Array<GrantRequirementBOM["formatting"]["submissionMedium"]>;
  const formattingScore = (part: GrantRequirementBOM) =>
    (part.formatting.pageLimit !== undefined ? 1 : 0) +
    (part.formatting.wordCountLimit !== undefined ? 1 : 0) +
    (part.formatting.fontFamilyRequired !== undefined ? 1 : 0) +
    (part.formatting.fontSizePoints !== undefined ? 1 : 0) +
    (part.formatting.submissionMedium !== "not_stated" ? 1 : 0);
  const formattingSource = [...parts].sort((a, b) => formattingScore(b) - formattingScore(a))[0];
  const formatting: GrantRequirementBOM["formatting"] = {
    submissionMedium: mediums[0] ?? "not_stated",
    ...(pageLimits.length ? { pageLimit: pageLimits[0] } : {}),
    ...(wordLimits.length ? { wordCountLimit: wordLimits[0] } : {}),
    ...(fonts.length ? { fontFamilyRequired: fonts[0] } : {}),
    ...(fontSizes.length ? { fontSizePoints: fontSizes[0] } : {}),
  };
  // Only keep a quote when that same section supplied every merged value, so
  // the checklist never shows a limit next to a quote that does not support it.
  const quoteCoversMergedFormatting =
    formattingSource?.formatting.evidenceQuote !== undefined &&
    (formatting.pageLimit === undefined ||
      formattingSource.formatting.pageLimit === formatting.pageLimit) &&
    (formatting.wordCountLimit === undefined ||
      formattingSource.formatting.wordCountLimit === formatting.wordCountLimit) &&
    (formatting.fontFamilyRequired === undefined ||
      formattingSource.formatting.fontFamilyRequired === formatting.fontFamilyRequired) &&
    (formatting.fontSizePoints === undefined ||
      formattingSource.formatting.fontSizePoints === formatting.fontSizePoints) &&
    (formatting.submissionMedium === "not_stated" ||
      formattingSource.formatting.submissionMedium === formatting.submissionMedium);
  if (quoteCoversMergedFormatting && formattingSource?.formatting.evidenceQuote) {
    formatting.evidenceQuote = formattingSource.formatting.evidenceQuote;
    if (formattingSource.formatting.sourceUrl) {
      formatting.sourceUrl = formattingSource.formatting.sourceUrl;
    }
  }

  const omittedCounts = parts
    .flatMap((part) => part.extractionNotes ?? [])
    .map((note) => /^(\d+) extracted item/u.exec(note)?.[1])
    .filter((value): value is string => value !== undefined)
    .reduce((total, value) => total + Number(value), 0);
  const notes = uniqueBy(
    [
      ...parts.flatMap((part) =>
        (part.extractionNotes ?? []).filter((note) => !/^\d+ extracted item/u.test(note)),
      ),
      ...(omittedCounts > 0
        ? [
            `${omittedCounts} extracted item(s) were omitted because their supporting quote could not be verified in the fetched source text.`,
          ]
        : []),
      ...(pageLimits.length > 1
        ? [
            `The notice states more than one page limit (${pageLimits.join(", ")}); confirm which applies.`,
          ]
        : []),
      ...(wordLimits.length > 1
        ? [
            `The notice states more than one word limit (${wordLimits.join(", ")}); confirm which applies.`,
          ]
        : []),
      ...(mediums.length > 1
        ? [
            `The notice mentions more than one submission method (${mediums.join(", ")}); confirm which one the funder requires.`,
          ]
        : []),
      ...overflowNotes,
      ...(input.notes ?? []),
    ],
    normalizeMergeKey,
  )
    .slice(0, 40)
    // A note carries provider text, and the schema caps each at 500 characters;
    // truncating here keeps the checklist valid for the drafting validator.
    .map((note) => note.slice(0, 500));

  const hasFindings =
    cappedPrompts.length +
      cappedCriteria.length +
      cappedEvidence.length +
      (cappedAdministrative?.length ?? 0) >
    0;
  const everyPartComplete =
    parts.length > 0 && parts.every((part) => part.extractionStatus === "full");
  const extractionStatus: GrantRequirementBOM["extractionStatus"] = everyPartComplete
    ? "full"
    : hasFindings || parts.some((part) => part.extractionStatus === "partial")
      ? "partial"
      : "portal_only";
  const guidelinesUrl =
    input.guidelinesUrl ?? parts.find((part) => part.guidelinesUrl)?.guidelinesUrl;
  // The period of performance is a fact of the notice, not a merge target: the
  // first source that states one wins, and a second, different statement is
  // flagged rather than silently resolved.
  const periods = uniqueBy(
    parts.flatMap((part) => (part.periodOfPerformance ? [part.periodOfPerformance] : [])),
    (item) => `${item.months ?? ""}|${item.evidenceQuote}`,
  );
  const periodOfPerformance = periods[0];
  if (periods.length > 1) {
    const months = [
      ...new Set(periods.map((item) => item.months).filter((value) => value !== undefined)),
    ];
    if (months.length > 1) {
      notes.push(
        `The notice states more than one period of performance (${months.join(", ")} months); confirm which applies.`,
      );
    }
  }

  const openProposalAllowed =
    input.openProposalAllowed === true ||
    parts.some((part) => part.openProposalAllowed === true) ||
    detectOpenProposalAllowed(input.sourceText ?? "");
  const inheritedBlocked = parts
    .filter((part) => part.dossierState === "blocked")
    .flatMap((part) => part.dossierMissing ?? []);
  const dossier = evaluateDossier({
    grantTitle: input.grantTitle,
    extractionStatus,
    extractionNotes: notes,
    coverage: input.coverage,
    sourceDocuments: cappedSourceDocuments,
    sourceText: input.sourceText,
    extractedPrompts: cappedPrompts,
    rubricCriteria: cappedCriteria,
    aiDraftableDocuments: cappedDocuments,
    userRequiredEvidence: cappedEvidence,
    administrativeRequirements: cappedAdministrative ?? [],
    formatting,
    openProposalAllowed,
    rubricExpected:
      detectRubricExpected(input.sourceText ?? "") ||
      cappedCriteria.length > 0 ||
      parts.some(
        (part) =>
          part.rubricPublished === true ||
          (part.dossierMissing ?? []).some((item) => /scoring criteria|rubric/iu.test(item)),
      ),
    extraBlockedReasons: inheritedBlocked,
  });

  return {
    grantId: input.grantId,
    grantTitle: input.grantTitle,
    ...(guidelinesUrl ? { guidelinesUrl } : {}),
    extractionStatus,
    ...(notes.length ? { extractionNotes: notes } : {}),
    ...(periodOfPerformance ? { periodOfPerformance } : {}),
    extractedPrompts: cappedPrompts,
    rubricCriteria: cappedCriteria,
    formatting,
    aiDraftableDocuments: cappedDocuments,
    userRequiredEvidence: cappedEvidence,
    ...(cappedAdministrative ? { administrativeRequirements: cappedAdministrative } : {}),
    ...(input.coverage
      ? {
          coverage: {
            ...input.coverage,
            notes: input.coverage.notes.slice(0, 30).map((note) => note.slice(0, 500)),
          },
        }
      : {}),
    ...(cappedSourceDocuments ? { sourceDocuments: cappedSourceDocuments } : {}),
    openProposalAllowed: dossier.openProposalAllowed,
    rubricPublished: dossier.rubricPublished,
    dossierState: dossier.state,
    ...(dossier.missing.length ? { dossierMissing: dossier.missing } : {}),
    readerLimits: dossier.readerLimits,
  };
}

/**
 * A later read can be built from different sources and carry no summary. The
 * funder's summary already saved must not disappear because of that second read.
 */
export function carrySavedSummary(
  next: GrantRequirementBOM,
  saved: GrantRequirementBOM | null | undefined,
): GrantRequirementBOM {
  if (next.summaryText || !saved?.summaryText || saved.grantId !== next.grantId) return next;
  return { ...next, summaryText: saved.summaryText };
}
