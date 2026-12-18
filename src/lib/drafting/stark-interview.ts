/**
 * Stark's pre-draft interview.
 *
 * A grant consultant does not wait for a draft to leave brackets. They ask the
 * founder the few questions a reviewer will score, explain why each one
 * matters, and push back when an answer is too vague to check. This module
 * picks those questions from the existing readiness bank. It uses only the
 * applicant's own facts; the funder's published criteria decide the order and
 * when the interview can stop.
 */

import {
  criterionSectionIndex,
  narrativeFunderPrompts,
  type FunderPrompt,
} from "@/lib/ai/proposal-policy";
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
  /** Funder limits for this exact question, when the notice states them. */
  maxWords?: number;
  maxCharacters?: number;
};

export type StarkInterviewPlan = {
  /** Unanswered questions that still stand between the founder and a covered rubric. */
  questions: StarkQuestion[];
  /** Every published criterion at or above the high-weight line. */
  highWeight: readonly StarkCriterion[];
  /** High-weight criteria the readiness bank has no question for. */
  unaskable: readonly StarkCriterion[];
};

/** A criterion is high-weight when the notice gives it at least 20% of the score. */
export const HIGH_WEIGHT_PERCENT = 20;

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
  "plan-risk":
    "A reviewer looks for the risk you already see. A plan with no risk reads as a plan that no one tested.",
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
  "plan-risk": "detail",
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
  "plan-risk": 60,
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
  "plan-risk": /risk|sustainab|contingen|mitigat|evaluat/i,
};

function factLabels(factsText: string): Set<string> {
  return new Set(
    factsText
      .split(/\r?\n/u)
      .map((line) => /^([^:]{1,80}):/u.exec(line.trim())?.[1]?.trim().toLowerCase())
      .filter((label): label is string => Boolean(label)),
  );
}

/** Shared key so the panel and the plan compare the same criterion text. */
export function starkCriterionKey(value: string): string {
  return value.replace(/\s+/gu, " ").trim().toLowerCase();
}

type ScoredQuestion = {
  question: ReadinessQuestion;
  index: number;
  score: number;
  matched: StarkCriterion[];
};

/** The bank plus the rubric match and base priority for each question. */
function scoreQuestions(
  track: ReadinessTrack,
  criteria: readonly StarkCriterion[],
): ScoredQuestion[] {
  return readinessQuestionsFor(track).map((question, index) => {
    const hint = RUBRIC_HINT[question.id];
    const matched = hint
      ? criteria
          .filter((item) => hint.test(item.criterion))
          .sort((left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0))
      : [];
    const weight = matched.reduce((sum, item) => sum + (item.weightPercent ?? 10), 0);
    return { question, index, score: (BASE_PRIORITY[question.id] ?? 50) + weight, matched };
  });
}

function publicQuestionFor(
  question: ReadinessQuestion,
  matched: readonly StarkCriterion[] = [],
): StarkQuestion {
  return {
    ...question,
    why:
      WHY[question.id] ??
      "Reviewers look for a clear, checkable answer. A general promise loses points.",
    proof: PROOF[question.id] ?? "detail",
    matchedCriteria: matched,
  };
}

function publicQuestion(item: ScoredQuestion): StarkQuestion {
  return publicQuestionFor(item.question, item.matched);
}

/**
 * A direct question for a published criterion the readiness bank cannot ask
 * about. Its saved fact label starts with "Criterion evidence —" so the writer
 * knows which scored subject the answer proves. The label has no colon because
 * a saved fact splits at its first colon.
 */
function directCriterionQuestion(
  criterion: StarkCriterion,
  index: number,
  usedLabels: Set<string>,
): StarkQuestion {
  const clean = criterion.criterion.replace(/\s+/gu, " ").trim();
  const safe = clean.replace(/:/gu, " —");
  const base = `Criterion evidence — ${safe}`;
  let label = base.slice(0, 78).trim();
  let suffix = 2;
  while (usedLabels.has(label.toLowerCase())) {
    const tag = ` (${suffix})`;
    label = `${base.slice(0, 78 - tag.length).trim()}${tag}`;
    suffix += 1;
  }
  usedLabels.add(label.toLowerCase());
  const weight = criterion.weightPercent;
  return {
    id: `criterion-${index + 1}`,
    label,
    question: `The funder scores “${clean}”. What real facts or proof from your business answer it?`,
    help: "Use only facts you can prove. A named example or a real number is stronger than a promise.",
    placeholder: "Your proof",
    kind: "text",
    why:
      weight === undefined
        ? "This is one of the funder's own published criteria. A reviewer must see proof for it."
        : `This is the funder's own criterion and ${weight}% of its score. A reviewer must see proof for it.`,
    proof: "detail",
    matchedCriteria: [criterion],
  };
}

