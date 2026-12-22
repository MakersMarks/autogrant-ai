/**
 * Portal questions a founder copies from a login-gated application form.
 *
 * Over half of foundation and corporate applications sit behind an account
 * wall, so a public reader can never see their exact questions. Instead of
 * guessing an outline, AutoGrant parses the text the applicant pastes from the
 * portal: one question per line or per paragraph, with the word, character and
 * page limits printed beside it. Every parsed item is marked `userProvided` so
 * the app says plainly that it was not verified against a public notice.
 */

import { evaluateDossier } from "@/lib/grants/dossier-state";
import {
  extractSectionRequirements,
  findLimitsInText,
  percentShares,
  readCriterionValue,
  statedPointTotal,
} from "@/lib/grants/section-requirements";
import { cleanCriterionText } from "@/lib/ai/proposal-policy";
import { isProfileOrChoiceField } from "@/lib/grants/application-form";
import type { GrantRequirementBOM } from "@/lib/ai/rfp-parser";

export type PortalQuestion = {
  question: string;
  evidenceQuote: string;
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
  userProvided: true;
};

export type PortalCriterion = {
  criterion: string;
  evidenceQuote: string;
  weightPercent?: number;
  userProvided: true;
};

export type PortalQuestionParse = {
  prompts: PortalQuestion[];
  criteria: PortalCriterion[];
};

const MAX_ITEMS = 60;
const IMPERATIVE_START =
  /^(?:describe|explain|provide|discuss|identify|outline|list|detail|state|specify|summari[sz]e|tell us|share|walk us through|what|how|why|who|when|where|which)\b/iu;
const PROMPT_LABEL = /^(?:[A-Z][^.!?]{2,110}?)\s*:\s*$/u;
const PROMPT_LABEL_WORDS =
  /\b(?:description|summary|narrative|statement|overview|story|impact|plan|market|need|use|budget|team|experience|background|project|business|organization|problem|solution|customers?|goals?|outcomes?|evaluation|timeline|sustainability|capacity|qualifications?|approach)\b/iu;
const NOT_A_QUESTION =
  /^(?:application questions?|questions?|instructions?|eligibility|requirements?|deadline|contact(?: information)?|personal information|business information|form|section \d+|part \d+|appendix|attachments?|uploads?|files?|signature|certification|consent|terms|privacy)\b/iu;
const LIMIT_SUFFIX =
  /\s*\(?\s*(?:(?:no more than|max(?:imum)?\.?|up to|limited to)\s*)?\d[\d,]*\s*(?:words?|characters?|chars?|pages?)(?:\s*(?:max(?:imum)?|limit|including spaces|excluding spaces))?\s*\)?\s*$/iu;

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "")
    .slice(0, 240);
}

function cleanQuestion(value: string): string {
  return value
    .replace(/^\s*(?:[-*•]|\d{1,2}[.)]|(?:q|question)\s*\d{1,3}\s*[:.)-])\s*/iu, "")
    .replace(/\s+/gu, " ")
    .replace(LIMIT_SUFFIX, "")
    .trim();
}

const PROFILE_FIELD_QUESTION =
  /\b(?:e-?mail(?: address)?|phone(?: number)?|telephone|cell(?: phone)?|contact (?:name|person|email)|full name|first name|last name|legal name|business name|company name|mailing address|street address|city|state|zip(?: code)?|postal code|website|url|ein|tax id(?:entification)?|duns|uei|password|username|signature|date|amount requested|requested amount|funding amount)\b/iu;
const NARRATIVE_QUESTION =
  /^(?:describe|explain|tell us|share|outline|discuss|detail|walk us through|summari[sz]e|provide)\b/iu;

function acceptsQuestion(question: string): boolean {
  if (question.length < 8 || question.length > 1900) return false;
  if (!/[a-z]{3}/iu.test(question)) return false;
  if (isProfileOrChoiceField(question)) return false;
  // A short form field is usually a profile box, not a narrative prompt. A
  // sentence that starts with a narrative verb stays a prompt even when it
  // mentions the business name or a website.
  if (
    !NARRATIVE_QUESTION.test(question) &&
    question.length < 140 &&
    PROFILE_FIELD_QUESTION.test(question)
  ) {
    return false;
  }
  if (NOT_A_QUESTION.test(question)) return false;
  if (/^\d[\d,]*\s*(?:words?|characters?|pages?)\b/iu.test(question)) return false;
  if (/\?$/u.test(question)) return true;
  if (IMPERATIVE_START.test(question)) return true;
  return PROMPT_LABEL.test(question) && PROMPT_LABEL_WORDS.test(question);
}

/**
 * Read one question per line or one question per paragraph. Portal forms put
 * the question text in a field label or a help line, so both shapes are read.
 */
