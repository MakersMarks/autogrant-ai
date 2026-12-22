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

/** Rubric names can be short ("Team", "Plan"); proposal headings need 6 letters. */
const cleanRubricText = (value: string) => cleanCriterionText(value, { minLength: 3 });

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
  const match =
    /\b(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?\s*(?:points?|pts?\.?)(?:\s+(?:possible|maximum|max\.?))?\b/iu.exec(
      text,
    );
  const points = match ? Number(match[2] ?? match[1]) : NaN;
  return Number.isFinite(points) && points > 0 && points <= 100 ? points : undefined;
}

/**
 * The total the funder prints for the whole rubric: "Total: 100 points",
 * "out of 50 points", "100-point rubric". Partial rubrics use it so published
 * points do not get stretched into 100% when some rows were not read.
 */
export function statedPointTotal(text: string): number | undefined {
  const patterns = [
    /\btotal(?:\s+possible|\s+available)?(?:\s+(?:points?|score|pts?\.?))?\s*[:=\-–—]?\s*(\d{1,3})(?:\s*(?:points?|pts?\.?))?\b/iu,
    /\b(\d{1,3})\s*[- ]?\s*(?:points?|pts?\.?)\s+(?:possible\s+)?(?:total|rubric|scale|scoring)\b/iu,
    /\bout\s+of\s+(\d{1,3})\s*(?:points?|pts?\.?)\b/iu,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    const value = match ? Number(match[1]) : NaN;
    if (Number.isFinite(value) && value >= 10 && value <= 400) return value;
  }
  return undefined;
}

type CriterionRow = {
  text: string;
  level: "letter" | "roman" | "number" | "none";
  points?: number;
  percent?: number;
  quote: string;
};

/** One rubric row read on its own, with its published weight when stated. */
export type ParsedCriterionLine = {
  criterion: string;
  evidenceQuote: string;
  weightPercent?: number;
  points?: number;
};

/** Wording that addresses the applicant: instructions about a row, not a row. */
const APPLICANT_PROSE = /\b(?:applicants?|you|your|must|will|should|may|shall|would)\b/iu;
const PROSE_OPENING =
  /^(?:the|a|an|if|for|in|this|these|those|simply|responses?|applications?)\b/iu;
const PROMPT_OPENING =
  /^(?:describe|explain|provide|discuss|outline|identify|summari[sz]e|list|detail|state|specify|indicate|articulate|demonstrate|justify|propose|present|address|quantify|estimate|analy[sz]e|assess|document|include|give|tell)\b/iu;
const ROMAN = /^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)$/u;
const TABLE_HEADER =
  /^(?:(?:assessment|scoring|evaluation|selection|review|rating)\s+)?(?:criteria|criterion)$|^(?:how\s+we\s+score(?:\s+applications?)?|points?|score|weight|weighting|maximum score|possible points|total points?)$/iu;

/** A total line is not a criterion. Keep headings such as "Total project cost". */
function isTotalRow(value: string): boolean {
  const raw = value.replace(/\s+/gu, " ").trim();
  if (
    /^(?:totals?|overall total|total possible|total points?|total score|maximum possible|maximum points?|max(?:imum)? points?)\b/iu.test(
      raw,
    ) &&
    !/\b(?:project|program(?:me)?|budget|cost|costs|funding|award|request|expense|revenue)\b/iu.test(
      raw,
    )
  ) {
    return true;
  }
  return /^\d{1,3}\s*(?:points?|pts?\.?)\s+(?:total|possible)(?:\s+points?)?[\s.:]*$/iu.test(raw);
}

/** A weight in parentheses: "(0 to 30 points)", "(up to 5 pts)", "(30%)". */
const WEIGHT_PAREN =
  /\(\s*(?:[a-z][a-z ]{0,24})?\d{1,3}(?:\.\d+)?(?:\s*(?:-|–|to)\s*\d{1,3})?\s*(?:points?|pts?\.?|%|percent)\s*\)/iu;
/** A weight after the criterion: "Business plan: 30 points", "Impact | 25%". */
const TRAILING_WEIGHT =
  /[\s:;|/–—-]+(?:\(\s*)?(?:(?:up\s+to|maximum(?:\s+of)?|max\.?|total(?:\s+of)?)\s+)?(\d{1,3}(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d{1,3}))?\s*(?:points?|pts?\.?|%|percent)(?:\s+(?:possible|maximum|max\.?))?\s*\)?\s*\.?\s*$/iu;
/** A weight before the criterion: "30 points: Business need", "40% community impact". */
const LEADING_WEIGHT =
  /^\(?\s*(?:(?:up\s+to|maximum(?:\s+of)?|max\.?|total(?:\s+of)?)\s+)?(\d{1,3}(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d{1,3}))?\s*(?:points?|pts?\.?|%|percent)(?:\s+(?:possible|maximum|max\.?))?\s*\)?\s*(?:[:;|/–—-]\s*)?(.+)$/iu;
/** A weight inside a bullet or sentence, followed by its explanation. */
const MID_WEIGHT =
  /(?:^|[\s:;|–—-]+)\(?(?:up\s+to\s+)?(\d{1,3}(?:\.\d+)?)\s*(points?|pts?\.?|%|percent)(?:\s+(?:possible|maximum|max\.?|total))?\s*\)?(?=\s*(?:[.!?]|—|–|-|:)\s+\S)/iu;

function weightParts(snippet: string): { points?: number; percent?: number } {
  const percent = statedPercent(snippet);
  const points = statedPoints(snippet);
  return {
    ...(points !== undefined ? { points } : {}),
    ...(percent !== undefined ? { percent } : {}),
  };
}