/**
 * The interview plan. When the notice extracted written-response prompts,
 * those exact funder questions replace the generic bank and stay in the
 * funder's order. Otherwise, without a rubric it keeps the old behaviour: the
 * three highest-value unanswered questions. With a rubric it returns every
 * unanswered question needed to cover each criterion at or above 20%, and when
 * no criterion reaches 20% it covers every published criterion. A criterion
 * the bank cannot ask about gets a direct question that names it. A question
 * leaves the queue when its fact is saved; the component tracks Not sure. Ties
 * keep the bank's own order, so a person sees a stable list each time they
 * open the studio.
 */
export function starkInterviewPlan(input: {
  track: ReadinessTrack;
  factsText: string;
  criteria?: readonly StarkCriterion[] | undefined;
  prompts?: readonly FunderPrompt[] | undefined;
}): StarkInterviewPlan {
  const answered = factLabels(input.factsText);
  const criteria = (input.criteria ?? [])
    .map((item) => ({ ...item, criterion: item.criterion.trim() }))
    .filter((item) => item.criterion.length > 0);
  const gate = starkEligibilityGate(input);
  const withGate = (plan: StarkInterviewPlan): StarkInterviewPlan => {
    const question = gate.question;
    if (gate.open || !question) return plan;
    if (plan.questions.some((item) => item.id === question.id)) return plan;
    return { ...plan, questions: [publicQuestionFor(question), ...plan.questions] };
  };
  const funderPrompts = narrativeFunderPrompts(input.prompts);
  if (funderPrompts.length > 0) {
    const promptTexts = funderPrompts.map((prompt) => prompt.question.trim());
    const matchesByPrompt = new Map<number, StarkCriterion[]>();
    for (const criterion of criteria) {
      const owner = criterionSectionIndex(promptTexts, criterion.criterion);
      if (owner < 0) continue;
      matchesByPrompt.set(owner, [...(matchesByPrompt.get(owner) ?? []), criterion]);
    }
    const questions: StarkQuestion[] = funderPrompts
      .map((prompt) => ({
        id: `funder-prompt-${prompt.index + 1}`,
        label: `Funder question ${prompt.index + 1}`,
        question: prompt.question.trim(),
        help: "Answer this exact funder question. Stark will use your answer in the draft.",
        placeholder: "Type the facts that answer this funder question.",
        kind: "text" as const,
        why: "The funder asks this exact question. A clear answer helps your score.",
        proof: "detail" as const,
        matchedCriteria: [...(matchesByPrompt.get(prompt.index) ?? [])].sort(
          (left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0),
        ),
        ...(prompt.maxWords === undefined ? {} : { maxWords: prompt.maxWords }),
        ...(prompt.maxCharacters === undefined ? {} : { maxCharacters: prompt.maxCharacters }),
      }))
      .filter((question) => !answered.has(question.label.toLowerCase()));
    return withGate({ questions, highWeight: [], unaskable: [] });
  }
  const scored = scoreQuestions(input.track, criteria);
  const unanswered = scored.filter((item) => !answered.has(item.question.label.toLowerCase()));

  const uniqueCriteria = criteria.filter((criterion, index, all) => {
    const key = starkCriterionKey(criterion.criterion);
    return all.findIndex((item) => starkCriterionKey(item.criterion) === key) === index;
  });
  const highWeight = uniqueCriteria
    .filter((item) => (item.weightPercent ?? 0) >= HIGH_WEIGHT_PERCENT)
    .sort((left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0));

  if (!uniqueCriteria.length) {
    return withGate({
      questions: [...unanswered]
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .slice(0, 3)
        .map(publicQuestion),
      highWeight: [],
      unaskable: [],
    });
  }

  // Weighted rubrics focus on criteria at or above the high-weight line. When
  // no criterion reaches that line, every published criterion is in focus.
  const focus = highWeight.length
    ? highWeight
    : [...uniqueCriteria].sort(
        (left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0),
      );
  const covered = new Set(
    scored
      .filter((item) => answered.has(item.question.label.toLowerCase()))
      .flatMap((item) => item.matched.map((match) => starkCriterionKey(match.criterion))),
  );
  const askableKeys = new Set(
    focus
      .filter((criterion) =>
        scored.some((item) =>
          item.matched.some(
            (match) =>
              starkCriterionKey(match.criterion) === starkCriterionKey(criterion.criterion),
          ),
        ),
      )
      .map((criterion) => starkCriterionKey(criterion.criterion)),
  );
  const usedLabels = new Set<string>();
  const directByKey = new Map<string, StarkQuestion>();
  for (const criterion of focus) {
    const index = uniqueCriteria.findIndex(
      (item) => starkCriterionKey(item.criterion) === starkCriterionKey(criterion.criterion),
    );
    directByKey.set(
      starkCriterionKey(criterion.criterion),
      directCriterionQuestion(criterion, Math.max(0, index), usedLabels),
    );
  }
  const directAnswered = new Set(
    focus
      .map((criterion) => directByKey.get(starkCriterionKey(criterion.criterion)))
      .filter((question): question is StarkQuestion => Boolean(question))
      .filter((question) => answered.has(question.label.toLowerCase()))
      .flatMap((question) =>
        question.matchedCriteria.map((item) => starkCriterionKey(item.criterion)),
      ),
  );
  const open = new Set(
    focus
      .filter((criterion) => {
        const key = starkCriterionKey(criterion.criterion);
        return !covered.has(key) && !directAnswered.has(key);
      })
      .map((criterion) => starkCriterionKey(criterion.criterion)),
  );
  const unaskable: StarkCriterion[] = [];

  const weightFor = (item: ScoredQuestion) =>
    Math.max(
      0,
      ...item.matched
        .filter((match) => open.has(starkCriterionKey(match.criterion)))
        .map((match) => match.weightPercent ?? 0),
    );
  const bankQuestions = unanswered
    .filter((item) => item.matched.some((match) => open.has(starkCriterionKey(match.criterion))))
    .sort(
      (left, right) =>
        weightFor(right) - weightFor(left) || right.score - left.score || left.index - right.index,
    )
    .map(publicQuestion);
  const directQuestions = focus
    .filter((criterion) => {
      const key = starkCriterionKey(criterion.criterion);
      return open.has(key) && !askableKeys.has(key);
    })
    .map((criterion) => directByKey.get(starkCriterionKey(criterion.criterion)))
    .filter((question): question is StarkQuestion => Boolean(question));

  return withGate({ questions: [...bankQuestions, ...directQuestions], highWeight, unaskable });
}