export function portalQuestionsFromText(text: string): PortalQuestionParse {
  const raw = text.replace(/\r\n?/gu, "\n").trim();
  if (!raw) return { prompts: [], criteria: [] };
  const report = extractSectionRequirements(raw, { maxPrompts: MAX_ITEMS, maxDocuments: 1 });

  const prompts: PortalQuestion[] = [];
  const seen = new Set<string>();
  const addPrompt = (input: {
    question: string;
    quote: string;
    limits?: { maxWords?: number; maxCharacters?: number; maxPages?: number };
  }) => {
    const question = cleanQuestion(input.question);
    if (!question || !acceptsQuestion(question)) return;
    const key = normalizeKey(question);
    if (!key || prompts.length >= MAX_ITEMS) return;
    const limits = input.limits ?? findLimitsInText(input.quote);
    if (seen.has(key)) {
      // The same question can arrive twice, once from the notice reader and
      // once from the line reader. Keep any limit the other pass found.
      const existing = prompts.find((prompt) => normalizeKey(prompt.question) === key);
      if (existing) {
        if (!existing.maxWords && limits.maxWords) existing.maxWords = limits.maxWords;
        if (!existing.maxCharacters && limits.maxCharacters) {
          existing.maxCharacters = limits.maxCharacters;
        }
        if (!existing.maxPages && limits.maxPages) existing.maxPages = limits.maxPages;
      }
      return;
    }
    seen.add(key);
    prompts.push({
      question,
      evidenceQuote: input.quote.replace(/\s+/gu, " ").trim().slice(0, 980),
      ...(limits.maxWords ? { maxWords: limits.maxWords } : {}),
      ...(limits.maxCharacters ? { maxCharacters: limits.maxCharacters } : {}),
      ...(limits.maxPages ? { maxPages: limits.maxPages } : {}),
      userProvided: true,
    });
  };

  // The deterministic notice reader already handles ordinary sentences,
  // numbered questions and limit lines. Keep what it verified from the paste.
  for (const prompt of report.prompts) {
    addPrompt({ question: prompt.question, quote: prompt.evidenceQuote });
  }

  // A pasted portal form is often short labels with no sentence punctuation.
  // Read those lines and paragraphs too, in their original order.
  const blocks = raw
    .split(/\n\s*\n+/u)
    .map((block) => block.trim())
    .filter(Boolean);
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const looksLikeFieldList =
      lines.length > 1 &&
      lines.filter((line) => acceptsQuestion(cleanQuestion(line))).length >=
        Math.ceil(lines.length / 2);
    if (looksLikeFieldList) {
      for (const [index, line] of lines.entries()) {
        const next = lines[index + 1] ?? "";
        const limits = /^\d[\d,]*\s*(?:words?|characters?|pages?)/iu.test(next)
          ? findLimitsInText(next)
          : findLimitsInText(line);
        addPrompt({ question: line, quote: line, limits });
        if (/^\d[\d,]*\s*(?:words?|characters?|pages?)/iu.test(next)) {
          seen.add(normalizeKey(cleanQuestion(next)));
        }
      }
      continue;
    }
    const joined = lines.join(" ").replace(/\s+/gu, " ").trim();
    if (!joined) continue;
    addPrompt({ question: joined, quote: block });
  }

  // The notice reader can return prompts out of pasted order. Sort them by
  // where they appear in the founder's text so the form order is kept.
  const lowerRaw = raw.toLowerCase();
  const orderOf = (prompt: PortalQuestion): number => {
    const quote = prompt.evidenceQuote.toLowerCase();
    const at = lowerRaw.indexOf(quote);
    if (at >= 0) return at;
    const head = prompt.question.toLowerCase().slice(0, 40);
    const headAt = lowerRaw.indexOf(head);
    return headAt >= 0 ? headAt : Number.MAX_SAFE_INTEGER;
  };
  prompts.sort((left, right) => orderOf(left) - orderOf(right));
  const criteria = portalCriteriaFromText(raw);
  return { prompts, criteria };
}

function portalCriteriaFromText(text: string): PortalCriterion[] {
  const report = extractSectionRequirements(text, { maxPrompts: 1, maxDocuments: 1 });
  const criteria: PortalCriterion[] = [];
  const seen = new Map<string, PortalCriterion>();
  const add = (criterion: string, quote: string, weightPercent?: number) => {
    const name = cleanCriterionText(criterion, { minLength: 3 });
    if (!name) return;
    const key = normalizeKey(name);
    if (!key) return;
    const existing = seen.get(key);
    if (existing) {
      if (existing.weightPercent === undefined && weightPercent !== undefined) {
        existing.weightPercent = weightPercent;
      }
      return;
    }
    if (criteria.length >= 30) return;
    const item: PortalCriterion = {
      criterion: name,
      evidenceQuote: quote.replace(/\s+/gu, " ").trim().slice(0, 980),
      ...(weightPercent !== undefined ? { weightPercent } : {}),
      userProvided: true,
    };
    seen.set(key, item);
    criteria.push(item);
  };
  for (const item of report.criteria) {
    add(item.criterion, item.evidenceQuote, item.weightPercent);
  }
  // Lines written as "Impact and outcomes — 25%", "Need (20 points)",
  // "30 points: Business need" or "Impact | 25%". Lines that use points share
  // the points total the same way the notice reader does.
  const parsedLines: Array<{
    criterion: string;
    evidenceQuote: string;
    weightPercent?: number;
    points?: number;
  }> = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\s+/gu, " ").trim();
    if (line.length < 6 || line.length > 220) continue;
    const row = readCriterionValue(line);
    if (!row) continue;
    if (row.weightPercent === undefined && row.points === undefined) continue;
    parsedLines.push(row);
  }
  const pointRows = parsedLines.filter(
    (row) => row.weightPercent === undefined && row.points !== undefined,
  );
  const shares =
    pointRows.length >= 2 || (pointRows.length === 1 && statedPointTotal(text) !== undefined)
      ? percentShares(
          pointRows.map((row) => row.points ?? 0),
          statedPointTotal(text),
        )
      : null;
  let pointIndex = 0;
  for (const row of parsedLines) {
    let weight = row.weightPercent;
    if (weight === undefined && row.points !== undefined) {
      weight = shares?.[pointIndex];
      pointIndex += 1;
    }
    add(row.criterion, row.evidenceQuote, weight);
  }
  return criteria;
}

