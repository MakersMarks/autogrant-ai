/**
 * Turn the brackets a draft left behind into plain questions the founder can
 * answer. The writer leaves a bracket only when it has no fact, so the bracket
 * itself is the exact missing fact — no generic interview list, no guessed
 * requirement. Each answer is saved as one fact line for this grant.
 */

import { findBracketPlaceholders } from "./submission-checklist";

export type FactQuestion = {
  /** The bracket this question replaces, e.g. "[City]". */
  id: string;
  placeholder: string;
  /** Short subject used when the answer is saved as a fact. */
  label: string;
  question: string;
};

const MONEY = /\$|dollar|amount|cost|price|fee|budget|revenue|rent|wage|salary|income|tuition/iu;
const DATE = /month|year|date|deadline|timeline|schedule/iu;
const PERCENT = /%|percent/iu;
const PLACE = /city|town|county|community|neighborhood/iu;
const COUNT = /number|count|quantity|how many|^x+$/iu;
const SYMBOL_ONLY = /^[$xX#,.\s%]+$/u;

function readableLabel(raw: string, fallback: string) {
  const clean = raw.replace(/^\[|\]$/gu, "").trim();
  return !clean || SYMBOL_ONLY.test(clean) ? fallback : clean.slice(0, 80);
}

/** One question for one bracketed placeholder. Deterministic, no model call. */
export function factQuestionFor(placeholder: string): FactQuestion {
  const raw = placeholder.replace(/^\[|\]$/gu, "").trim();
  const lower = raw.toLowerCase();
  let label = readableLabel(raw, "Fact");
  let question: string;

  if (PERCENT.test(lower)) {
    label = readableLabel(raw, "Percentage");
    question =
      label === "Percentage" ? "What percentage?" : `What percentage applies to “${label}”?`;
  } else if (MONEY.test(lower)) {
    label = readableLabel(raw, "Amount");
    question =
      label === "Amount" ? "What dollar amount?" : `What dollar amount belongs with “${label}”?`;
  } else if (DATE.test(lower)) {
    label = readableLabel(raw, "Date");
    question = /month/iu.test(lower) ? "What month and year?" : "What date?";
  } else if (PLACE.test(lower)) {
    label = readableLabel(raw, "Location");
    question = /county/iu.test(lower) ? "Which county?" : "Which city and state?";
  } else if (/state\b/iu.test(lower)) {
    label = readableLabel(raw, "State");
    question = "Which state?";
  } else if (/zip|postal/iu.test(lower)) {
    label = readableLabel(raw, "ZIP code");
    question = "What ZIP code?";
  } else if (/address|street/iu.test(lower)) {
    label = readableLabel(raw, "Address");
    question = "What is the street address?";
  } else if (/phone|email|contact/iu.test(lower)) {
    label = readableLabel(raw, "Contact");
    question = "What contact detail should appear here?";
  } else if (/name/iu.test(lower)) {
    label = readableLabel(raw, "Name");
    question = `What name should appear in place of “${raw.slice(0, 60)}”?`;
  } else if (COUNT.test(lower)) {
    label = readableLabel(raw, "Number");
    question = "What number?";
  } else {
    question = `What should “${raw.slice(0, 60)}” say?`;
  }

  return { id: placeholder, placeholder, label, question };
}

/**
 * The open questions for a draft, newest facts first. A question disappears when
 * a saved fact already starts with its label, so the same gap is not asked twice.
 */
export function factQuestionsFromText(
  text: string,
  savedFacts: readonly string[] = [],
  limit = 12,
): FactQuestion[] {
  const answered = new Set(
    savedFacts
      .map((line) => /^([^:]{1,80}):/u.exec(line.trim())?.[1]?.trim().toLowerCase())
      .filter((label): label is string => Boolean(label)),
  );
  const questions: FactQuestion[] = [];
  const seen = new Set<string>();
  for (const placeholder of findBracketPlaceholders(text)) {
    if (seen.has(placeholder)) continue;
    seen.add(placeholder);
    const question = factQuestionFor(placeholder);
    if (answered.has(question.label.toLowerCase())) continue;
    questions.push(question);
    if (questions.length >= limit) break;
  }
  return questions;
}

/** The fact line saved for one answer: a subject the writer can read. */
export function factLine(question: FactQuestion, answer: string): string {
  return `${question.label}: ${answer.trim()}`;
}
