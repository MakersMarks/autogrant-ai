/**
 * Costs a grant almost never pays for.
 *
 * The list is deliberately short and plain: alcohol, lobbying, fines and
 * penalties, and anything the funder's own rules name. A match is a warning for
 * the owner to check against the notice, never a silent removal: the funder's
 * rules decide, not this list.
 */

export type BudgetLineForCheck = {
  /** What the line buys, as the owner typed it. */
  label: string;
  amount: number;
};

export type UnallowableFinding = {
  rule: string;
  /** The line that triggered the rule. */
  label: string;
  detail: string;
};

const RULES: ReadonlyArray<{ rule: string; pattern: RegExp; detail: string }> = [
  {
    rule: "Alcohol",
    pattern: /\b(?:alcohol|alcoholic|beer|wine|liquor|spirits|bar tab|cocktail)\b/iu,
    detail:
      "Federal and most foundation grants do not pay for alcohol. Remove it or confirm an exception in the funder's rules.",
  },
  {
    rule: "Lobbying",
    pattern: /\b(?:lobby(?:ing|ist|ists)?|legislative advocacy|political contribution)\b/iu,
    detail:
      "Lobbying and political activity are unallowable in federal awards and in most foundation grants.",
  },
  {
    rule: "Fines and penalties",
    pattern: /\b(?:fines?|penalt(?:y|ies)|late fee|interest on (?:a )?debt)\b/iu,
    detail: "Fines, penalties and late fees are not project costs.",
  },
  {
    rule: "Fundraising",
    pattern: /\b(?:fundrais(?:er|ing)|donation drive|gala)\b/iu,
    detail: "Fundraising costs are not an allowable project cost in most awards.",
  },
  {
    rule: "Bad debts",
    pattern: /\b(?:bad debt|write[- ]?off|collection cost)\b/iu,
    detail: "Bad debts are unallowable in federal awards.",
  },
  {
    rule: "Entertainment",
    pattern:
      /\b(?:entertainment|concert tickets?|sporting event|recreation|amusement|party supplies?|gift cards?)\b/iu,
    detail:
      "Entertainment is not an allowable project cost. Confirm any exception in the funder's rules.",
  },
  {
    rule: "Contributions and gifts",
    pattern: /\b(?:charitable contribution|donations?|sponsorships?|gifts?)\b(?! shop)/iu,
    detail:
      "A grant cannot pay for donations, sponsorships or gifts. Keep these outside the project budget.",
  },
  {
    rule: "Personal expenses",
    pattern:
      /\b(?:personal (?:expense|expenses|use|purchase)|groceries|clothing|rent for (?:my|our) home|personal vehicle)\b/iu,
    detail: "Personal expenses are not project costs. Charge only costs the project needs.",
  },
  {
    rule: "Debt and owner payments",
    pattern:
      /\b(?:debt (?:repayment|refinanc\w*|service)|loan repayment|credit card (?:payment|payoff|balance)|owner'?s? (?:draw|draws|distribution|dividend)|shareholder distribution|owner distribution)\b/iu,
    detail:
      "Most grants do not pay for debt, owner draws or distributions. Remove the line or confirm an exception in the funder's rules.",
  },
];

/**
 * Every finding for the current budget. A zero or blank line is ignored, and a
 * funder-named exclusion is matched as plain text against the line label.
 */
const EXCLUSION_STOP = new Set([
  "any",
  "all",
  "the",
  "and",
  "for",
  "of",
  "to",
  "in",
  "on",
  "at",
  "by",
  "with",
  "under",
  "this",
  "that",
  "grant",
  "grants",
  "program",
  "award",
  "funds",
  "fund",
  "money",
  "expenses",
  "expense",
  "costs",
  "cost",
  "activities",
  "activity",
  "items",
  "item",
  "purchases",
  "purchase",
  "general",
  "operating",
  "unvetted",
  "prior",
  "written",
  "approval",
]);

function normalizeWord(word: string): string {
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

/**
 * A funder exclusion matches a line by its full phrase, or by the meaningful
 * words in it. "General operating salaries" still flags "Staff salaries", and
 * "unvetted equipment" still flags an equipment line.
 */
function exclusionMatchesLine(label: string, exclusion: string): boolean {
  const clean = (value: string) =>
    value
      .toLowerCase()
      .replace(/\(?[a-z0-9]{1,2}[).:]\s*/gu, " ")
      .replace(/[^a-z0-9]+/gu, " ")
      .trim();
  const cleanLabel = clean(label);
  const cleanExclusion = clean(exclusion);
  if (!cleanExclusion) return false;
  if (cleanLabel.includes(cleanExclusion)) return true;
  const terms = cleanExclusion
    .split(" ")
    .filter((word) => word.length >= 4 && !EXCLUSION_STOP.has(word))
    .map(normalizeWord);
  if (!terms.length) return false;
  const labelWords = cleanLabel.split(" ").map(normalizeWord);
  return terms.every((term) => labelWords.includes(term));
}

export function unallowableCostFindings(
  lines: readonly BudgetLineForCheck[],
  funderExclusions: readonly string[] = [],
): UnallowableFinding[] {
  const findings: UnallowableFinding[] = [];
  const seen = new Set<string>();
  const exclusions = funderExclusions
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length >= 3);
  for (const line of lines) {
    const label = (line.label ?? "").trim();
    if (!label || !Number.isFinite(line.amount) || line.amount <= 0) continue;
    for (const rule of RULES) {
      if (!rule.pattern.test(label)) continue;
      const key = `${rule.rule}:${label.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ rule: rule.rule, label, detail: rule.detail });
    }
    for (const exclusion of exclusions) {
      if (!exclusionMatchesLine(label, exclusion)) continue;
      const key = `Funder rule:${label.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        rule: "Funder rule",
        label,
        detail: `The notice excludes “${exclusion}”. Remove the line or ask the funder in writing.`,
      });
    }
  }
  return findings;
}

/** One sentence for the top of the budget, or "" when there is nothing to warn about. */
export function unallowableSummary(findings: readonly UnallowableFinding[]): string {
  if (!findings.length) return "";
  const rules = [...new Set(findings.map((finding) => finding.rule))];
  return `${findings.length} budget line${findings.length === 1 ? "" : "s"} may be unallowable (${rules.join(", ")}). Check the funder's rules before you submit.`;
}
