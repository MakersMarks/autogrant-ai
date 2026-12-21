/**
 * One plain state for the Funder dossier: verified, partial, or blocked.
 *
 * The reader can cover every page and still be marked `partial` by legacy
 * extraction flags because a full-text pass has no AI status or because an
 * informational note was counted. This module looks at the concrete facts:
 * what was read, what failed, what the notice requires, and what was found.
 * Every partial or blocked state names what is missing.
 */
import {
  MAX_NARRATIVE_FUNDER_PROMPTS,
  isNarrativeFunderPrompt,
} from "@/lib/ai/proposal-policy";

export type DossierState = "verified" | "partial" | "blocked";

/** Every reader cap stays visible so the studio can show the real limits. */
export const READER_LIMITS = {
  linkedDocuments: 25,
  discoveredDocumentLinks: 40,
  totalSourceCharacters: 3_000_000,
  sourceBytes: 25_000_000,
  htmlBytes: 6_000_000,
  prompts: 250,
  criteria: 150,
  narrativePrompts: MAX_NARRATIVE_FUNDER_PROMPTS,
  documents: 40,
  evidence: 50,
  administrativeRequirements: 300,
} as const;

export type ReaderLimitsReport = {
  maxLinkedDocuments: number;
  maxDiscoveredLinks: number;
  maxSourceCharacters: number;
  maxSourceBytes: number;
  maxHtmlBytes: number;
  maxPrompts: number;
  maxCriteria: number;
  maxNarrativePrompts: number;
  limitHits?: string[];
};

const LIMIT_NOTE =
  /\b(?:limit|cap|omitted|first \d+|more (?:grant )?(?:pages?|documents?|links?)|past this pass|past the cap|additional section|not sent to the ai|reading stopped|unread|truncated|read the first)\b/iu;

