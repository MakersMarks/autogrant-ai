/**
 * Deterministic extraction of *content* requirements from a grant notice.
 *
 * `admin-requirements.ts` covers the paperwork (deadlines, fonts, attachments).
 * This module covers what applicants actually have to write: each prompt or
 * question the funder asks, the required narrative headings, and the exact
 * word/character/page limit attached to each one.
 *
 * It runs over every character of every document with regular expressions only,
 * so a 200-page NOFO costs zero model calls and nothing is skipped because it
 * happened to land on page 148. The AI pass can then *add* interpretation, but
 * it is no longer the only way prompts and limits are found.
 */

import { looksLikeHeading, splitDocumentSections } from "./document-text";
import { extractLimitStatements } from "./admin-requirements";
import { cleanCriterionText } from "@/lib/ai/proposal-policy";
import { isProfileOrChoiceField } from "./application-form";

export type SectionPrompt = {
  question: string;
  evidenceQuote: string;
  sourceUrl?: string;
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
  /** True when the applicant pasted the question from the funder portal. */
  userProvided?: boolean;
};

export type SectionDocument = {
  documentType:
    | "executive_summary"
    | "institutional"
    | "portal_answers"
    | "project_narrative"
    | "letter_of_inquiry"
    | "budget_justification"
    | "short_answers"
    | "federal_biosketch"
    | "facilities_resources"
    | "letter_commitment_template"
    | "ai_use_disclosure"
    | "data_management_plan"
    | "commercialization_roadmap"
    | "financial_projections"
    | "video_pitch_script";
  requiredHeadings: string[];
  wordLimitsPerSection?: Record<string, number>;
  pageLimitsPerSection?: Record<string, number>;
  fileFormats?: string[];
  evidenceQuote?: string;
  sourceUrl?: string;
};

export type SectionCriterion = {
  criterion: string;
  evidenceQuote: string;
  sourceUrl?: string;
  weightPercent?: number;
  /** True when the applicant pasted the criterion from the funder portal. */
  userProvided?: boolean;
};

/**
 * A point value stated beside a criterion: "(30 points)", "0 to 20 points",
 * "0 - 10 points", "up to 5 pts". A range scores its upper bound.
 */
function statedPoints(text: string): number | undefined {
  const match = /\b(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?\s*(?:points?|pts?\.?)\b/iu.exec(text);
  const points = match ? Number(match[2] ?? match[1]) : NaN;
  return Number.isFinite(points) && points > 0 && points <= 100 ? points : undefined;
}

type CriterionRow = {
  text: string;
  level: "letter" | "roman" | "number" | "none";
  points?: number;
  percent?: number;
  quote: string;
};

/** Wording that addresses the applicant: instructions about a row, not a row. */
const APPLICANT_PROSE = /\b(?:applicants?|you|your|must|will|should|may|shall|would)\b/iu;
const PROSE_OPENING =
  /^(?:the|a|an|if|for|in|this|these|those|simply|responses?|applications?)\b/iu;
const ROMAN = /^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)$/u;

/**
 * Read one sentence under a review/scoring heading as a rubric row.
 *
 * Funders publish the scored rows as a markered list ("a. Nature of the
 * proposed venture (0 to 30 points)"). The prose paragraphs around them explain
 * the rows to the applicant, so they must not become criteria or headings.
 */
/** A weight in parentheses: "(0 to 30 points)", "(up to 5 pts)", "(30%)". */
const WEIGHT_PAREN =
  /\(\s*(?:[a-z][a-z ]{0,24})?\d{1,3}(?:\s*(?:-|–|to)\s*\d{1,3})?\s*(?:points?|pts?\.?|%)\s*\)/iu;

function criterionRow(value: string): CriterionRow | null {
  const text = value.replace(/\s+/gu, " ").trim();
  const weight = WEIGHT_PAREN.exec(text);
  // The scored row ends at its weight. The sentence after it explains the row
  // to the applicant and is not part of the criterion.
  const rowText = weight ? text.slice(0, (weight.index ?? 0) + weight[0].length) : text;
  const marker = /^(\d{1,2}|[a-z]|[ivxlc]{1,5})[.)]\s+/iu.exec(text);
  let level: CriterionRow["level"] = "none";
  let rest = rowText;
  if (marker) {
    const raw = (marker[1] ?? "").toLowerCase();
    level = /^\d+$/u.test(raw) ? "number" : ROMAN.test(raw) ? "roman" : "letter";
    rest = rowText.slice(marker[0].length);
  }
  const clean = cleanCriterionText(rest);
  if (!clean) return null;
  const points = statedPoints(rowText);
  const percent = statedPercent(rowText);
  if (weight === null && /\?$/u.test(text) && text.length >= 30) {
    // A review question is a criterion even when it carries no weight.
    return { text: clean.slice(0, 480), level, quote: text.slice(0, 980) };
  }
  if (weight === null) {
    // No published weight: only a short noun phrase can be a scored subject.
    if (marker === null || APPLICANT_PROSE.test(clean) || PROSE_OPENING.test(clean)) return null;
    if (clean.split(/\s+/u).length > 12) return null;
  } else if (APPLICANT_PROSE.test(clean)) {
    return null;
  }
  return {
    text: clean.slice(0, 480),
    level,
    ...(points !== undefined ? { points } : {}),
    ...(percent !== undefined ? { percent } : {}),
    quote: text.slice(0, 980),
  };
}

/** A line that opens a scored row: a numbered subject or a prompt to answer. */
const ROW_START =
  /^(?:\d{1,2}\s*[.:\u2013\u2014-]\s+|(?:describe|explain|provide|discuss|outline|identify|summari[sz]e|list|detail|articulate|demonstrate|show)\b)/iu;

/** A weight printed at the end of a row: "20 points", "5 points possible", "(20 pts)". */
function finalWeight(value: string): number | undefined {
  const match =
    /\(?\s*(\d{1,3})\s*(?:points?|pts?\.?)(?:\s+(?:possible|maximum|max\.?))?\s*\)?\s*$/iu.exec(
      value.trim(),
    );
  const points = match ? Number(match[1]) : NaN;
  return Number.isFinite(points) && points > 0 && points <= 100 ? points : undefined;
}

