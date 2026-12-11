/**
 * Stark's pre-draft interview.
 *
 * A grant consultant does not wait for a draft to leave brackets. They ask the
 * founder the few questions a reviewer will score, explain why each one
 * matters, and push back when an answer is too vague to check. This module
 * picks those questions from the existing readiness bank. It uses only the
 * applicant's own facts; the funder's published criteria decide the order.
 */

import {
  readinessQuestionsFor,
  type ReadinessQuestion,
  type ReadinessTrack,
} from "./readiness-interview";

export type StarkCriterion = {
  criterion: string;
  weightPercent?: number | undefined;
};

export type StarkQuestion = ReadinessQuestion & {
  /** One sentence in plain English: why a reviewer cares. */
  why: string;
  /** What a usable answer must contain. */
  proof: "number" | "detail" | "choice";
  /** Published criteria this answer speaks to, highest weight first. */
  matchedCriteria: readonly StarkCriterion[];
};

const WHY: Record<string, string> = {
  "legal-route":
    "Eligibility is a pass/fail gate. The reviewer must see a legal route to the money before they read the plan.",
  "legal-status":
    "The funder must confirm who receives the money and whether you are eligible to receive it.",
  "founder-proof":
    "The reviewer needs evidence that you can do the work, not only that you want to do it.",
  "test-evidence":
    "A small test with dates is stronger than a large projection. It shows the plan has already met reality.",
  "trading-history":
    "The first paid sale is the line between a plan and a business. Reviewers look for that line.",
  "customer-evidence":
    "Demand you can document is stronger than a forecast. It gives the reviewer a number to trust.",
  "operating-history":
    "Reviewers test whether the request is proportional to your operating record and your books.",
  outcomes:
    "Outcomes carry the score. Activities alone do not show that anything changed for the people served.",
  "financial-documents":
    "The required financial document is often a hard eligibility rule, not a preference.",
  "indirect-match":
    "An undocumented match or indirect rate is a common reason a budget is rejected.",
  "first-year-plan":
    "The budget must match the plan. Reviewers check the arithmetic and the assumptions.",
  "need-evidence":
    "Reviewers score the need before they score your plan. A named place and a real number are the proof.",
  "people-delivery":
    "This is the capacity test. Reviewers ask whether you can deliver the count you promise.",
  "budget-capacity":
    "A request that is too large for your budget is a risk, not a strength. Reviewers look for a sane ratio.",
  "confirmed-partners":
    "Reviewers discount partners who have not committed in writing. A clear role is stronger than a logo.",
};

const PROOF: Record<string, StarkQuestion["proof"]> = {
  "legal-route": "detail",
  "legal-status": "detail",
  "founder-proof": "detail",
  "test-evidence": "number",
  "trading-history": "number",
  "customer-evidence": "number",
  "operating-history": "number",
  outcomes: "number",
  "financial-documents": "choice",
  "indirect-match": "number",
  "first-year-plan": "number",
  "need-evidence": "number",
  "people-delivery": "number",
  "budget-capacity": "number",
  "confirmed-partners": "detail",
};

/** Order used when the notice has no rubric, or no criterion matches. */
const BASE_PRIORITY: Record<string, number> = {
  "legal-route": 100,
  "legal-status": 95,
  outcomes: 90,
  "test-evidence": 86,
  "customer-evidence": 86,
  "need-evidence": 82,
  "people-delivery": 78,
  "budget-capacity": 74,
  "operating-history": 70,
  "founder-proof": 66,
  "first-year-plan": 62,
  "confirmed-partners": 58,
  "trading-history": 54,
  "financial-documents": 50,
  "indirect-match": 46,
};

const RUBRIC_HINT: Record<string, RegExp> = {
  "legal-route": /eligib|legal|fiscal sponsor|entity|registration/i,
  "legal-status": /eligib|legal|entity|registration|business status/i,
  "founder-proof": /team|personnel|capacity|experience|qualif|leadership|management/i,
  "test-evidence": /outcome|impact|evaluat|measur|result|evidence|pilot/i,
  "trading-history": /track record|history|experience|capacity|business/i,
  "customer-evidence": /need|demand|market|customer|beneficiar|outcome|impact/i,
  "operating-history": /financial|capacity|history|track record|sustainab/i,
  outcomes: /outcome|impact|evaluat|measur|result/i,
  "financial-documents": /financial|budget|audit|document|compliance/i,
  "indirect-match": /budget|match|cost|financial|indirect/i,
  "first-year-plan": /budget|sustainab|financial|plan|projection/i,
  "need-evidence": /need|community|population|beneficiar|equity|geograph/i,
  "people-delivery": /capacity|staff|personnel|management|deliver|team|implementation/i,
  "budget-capacity": /budget|cost|financial|sustainab|match|value/i,
  "confirmed-partners": /partner|collaborat|community|support|commitment/i,
};

function factLabels(factsText: string): Set<string> {
  return new Set(
    factsText
      .split(/\r?\n/u)
      .map((line) => /^([^:]{1,80}):/u.exec(line.trim())?.[1]?.trim().toLowerCase())
      .filter((label): label is string => Boolean(label)),
  );
}

/**
 * The three highest-value unanswered questions. A published criterion moves a
 * question up by its weight. Ties keep the bank's own order, so a person sees a
 * stable list each time they open the studio.
 */
export function starkQuestionsFor(input: {
  track: ReadinessTrack;
  factsText: string;
  criteria?: readonly StarkCriterion[] | undefined;
}): StarkQuestion[] {
  const answered = factLabels(input.factsText);
  const criteria = (input.criteria ?? [])
    .map((item) => ({ ...item, criterion: item.criterion.trim() }))
    .filter((item) => item.criterion.length > 0);

  return readinessQuestionsFor(input.track)
    .filter((question) => !answered.has(question.label.toLowerCase()))
    .map((question, index) => {
      const hint = RUBRIC_HINT[question.id];
      const matched = hint
        ? criteria
            .filter((item) => hint.test(item.criterion))
            .sort((left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0))
        : [];
      const weight = matched.reduce((sum, item) => sum + (item.weightPercent ?? 10), 0);
      return {
        question,
        index,
        score: (BASE_PRIORITY[question.id] ?? 50) + weight,
        matched,
      };
    })
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, 3)
    .map(({ question, matched }) => ({
      ...question,
      why:
        WHY[question.id] ??
        "Reviewers look for a clear, checkable answer. A general promise loses points.",
      proof: PROOF[question.id] ?? "detail",
      matchedCriteria: matched,
    }));
}

/**
 * A plain-language nudge when an answer is too vague for a reviewer to check.
 * It never blocks the founder: the studio still lets them save what they know.
 */
export function starkAnswerPushback(
  question: Pick<StarkQuestion, "proof">,
  answer: string,
): string | null {
  const clean = answer.replace(/\s+/gu, " ").trim();
  if (!clean) return "Type the answer Stark will use. If you do not know, choose Not sure.";
  if (question.proof === "number") {
    const checkable =
      /\d/u.test(clean) ||
      /\b(?:no|none|zero|not yet|without|do not|don't|unknown)\b/iu.test(clean);
    if (!checkable) {
      return "Add the number or date. A word like “more” or “many” cannot be checked by a reviewer.";
    }
  }
  if (question.proof === "detail") {
    const words = clean.split(/\s+/u).filter(Boolean);
    if (
      words.length < 5 ||
      /^(?:yes|no|maybe|not sure|a lot|more|grow|help people)\.?$/iu.test(clean)
    ) {
      return "Add the who, what, and when. One real detail is better than a general promise.";
    }
  }
  return null;
}
