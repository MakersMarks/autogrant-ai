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

import { splitDocumentSections } from "./document-text";
import { extractLimitStatements } from "./admin-requirements";

export type SectionPrompt = {
  question: string;
  evidenceQuote: string;
  sourceUrl?: string;
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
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
};

export type SectionRequirementReport = {
  prompts: SectionPrompt[];
  criteria: SectionCriterion[];
  documents: SectionDocument[];
  sectionsScanned: number;
  /** Findings beyond the per-document display caps, reported by count. */
  omitted: { prompts: number; criteria: number; headings: number };
};

/** Verbs funders use to phrase a response requirement. */
const IMPERATIVE_START =
  /^(?:describe|explain|provide|discuss|identify|outline|list|detail|state|specify|indicate|summarize|summarise|define|articulate|demonstrate|justify|propose|present|address|quantify|estimate|analyze|analyse|assess|document|include|give)\b/iu;

/** Navigation and contact boilerplate is not an application prompt. */
const NOT_A_PROMPT =
  /\b(?:need help|contact (?:us|the)|for more information|frequently asked|subscribe|newsletter|questions about (?:this|the) (?:notice|opportunity)|webinar|register (?:for|now)|sign in|click here)\b/iu;

/** "Include budget support for…" is an instruction to the application budget,
 * not a question the applicant writes a narrative answer to. */
const BUDGET_ONLY_INSTRUCTION =
  /^(?:(?:include|provide|allocate|request)\b[^.]{0,90}\b(?:budget|costs?|personnel|salary|travel|equipment|subcontract|consultant|tuition|fees?)\b|(?:your|the)\s+(?:budget|cost)\s+(?:narrative|justification|detail|worksheet)\b)/iu;

const QUESTION_START =
  /^(?:how|what|why|who|when|where|which|in what ways?|to what extent|is there|are there|does (?:your|the)|do (?:you|your)|will (?:your|the)|can (?:you|your))\b/iu;