function uniqueNotes(values: readonly (string | undefined | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = (value ?? "").replace(/\s+/gu, " ").trim().slice(0, 500);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Limit notes the reader produced, with no claim about whether they block. */
export function readerLimitNotes(notes: readonly string[] | undefined): string[] {
  return uniqueNotes(notes ?? []).filter((note) => LIMIT_NOTE.test(note)).slice(0, 30);
}

export function readerLimitReport(
  notes: readonly string[] | undefined,
  extraHits: readonly string[] = [],
): ReaderLimitsReport {
  const hits = uniqueNotes([...readerLimitNotes(notes), ...extraHits]).slice(0, 30);
  return {
    maxLinkedDocuments: READER_LIMITS.linkedDocuments,
    maxDiscoveredLinks: READER_LIMITS.discoveredDocumentLinks,
    maxSourceCharacters: READER_LIMITS.totalSourceCharacters,
    maxSourceBytes: READER_LIMITS.sourceBytes,
    maxHtmlBytes: READER_LIMITS.htmlBytes,
    maxPrompts: READER_LIMITS.prompts,
    maxCriteria: READER_LIMITS.criteria,
    maxNarrativePrompts: READER_LIMITS.narrativePrompts,
    ...(hits.length ? { limitHits: hits } : {}),
  };
}

/**
 * Only an explicit permission opens the labelled open-proposal outline. A
 * generic "apply now" or "tell us about your business" is not permission.
 */
export function detectOpenProposalAllowed(text: string): boolean {
  if (!text.trim()) return false;
  const patterns: readonly RegExp[] = [
    /\bopen\s+proposal\b/iu,
    /\bunrestricted\s+(?:proposal|application)\b/iu,
    /\b(?:proposals?|applications?)\s+(?:may|can)\s+(?:be\s+)?(?:submitted\s+)?(?:in|using)\s+(?:any|their own|your own)\s+(?:format|form|structure|outline)\b/iu,
    /\b(?:applicants?|you)\s+(?:may|can)\s+(?:use|choose|submit)\s+(?:any|their own|your own)\s+(?:format|form|structure|outline)\b/iu,
    /\b(?:no|without a)\s+(?:required|prescribed|fixed|mandatory)\s+(?:format|template|structure|outline)\b/iu,
    /\b(?:applicants?|you)\s+(?:are|is)\s+not\s+required\s+to\s+(?:use|follow)\s+(?:a|the)\s+(?:template|format|structure|outline)\b/iu,
  ];
  return patterns.some((pattern) => pattern.test(text));
}

/** True when the notice says it scores or ranks applications. */
export function detectRubricExpected(text: string): boolean {
  if (!text.trim()) return false;
  return (
    /\b(?:scoring|evaluation|review|selection)\s+(?:criteria|rubric|matrix)\b/iu.test(text) ||
    /\b(?:will be|are)\s+(?:scored|rated|evaluated)\s+(?:on|against|using)\b/iu.test(text) ||
    /\b(?:reviewers?|panel|committee|judges?)\s+(?:will\s+)?(?:score|rate|evaluate|judge)\b/iu.test(text) ||
    /\b(?:score|rates?|evaluates?)\s+(?:proposals?|applications?)\s+(?:using|against|on)\b/iu.test(text) ||
    /\busing the (?:scoring )?rubric\b/iu.test(text) ||
    /\bscoring\s+rubric\b/iu.test(text) ||
    /\b(?:total|maximum)\s+(?:of\s+)?\d{1,3}\s+points?\b/iu.test(text)
  );
}

function accessWallReasons(text: string, fromNote: boolean): string[] {
  const reasons: string[] = [];
  const value = text.trim();
  if (!value) return reasons;
  if (
    /\bradware\b|\bcaptcha\b|\bbot (?:wall|challenge|protection)\b|\bverify (?:you are|that you are) (?:a )?human\b|\baccess denied\b|\bweb application firewall\b/iu.test(
      value,
    )
  ) {
    reasons.push("The Funder page is behind a captcha or bot wall.");
  }
  if (
    (fromNote &&
      /\bHTTP\s*(?:401|403|407|451)\b|\bforbidden\b|\bunauthorized\b/iu.test(value)) ||
    /\bHTTP\s*(?:401|403|407|451)\b|\b403\s+forbidden\b|\b401\s+unauthorized\b/iu.test(value)
  ) {
    reasons.push("The Funder page refused access (HTTP 403 or login required).");
  }
  if (
    /\b(?:sign[ -]?in|log[ -]?in|authentication)\s+(?:is\s+)?required\b|\bportal access only\b|\brequires? (?:an? )?(?:account|sign[ -]?in|log[ -]?in)\b|\bneeds an account\b|\blogin wall\b|\bpaywall\b|\bsubscription required\b|\bfull instructions require portal access\b|\bfull instructions are available after (?:creating|signing in to) (?:an? )?(?:applicant )?account\b/iu.test(
      value,
    )
  ) {
    reasons.push("The Funder page needs an account or portal login before showing the full notice.");
  }
  if (
    /\benable javascript\b|\brequires? javascript\b|\bjavascript[- ]only\b|\bloads (?:its )?form with javascript\b|\bpage loads its form with javascript\b/iu.test(
      value,
    )
  ) {
    reasons.push("The Funder portal loads the notice or form with JavaScript only.");
  }
  if (
    /\bno (?:public guidelines url|readable public (?:solicitation|guidelines)? ?text)|\bno readable public guidelines was found\b|\bcould not read the public guidelines\b/iu.test(
      value,
    )
  ) {
    reasons.push("AutoGrant could not read the public notice from the Funder source.");
  }
  return reasons;
}

/** Notes that name a real missing part, not a successful full-text pass. */
function partialNoteReasons(notes: readonly string[]): string[] {
  const reasons: string[] = [];
  for (const note of notes) {
    if (/^Full-text pass:/iu.test(note)) {
      // The full-text scan covers every readable character. A note about the
      // per-request AI selection does not mean a page was missed; a note about
      // a cap or unread text is handled below and by coverage.
      continue;
    }
    if (/not sent to the ai within the per-request limit/iu.test(note)) continue;
    if (
      /could not be read|was not analyzed|not analyzed|could not be analyzed|reading stopped|cap was reached|past the cap|past this pass|per-document display limit|truncated|omitted|additional [^.]{0,80}\bwere found\b|unread|read the first|remaining links|upload them for a complete check|links? .*more grant pages|more than one (?:page|word|submission|period of performance) limit|more than one submission method|more than one period of performance|more than one (?:page|word) limit|invalid json|unsupported checklist shape|ai review could not run|unreadable|larger than the \d+ mb reading limit|no exact application prompt|no readable public|could not verify/i.test(
        note,
      )
    ) {
      reasons.push(note);
    }
  }
  return reasons;
}

export type DossierEvaluationInput = {
  grantTitle?: string | undefined;
  extractionStatus?: "full" | "partial" | "portal_only" | undefined;
  extractionNotes?: readonly string[] | undefined;
  coverage?:
    | {
        fullyRead?: boolean | undefined;
        truncatedCharacters?: number | undefined;
        notes?: readonly string[] | undefined;
        documents?: number | undefined;
      }
    | undefined;
  sourceDocuments?:
    | readonly {
        label?: string | undefined;
        url?: string | undefined;
        characters?: number | undefined;
      }[]
    | undefined;
  /** Raw source text when the verifier has it, used only for explicit signals. */
  sourceText?: string | undefined;
  extractedPrompts?: readonly { question: string; userProvided?: boolean | undefined }[] | undefined;
  rubricCriteria?: readonly unknown[] | undefined;
  aiDraftableDocuments?:
    | readonly {
        requiredHeadings?: readonly string[] | undefined;
      }[]
    | undefined;
  userRequiredEvidence?: readonly unknown[] | undefined;
  administrativeRequirements?: readonly unknown[] | undefined;
  formatting?:
    | {
        submissionMedium?: string | undefined;
        pageLimit?: number | undefined;
        wordCountLimit?: number | undefined;
        fontFamilyRequired?: string | undefined;
        fontSizePoints?: number | undefined;
      }
    | undefined;
  openProposalAllowed?: boolean | undefined;
  /** True/false when the caller already checked whether a rubric is published. */
  rubricExpected?: boolean | undefined;
  /** Reasons inherited from a blocked source section during a merge. */
  extraBlockedReasons?: readonly string[] | undefined;
};

export type DossierEvaluation = {
  state: DossierState;
  missing: string[];
  rubricPublished: boolean;
  openProposalAllowed: boolean;
  readerLimits: ReaderLimitsReport;
};

const formattingHasRule = (formatting: DossierEvaluationInput["formatting"]): boolean =>
  Boolean(
    formatting &&
      (formatting.submissionMedium !== undefined && formatting.submissionMedium !== "not_stated" ||
        formatting.pageLimit !== undefined ||
        formatting.wordCountLimit !== undefined ||
        formatting.fontFamilyRequired !== undefined ||
        formatting.fontSizePoints !== undefined),
  );

export function evaluateDossier(input: DossierEvaluationInput): DossierEvaluation {
  const prompts = input.extractedPrompts ?? [];
  const criteria = input.rubricCriteria ?? [];
  const documents = input.aiDraftableDocuments ?? [];
  const evidence = input.userRequiredEvidence ?? [];
  const admin = input.administrativeRequirements ?? [];
  const formatting = input.formatting;
  const coverage = input.coverage;
  const sourceText = input.sourceText ?? "";
  const notes = uniqueNotes([
    ...(input.extractionNotes ?? []),
    ...(coverage?.notes ?? []),
  ]);

  const openProposalAllowed =
    input.openProposalAllowed === true || detectOpenProposalAllowed(sourceText);
  const headings = documents.reduce((total, doc) => total + (doc.requiredHeadings?.length ?? 0), 0);
  // A founder can paste the exact questions from a login-gated portal. That
  // makes the checklist usable today, but it is founder-supplied evidence, so
  // the dossier stays `partial` and never claims a public verification.
  const pastedPrompts = prompts.filter((prompt) => prompt.userProvided === true).length;
  const hasPastedStructure = pastedPrompts > 0 || criteria.length > 0;
  const hasStructure =
    prompts.length > 0 ||
    criteria.length > 0 ||
    documents.length > 0 ||
    headings > 0 ||
    evidence.length > 0 ||
    admin.length > 0 ||
    formattingHasRule(formatting) ||
    openProposalAllowed;

  const blocked: string[] = [];
  // With pasted portal questions the login wall is a missing public source,
  // not a stop: the wall reasons move into `missing` below.
  const wallReasons = [
    ...notes.flatMap((note) => accessWallReasons(note, true)),
    ...(sourceText && !hasStructure ? accessWallReasons(sourceText, false) : []),
  ];
  if (pastedPrompts === 0) blocked.push(...wallReasons);
  if (input.extraBlockedReasons?.length) blocked.push(...uniqueNotes(input.extraBlockedReasons));

  const missing: string[] = [];
  // Reading limits.
  if (coverage?.fullyRead === false) {
    missing.push("The reader stopped at a reading limit before the end of the notice.");
  }
  if ((coverage?.truncatedCharacters ?? 0) > 0) {
    missing.push(
      `${(coverage?.truncatedCharacters ?? 0).toLocaleString("en-US")} character(s) were past the reading cap and were not read.`,
    );
  }
  // A blocked wall is also the reason the missing text cannot be read.
  for (const note of partialNoteReasons(notes)) {
    if (!missing.includes(note)) missing.push(note);
  }
  for (const reason of [...blocked, ...wallReasons]) {
    if (!missing.includes(reason)) missing.push(reason);
  }
  if (pastedPrompts > 0) {
    missing.push(
      "Some application questions were pasted from the funder portal. Confirm the exact wording, limits and weights in the portal before you submit",
    );
  }

  if (!hasStructure) {
    missing.push(
      openProposalAllowed
        ? "The notice allows an open proposal, but no Funder priorities or instructions were found."
        : "The notice did not give verifiable application questions, required headings, scoring criteria, required files, or formatting rules.",
    );
  }

  const rubricExpected =
    input.rubricExpected ?? (detectRubricExpected(sourceText) || criteria.length > 0);
  const rubricPublished = criteria.length > 0;
  if (rubricExpected && !rubricPublished) {
    missing.push("The notice publishes scoring criteria, but the reader did not find the rubric.");
  }

  // More narrative prompts than the desk can carry is an over-limit notice, not
  // a silent drop. Count questions only; profile/choice fields are already out.
  const narrativeCount = prompts.filter(
    (prompt) =>
      typeof prompt.question === "string" &&
      prompt.question.trim().length > 0 &&
      isNarrativeFunderPrompt(prompt.question),
  ).length;
  if (narrativeCount > READER_LIMITS.narrativePrompts) {
    missing.push(
      `The notice has ${narrativeCount} narrative prompts; the drafting desk carries ${READER_LIMITS.narrativePrompts} at a time. The rest are listed in the notice.`,
    );
  }

  const portalOnlyBlocked =
    input.extractionStatus === "portal_only" && !openProposalAllowed && !hasPastedStructure;
  if (portalOnlyBlocked) {
    const reason =
      "The public source did not publish verifiable application questions, headings, scoring criteria, or formatting rules. Open the Funder portal or upload the notice.";
    blocked.push(reason);
    missing.push(reason);
  }

  const allBlocked = uniqueNotes(blocked);
  const allMissing = uniqueNotes(missing).slice(0, 40);
  const state: DossierState = allBlocked.length
    ? "blocked"
    : allMissing.length > 0
      ? "partial"
      : "verified";

  return {
    state,
    missing: state === "verified" ? [] : allMissing,
    rubricPublished,
    openProposalAllowed,
    readerLimits: readerLimitReport(notes),
  };
}