/**
 * Read a rubric printed as a table. Each row opens with the funder's prompt or
 * a numbered subject, the explanation follows, and the row ends with its weight
 * ("20 points", "5 points possible"). A word table puts that weight on its own
 * line or at the end of the last bullet, so the row is read as a block instead
 * of one sentence; otherwise a table-shaped rubric returns no criteria at all.
 */
function tabulatedRows(text: string): CriterionRow[] {
  const rows: CriterionRow[] = [];
  let open: { start: string; lines: string[]; weight?: number } | null = null;
  const flush = () => {
    if (!open) return;
    const { start, lines, weight } = open;
    open = null;
    if (weight === undefined) return;
    const clean = cleanCriterionText(start);
    if (!clean) return;
    rows.push({
      text: clean.slice(0, 480),
      level: "none",
      points: weight,
      quote: lines.join(" ").slice(0, 980),
    });
  };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/gu, " ").trim();
    if (!line) continue;
    const weight = finalWeight(line);
    if (ROW_START.test(line) && line.length >= 12 && line.length <= 400) {
      flush();
      open = { start: line, lines: [line], ...(weight !== undefined ? { weight } : {}) };
      if (weight !== undefined) flush();
      continue;
    }
    if (!open) continue;
    open.lines.push(line);
    if (weight !== undefined) {
      open.weight = weight;
      flush();
      continue;
    }
    // An explanation that runs longer than a paragraph is not a scored row.
    if (open.lines.length > 14) open = null;
  }
  flush();
  return rows;
}

/** A published percentage: "(30%)", "40 percent of the score". */
function statedPercent(text: string): number | undefined {
  const match = /\b(\d{1,3}(?:\.\d+)?)\s*(?:%|percent\b)/iu.exec(text);
  const percent = match ? Number(match[1]) : NaN;
  return Number.isFinite(percent) && percent > 0 && percent <= 100 ? percent : undefined;
}

/**
 * Convert published point values to integer percentages that add up to 100.
 * Rounding each row alone can report a 45-point rubric as 99%, which looks like
 * a missing criterion to the founder; the largest remainder keeps the total.
 */