/**
 * Add founder-pasted portal items to a saved checklist. Existing verified
 * items stay, duplicates are skipped, and the dossier becomes `partial` so
 * the studio never presents portal-pasted rules as publicly verified.
 */
export function mergePortalQuestions(
  base: GrantRequirementBOM,
  parsed: PortalQuestionParse,
  options: { source?: "applicant" | "shared" } = {},
): { requirements: GrantRequirementBOM; addedPrompts: number; addedCriteria: number } {
  const prompts = [...(base.extractedPrompts ?? [])];
  const criteria = [...(base.rubricCriteria ?? [])];
  const promptKeys = new Set(prompts.map((item) => normalizeKey(item.question)));
  const criterionKeys = new Set(criteria.map((item) => normalizeKey(item.criterion)));
  let addedPrompts = 0;
  let addedCriteria = 0;
  for (const prompt of parsed.prompts) {
    const key = normalizeKey(prompt.question);
    if (!key || promptKeys.has(key)) continue;
    promptKeys.add(key);
    prompts.push(prompt);
    addedPrompts += 1;
  }
  for (const criterion of parsed.criteria) {
    const key = normalizeKey(criterion.criterion);
    if (!key) continue;
    if (criterionKeys.has(key)) {
      // Keep a published weight when an earlier copy of this criterion had none.
      const existing = criteria.find((item) => normalizeKey(item.criterion) === key);
      if (
        existing &&
        existing.weightPercent === undefined &&
        criterion.weightPercent !== undefined
      ) {
        existing.weightPercent = criterion.weightPercent;
        addedCriteria += 1;
      }
      continue;
    }
    criterionKeys.add(key);
    criteria.push(criterion);
    addedCriteria += 1;
  }
  if (!addedPrompts && !addedCriteria) {
    return { requirements: base, addedPrompts: 0, addedCriteria: 0 };
  }
  const pastedParts = [
    addedPrompts > 0 ? `${addedPrompts} question${addedPrompts === 1 ? "" : "s"}` : "",
    addedCriteria > 0 ? `${addedCriteria} scoring item${addedCriteria === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  const pastedNote =
    options.source === "shared"
      ? `${pastedParts.join(" and ")} ${addedPrompts + addedCriteria > 1 ? "were" : "was"} shared from AutoGrant's portal library. Confirm the exact wording, limits and weights in the portal before you submit.`
      : `${pastedParts.join(" and ")} ${addedPrompts + addedCriteria > 1 ? "were" : "was"} pasted from the funder portal by the applicant. Confirm the exact wording, limits and weights in the portal before you submit.`;
  const extractionNotes = [...new Set([...(base.extractionNotes ?? []), pastedNote])];
  // Appending pasted items to a full public read keeps the read's status. The
  // dossier still stays partial because founder-pasted items are not verified.
  const extractionStatus = base.extractionStatus === "full" ? "full" : ("partial" as const);
  const dossier = evaluateDossier({
    grantTitle: base.grantTitle,
    extractionStatus,
    extractionNotes,
    ...(base.coverage ? { coverage: base.coverage } : {}),
    ...(base.sourceDocuments ? { sourceDocuments: base.sourceDocuments } : {}),
    extractedPrompts: prompts,
    rubricCriteria: criteria,
    aiDraftableDocuments: base.aiDraftableDocuments,
    userRequiredEvidence: base.userRequiredEvidence,
    administrativeRequirements: base.administrativeRequirements ?? [],
    formatting: base.formatting,
    openProposalAllowed: base.openProposalAllowed,
    rubricExpected: base.rubricPublished === true || criteria.length > 0,
  });
  return {
    requirements: {
      ...base,
      extractionStatus,
      extractionNotes,
      extractedPrompts: prompts,
      rubricCriteria: criteria,
      openProposalAllowed: dossier.openProposalAllowed,
      rubricPublished: dossier.rubricPublished,
      dossierState: dossier.state,
      ...(dossier.missing.length ? { dossierMissing: dossier.missing } : {}),
      readerLimits: dossier.readerLimits,
    },
    addedPrompts,
    addedCriteria,
  };
}
