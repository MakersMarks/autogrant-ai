/**
 * Pure wording signals that tell a grant closed for good, not between cycles.
 *
 * The daily checker reads the funder's own page with these rules. A page that
 * says a program is discontinued or will not reopen is different from a page
 * that says applications are closed for this season. Only explicit wording on
 * the funder's page counts; silence is never proof of permanent closure.
 */

export const CLOSED_FOR_GOOD_REASON = "funder page says the program is closed for good";
export const CLOSED_REMOVE_YEARS = 3;
export const CLOSED_RESEARCH_YEARS = 1;

/** Phrases that mean this program is not expected to open again. */
export const PERMANENT_CLOSURE_PHRASES = [
  "closed for good",
  "closed permanently",
  "permanently closed",
  "discontinued",
  "program has ended",
  "program ended",
  "grant program has ended",
  "funding has ended",
  "program is no longer offered",
  "program is no longer available",
  "grant is no longer offered",
  "will not reopen",
  "will not be reopened",
  "not reopening",
  "no plans to reopen",
  "no future rounds",
  "no future funding rounds",
  "no future application rounds",
  "no additional funding rounds",
  "program has been retired",
  "program has been wound down",
  "has been discontinued",
];

function normalizedText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[’']/gu, "'")
    .replace(/\s+/gu, " ");
}

/** Matched permanent-closure phrases from the page's readable text. */
export function permanentClosureSignals(text) {
  const clean = normalizedText(text);
  const found = [];
  for (const phrase of PERMANENT_CLOSURE_PHRASES) {
    if (clean.includes(phrase) && !found.includes(phrase)) found.push(phrase);
  }
  return found;
}