function percentShares(points: readonly number[]): number[] | null {
  const total = points.reduce((sum, value) => sum + value, 0);
  if (!(total >= 10 && total <= 400)) return null;
  const raw = points.map((value) => (value / total) * 100);
  const shares = raw.map((value) => Math.floor(value));
  let left = 100 - shares.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);
  for (const { index } of order) {
    if (left <= 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

export type SectionRequirementReport = {
  prompts: SectionPrompt[];
  criteria: SectionCriterion[];
  documents: SectionDocument[];
  /** The window the funder gives the work, when the notice states one. */
  period?: { months?: number; evidenceQuote: string; sourceUrl?: string };
  sectionsScanned: number;
  /** Findings beyond the per-document display caps, reported by count. */
  omitted: { prompts: number; criteria: number; headings: number };
};

/** Verbs funders use to phrase a response requirement. */
const IMPERATIVE_START =
  /^(?:describe|explain|provide|discuss|identify|outline|list|detail|state|specify|indicate|summarize|summarise|define|articulate|demonstrate|justify|propose|present|address|quantify|estimate|analyze|analyse|assess|document|include|give)\b/iu;

/** Navigation, page chrome and federal paperwork boilerplate are not prompts. */
const NOT_A_PROMPT =
  /\b(?:need help|contact (?:us|the)|for more information|frequently asked|subscribe|newsletter|questions about (?:this|the) (?:notice|opportunity)|webinar|register (?:for|now)|sign in|click here|paperwork reduction|collection of information|omb control|burden (?:estimate|hour)|estimate or any other aspect|what did you like|what needs to be improved|leave this field blank|feedback about the content|this form should only be used|skip to content|troubleshoot|textbox|upload description box|accurate and truthful information)\b/iu;

/**
 * A funder's own FAQ answers questions about how the program works. Those are
 * reference facts, not answers the applicant writes, so they never become a
 * drafting task. Applicant-focused questions ("How will you measure…") are
 * deliberately not matched here.
 */
const PROGRAM_FAQ =
  /^(?:what (?:is|are) (?:a|an)\b|what is considered (?:a|an)\b|what is the goal of\b|who (?:oversees|administers|is responsible)\b|how much (?:funding|money)\b|how (?:is|are) (?:the )?(?:grant|awards?|funds?|applications?)\b|how (?:can|do i|do we|should i)\b|how do i (?:apply|obtain|get|determine|find)\b|what (?:are|is) the (?:eligibility|deadline|application (?:process|requirements?)|required)\b|what (?:are )?eligible\b|what (?:businesses|business types|organizations?|applicants?|projects?) (?:are|is)\b|when (?:must|will|should) (?:the )?(?:grant )?funds\b|when (?:is|are) the\b|why (?:is|are) (?:a|an|the)\b|do i need to\b|does (?:my|the) (?:project|organization|business|application)\b|can (?:i|we|my)\b|may (?:i|we)\b|where (?:can|do) i\b|what happens (?:if|to|after)\b|what (?:documents|information) (?:do|are)\b|who (?:completes|is required)\b)/iu;

/** "Include budget support for…" is an instruction to the application budget,
 * not a question the applicant writes a narrative answer to. */
const BUDGET_ONLY_INSTRUCTION =
  /^(?:(?:include|provide|allocate|request)\b[^.]{0,90}\b(?:budget|costs?|personnel|salary|travel|equipment|subcontract|consultant|tuition|fees?)\b|(?:your|the)\s+(?:budget|cost)\s+(?:narrative|justification|detail|worksheet)\b)/iu;

/**
 * Program marketing copy answers questions about the funder (what it funds, where
 * it is, why the state is a good place to do business). Those are not fields the
 * applicant writes, so they must never become drafting tasks.
 */
const PROGRAM_INFO_QUESTION =
  /^(?:what (?:kinds?|types?) of (?:projects?|businesses|organizations?|applicants?) (?:are|is|do|does)|what (?:can|could) we\b|what (?:incentives|industries|benefits|resources|services|programs?) (?:are|is|do|does)|what are the (?:benefits|industries|largest)\b|are you (?:a|an)\b[^?]{0,120}\b(?:organization|business|company|entity|located|based|eligible)\b)/iu;

/** Signatures, certifications and attestations are paperwork, not narrative. */
const ATTESTATION =
  /^(?:i\s+(?:certify|attest|agree|confirm|understand|acknowledge|verify)\b|(?:please\s+)?(?:provide|attach|submit|upload|sign|complete|include)\s+(?:the\s+|a\s+|an\s+|your\s+)?(?:required\s+)?(?:certification|attestation|signature|authorization|assurance|consent)\b)/iu;

const QUESTION_START =
  /^(?:how|what|why|who|when|where|which|in what ways?|to what extent|is there|are there|does (?:your|the)|do (?:you|your)|will (?:your|the)|can (?:you|your))\b/iu;

/** Paperwork instructions that are already handled by the administrative scan. */
const ADMINISTRATIVE_SIGNAL =
  /\b(?:submit(?:ted|ting)?|upload(?:ed|ing)?|attachment(?:s)?|deadline|due date|apply (?:online|through)|registration|SAM\.gov|grants\.gov|login\.gov|page limit(?:s)? (?:is|are)|font|margin|spacing|word document|pdf format)\b/iu;

const LIMIT_PATTERNS: Array<{
  unit: "words" | "characters" | "pages";
  pattern: RegExp;
}> = [
  {
    unit: "words",
    pattern:
      /\b(?:no more than|maximum(?: of)?|up to|limit(?:ed)? to|not to exceed|fewer than|less than|maximum|max\.?|within)\s*(\d{1,2}(?:,\d{3})?|\d{3,6})\s*words?\b/iu,
  },
  {
    unit: "words",
    pattern: /\b(\d{1,2}(?:,\d{3})?|\d{3,6})[-\s]?words?\b/iu,
  },
  {
    unit: "characters",
    pattern:
      /\b(?:no more than|maximum(?: of)?|up to|limit(?:ed)? to|not to exceed|within)\s*(\d{1,3}(?:,\d{3})*|\d{2,6})[-\s]{0,3}(?:characters?|chars?)\b/iu,
  },
  {
    // Portal headings state it as "(2,500-character limit, including spaces)".
    unit: "characters",
    pattern: /\b(\d{1,3}(?:,\d{3})*|\d{2,6})[-\s]{0,3}(?:characters?|chars?)\b/iu,
  },
  {
    unit: "pages",
    pattern:
      /\b(?:no more than|maximum(?: of)?|up to|limit(?:ed)? to|not to exceed)\s*(\d{1,3})\s*(?:pages?|pp\.?)\b/iu,
  },
  {
    unit: "pages",
    pattern: /\b(\d{1,3})[-\s]pages?\b/iu,
  },
];

function parseCount(value: string) {
  const parsed = Number.parseInt(value.replaceAll(",", ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

type Limits = { maxWords?: number; maxCharacters?: number; maxPages?: number };

/**
 * Read the limits stated where a prompt is introduced. Funders put them in the
 * prompt sentence, in the paragraph right after it, or in the heading above it,
 * so all three are checked before a prompt is treated as having no limit.
 */
export function findLimitsInText(text: string): Limits {
  const limits: Limits = {};
  for (const { unit, pattern } of LIMIT_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const count = parseCount(match[1] ?? "");
    if (!count) continue;
    if (unit === "words" && limits.maxWords === undefined) limits.maxWords = count;
    if (unit === "characters" && limits.maxCharacters === undefined) limits.maxCharacters = count;
    if (unit === "pages" && limits.maxPages === undefined) limits.maxPages = count;
  }
  return limits;
}

/**
 * A form sometimes states one limit for every question instead of repeating it
 * beside each field: "Each question has a 400-word limit." Apply that limit
 * only when a prompt does not carry its own stated limit.
 */
export function findPerQuestionLimits(text: string): Limits {
  const limits: Limits = {};
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  for (const sentence of sentences) {
    if (
      !/\b(?:each|every|all)\s+(?:of\s+the\s+)?(?:application\s+)?(?:questions?|prompts?|responses?|answers?|fields?)\b/iu.test(
        sentence,
      )
    )
      continue;
    const found = findLimitsInText(sentence);
    if (found.maxWords !== undefined && limits.maxWords === undefined)
      limits.maxWords = found.maxWords;
    if (found.maxCharacters !== undefined && limits.maxCharacters === undefined)
      limits.maxCharacters = found.maxCharacters;
    if (found.maxPages !== undefined && limits.maxPages === undefined)
      limits.maxPages = found.maxPages;
  }
  return limits;
}

/** Split into sentences while keeping offsets, so quotes stay verbatim. */
const CLOSED_LINE = /[.!?:;"”’)]$/u;

/**
 * A PDF hard-wraps prose at ~85 characters, so a sentence runs across several
 * physical lines. Grouping those lines before sentence splitting is what keeps
 * "Describe any unique traditions …" from being stored cut in half.
 */
function logicalLines(text: string): Array<{ start: number; end: number }> {
  const lines: Array<{ start: number; end: number }> = [];
  let current: { start: number; end: number } | null = null;
  let offset = 0;
  for (const line of text.split("\n")) {
    const start = offset;
    const end = offset + line.length;
    offset = end + 1;
    const trimmed = line.trim();
    if (!trimmed) {
      current = null;
      continue;
    }
    // A heading ends the paragraph; it is a label, not the start of a sentence.
    if (looksLikeHeading(trimmed)) {
      current = null;
      continue;
    }
    const previous = current as { start: number; end: number } | null;
    const previousText = previous ? text.slice(previous.start, previous.end).trimEnd() : "";
    // A wrapped line continues in lowercase. Two capitalised lines in a row are
    // separate fields ("Describe the leadership team…" / "Describe the systems…").
    if (previous && !CLOSED_LINE.test(previousText) && /^[a-z]/u.test(trimmed)) {
      previous.end = end;
      continue;
    }
    current = { start, end };
    lines.push(current);
  }
  return lines;
}

function sentenceSpans(text: string): Array<{ start: number; end: number; value: string }> {
  const spans: Array<{ start: number; end: number; value: string }> = [];
  for (const range of logicalLines(text)) {
    const raw = text.slice(range.start, range.end);
    let start = 0;
    for (const match of raw.matchAll(/[.!?](?=\s|$)/gu)) {
      const end = (match.index ?? 0) + 1;
      const value = raw.slice(start, end).trim();
      if (value) spans.push({ start: range.start + start, end: range.start + end, value });
      start = end;
    }
    const tail = raw.slice(start).trim();
    if (tail) spans.push({ start: range.start + start, end: range.end, value: tail });
  }
  return spans;
}

function cleanPrompt(value: string) {
  return value
    .replace(/^[\s\-–—•*]+/u, "")
    .replace(/^(?:\d{1,2}[.)]|(?:question|prompt|item)\s*\d{1,3}\s*[:.)-])\s*/iu, "")
    .replace(/(\p{L})-[\s\n]+(\p{Ll})/gu, "$1$2")
    .replace(/\s+/gu, " ")
    .trim();
}

function looksLikePrompt(value: string) {
  const sentence = cleanPrompt(value);
  if (sentence.length < 25 || sentence.length > 900) return false;
  if (sentence.split(" ").length < 4) return false;
  // A fragment left by a page break starts mid-sentence, in lowercase.
  if (!/^[A-Z0-9“"'(]/u.test(sentence)) return false;
  if (ADMINISTRATIVE_SIGNAL.test(sentence)) return false;
  // Profile fields and choice questions are form controls, not essays.
  if (isProfileOrChoiceField(sentence)) return false;
  if (NOT_A_PROMPT.test(sentence)) return false;
  if (PROGRAM_FAQ.test(sentence)) return false;
  if (PROGRAM_INFO_QUESTION.test(sentence)) return false;
  if (ATTESTATION.test(sentence)) return false;
  if (BUDGET_ONLY_INSTRUCTION.test(sentence) && !/\?$/u.test(sentence)) return false;
  // Headings and table labels are not prompts.
  if (/^(?:page|table|figure|appendix|attachment|section)\s+\d/iu.test(sentence)) return false;
  const endsWithQuestion = /\?$/u.test(sentence);
  // A title-case headline is a page heading, not a question the founder writes.
  if (!endsWithQuestion) {
    const words = sentence.split(/\s+/u);
    const rest = words.slice(1).filter((word) => word.length >= 3);
    const capitalised = rest.filter((word) => /^[A-Z]/u.test(word)).length;
    if (rest.length >= 3 && capitalised / rest.length > 0.6) return false;
  }
  if (endsWithQuestion) {
    // A response prompt asks the applicant about their own work; a program FAQ
    // asks about the funder. Without second-person address, it is reference copy.
    if (!/\b(?:you|your|yours)\b/iu.test(sentence)) return false;
    if (QUESTION_START.test(sentence)) return true;
    return sentence.length >= 40;
  }
  return IMPERATIVE_START.test(sentence);
}

/**
 * A numbered question can state its request as a full paragraph with several
 * sentences, a polite imperative, a conditional or a question ending in a
 * period. Test the paragraph as a whole; the sentence splitter would turn one
 * numbered question into several fields.
 */
function looksLikeBlockPrompt(value: string) {
  const sentence = cleanPrompt(value);
  if (sentence.length < 15 || sentence.length > 1900) return false;
  if (!/^[A-Z0-9“"'(]/u.test(sentence)) return false;
  if (isProfileOrChoiceField(sentence)) return false;
  if (NOT_A_PROMPT.test(sentence) || PROGRAM_INFO_QUESTION.test(sentence)) return false;
  if (QUESTION_START.test(sentence) || IMPERATIVE_START.test(sentence)) return true;
  return (
    /\b(?:describe|explain|provide|discuss|identify|outline|list|detail|state|specify|indicate|include|give)\b/iu.test(
      sentence,
    ) && /\b(?:you|your|yours)\b/iu.test(sentence)
  );
}

const DOCUMENT_TYPE_RULES: Array<{ type: SectionDocument["documentType"]; pattern: RegExp }> = [
  { type: "executive_summary", pattern: /\b(?:executive summary|abstract|overview|summary)\b/iu },
  {
    type: "project_narrative",
    pattern:
      /\b(?:project narrative|narrative|statement of need|work plan|approach|project description)\b/iu,
  },
  {
    type: "budget_justification",
    pattern: /\b(?:budget (?:narrative|justification)|budget detail)\b/iu,
  },
  { type: "data_management_plan", pattern: /\b(?:data management plan|data sharing plan)\b/iu },
  {
    type: "commercialization_roadmap",
    pattern: /\b(?:commercialization (?:plan|roadmap|strategy))\b/iu,
  },
  { type: "financial_projections", pattern: /\b(?:financial projections?|pro forma)\b/iu },
  {
    type: "facilities_resources",
    pattern: /\b(?:facilities (?:and|&) (?:other )?resources|resources and facilities)\b/iu,
  },
  { type: "federal_biosketch", pattern: /\b(?:biosketch|biographical sketch)\b/iu },
  {
    type: "letter_of_inquiry",
    pattern: /\b(?:letter of inquiry|letter of intent|concept paper|pre-?proposal)\b/iu,
  },
  {
    type: "institutional",
    pattern:
      /\b(?:institutional (?:support|letter)|organizational (?:capacity|profile)|about (?:your )?organization)\b/iu,
  },
  {
    type: "short_answers",
    pattern: /\b(?:short answer|portal (?:question|field)|application question)\b/iu,
  },
  {
    type: "ai_use_disclosure",
    pattern: /\b(?:ai (?:use )?disclosure|use of artificial intelligence)\b/iu,
  },
  { type: "video_pitch_script", pattern: /\b(?:video|pitch)\b/iu },
];

function documentTypeFor(heading: string): SectionDocument["documentType"] {
  for (const rule of DOCUMENT_TYPE_RULES) {
    if (rule.pattern.test(heading)) return rule.type;
  }
  // Narrative and attachment headings belong in the drafted narrative, not in
  // the portal-answers bucket, so their limits reach the document people write.
  return "project_narrative";
}

const NARRATIVE_HEADING =
  /\b(?:narrative|statement of need|work plan|approach|project description|evaluation plan|sustainability|organizational capacity|logic model|budget (?:narrative|justification)|executive summary|abstract|data management plan|commercialization|project timeline|timeline and milestones|appendix\s+[a-z0-9.\s]*timeline|goals? and objectives|methodology|background|significance|innovation|outcomes|dissemination)\b/iu;

const FILE_FORMAT = /\b(PDF|DOCX?|XLSX?|Excel|Word|CSV|TXT|MP4|MOV)\b/gu;

const CRITERIA_HEADING =
  /\b(?:criteria|criterion|scoring|scored review|merit review|review and selection|review considerations|review information)\b|\(\s*\d+\s*(?:-|–)?\s*\d*\s*points?\s*\)/iu;

/** "(0-10 points)" marks a rubric row, not a heading the applicant must write. */
const SCORED_HEADING = /\(\s*\d+\s*(?:-|–)?\s*\d*\s*points?\s*\)/iu;

/** Components funders name by convention, with the document they belong to. */
const REQUIRED_COMPONENTS: Array<{
  pattern: RegExp;
  type: SectionDocument["documentType"];
}> = [
  { pattern: /\bproject summary\s*\/?\s*abstract\b/iu, type: "executive_summary" },
  {
    pattern:
      /\b(?:specific aims|research strategy|project narrative|(?:written\s+)?(?:concept|business|proposal|program)\s+narrative|business plan)\b/iu,
    type: "project_narrative",
  },
  { pattern: /\bintroductory video\b/iu, type: "video_pitch_script" },
  { pattern: /\bbudget justification\b/iu, type: "budget_justification" },
  { pattern: /\b(?:biographical sketch(?:es)?|biosketch(?:es)?)\b/iu, type: "federal_biosketch" },
  { pattern: /\bfacilities (?:and|&) other resources\b/iu, type: "facilities_resources" },
  { pattern: /\bdata management (?:and sharing )?plan\b/iu, type: "data_management_plan" },
  { pattern: /\bresource sharing plan\b/iu, type: "data_management_plan" },
  { pattern: /\bcommercialization (?:plan|roadmap)\b/iu, type: "commercialization_roadmap" },
  { pattern: /\bletters? of (?:support|commitment)\b/iu, type: "letter_commitment_template" },
  { pattern: /\bletters? of (?:intent|inquiry)\b/iu, type: "letter_of_inquiry" },
  { pattern: /\b(?:project timeline|timeline and milestones)\b/iu, type: "project_narrative" },
  { pattern: /\bproject management plan\b/iu, type: "project_narrative" },
  { pattern: /\bmilestone (?:plan|schedule|chart)\b/iu, type: "project_narrative" },
  { pattern: /\bdata management\b/iu, type: "data_management_plan" },
  { pattern: /\bresource sharing\b/iu, type: "data_management_plan" },
  { pattern: /\bauthentication of key\b/iu, type: "institutional" },
  { pattern: /\bhuman subjects\b/iu, type: "institutional" },
  { pattern: /\bvertebrate animals\b/iu, type: "institutional" },
];

/**
 * Read the window the funder gives the work: "a period of performance of 12
 * months", "12-month project period". A work plan dated before the award or
 * after that window loses points, so the writer is told the real length.
 */
export function findPeriodOfPerformance(
  text: string,
  sourceUrl?: string,
): { months?: number; evidenceQuote: string; sourceUrl?: string } | undefined {
  const patterns = [
    /\b(?:period of performance|performance period|project period|grant period|project duration)\b[^.;\n]{0,40}?\b(\d{1,2})\s*[-– ]?\s*(months?|years?)\b/iu,
    /\b(\d{1,2})\s*[-– ]\s*(months?|years?)\s+(?:period of performance|performance period|project period|grant period)\b/iu,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match || match.index === undefined) continue;
    const value = Number(match[1]);
    const months = /^year/iu.test(match[2] ?? "") ? value * 12 : value;
    if (!Number.isFinite(months) || months <= 0 || months > 120) continue;
    // Quote the sentence that states it, verbatim, so a reader can check it.
    const start = Math.max(0, text.lastIndexOf(".", match.index - 1) + 1);
    const endIndex = text.indexOf(".", match.index + match[0].length);
    const end =
      endIndex === -1 ? Math.min(text.length, match.index + match[0].length + 120) : endIndex + 1;
    const evidenceQuote = text.slice(start, end).replace(/\s+/gu, " ").trim().slice(0, 980);
    if (evidenceQuote.length < 5) continue;
    return { months, evidenceQuote, ...(sourceUrl ? { sourceUrl } : {}) };
  }
  return undefined;
}

/**
 * Scan an entire document for response prompts, required headings, and the
 * limits attached to each one. Every result carries a verbatim quote.
 */
export function extractSectionRequirements(
  text: string,
  options: { sourceUrl?: string; maxPrompts?: number; maxDocuments?: number } = {},
): SectionRequirementReport {
  const maxPrompts = options.maxPrompts ?? 250;
  const maxDocuments = options.maxDocuments ?? 20;
  const prompts: SectionPrompt[] = [];
  const promptSections: string[] = [];
  const criteria: SectionCriterion[] = [];
  const seen = new Set<string>();
  const criteriaSeen = new Set<string>();
  const rows: CriterionRow[] = [];
  const omitted = { prompts: 0, criteria: 0, headings: 0 };

  if (!text.trim()) return { prompts, criteria, documents: [], sectionsScanned: 0, omitted };

  const sections = splitDocumentSections(text);
  const spans = sentenceSpans(text);
  const period = findPeriodOfPerformance(text, options.sourceUrl);
  const perQuestionLimits = findPerQuestionLimits(text);

  const pushPrompt = (question: string, quote: string, context: string, section: string) => {
    if (isProfileOrChoiceField(question)) return;
    if (prompts.length >= maxPrompts) {
      omitted.prompts += 1;
      return;
    }
    const key = cleanPrompt(question)
      .toLowerCase()
      .replace(/[:\s]+$/u, "")
      .replace(/\s+/gu, " ")
      .slice(0, 220);
    if (!key || seen.has(key)) return;
    seen.add(key);
    // The heading above a prompt states the limit for that field, and funders
    // repeat the same limit in the sentence after the prompt. When the form
    // states one limit for every question, apply that as the fallback.
    const limits = findLimitsInText(`${question} ${context} ${section}`);
    const maxWords = limits.maxWords ?? perQuestionLimits.maxWords;
    const maxCharacters = limits.maxCharacters ?? perQuestionLimits.maxCharacters;
    const maxPages = limits.maxPages ?? perQuestionLimits.maxPages;
    prompts.push({
      question: cleanPrompt(question).slice(0, 1900),
      evidenceQuote: quote.slice(0, 980),
      ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      ...(maxWords ? { maxWords } : {}),
      ...(maxCharacters ? { maxCharacters } : {}),
      ...(maxPages ? { maxPages } : {}),
    });
    promptSections.push(section);
  };

  // Exact written questions copied from a public application form. The form
  // reader adds one "Form question: ..." line per question, so the wording is
  // already the applicant's prompt and needs no prose filtering.
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    const match = /^(?:form question|application form question):\s*(.+)$/iu.exec(line);
    if (!match) continue;
    pushPrompt(match[1] ?? "", line, "", "Application form");
  }

  // A numbered heading ("3. Description of your Ignite Grant project") followed
  // by its paragraph is one funder question. Keep the paragraph whole and stop
  // before the next numbered question. Narrative headings and rubric rows stay
  // with the sentence path, because they often hold more than one prompt or a
  // scored row.
  const questionBlocks = sections
    .flatMap((section) => {
      if (!/^\d{1,2}[.)]\s+\S/u.test(section.heading)) return [];
      if (CRITERIA_HEADING.test(section.heading) || NARRATIVE_HEADING.test(section.heading))
        return [];
      const lines = section.text.split("\n");
      const body: string[] = [];
      let lineStart = section.start;
      let blockEnd = section.start + (lines[0]?.length ?? 0);
      for (let index = 0; index < lines.length; index += 1) {
        const raw = lines[index] ?? "";
        if (index > 0) {
          const line = raw.trim();
          if (!line || /^\d{1,2}[.)]\s+/u.test(line)) break;
          if (looksLikeHeading(line) && body.length > 0) break;
          body.push(line);
          blockEnd = lineStart + raw.length;
        }
        lineStart += raw.length + 1;
      }
      const paragraph = body.join(" ").replace(/\s+/gu, " ").trim();
      if (!paragraph || !looksLikeBlockPrompt(paragraph)) return [];
      return [
        {
          start: section.start,
          end: blockEnd,
          question: paragraph,
          quote: `${section.heading}\n${paragraph}`,
          section: section.heading,
        },
      ];
    })
    .sort((left, right) => left.start - right.start);
  let nextBlock = 0;
  const flushBlocksBefore = (offset: number) => {
    while (nextBlock < questionBlocks.length && questionBlocks[nextBlock]!.start < offset) {
      const block = questionBlocks[nextBlock]!;
      nextBlock += 1;
      pushPrompt(block.question, block.quote, "", block.section);
    }
  };
  const insideBlock = (offset: number) =>
    questionBlocks.some((block) => offset >= block.start && offset < block.end);

  // Sentences under a review/scoring heading are what reviewers judge, not
  // what the applicant is asked to write, so they belong in the rubric.
  const sectionAt = (offset: number) => {
    let found = { heading: "Document", start: 0 };
    for (const section of sections) {
      if (section.start > offset) break;
      found = section;
    }
    return found;
  };
  const headingAt = (offset: number) => sectionAt(offset).heading;

  for (const [index, span] of spans.entries()) {
    flushBlocksBefore(span.start);
    if (insideBlock(span.start)) continue;
    const container = sectionAt(span.start);
    const section = container.heading;
    if (CRITERIA_HEADING.test(section)) {
      // A PDF break, a list number or a running footer under a "Review
      // Criteria" heading is not a criterion. Drop it here, so neither the
      // outline nor the scorecard can be built from junk.
      const row = criterionRow(cleanPrompt(span.value));
      // A rejected line is not an omitted criterion. `omitted` counts only
      // findings past the display cap, and the note that reads it says so.
      if (!row || !row.text) continue;
      if (rows.some((item) => item.text.toLowerCase() === row.text.toLowerCase())) continue;
      if (rows.length >= 150) {
        omitted.criteria += 1;
        continue;
      }
      rows.push(row);
      continue;
    }
    // A "Form question:" line was already copied verbatim above.
    if (/^(?:form question|application form question):/iu.test(span.value.trim())) continue;
    if (!looksLikePrompt(span.value)) continue;
    // The sentence right after a prompt usually holds its limit ("… (no more
    // than 500 words)"). A blank line means a new paragraph about something
    // else, so its limits do not transfer. Headings can wrap, so the text from
    // the heading to the prompt is checked too.
    const next = spans[index + 1];
    const adjacent = next !== undefined && !/\n\s*\n/u.test(text.slice(span.end, next.start));
    // "Project Management Plan must not exceed 3 pages." sitting one paragraph
    // below the prompt still states that section's limit.
    const namesSection =
      section !== "Document" &&
      (next?.value ?? "").toLowerCase().includes(section.toLowerCase().slice(0, 28));
    const before = text.slice(container.start, span.start);
    // Only the section's own heading is searched for limits; text earlier in the
    // section belongs to other fields and carries their limits.
    const context = adjacent || namesSection ? (next?.value ?? "") : "";
    // A one-line label above the prompt ("Project Management Plan") names the
    // section even when the splitter did not treat it as a heading.
    const label =
      section !== "Document"
        ? section
        : (before
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .pop() ?? "Document");
    pushPrompt(span.value, span.value, context, label);
  }
  flushBlocksBefore(Number.POSITIVE_INFINITY);

  // A PDF sentence splitter cuts "a. Nature of the venture" at the list number,
  // so the marker survives only on the physical line. Read the criteria
  // sections line by line and give a markered row its true level.
  for (const section of sections) {
    if (!CRITERIA_HEADING.test(section.heading)) continue;
    for (const raw of section.text.split("\n")) {
      const line = raw.trim();
      if (line.length < 8 || line.length > 400) continue;
      if (!/^(\d{1,2}|[a-z]|[ivxlc]{1,5})[.)]\s+/iu.test(line)) continue;
      const row = criterionRow(line);
      if (!row || !row.text) continue;
      const existing = rows.findIndex((item) => item.text.toLowerCase() === row.text.toLowerCase());
      if (existing >= 0) {
        if (rows[existing]?.level === "none") rows[existing] = row;
        continue;
      }
      rows.push(row);
    }
    // A rubric laid out as a table states its weight at the end of the row, not
    // in the sentence that names the criterion.
    for (const row of tabulatedRows(section.text)) {
      const existing = rows.findIndex((item) => item.text.toLowerCase() === row.text.toLowerCase());
      if (existing >= 0) {
        const kept = rows[existing]!;
        if (kept.points === undefined && row.points !== undefined) {
          rows[existing] = { ...kept, points: row.points, quote: row.quote };
        }
        continue;
      }
      if (rows.length >= 150) {
        omitted.criteria += 1;
        continue;
      }
      rows.push(row);
    }
  }

  /*
   * Keep the rubric the funder actually scores. When the criteria are a
   * lettered list, its sub-rows (i, ii, iii) explain one parent row, so only
   * the parents are scored subjects; counting both would score the same points
   * twice. Without a lettered list, every weighted row counts. A notice with no
   * published weight keeps only its short noun-phrase rows.
   */
  const weightedRows = rows.filter((row) => row.points !== undefined || row.percent !== undefined);
  const letterRows = weightedRows.filter((row) => row.level === "letter");
  const chosen =
    letterRows.length >= 2 ? letterRows : weightedRows.length >= 2 ? weightedRows : rows;
  const pointTotal = chosen.reduce((sum, row) => sum + (row.points ?? 0), 0);
  const shares =
    chosen.every((row) => row.points !== undefined) && pointTotal >= 10 && pointTotal <= 400
      ? percentShares(chosen.map((row) => row.points ?? 0))
      : null;
  for (const [index, row] of chosen.entries()) {
    const key = row.text.toLowerCase().slice(0, 200);
    if (criteriaSeen.has(key)) continue;
    criteriaSeen.add(key);
    const weight = row.percent ?? shares?.[index];
    criteria.push({
      criterion: row.text,
      evidenceQuote: row.quote,
      ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      ...(weight !== undefined ? { weightPercent: weight } : {}),
    });
  }

  // Portal forms ask for narrative answers as labeled fields ending in a colon
  // ("Brief Description of Business:"). The label is the prompt.
  const FIELD_LABEL =
    /^(?:(?:please\s+)?(?:describe|explain|list|summarize|summarise|detail|outline|provide|identify)\b[^.!?]{0,140}|(?:brief\s+)?(?:description|summary|narrative|statement|overview|project (?:description|summary|narrative)|business (?:description|information))\b[^.!?]{0,120}):$/iu;
  let lineOffset = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\s+/gu, " ").trim();
    const offset = lineOffset;
    lineOffset += rawLine.length + 1;
    if (line.length < 12 || line.length > 170) continue;
    if (!FIELD_LABEL.test(line)) continue;
    pushPrompt(line, line, "", headingAt(offset));
  }

  // Section headings are also requirements: the funder names the headings it wants.
  const documents = new Map<SectionDocument["documentType"], SectionDocument>();
  let sectionsScanned = 0;
  for (const section of sections) {
    sectionsScanned += 1;
    if (!NARRATIVE_HEADING.test(section.heading)) continue;
    if (SCORED_HEADING.test(section.heading)) continue;
    // A table-of-contents line is "seen" as a heading whose body is the same
    // text over again. It names a page, not a required section.
    const body = section.text.trim();
    if (body === section.heading.trim()) continue;
    if (body.replace(section.heading, "").trim().length < 10 && /table of contents/iu.test(body))
      continue;
    const type = documentTypeFor(section.heading);
    const heading = section.heading.trim().slice(0, 200);
    if (!heading) continue;
    const formats = [...new Set(section.text.match(FILE_FORMAT) ?? [])].map((value) =>
      value.toUpperCase(),
    );
    const existing = documents.get(type) ?? {
      documentType: type,
      requiredHeadings: [],
      ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      ...(formats.length ? { fileFormats: formats.slice(0, 10) } : {}),
      ...(heading.length >= 5 ? { evidenceQuote: heading } : {}),
    };
    if (!existing.requiredHeadings.includes(heading)) {
      if (existing.requiredHeadings.length < 30) existing.requiredHeadings.push(heading);
      else omitted.headings += 1;
    }
    documents.set(type, existing);
  }

  // Named application components (Project Summary/Abstract, Specific Aims,
  // Research Strategy, ...) are what the funder expects to receive, even when
  // they appear as a bullet in an instruction list rather than as a heading.
  for (const rawLine of text.split("\n")) {
    // Bullet headings such as "- Written Concept Narrative:" name a required
    // component just as a bare heading does. Strip the bullet and final colon
    // before the heading filters run.
    const line = rawLine
      .replace(/^\s*[-*•]\s*/u, "")
      .replace(/\s+/gu, " ")
      .replace(/:\s*$/u, "")
      .trim();
    if (line.length < 5 || line.length > 140) continue;
    if (line.split(" ").length > 14) continue;
    if (/[.;]$/u.test(line) || /\.\s/u.test(line)) continue;
    if (line.split(" ").length > 9) continue;
    // A page-limits table row ("Budget Justification: 3 pages") names a limit,
    // not a heading. The limit statement is attached to the real heading below,
    // so accepting the row would both invent a section and steal the limit from
    // the document it governs.
    if (/[:\u2013-]\s*\d{1,3}\s*(?:pages?|words?|characters?)\b/iu.test(line)) continue;
    if (/\b\d{1,3}\s*(?:pages?|words?|characters?)\s*$/iu.test(line)) continue;
    // A sentence that happens to mention a component is not a required heading.
    if (
      /^(?:the|your|this|these|those|if|when|to|for|a|an)\b/iu.test(line) &&
      line.split(" ").length > 6
    )
      continue;
    for (const component of REQUIRED_COMPONENTS) {
      if (!component.pattern.test(line)) continue;
      const heading = line.slice(0, 200);
      const existing = documents.get(component.type) ?? {
        documentType: component.type,
        requiredHeadings: [],
        ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
        ...(heading.length >= 5 ? { evidenceQuote: heading } : {}),
      };
      if (!existing.requiredHeadings.includes(heading) && existing.requiredHeadings.length < 30) {
        existing.requiredHeadings.push(heading);
      }
      documents.set(component.type, existing);
      break;
    }
  }

  // Components often appear inside a sentence ("Specific Aims, Research
  // Strategy, and Biographical Sketch") rather than on a line of their own.
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\s+/gu, " ").trim();
    if (line.length < 5 || line.length > 240) continue;
    if (!/[,;]|\band\b/iu.test(line)) continue;
    for (const component of REQUIRED_COMPONENTS) {
      const match = component.pattern.exec(line);
      if (!match) continue;
      const heading = match[0].replace(/\s+/gu, " ").trim().slice(0, 200);
      if (!/^[A-Z]/u.test(heading)) continue;
      const existing = documents.get(component.type) ?? {
        documentType: component.type,
        requiredHeadings: [],
        ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
        ...(heading.length >= 5 ? { evidenceQuote: heading } : {}),
      };
      if (!existing.requiredHeadings.includes(heading)) {
        if (existing.requiredHeadings.length < 30) existing.requiredHeadings.push(heading);
        else omitted.headings += 1;
      }
      documents.set(component.type, existing);
      break;
    }
  }

  // Limits for attachments are usually listed in a page-limits table rather
  // than next to a heading. Join every stated limit to the heading it names,
  // and keep a named attachment the notice never lists as a heading.
  const normalizeHeading = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, " ")
      .trim();
  for (const statement of extractLimitStatements(text)) {
    // A bare "Limit: 750 words" gets its subject from the heading it sits in.
    const rawSubject =
      statement.subject ||
      (sections.filter((item) => item.start <= statement.offset).pop()?.heading ?? "");
    const subject = normalizeHeading(rawSubject);
    if (!subject) continue;
    if (statement.unit !== "pages" && statement.unit !== "words") continue;
    // Prefer the fullest heading that names the subject, so "CCC Milestone
    // Plan" wins over a bare "Milestone Plan" found in the same document.
    let best: {
      type: SectionDocument["documentType"];
      document: SectionDocument;
      heading: string;
    } | null = null;
    for (const [type, document] of documents) {
      for (const heading of document.requiredHeadings) {
        const normalized = normalizeHeading(heading);
        if (!normalized) continue;
        if (!normalized.includes(subject) && !subject.includes(normalized)) continue;
        if (!best || normalizeHeading(best.heading).length < normalized.length) {
          best = { type, document, heading };
        }
      }
    }
    const bestLength = best ? normalizeHeading(best.heading).length : 0;
    if (best && subject.length <= bestLength + 3) {
      if (statement.unit === "pages") {
        best.document.pageLimitsPerSection = {
          ...(best.document.pageLimitsPerSection ?? {}),
          [best.heading]: statement.value,
        };
      } else {
        best.document.wordLimitsPerSection = {
          ...(best.document.wordLimitsPerSection ?? {}),
          [best.heading]: statement.value,
        };
      }
      documents.set(best.type, best.document);
      continue;
    }
    if (statement.unit !== "pages") continue;
    // A named attachment belongs with the narrative it supports, not in the
    // portal-answers bucket, so its limit reaches the document being drafted.
    const targetType: SectionDocument["documentType"] = best?.type ?? "project_narrative";
    const heading = rawSubject.slice(0, 200);
    // "No more than 12 pages" names no document; never invent a section for it.
    // "Proposals must be no more than 20 pages" states a limit for the whole
    // package. It names no section, so it must not invent one.
    if (
      /^(?:documents?|notices?|applications?|proposals?|forms?|submissions?|packages?|attachments?|appendi(?:x|ces)|pages?)$/iu.test(
        heading,
      )
    )
      continue;
    // A named attachment is a title ("CCC Milestone Plan"). A lowercase phrase
    // from the middle of a sentence ("audits", "proposal alone") is not a
    // section, so it must not become a heading the writer has to fill.
    if (
      !best &&
      (!/^[A-Z0-9]/u.test(rawSubject) ||
        rawSubject.split(/\s+/u).length > 8 ||
        // "Rolling audits of the grant" is prose, not an attachment title.
        /\b(?:of|in|on|at|from|to|by|with)\s+(?:the|a|an)\b/iu.test(rawSubject))
    )
      continue;
    const existing = documents.get(targetType) ?? {
      documentType: targetType,
      requiredHeadings: [],
      ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      ...(heading.length >= 5 ? { evidenceQuote: heading } : {}),
    };
    if (!existing.requiredHeadings.includes(heading) && existing.requiredHeadings.length < 30) {
      existing.requiredHeadings.push(heading);
    }
    existing.pageLimitsPerSection = {
      ...(existing.pageLimitsPerSection ?? {}),
      [heading]: statement.value,
    };
    documents.set(targetType, existing);
  }

  // A prompt inherits the page limit of the section it sits in.
  prompts.forEach((prompt, index) => {
    if (prompt.maxPages) return;
    const section = normalizeHeading(promptSections[index] ?? "");
    if (!section) return;
    for (const document of documents.values()) {
      const heading = document.requiredHeadings.find(
        (value) => normalizeHeading(value) === section,
      );
      const pages = heading ? document.pageLimitsPerSection?.[heading] : undefined;
      if (pages) {
        prompt.maxPages = pages;
        return;
      }
    }
  });

  // A list sentence can name a component and a longer heading can name the
  // same one, so drop a heading that is only a prefix of a fuller heading.
  const singular = (value: string) =>
    value
      .split(" ")
      .map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word))
      .join(" ");
  const cleanedDocuments = [...documents.values()].map((document) => {
    const headings = document.requiredHeadings.filter((heading, index) => {
      const normalized = normalizeHeading(heading);
      return !document.requiredHeadings.some((other, otherIndex) => {
        const otherNormalized = normalizeHeading(other);
        if (otherIndex === index) return false;
        if (singular(otherNormalized) === singular(normalized)) return otherIndex < index;
        return (
          otherNormalized.length > normalized.length &&
          (otherNormalized.startsWith(`${normalized} `) ||
            otherNormalized.endsWith(` ${normalized}`))
        );
      });
    });
    return { ...document, requiredHeadings: headings };
  });

  return {
    prompts,
    criteria,
    documents: cleanedDocuments.slice(0, maxDocuments),
    ...(period ? { period } : {}),
    sectionsScanned,
    omitted,
  };
}