/**
 * Read one sentence under a review/scoring heading as a rubric row.
 *
 * Funders publish scored rows in several shapes: a markered list ("a. Nature
 * of the proposed venture (0 to 30 points)"), a label and weight separated by
 * a colon or dash ("Business plan: 25 points"), a table row ("Impact | 25%"),
 * or the weight first ("30 points: Business need"). The prose paragraphs around
 * them explain the rows to the applicant, so they must not become criteria.
 */
function criterionRow(
  value: string,
  options: { allowUnweighted?: boolean } = {},
): CriterionRow | null {
  const text = value.replace(/\s+/gu, " ").trim();
  if (!text || isTotalRow(text)) return null;
  // A slash table is read as separate rows by slashTableRows, never as one.
  if (parseSlashTableLine(text).length >= 2) return null;
  // A comma- or semicolon-separated list of weighted items is a one-line
  // rubric, not a single criterion. The inline list reader handles it.
  const weightTokens = /\d{1,3}(?:\.\d+)?\s*(?:points?|pts?\.?|%|percent)\b/giu;
  if ((text.match(weightTokens) ?? []).length > 1 && /[;,]/.test(text)) return null;
  const marker = /^(\d{1,2}|[a-z]|[ivxlc]{1,5})[.)]\s+/iu.exec(text);
  let level: CriterionRow["level"] = "none";
  let rest = text;
  if (marker) {
    const raw = (marker[1] ?? "").toLowerCase();
    level = /^\d+$/u.test(raw) ? "number" : ROMAN.test(raw) ? "roman" : "letter";
    rest = text.slice(marker[0].length);
  }
  // A list bullet ("- Business need – 30 points") is list formatting, not part
  // of the funder's criterion name.
  rest = rest.replace(/^[-*•]\s+/u, "");
  // A table row with several columns ("Business need | 30% | 30 points") ends
  // its name at the first weight column.
  if (/[|\t]/u.test(rest)) {
    const cells = rest
      .split(/\s*\|\s*|\t+/u)
      .map((cell) => cell.trim())
      .filter(Boolean);
    const weightAt = cells.findIndex(
      (cell, index) =>
        index > 0 && /^\d{1,3}(?:\.\d+)?\s*(?:points?|pts?\.?|%|percent)$/iu.test(cell),
    );
    if (weightAt > 0) {
      const name = cleanRubricText(cells.slice(0, weightAt).join(" "));
      const parts = weightParts(cells[weightAt] ?? "");
      if (
        name &&
        (parts.points !== undefined || parts.percent !== undefined) &&
        !TABLE_HEADER.test(name) &&
        !isTotalRow(name)
      ) {
        return {
          text: name.slice(0, 480),
          level,
          ...(parts.points !== undefined ? { points: parts.points } : {}),
          ...(parts.percent !== undefined ? { percent: parts.percent } : {}),
          quote: text.slice(0, 980),
        };
      }
    }
  }
  let body = rest;
  let snippet = "";
  const paren = WEIGHT_PAREN.exec(rest);
  if (paren) {
    snippet = paren[0];
    // The scored row ends at its weight. The sentence after it explains the row
    // to the applicant and is not part of the criterion.
    body = rest.slice(0, (paren.index ?? 0) + paren[0].length);
  } else {
    const lead = LEADING_WEIGHT.exec(rest);
    if (lead) {
      const name = lead[3] ?? "";
      snippet = rest.slice(0, rest.length - name.length);
      body = name;
    } else {
      const trail = TRAILING_WEIGHT.exec(rest);
      if (trail) {
        snippet = trail[0];
        body = rest.slice(0, trail.index);
      } else {
        const mid = MID_WEIGHT.exec(rest);
        if (mid && (mid.index ?? 0) > 0) {
          snippet = mid[0];
          body = rest.slice(0, mid.index);
        }
      }
    }
  }
  const parts = snippet ? weightParts(snippet) : {};
  const hasWeight = parts.points !== undefined || parts.percent !== undefined;
  const clean = cleanRubricText(body);
  if (!clean) return null;
  if (TABLE_HEADER.test(clean) || isTotalRow(clean)) return null;
  if (!hasWeight && /\?$/u.test(rest) && text.length >= 30) {
    // A review question is a criterion even when it carries no weight.
    return { text: clean.slice(0, 480), level, quote: text.slice(0, 980) };
  }
  if (!hasWeight) {
    if (APPLICANT_PROSE.test(clean) || PROSE_OPENING.test(clean)) return null;
    if (options.allowUnweighted) {
      // Under a criteria heading an unweighted list is the rubric itself.
      if (/[.!?]$/u.test(rest) || rest.length > 80) return null;
      // An all-caps section heading such as "PROJECT NARRATIVE" is not a row.
      if (/^[A-Z0-9\s&/()-]{4,}$/u.test(rest) && rest.trim().split(/\s+/u).length > 1) {
        return null;
      }
      if (clean.split(/\s+/u).filter(Boolean).length > 7) return null;
    } else {
      // No published weight: only a marked short noun phrase can be a subject.
      if (marker === null) return null;
      if (clean.split(/\s+/u).length > 12) return null;
    }
  } else if (APPLICANT_PROSE.test(clean) && !PROMPT_OPENING.test(clean)) {
    // A scored prompt such as "Describe your project — 20 points" is a real
    // criterion. Instructions that address the reader in prose are not.
    return null;
  }
  if (hasWeight) {
    // A wrapped PDF sentence can leave a lowercase fragment ("its operations.
    // 20%") at the end of a line. That is explanation, not a criterion.
    if (
      /^[a-z]/u.test(rest) &&
      /^(?:and|or|but|of|to|for|with|the|a|an|its|their|our|your|in|on|at|by|from|that|which|where|who|as|if)\b/u.test(
        rest,
      )
    ) {
      return null;
    }
    if (/^If yes\b/iu.test(rest)) return null;
  }
  return {
    text: clean.slice(0, 480),
    level,
    ...(parts.points !== undefined ? { points: parts.points } : {}),
    ...(parts.percent !== undefined ? { percent: parts.percent } : {}),
    quote: text.slice(0, 980),
  };
}