/** Paperwork instructions that are already handled by the administrative scan. */
const ADMINISTRATIVE_SIGNAL =
  /\b(?:submit(?:ted|ting)?|upload(?:ed|ing)?|deadline|due date|apply (?:online|through)|registration|SAM\.gov|grants\.gov|login\.gov|page limit(?:s)? (?:is|are)|font|margin|spacing|word document|pdf format)\b/iu;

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
      /\b(?:no more than|maximum(?: of)?|up to|limit(?:ed)? to|not to exceed|within)\s*(\d{1,3}(?:,\d{3})*|\d{2,6})\s*(?:characters?|chars?)\b/iu,
  },
  {
    unit: "characters",
    pattern: /\b(\d{1,3}(?:,\d{3})*|\d{2,6})\s*(?:characters?|chars?)\b/iu,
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

/** Split into sentences while keeping offsets, so quotes stay verbatim. */
function sentenceSpans(text: string): Array<{ start: number; end: number; value: string }> {
  const spans: Array<{ start: number; end: number; value: string }> = [];
  const boundary = /(?:[.!?](?=\s|$)|\n)/gu;
  let start = 0;
  for (const match of text.matchAll(boundary)) {
    const end = (match.index ?? 0) + match[0].length;
    const value = text.slice(start, end).trim();
    if (value) spans.push({ start, end, value });
    start = end;
  }
  const tail = text.slice(start).trim();
  if (tail) spans.push({ start, end: text.length, value: tail });
  return spans;
}

function cleanPrompt(value: string) {
  return value
    .replace(/^[\s\-–—•*]+/u, "")
    .replace(/^(?:\d{1,2}[.)]|(?:question|prompt|item)\s*\d{1,3}\s*[:.)-])\s*/iu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function looksLikePrompt(value: string) {
  const sentence = cleanPrompt(value);
  if (sentence.length < 25 || sentence.length > 900) return false;
  if (sentence.split(" ").length < 4) return false;
  if (ADMINISTRATIVE_SIGNAL.test(sentence)) return false;
  if (NOT_A_PROMPT.test(sentence)) return false;
  if (BUDGET_ONLY_INSTRUCTION.test(sentence) && !/\?$/u.test(sentence)) return false;
  // Headings and table labels are not prompts.
  if (/^(?:page|table|figure|appendix|attachment|section)\s+\d/iu.test(sentence)) return false;
  const endsWithQuestion = /\?$/u.test(sentence);
  if (endsWithQuestion && QUESTION_START.test(sentence)) return true;
  if (endsWithQuestion && sentence.length >= 40) return true;
  return IMPERATIVE_START.test(sentence);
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
  /\b(?:narrative|statement of need|work plan|approach|project description|evaluation plan|sustainability|organizational capacity|logic model|budget (?:narrative|justification)|executive summary|abstract|data management plan|commercialization|timeline|goals? and objectives|methodology|background|significance|innovation|outcomes|dissemination)\b/iu;

const FILE_FORMAT = /\b(PDF|DOCX?|XLSX?|Excel|Word|CSV|TXT|MP4|MOV)\b/gu;

const CRITERIA_HEADING =
  /\b(?:criteria|criterion|scoring|scored review|merit review|review and selection|review considerations|review information)\b/iu;

/** Components funders name by convention, with the document they belong to. */
const REQUIRED_COMPONENTS: Array<{
  pattern: RegExp;
  type: SectionDocument["documentType"];
}> = [
  { pattern: /\bproject summary\s*\/?\s*abstract\b/iu, type: "executive_summary" },
  {
    pattern: /\b(?:specific aims|research strategy|project narrative)\b/iu,
    type: "project_narrative",
  },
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
 * Scan an entire document for response prompts, required headings, and the
 * limits attached to each one. Every result carries a verbatim quote.
 */
export function extractSectionRequirements(
  text: string,
  options: { sourceUrl?: string; maxPrompts?: number; maxDocuments?: number } = {},
): SectionRequirementReport {
  const maxPrompts = options.maxPrompts ?? 80;
  const maxDocuments = options.maxDocuments ?? 12;
  const prompts: SectionPrompt[] = [];
  const promptSections: string[] = [];
  const criteria: SectionCriterion[] = [];
  const seen = new Set<string>();
  const criteriaSeen = new Set<string>();
  const omitted = { prompts: 0, criteria: 0, headings: 0 };

  if (!text.trim()) return { prompts, criteria, documents: [], sectionsScanned: 0, omitted };

  const sections = splitDocumentSections(text);
  const spans = sentenceSpans(text);

  const pushPrompt = (question: string, quote: string, context: string, section: string) => {
    if (prompts.length >= maxPrompts) {
      omitted.prompts += 1;
      return;
    }
    const key = cleanPrompt(question).toLowerCase().replace(/\s+/gu, " ").slice(0, 220);
    if (!key || seen.has(key)) return;
    seen.add(key);
    const limits = findLimitsInText(`${question} ${context}`);
    prompts.push({
      question: cleanPrompt(question).slice(0, 1900),
      evidenceQuote: quote.slice(0, 980),
      ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      ...(limits.maxWords ? { maxWords: limits.maxWords } : {}),
      ...(limits.maxCharacters ? { maxCharacters: limits.maxCharacters } : {}),
      ...(limits.maxPages ? { maxPages: limits.maxPages } : {}),
    });
    promptSections.push(section);
  };

  // Sentences under a review/scoring heading are what reviewers judge, not
  // what the applicant is asked to write, so they belong in the rubric.
  const headingAt = (offset: number) => {
    let heading = "Document";
    for (const section of sections) {
      if (section.start > offset) break;
      heading = section.heading;
    }
    return heading;
  };

  for (const [index, span] of spans.entries()) {
    if (!looksLikePrompt(span.value)) continue;
    // The next sentence usually holds the limit ("… (no more than 500 words).").
    const next = spans[index + 1]?.value ?? "";
    const context = `${next} ${span.value}`;
    const section = headingAt(span.start);
    if (CRITERIA_HEADING.test(section)) {
      const criterion = cleanPrompt(span.value).slice(0, 480);
      const key = criterion.toLowerCase().slice(0, 200);
      if (criteriaSeen.has(key)) continue;
      if (criteria.length >= 80) {
        omitted.criteria += 1;
        continue;
      }
      criteriaSeen.add(key);
      criteria.push({
        criterion,
        evidenceQuote: span.value.slice(0, 980),
        ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      });
      continue;
    }
    pushPrompt(span.value, span.value, context, section);
  }

  // Section headings are also requirements: the funder names the headings it wants.
  const documents = new Map<SectionDocument["documentType"], SectionDocument>();
  let sectionsScanned = 0;
  for (const section of sections) {
    sectionsScanned += 1;
    if (!NARRATIVE_HEADING.test(section.heading)) continue;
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
    const line = rawLine.replace(/\s+/gu, " ").trim();
    if (line.length < 5 || line.length > 140) continue;
    if (line.split(" ").length > 14) continue;
    if (/[.:;]$/u.test(line) || /\.\s/u.test(line)) continue;
    if (line.split(" ").length > 9) continue;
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
    if (
      /^(?:document|documents|notice|application|proposal|form|attachment|appendix|page|pages)$/iu.test(
        heading,
      )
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
    sectionsScanned,
    omitted,
  };
}