/** Questions that decide whether the applicant can receive the money at all. */
const ELIGIBILITY_GATE_IDS = ["legal-route", "legal-status"] as const;

export type StarkEligibilityGate = {
  /** True when the legal route to the money is confirmed, or the track asks no such question. */
  open: boolean;
  /** The pass/fail question that still needs a real answer. */
  question: ReadinessQuestion | null;
};

/**
 * The gate in front of drafting. A saved "Not sure" does not open it: Stark
 * cannot write an eligibility claim the founder has not confirmed.
 */
export function starkEligibilityGate(input: {
  track: ReadinessTrack;
  factsText: string;
}): StarkEligibilityGate {
  const question = readinessQuestionsFor(input.track).find((item) =>
    (ELIGIBILITY_GATE_IDS as readonly string[]).includes(item.id),
  );
  if (!question) return { open: true, question: null };

  const prefix = `${question.label}:`.toLowerCase();
  const line = input.factsText
    .split(/\r?\n/u)
    .map((item) => item.trim())
    .find((item) => item.toLowerCase().startsWith(prefix));
  const answer = line?.slice(prefix.length).replace(/\s+/gu, " ").trim() ?? "";
  const open = answer.length > 0 && !/^(?:not sure|unsure|unknown)$/iu.test(answer);
  return { open, question };
}

/** The unanswered questions, in the order Stark should ask them. */
export function starkQuestionsFor(input: {
  track: ReadinessTrack;
  factsText: string;
  criteria?: readonly StarkCriterion[] | undefined;
  prompts?: readonly FunderPrompt[] | undefined;
}): StarkQuestion[] {
  return starkInterviewPlan(input).questions;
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
