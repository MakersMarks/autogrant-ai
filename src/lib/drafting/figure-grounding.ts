/**
 * Check that the numbers in a draft come from facts we actually hold.
 *
 * A grant reviewer treats every figure as a claim. So a draft may only use a
 * number that appears in the applicant's intake, budget or Vault evidence, or a
 * simple total of those numbers. Anything else is either an invented statistic
 * or a fact the applicant still has to supply — and either way it must not reach
 * a funder as if it were real.
 *
 * Deterministic on purpose: the same draft and the same facts always produce the
 * same result, and the check costs no model call.
 */

import { findBracketPlaceholders } from "./draft-placeholders";

export type UngroundedFigure = {
  /** The figure as it appears in the draft. */
  figure: string;
  /** The draft sentence around it, shortened, so the founder can find it. */
  context: string;
};

type FoundFigure = UngroundedFigure & { raw: string; index: number };

const DOLLAR = /\$\s?\d[\d,]*(?:\.\d+)?/gu;
const PERCENT = /\b\d[\d,]*(?:\.\d+)?\s?%/gu;
const COUNT = /\b\d[\d,]{2,}(?:\.\d+)?\b/gu;
const YEAR = /\b(?:19|20)\d{2}\b/gu;

/** Figures worth checking: money, percentages, counts of 100 or more, years. */
function figuresIn(text: string): string[] {
  return [
    ...(text.match(DOLLAR) ?? []),
    ...(text.match(PERCENT) ?? []),
    ...(text.match(COUNT) ?? []),
    ...(text.match(YEAR) ?? []),
  ];
}

/** The numeric value of a figure, or NaN when it is not one number. */
function valueOf(figure: string): number {
  const digits = figure.replace(/[$\s,%]/gu, "");
  const value = Number(digits);
  return Number.isFinite(value) ? value : Number.NaN;
}

function factValues(sources: readonly string[]) {
  const supported = new Set<number>();
  for (const figure of figuresIn(sources.filter(Boolean).join("\n"))) {
    const value = valueOf(figure);
    if (Number.isFinite(value)) supported.add(value);
  }
  // A drafted total is usually the sum of two supplied lines.
  const supplied = [...supported].slice(0, 60);
  for (let left = 0; left < supplied.length; left += 1) {
    for (let right = left; right < supplied.length; right += 1) {
      supported.add(supplied[left]! + supplied[right]!);
    }
  }
  supported.add(0);
  return supported;
}

function findUngrounded(draft: string, sources: readonly string[], limit: number): FoundFigure[] {
  const supported = factValues(sources);
  const seen = new Set<string>();
  const found: FoundFigure[] = [];
  for (const raw of figuresIn(draft)) {
    const value = valueOf(raw);
    if (!Number.isFinite(value) || supported.has(value)) continue;
    const key = String(value);
    if (seen.has(key)) continue;
    seen.add(key);
    const index = draft.indexOf(raw);
    const context = draft
      .slice(Math.max(0, index - 70), Math.min(draft.length, index + raw.length + 70))
      .replace(/\s+/gu, " ")
      .trim();
    found.push({ figure: raw.replace(/\s+/gu, ""), raw, index, context });
    if (found.length >= limit) break;
  }
  return found;
}

/**
 * Figures in `draft` that no supplied fact supports. `sources` is the text the
 * writer was given: intake values, budget lines, Vault evidence and the notice's
 * own wording. A total of two supplied numbers counts as supported.
 */
export function ungroundedFigures(
  draft: string,
  sources: readonly string[],
  limit = 12,
): UngroundedFigure[] {
  return findUngrounded(draft, sources, limit).map(({ figure, context }) => ({ figure, context }));
}

/**
 * The goal result for a generated draft. An unsupported figure is a failure,
 * not something to swap for a placeholder. The writer must remove the claim
 * or ask for the missing fact before the draft can be saved.
 */
export type FigureGroundingCheck = {
  ok: boolean;
  text: string;
  unsupported: UngroundedFigure[];
  error: string;
};

export function checkFigureGrounding(
  draft: string,
  sources: readonly string[],
  limit = 200,
): FigureGroundingCheck {
  const unsupported = ungroundedFigures(draft, sources, limit);
  return {
    ok: unsupported.length === 0,
    text: draft,
    unsupported,
    error: unsupported.length
      ? `Unsupported figures in the draft: ${unsupported.map((item) => item.figure).join(", ")}. Remove the claim or ask the Applicant for the fact. No document was saved.`
      : "",
  };
}

/**
 * Legacy compatibility export. It reports unsupported figures but leaves the
 * text unchanged. It never turns an unsupported number into a placeholder.
 */
export function replaceUngroundedFigures(
  draft: string,
  sources: readonly string[],
): { text: string; replaced: UngroundedFigure[] } {
  return {
    text: draft,
    replaced: findUngrounded(draft, sources, 200).map(({ figure, context }) => ({
      figure,
      context,
    })),
  };
}

function normalizeKnownText(value: string) {
  return value
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .replace(/(\d),(\d)/gu, "$1$2")
    .replace(/\$\s+/gu, "$")
    .trim();
}

function knownValueFor(
  inner: string,
  sourceText: string,
  sourceNumbers: ReadonlySet<number>,
): string | null {
  if (!/\d/u.test(inner)) return null;
  const clean = inner.replace(/^\$\s+/u, "$").trim();
  const normalized = normalizeKnownText(clean);
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  if (new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "u").test(sourceText)) return clean;
  // A profile can store 30000 without a dollar sign while the writer formats
  // it as [$30,000]. Match the numeric value for a pure amount placeholder.
  if (/^\$?\d[\d,]*(?:\.\d+)?$/u.test(clean)) {
    const value = Number(clean.replace(/[$,]/gu, ""));
    if (Number.isFinite(value) && sourceNumbers.has(value)) return clean;
  }
  return null;
}

/**
 * Fill a bracket only when the fact is already in the supplied sources, so an
 * old draft can be repaired. Unknown values stay unchanged. This function
 * never invents a fact and never creates a new bracket.
 */
export function fillKnownPlaceholders(
  draft: string,
  sources: readonly string[],
): { text: string; filled: string[] } {
  const sourceText = normalizeKnownText(sources.filter(Boolean).join("\n"));
  const sourceNumbers = new Set<number>();
  for (const match of sourceText.matchAll(/\$?\s?\d[\d,]*(?:\.\d+)?/gu)) {
    const value = Number((match[0] ?? "").replace(/[$\s,]/gu, ""));
    if (Number.isFinite(value)) sourceNumbers.add(value);
  }
  const filled: string[] = [];
  let text = draft;
  for (const placeholder of findBracketPlaceholders(draft)) {
    const inner = placeholder.slice(1, -1).trim();
    const value = knownValueFor(inner, sourceText, sourceNumbers);
    if (!value || !text.includes(placeholder)) continue;
    const pattern = new RegExp(placeholder.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "gu");
    text = text.replace(pattern, value);
    filled.push(placeholder);
  }
  return { text, filled };
}