/**
 * Read one copied portal line as a rubric criterion, including a trailing or
 * leading weight, so the paste reader and the notice reader agree.
 */
export function readCriterionValue(value: string): ParsedCriterionLine | undefined {
  const row = criterionRow(value);
  if (!row) return undefined;
  if (row.points === undefined && row.percent === undefined) return undefined;
  return {
    criterion: row.text,
    evidenceQuote: row.quote,
    ...(row.percent !== undefined ? { weightPercent: row.percent } : {}),
    ...(row.points !== undefined ? { points: row.points } : {}),
  };
}

/** A line that opens a scored row: a numbered subject or a prompt to answer. */
const ROW_START =
  /^(?:\d{1,2}\s*[.:\u2013\u2014-]\s+|(?:describe|explain|provide|discuss|outline|identify|summari[sz]e|list|detail|articulate|demonstrate|show)\b)/iu;

/** A weight printed at the end of a row: "20 points", "5 points possible", "(20%)". */
function finalWeight(value: string): { points?: number; percent?: number } | undefined {
  const match =
    /\(?\s*(\d{1,3}(?:\.\d+)?)\s*(points?|pts?\.?|%|percent)(?:\s+(?:possible|maximum|max\.?))?\s*\)?\s*$/iu.exec(
      value.trim(),
    );
  const weight = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(weight) || weight <= 0 || weight > 100) return undefined;
  return /^(?:%|percent)/iu.test(match?.[2] ?? "") ? { percent: weight } : { points: weight };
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
  let open: {
    start: string;
    lines: string[];
    weight?: { points?: number; percent?: number };
  } | null = null;
  const flush = () => {
    if (!open) return;
    const { start, lines, weight } = open;
    open = null;
    if (weight === undefined) return;
    const clean = cleanRubricText(start);
    if (!clean) return;
    rows.push({
      text: clean.slice(0, 480),
      level: "none",
      ...(weight.points !== undefined ? { points: weight.points } : {}),
      ...(weight.percent !== undefined ? { percent: weight.percent } : {}),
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

function bareUnitForText(text: string): "points" | "percent" | null {
  if (
    /weight\s*\(\s*%\s*\)|percent(?:age)?\s+weight|weight\s+percent|%\s*weight|weighting\b/iu.test(
      text,
    )
  ) {
    return "percent";
  }
  if (/\b(?:maximum\s+|max\.?\s+)?(?:points?|score)\b|\bpossible\s+points\b/iu.test(text)) {
    return "points";
  }
  if (/\bweights?\b/iu.test(text)) return "points";
  return null;
}

/** A weight at the end of a line, with or without a unit. */
const TRAILING_LINE_WEIGHT =
  /(?:^|[\s:;|–—-]+)\(?((?:up\s+to\s+)?\d{1,3}(?:\.\d+)?)(?:\s*(?:-|–|to)\s*\d{1,3})?\s*(points?|pts?\.?|%|percent)(?:\s+(?:possible|maximum|max\.?|total))?\s*\)?\.?\s*$/iu;
const INLINE_LABEL_SPLIT =
  /^(.{4,60}?)\s+(?=(?:Refer to|Does\b|Is the\b|Has the\b|Are the\b|Did the\b|Applicants?\b|Applications?\b|Provide\b|Explain\b|Describe\b))/u;

function tableLabelLine(line: string): string | null {
  let raw = line.replace(/^[-*•]\s*/u, "").trim();
  if (raw.length < 2 || raw.length > 80) return null;
  if (/[|\t]/u.test(raw)) {
    const cells = raw
      .split(/\s*\|\s*|\t+/u)
      .map((cell) => cell.trim())
      .filter(Boolean);
    const weightAt = cells.findIndex(
      (cell, index) =>
        index > 0 && /^\d{1,3}(?:\.\d+)?\s*(?:points?|pts?\.?|%|percent)?$/iu.test(cell),
    );
    if (weightAt > 0) raw = cells.slice(0, weightAt).join(" ");
    else if (weightAt < 0 && cells.length > 1 && cells[0]) raw = cells[0];
    else if (weightAt === 0) return null;
  }
  if (/[.!?]$/u.test(raw)) return null;
  if (
    /^(?:criteria|consideration|weighting|weights?|points?|score|scoring|total|maximum|minimum|section|page|category)\b/iu.test(
      raw,
    )
  ) {
    return null;
  }
  if (/\b(?:possible\s+points?|points?\s+possible|weighting|weights?|score)\b/iu.test(raw)) {
    return null;
  }
  if (/^(?:does|is|has|are|did|the|this|these)\b/iu.test(raw)) {
    return null;
  }
  if (/^\(?\d/u.test(raw)) return null;
  const inline = INLINE_LABEL_SPLIT.exec(raw);
  const value = (inline ? (inline[1] ?? "") : raw).trim();
  if (value.length < 2 || value.length > 40) return null;
  if (
    /\b(?:and|or|of|the|to|for|with|in|on|at|by|from|a|an|up|into|out|off|over|under|than|then|that|which|who|whom|whose|as|is|are|was|were|be|been|being|so|nor|yet|while|when|where|if|because|although|though|unless|until|&)\s*$/iu.test(
      value,
    )
  ) {
    return null;
  }
  if (value.split(/\s+/u).filter(Boolean).length > 5) return null;
  return value;
}

function plausibleInlineLabel(value: string): boolean {
  if (/[:;]/u.test(value)) return false;
  if (/^\s*[-–—*•]/u.test(value)) return false;
  if (
    /^(?:if yes|and|or|of|to|for|with|its|their|our|your|in|on|at|by|from|that|which|where|who)\b/iu.test(
      value.trim(),
    )
  ) {
    return false;
  }
  const clean = cleanRubricText(value);
  if (!clean || TABLE_HEADER.test(clean) || isTotalRow(clean)) return false;
  if (/\b(?:must|minimum|maximum|total|score|points?)\b/iu.test(clean)) {
    return false;
  }
  return clean.split(/\s+/u).filter(Boolean).length <= 8;
}

/**
 * Read a rubric printed as a PDF table. Weight cells often sit on their own
 * line or after a long description, and a criterion name can wrap over two
 * short lines ("Business\nproposal"). Read the block line by line, keep the
 * weight and the short label lines that precede it, and skip the prose that
 * explains the row. A bare-number column uses the unit its header names.
 */
function structuralCriteriaRows(
  text: string,
  bareUnit: "points" | "percent" | null,
): CriterionRow[] {
  const rows: CriterionRow[] = [];
  const explicitTexts = new Set<string>();
  let inBonus = false;
  let segment: string[] = [];
  const TABLE_HEADER_LINE =
    /\b(?:scoring\s+rubric|scoring\s+criteria|review\s+criteria|selection\s+criteria|rating\s+criteria|possible\s+points?|points?\s+possible|criteria\s+(?:consideration|weighting)|weighting|bonus\s+points?|evaluation\s+criteria|assessment\s+criteria)\b|^(?:criteria|criterion|category)\b.*\b(?:points?|score|weight)\b/iu;
  const push = (
    label: string,
    parts: { points?: number; percent?: number },
    quote: string,
  ): string | undefined => {
    if (inBonus) return undefined;
    const trimmedLabel = label.trim();
    if (
      (/^[a-z]/u.test(trimmedLabel) &&
        /^(?:and|or|but|of|to|for|with|the|a|an|its|their|our|your|in|on|at|by|from|that|which|where|who|as|if)\b/u.test(
          trimmedLabel,
        )) ||
      /^If yes\b/iu.test(trimmedLabel)
    ) {
      return undefined;
    }
    const clean = cleanRubricText(trimmedLabel.replace(/[\s|:;–—-]+$/u, ""));
    if (!clean || TABLE_HEADER.test(clean) || isTotalRow(clean)) return undefined;
    const words = clean.split(/\s+/u).filter(Boolean);
    if (words.length > 28) return undefined;
    if (
      APPLICANT_PROSE.test(clean) &&
      !PROMPT_OPENING.test(clean) &&
      (/\b(?:you|your|must|will|should|may|shall|would)\b/iu.test(clean) || words.length > 3)
    ) {
      return undefined;
    }
    if (APPLICANT_PROSE.test(clean) && !PROMPT_OPENING.test(clean)) {
      // A short row such as "Applicant profile" is a criterion name, not prose.
      if (!/^applicants?\b/iu.test(clean)) return undefined;
    }
    if (rows.some((row) => row.text.toLowerCase() === clean.toLowerCase())) {
      return clean;
    }
    rows.push({
      text: clean.slice(0, 480),
      level: "none",
      ...(parts.points !== undefined ? { points: parts.points } : {}),
      ...(parts.percent !== undefined ? { percent: parts.percent } : {}),
      quote: quote.slice(0, 980),
    });
    return clean;
  };
  const labelFromSegment = (prefix: string): string => {
    const trimmed = prefix.trim();
    // A numbered row that states its weight at the end of the same line.
    if (/^\d{1,2}\s*[.):–—-]\s+/u.test(trimmed)) {
      const clean = cleanRubricText(trimmed);
      if (clean) return clean;
    }
    // The criterion name sits right before the weight on the same line.
    const direct = trimmed ? tableLabelLine(trimmed) : null;
    if (direct) return direct;
    const lines = [...segment, ...(trimmed ? [trimmed] : [])]
      .map((line) => line.replace(/^[-*•]\s*/u, "").trim())
      .filter(Boolean);
    let run: string[] = [];
    let lastRun: string[] = [];
    const closeRun = () => {
      if (run.length) lastRun = run;
      run = [];
    };
    for (const line of lines) {
      const label = tableLabelLine(line);
      if (label) run.push(label);
      else closeRun();
    }
    closeRun();
    if (lastRun.length) {
      const joined = lastRun.join(" ").replace(/\s+/gu, " ").trim();
      if (joined.length >= 3 && joined.length <= 120) return joined;
    }
    const candidate = lines.join(" ").replace(/\s+/gu, " ").trim();
    if (!candidate) return "";
    // A criterion phrased as a statement: keep its first sentence.
    const sentence = candidate.split(/(?<=[.!?])\s+/u)[0] ?? candidate;
    return sentence.length <= 220 ? sentence : "";
  };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/gu, " ").trim();
    if (!line) continue;
    if (parseSlashTableLine(line).length >= 2) {
      segment = [];
      continue;
    }
    if (isTotalRow(line)) {
      inBonus = false;
      segment = [];
      continue;
    }
    if (TABLE_HEADER_LINE.test(line) && !/\d{1,3}\s*(?:points?|pts?\.?|%|percent)\b/iu.test(line)) {
      if (/\bbonus\s+points?\b/iu.test(line)) inBonus = true;
      segment = [];
      continue;
    }
    if (bareUnit) {
      const inline = /^(.{5,100}?)\s+(\d{1,3}(?:\.\d+)?)\s+(\S.{2,})$/u.exec(line);
      if (inline) {
        const value = Number(inline[2]);
        if (
          value > 0 &&
          value <= 100 &&
          plausibleInlineLabel(inline[1] ?? "") &&
          !/^\s*[-*•]/u.test(inline[3] ?? "") &&
          !/^(?:points?|pts?\.?|%|percent)\b/iu.test(inline[3] ?? "") &&
          !/^\(\s*\d{1,3}\s*(?:points?|pts?\.?|%|percent)/iu.test(inline[3] ?? "") &&
          !/\(\s*\d{1,3}\s*(?:points?|pts?\.?|%|percent)\s*\)\s*\.?$/iu.test(line)
        ) {
          push(
            inline[1] ?? "",
            bareUnit === "percent" ? { percent: value } : { points: value },
            line,
          );
          segment = [];
          continue;
        }
      }
    }
    const unitMatch = TRAILING_LINE_WEIGHT.exec(line);
    if (unitMatch) {
      const parts = weightParts(unitMatch[0]);
      if (parts.points !== undefined || parts.percent !== undefined) {
        const prefix = line
          .slice(0, unitMatch.index)
          .replace(/[\s:;|–—-]+$/u, "")
          .trim();
        const bulletSentence = /^[-*•]\s+/u.test(line) && /[.!?]\s*$/u.test(prefix);
        const explicit = /^\d{1,2}\s*[.):–—-]\s+/u.test(prefix);
        if (!bulletSentence) {
          const pushed = push(labelFromSegment(prefix), parts, [...segment, line].join(" "));
          if (explicit && pushed) explicitTexts.add(pushed);
        }
        segment = [];
        continue;
      }
    }
    if (bareUnit) {
      const totalPoints = /\b(?:up\s+to\s+)?(\d{1,3})\s*(?:points?|pts?\.?)\s+total\b/iu.exec(line);
      if (totalPoints) {
        const value = Number(totalPoints[1]);
        if (value > 0 && value <= 100) {
          const prefix = line.slice(0, totalPoints.index).trim();
          push(
            labelFromSegment(prefix),
            bareUnit === "percent" ? { percent: value } : { points: value },
            [...segment, line].join(" "),
          );
          segment = [];
          continue;
        }
      }
      const bare = /^(.*?)\s*(\d{1,3}(?:\.\d+)?)\s*$/u.exec(line);
      if (bare && (bare[1] ?? "").trim() !== "") {
        const value = Number(bare[2]);
        if (value > 0 && value <= 100) {
          push(
            labelFromSegment(bare[1] ?? ""),
            bareUnit === "percent" ? { percent: value } : { points: value },
            [...segment, line].join(" "),
          );
          segment = [];
          continue;
        }
      }
      const standalone = /^\s*(\d{1,3}(?:\.\d+)?)\s*$/u.exec(line);
      if (standalone) {
        const value = Number(standalone[1]);
        if (value > 0 && value <= 100) {
          push(
            labelFromSegment(""),
            bareUnit === "percent" ? { percent: value } : { points: value },
            [...segment, line].join(" "),
          );
          segment = [];
          continue;
        }
      }
    }
    segment.push(line);
    if (segment.length > 24) segment = segment.slice(-24);
  }
  if (explicitTexts.size >= 2) {
    return rows.filter((row) => explicitTexts.has(row.text));
  }
  return rows;
}

/** Parse one slash-table line; context gating lives in slashTableRows. */
function parseSlashTableLine(raw: string): CriterionRow[] {
  const rows: CriterionRow[] = [];
  const line = raw.replace(/\s+/gu, " ").trim();
  if (line.length < 8 || line.length > 320) return rows;
  if (!line.includes("/") || !/\d/u.test(line)) return rows;
  const SEP = /^(.+?)\s+(?:—|–|-|:)\s+(.+)$/u;
  const sep = SEP.exec(line);
  if (!sep) return rows;
  const left = sep[1] ?? "";
  const right = sep[2] ?? "";
  if (/\d/u.test(left) || !left.includes("/")) return rows;
  const names = left
    .split(/\s*\/\s*/u)
    .map((part) => cleanRubricText(part))
    .filter(Boolean);
  if (names.length < 2) return rows;
  const tokens = right
    .split(/\s*\/\s*/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (tokens.length !== names.length) return rows;
  const unit =
    /(points?|pts?\.?|%|percent)\s*$/iu.exec(tokens[tokens.length - 1] ?? "")?.[1] ??
    /(points?|pts?\.?|%|percent)/iu.exec(right)?.[1];
  if (!unit) return rows;
  const unitIsPercent = /^(?:%|percent)$/iu.test(unit);
  const partsList: Array<{ points?: number; percent?: number }> = [];
  for (const token of tokens) {
    const match = /^\(?(\d{1,3}(?:\.\d+)?)\)?\s*(?:points?|pts?\.?|%|percent)?$/iu.exec(token);
    if (!match) return rows;
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0 || value > 100) return rows;
    const explicit = weightParts(token);
    partsList.push(
      explicit.points !== undefined || explicit.percent !== undefined
        ? explicit
        : unitIsPercent
          ? { percent: value }
          : { points: value },
    );
  }
  for (const [index, name] of names.entries()) {
    const parts = partsList[index] ?? {};
    rows.push({
      text: name.slice(0, 480),
      level: "none",
      ...(parts.points !== undefined ? { points: parts.points } : {}),
      ...(parts.percent !== undefined ? { percent: parts.percent } : {}),
      quote: line.slice(0, 980),
    });
  }
  return rows;
}

/**
 * Read slash tables near rubric language. Budget and cost-share slash lines are
 * funding splits, not scoring criteria, so they are always skipped.
 */
function slashTableRows(text: string): CriterionRow[] {
  const rows: CriterionRow[] = [];
  const CUE =
    /\b(?:scoring|criteria|criterion|rubric|evaluat\w*|assessment|weights?|how\s+we\s+score|merit[\s-]+review)\b/iu;
  const NOT_RUBRIC =
    /\b(?:budget|cost[\s-]?share|matching|personnel|travel|equipment|supplies|overhead|indirect|expenses?|funding\s+split)\b/iu;
  let cueUntil = Number.NEGATIVE_INFINITY;
  let offset = 0;
  for (const raw of text.split("\n")) {
    const start = offset;
    offset += raw.length + 1;
    const line = raw.replace(/\s+/gu, " ").trim();
    if (!line) continue;
    if (CUE.test(line) && !parseSlashTableLine(line).length) cueUntil = start + 700;
    if (start > cueUntil) continue;
    if (NOT_RUBRIC.test(line)) continue;
    rows.push(...parseSlashTableLine(line));
  }
  return rows;
}

/**
 * Read a one-line rubric such as "Scoring criteria: Business need (30 points),
 * financial plan (40 points), impact (30 points)". Only an explicit scoring
 * sentence with at least two weighted items is read, so ordinary prose with
 * percentages in it never becomes a rubric.
 */
function inlineWeightedRows(text: string): CriterionRow[] {
  const rows: CriterionRow[] = [];
  const CONTEXT =
    /\b(?:scor(?:e|es|ed|ing)|criteria|criterion|rubric|evaluat\w*|rated?|rating|weights?|points?\s+possible)\b/iu;
  const logical: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/gu, " ").trim();
    if (!line) continue;
    const last = logical.length - 1;
    if (last >= 0 && /[,;:]$/u.test(logical[last] ?? "")) logical[last] += ` ${line}`;
    else logical.push(line);
  }
  for (const raw of logical) {
    for (const sentence of raw.split(/(?<=[.!?])\s+(?=[A-Z(])/u)) {
      const line = sentence.trim();
      if (line.length < 20 || line.length > 900 || !CONTEXT.test(line)) continue;
      const colon = line.lastIndexOf(":");
      const list = colon >= 0 ? line.slice(colon + 1).trim() : line;
      if (list.length < 10) continue;
      const found: CriterionRow[] = [];
      for (const segment of list.split(/\s*[;,•·]\s*/u)) {
        const candidate = segment
          .replace(/^(?:and|or)\s+/iu, "")
          .replace(/[.!?]+$/u, "")
          .trim();
        if (!candidate) continue;
        const row = criterionRow(candidate);
        if (!row || (row.points === undefined && row.percent === undefined)) continue;
        if (found.some((item) => item.text.toLowerCase() === row.text.toLowerCase())) continue;
        found.push({ ...row, quote: line.slice(0, 980) });
      }
      if (found.length >= 2) rows.push(...found);
    }
  }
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
export function percentShares(points: readonly number[], statedTotal?: number): number[] | null {
  const total = points.reduce((sum, value) => sum + value, 0);
  if (!(total >= 10 && total <= 400)) return null;
  const denominator =
    statedTotal !== undefined && statedTotal >= total && statedTotal <= 400 ? statedTotal : total;
  if (points.length < 2 && denominator === total) return null;
  if (denominator !== total) {
    // A stated total larger than the rows read means the rubric is partial.
    // Keep the real share of each row and leave the unread share unpainted.
    return points.map((value) => Math.min(100, Math.round((value / denominator) * 100)));
  }
  const raw = points.map((value) => (value / denominator) * 100);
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
  /\b(?:criteria|criterion|scoring|scored review|merit review|review and selection|review considerations|review information|how (?:we|applications? (?:are|will be)|the review (?:committee|panel)|reviewers?) (?:score|scored|evaluate|evaluated|rate|rated|judge|judged)|evaluation (?:rubric|matrix|weights?)|rating (?:criteria|rubric|scale))\b|\(\s*\d+\s*(?:-|–)?\s*\d*\s*points?\s*\)/iu;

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
  const cappedKeys = new Set<string>();
  const omitted = { prompts: 0, criteria: 0, headings: 0 };
  const addCriterionRow = (row: CriterionRow) => {
    const key = row.text.toLowerCase();
    const existing = rows.findIndex((item) => item.text.toLowerCase() === key);
    if (existing >= 0) {
      const kept = rows[existing]!;
      let merged = kept;
      if (kept.level === "none" && row.level !== "none") {
        merged = { ...row, ...(kept.points !== undefined ? { points: kept.points } : {}) };
      }
      if (merged.points === undefined && row.points !== undefined) {
        merged = { ...merged, points: row.points };
      }
      if (merged.percent === undefined && row.percent !== undefined) {
        merged = { ...merged, percent: row.percent };
      }
      if (
        kept.points === undefined &&
        kept.percent === undefined &&
        (row.points !== undefined || row.percent !== undefined)
      ) {
        merged = { ...merged, quote: row.quote };
      }
      rows[existing] = merged;
      return;
    }
    // The same capped row can be met by more than one reader pass. Count it
    // once, not once per pass.
    if (cappedKeys.has(key)) return;
    cappedKeys.add(key);
    if (rows.length >= 150) {
      omitted.criteria += 1;
      return;
    }
    rows.push(row);
  };

  if (!text.trim()) return { prompts, criteria, documents: [], sectionsScanned: 0, omitted };

  const sections = splitDocumentSections(text);
  // Rubric tables with wrapped labels or a separate weight column are read as
  // one block per section. When the block yields criteria, it replaces the
  // generic sentence reader for that section so wrapped descriptions cannot
  // turn into criteria.
  const structuralByStart = new Map<number, CriterionRow[]>();
  const structuralRanges: Array<{ start: number; end: number }> = [];
  for (const section of sections) {
    if (!CRITERIA_HEADING.test(section.heading)) continue;
    const structural = structuralCriteriaRows(section.text, bareUnitForText(section.text));
    if (structural.length >= 2) {
      structuralByStart.set(section.start, structural);
      structuralRanges.push({ start: section.start, end: section.end });
    }
  }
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
      if (structuralByStart.has(container.start)) continue;
      // A PDF break, a list number or a running footer under a "Review
      // Criteria" heading is not a criterion. Drop it here, so neither the
      // outline nor the scorecard can be built from junk.
      const row = criterionRow(cleanPrompt(span.value));
      // A rejected line is not an omitted criterion. `omitted` counts only
      // findings past the display cap, and the note that reads it says so.
      if (!row || !row.text) continue;
      addCriterionRow(row);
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
    const structural = structuralByStart.get(section.start);
    if (structural) {
      for (const row of structural) addCriterionRow(row);
      continue;
    }
    // A table with a "Weight (%)" or "Points" header may put bare numbers in
    // its rows ("Business need | 30"). The header names the unit.
    const bareUnit = bareUnitForText(section.text);
    let openBlock = false;
    for (const raw of section.text.split("\n")) {
      const line = raw.trim();
      if (line.length < 6 || line.length > 400) continue;
      // A table-shaped rubric puts the explanation of a prompt in sub-bullets.
      // tabulatedRows reads that whole block; do not score the sub-bullets too.
      if (
        ROW_START.test(line) &&
        line.length >= 12 &&
        finalWeight(line) === undefined &&
        !/^\d{1,2}\s*[.):–—-]\s+/u.test(line)
      ) {
        openBlock = true;
        continue;
      }
      if (openBlock) {
        if (finalWeight(line) !== undefined) openBlock = false;
        continue;
      }
      const row = criterionRow(line, { allowUnweighted: true });
      let parsed = row;
      if (!parsed && bareUnit && /[|\t]/u.test(line)) {
        const cells = line
          .split(/\s*[|\t]\s*/u)
          .map((cell) => cell.trim())
          .filter(Boolean);
        const name = cleanRubricText(cells[0] ?? "");
        const value = cells
          .slice(1)
          .map((cell) => (/^\d{1,3}(?:\.\d+)?$/u.test(cell) ? Number(cell) : NaN))
          .find((number) => Number.isFinite(number) && number > 0 && number <= 100);
        if (name && value !== undefined) {
          parsed = {
            text: name.slice(0, 480),
            level: "none",
            ...(bareUnit === "percent" ? { percent: value } : { points: value }),
            quote: line.slice(0, 980),
          };
        }
      }
      if (!parsed || !parsed.text) continue;
      addCriterionRow(parsed);
    }
    // A rubric laid out as a table states its weight at the end of the row, not
    // in the sentence that names the criterion.
    for (const row of tabulatedRows(section.text)) addCriterionRow(row);
  }
  // A rubric table under a plain heading that the section splitter did not
  // recognize (for example "Scoring criteria" on a web page) still has a
  // strong cue and its own header. Read that block too.
  const inStructuralRange = (offset: number) =>
    structuralRanges.some((range) => offset >= range.start && offset < range.end);
  {
    const earliestStructural = Math.min(...structuralByStart.keys());
    const blockCue =
      /\b(?:scoring[^\S\n]+criteria|evaluation[^\S\n]+criteria|assessment[^\S\n]+criteria|review[^\S\n]+criteria|selection[^\S\n]+criteria|scoring[^\S\n]+rubric|criteria[^\S\n]+(?:consideration|weighting|weights?)|possible[^\S\n]+points|weighting)\b/giu;
    for (const match of text.matchAll(blockCue)) {
      const at = match.index;
      if (at === undefined || inStructuralRange(at)) continue;
      // A criteria section the splitter already read is the main rubric; a
      // later block (for example stream-only criteria) is not read again.
      if (structuralByStart.size > 0 && at > earliestStructural) continue;
      const lineStart = text.lastIndexOf("\n", at) + 1;
      const lineEndRaw = text.indexOf("\n", at);
      const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;
      const cueLine = text.slice(lineStart, lineEnd).trim();
      // A table-of-contents entry ("Assessment criteria 10") is an index
      // line, not a rubric. Skip it so page numbers never become weights.
      if (/\s\d{1,3}\s*$/u.test(cueLine)) continue;
      // A sentence that mentions the criteria is prose, not a rubric heading.
      if (cueLine.length > 80 || /[.!?,;:]$/u.test(cueLine)) continue;
      if (!/^(?:[A-Z0-9]|\()/u.test(cueLine)) continue;
      const block = text.slice(at, at + 5000);
      const structural = structuralCriteriaRows(block, bareUnitForText(block));
      if (structural.length >= 2) {
        for (const row of structural) addCriterionRow(row);
        structuralRanges.push({ start: at, end: at + block.length });
        break;
      }
    }
  }
  // Plain web pages lose heading markup, so a rubric often sits under a plain
  // line such as "How we score your application" or "Scoring". Read weighted
  // rows near the page's own scoring language even when that line was not
  // split as a heading.
  const RUBRIC_CUE =
    /\b(?:rubric|scor(?:e|es|ed|ing)|merit\s+review|how\s+(?:we|applications?[^.\n]{0,30})\s+(?:score|evaluate|rate|judge)|(?:will|are|is)\s+(?:scored|evaluated|rated|judged)\s+(?:on|against|using)|(?:assessment|review|selection|evaluation|scoring|rating)\s+criteria|weights?\s+(?:for|of)|points?\s+possible)\b/iu;
  const TABLE_HEADER_LINE =
    /\b(?:criteria|criterion)\b.*\b(?:weights?|points?|score)%?\b|\b(?:weights?|points?|score)\b.*\b(?:criteria|criterion)\b/iu;
  let lastCueEnd = Number.NEGATIVE_INFINITY;
  let bareUnit: "points" | "percent" | null = null;
  let openTableBlock = false;
  let criterionLineOffset = 0;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/gu, " ").trim();
    const lineStart = criterionLineOffset;
    criterionLineOffset += raw.length + 1;
    if (!line) continue;
    if (inStructuralRange(lineStart)) continue;
    if (
      ROW_START.test(line) &&
      line.length >= 12 &&
      line.length <= 400 &&
      finalWeight(line) === undefined &&
      !/^\d{1,2}\s*[.):–—-]\s+/u.test(line)
    ) {
      openTableBlock = true;
      continue;
    }
    if (openTableBlock) {
      if (finalWeight(line) !== undefined) openTableBlock = false;
      continue;
    }
    if (isTotalRow(line)) {
      lastCueEnd = Math.max(lastCueEnd, lineStart + line.length);
      continue;
    }
    const hasCue = RUBRIC_CUE.test(line);
    if (hasCue) {
      lastCueEnd = lineStart + line.length;
      if (!/\b(?:weights?|points?|score|marks?|percent(?:age)?|%)\b/iu.test(line)) bareUnit = null;
    }
    if (lineStart - lastCueEnd > 700) continue;
    if (TABLE_HEADER_LINE.test(line)) {
      if (
        /weight\s*\(\s*%\s*\)|percent(?:age)?\s+weight|weight\s+percent|%\s*weight/iu.test(line)
      ) {
        bareUnit = "percent";
      } else if (/\b(?:points?|score|marks?)\b/iu.test(line)) {
        bareUnit = "points";
      } else if (/\bweights?\b/iu.test(line)) {
        bareUnit = "points";
      }
      continue;
    }
    if (line.length < 6 || line.length > 400) continue;
    const row = criterionRow(line, { allowUnweighted: true });
    if (row && row.text) {
      const unweighted = row.points === undefined && row.percent === undefined;
      if (
        !unweighted ||
        (lineStart - lastCueEnd <= 500 &&
          !/\b(?:applications?|deadline|eligible|eligibility|apply|contact|website|email|phone|opens?|closes?|award|amount)\b/iu.test(
            line,
          ) &&
          !/[.!]$/u.test(line) &&
          !/\s\d{1,3}\s*$/u.test(line))
      ) {
        addCriterionRow(row);
        continue;
      }
    }
    if (!bareUnit || /^(?:total|totals|overall)\b/iu.test(line)) continue;
    const cells = line
      .split(/\s*[|\t]\s*/u)
      .map((cell) => cell.trim())
      .filter(Boolean);
    let name = "";
    let value: number | undefined;
    if (cells.length >= 2) {
      name = cleanRubricText(cells[0] ?? "");
      value = cells
        .slice(1)
        .map((cell) => (/^\d{1,3}(?:\.\d+)?$/u.test(cell) ? Number(cell) : NaN))
        .find((number) => Number.isFinite(number) && number > 0 && number <= 100);
    } else {
      const match = /^(.{5,140}?)\s+(\d{1,3}(?:\.\d+)?)\s*$/u.exec(line);
      if (match) {
        name = cleanRubricText(match[1] ?? "");
        value = Number(match[2]);
      }
    }
    if (!name || value === undefined || !Number.isFinite(value) || value <= 0 || value > 100) {
      continue;
    }
    addCriterionRow({
      text: name.slice(0, 480),
      level: "none",
      ...(bareUnit === "percent" ? { percent: value } : { points: value }),
      quote: line.slice(0, 980),
    });
  }
  // A slash table ("Business need / Impact / Team — 30 / 30 / 40 points")
  // splits names and weights with slashes.
  for (const row of slashTableRows(text)) addCriterionRow(row);
  // A one-line list ("Scoring criteria: Business need (30 points), ...") has no
  // table or markered lines, so read its weighted items from the sentence.
  for (const row of inlineWeightedRows(text)) addCriterionRow(row);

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
  const statedTotal = statedPointTotal(text);
  const shares =
    chosen.every((row) => row.points !== undefined) &&
    pointTotal >= 10 &&
    pointTotal <= 400 &&
    (chosen.length >= 2 || statedTotal !== undefined)
      ? percentShares(
          chosen.map((row) => row.points ?? 0),
          statedTotal,
        )
      : null;
  // A rubric that mixes percentages and points adds up to 100 only when both
  // units mean the same share ("30%, 30 points, 40%"). Use it only in that case.
  const mixedTotal = chosen.reduce((sum, row) => sum + (row.percent ?? row.points ?? 0), 0);
  const mixedShares =
    shares === null &&
    mixedTotal === 100 &&
    chosen.some((row) => row.percent !== undefined) &&
    chosen.some((row) => row.points !== undefined) &&
    chosen.every((row) => row.percent !== undefined || row.points !== undefined)
      ? chosen.map((row) => row.percent ?? row.points ?? 0)
      : null;
  for (const [index, row] of chosen.entries()) {
    const key = row.text.toLowerCase().slice(0, 200);
    if (criteriaSeen.has(key)) continue;
    criteriaSeen.add(key);
    const weight = row.percent ?? shares?.[index] ?? mixedShares?.[index];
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
