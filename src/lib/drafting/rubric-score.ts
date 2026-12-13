import { criterionSectionIndex, criterionTerms } from "@/lib/ai/proposal-policy";

/**
 * Score a draft against the funder's own published rubric.
 *
 * One score per criterion, the funder's weight beside it, and the section that
 * answers it. This is a deterministic keyword-and-figure check, not a reviewer:
 * it can miss an answer a person would accept, so every score is shown with the
 * evidence it found. No published rubric means no score — we never invent one.
 */

export type RubricCriterionScore = {
  criterion: string;
  /** The weight the funder published for this criterion, when it published one. */
  weightPercent?: number | undefined;
  /** The heading that answers it, or null when no single section does. */
  sectionTitle: string | null;
  score: number;
  matchedTerms: string[];
  missingTerms: string[];
  figures: number;
  words: number;
  /**
   * The answering section names the criterion or shows a number in its first
   * two sentences, so a reviewer meets the answer early. True when no single
   * section answers the criterion, because then there is no opening to test.
   */
  opensWithEvidence: boolean;
  note: string;
};

export type FunderRubricScore = {
  /** Weighted 0–100 across criteria that carry a published weight, or null. */
  weightedScore: number | null;
  /** The share of the score the published weights cover. */
  publishedWeight: number;
  criteria: RubricCriterionScore[];
};

type DraftSection = { title: string; body: string };

const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/u).length : 0);

/** The first two sentences, lowercased, for the "can a reviewer find it" test. */
function openingSentences(text: string) {
  return text
    .split(/(?<=[.!?])\s+/u)
    .slice(0, 2)
    .join(" ")
    .toLowerCase();
}

function parseSections(text: string): DraftSection[] {
  const matches = [...text.matchAll(/^(#{1,6})\s+(.+)\s*$/gmu)];
  return matches.map((match, index) => {
    const title = match[2]?.trim() ?? "";
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? text.length;
    return { title, body: text.slice(start, end).trim() };
  });
}

/** Unique numbers, money amounts, percentages and years in a block of text. */
function figuresIn(text: string): number {
  const found = text.match(
    /\$\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?%|\b(?:19|20)\d{2}\b|\b\d[\d,]{2,}\b/gu,
  );
  return new Set((found ?? []).map((value) => value.replace(/\s/gu, ""))).size;
}

/**
 * A criterion with a matching heading is scored inside that section. One with
 * no matching heading is scored across the whole draft, because some criteria
 * (clarity, professionalism) belong to no single section.
 */
export function scoreAgainstFunderRubric(input: {
  text: string;
  criteria: readonly { criterion: string; weightPercent?: number | undefined }[];
}): FunderRubricScore | null {
  const seen = new Set<string>();
  const criteria = input.criteria.filter((criterion) => {
    const text = typeof criterion?.criterion === "string" ? criterion.criterion.trim() : "";
    if (!text) return false;
    const key = text.toLowerCase().replace(/\s+/gu, " ");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!criteria.length) return null;

  const sections = parseSections(input.text);
  const titles = sections.map((section) => section.title);
  const whole = input.text;
  const results: RubricCriterionScore[] = criteria.map((criterion) => {
    const weight = criterion.weightPercent;
    const index = criterionSectionIndex(titles, criterion.criterion);
    const owner = index >= 0 ? sections[index] : undefined;
    const terms = criterionTerms(criterion.criterion);
    // The section that should answer it, or the whole draft when none names it.
    const scope = owner?.body ?? whole;
    const lowerScope = scope.toLowerCase();
    const matchedTerms = terms.filter((term) => lowerScope.includes(term));
    const missingTerms = terms.filter((term) => !matchedTerms.includes(term));
    const coverage = terms.length ? matchedTerms.length / terms.length : 0;
    const figures = figuresIn(scope);
    const words = countWords(scope);
    // Zero-inference reading test: a scored answer must be visible in the first
    // two sentences. Either the criterion's own words or a number must appear.
    const opening = owner ? openingSentences(owner.body) : "";
    const opensWithEvidence = owner
      ? terms.some((term) => opening.includes(term)) || figuresIn(opening) > 0
      : true;
    const placement = owner ? 1 : coverage >= 0.6 ? 0.3 : 0;
    const score = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          35 * placement +
            coverage * (30 + 20 * Math.min(1, figures / 3) + 15 * Math.min(1, words / 250)),
        ),
      ),
    );
    const evidence = `${matchedTerms.length} of ${terms.length} rubric terms`;
    const note = owner
      ? `Answered in "${owner.title}": ${evidence}, ${figures} figure${figures === 1 ? "" : "s"}, ${words} words.${opensWithEvidence ? "" : " The answer is not in the first two sentences, so a reviewer may miss it."}`
      : score > 0
        ? `No single section answers this. Scored across the whole draft: ${evidence}, ${figures} figures.`
        : "No section answers this criterion, and its key terms do not appear in the draft.";
    return {
      criterion: criterion.criterion,
      ...(typeof weight === "number" && Number.isFinite(weight) ? { weightPercent: weight } : {}),
      sectionTitle: owner?.title ?? null,
      score,
      matchedTerms,
      missingTerms,
      figures,
      words,
      opensWithEvidence,
      note,
    };
  });

  const weighted = results.filter(
    (item): item is RubricCriterionScore & { weightPercent: number } =>
      typeof item.weightPercent === "number" && item.weightPercent > 0,
  );
  const publishedWeight = weighted.reduce((sum, item) => sum + item.weightPercent, 0);
  return {
    weightedScore: publishedWeight
      ? Math.round(
          weighted.reduce((sum, item) => sum + item.weightPercent * item.score, 0) /
            publishedWeight,
        )
      : null,
    publishedWeight,
    criteria: results,
  };
}
