/**
 * Stark's pre-draft interview.
 *
 * A grant consultant does not wait for a draft to leave brackets. They ask the
 * founder the few questions a reviewer will score, explain why each one
 * matters, and push back when an answer is too vague to check. This module
 * picks those questions from the existing readiness bank, from the notice's
 * own prompts, and from the Grant Playbook's high-weight rubric criteria. It
 * uses only the applicant's own facts; the funder's published criteria decide
 * the order and when the interview can stop.
 */

import {
  criterionSectionIndex,
  criterionTerms,
  narrativeFunderPrompts,
  type FunderPrompt,
} from "@/lib/ai/proposal-policy";
import {
  readinessQuestionsFor,
  type ReadinessQuestion,
  type ReadinessTrack,
} from "./readiness-interview";
import { challengeAnswer, hasConcreteDetail } from "./question-challenge";

export type StarkCriterion = {
  criterion: string;
  weightPercent?: number | undefined;
  /** Reviewer instructions stated with the criterion, in the notice's words. */
  reviewerInstructions?: string | undefined;
};

export type StarkQuestion = ReadinessQuestion & {
  /** One sentence in plain English: why a reviewer cares. */
  why: string;
  /** What a usable answer must contain. */
  proof: "number" | "detail" | "choice";
  /** Published criteria this answer speaks to, highest weight first. */
  matchedCriteria: readonly StarkCriterion[];
  /** Reviewer instructions for the matched criteria, when the notice gives them. */
  reviewerInstructions?: string | undefined;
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

/** True when the notice weights a criterion at 20% or more, or states reviewer instructions for it. */
export function criterionIsHighWeight(criterion: StarkCriterion): boolean {
  return (
    (criterion.weightPercent ?? 0) >= HIGH_WEIGHT_PERCENT ||
    Boolean(criterion.reviewerInstructions?.trim())
  );
}

/**
 * The Grant Playbook's rubric criteria shaped for the interview. Reviewer
 * instructions travel with the criterion, so a scored subject with instructions
 * is treated like a high-weight criterion even when no weight is published.
 */
export function playbookInterviewCriteria(
  playbook: { criteria?: readonly StarkCriterion[] } | null | undefined,
): StarkCriterion[] {
  return (playbook?.criteria ?? [])
    .filter((item) => typeof item?.criterion === "string" && item.criterion.trim())
    .map((item) => ({
      criterion: item.criterion.replace(/\s+/gu, " ").trim(),
      ...(item.weightPercent === undefined ? {} : { weightPercent: item.weightPercent }),
      ...(item.reviewerInstructions?.trim()
        ? { reviewerInstructions: item.reviewerInstructions.trim() }
        : {}),
    }));
}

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

/** Read every saved `Label: answer` fact line; a later line wins for the same label. */
function factAnswers(factsText: string): Map<string, string> {
  const answers = new Map<string, string>();
  for (const raw of factsText.split(/\r?\n/u)) {
    const line = raw.trim();
    const match = /^([^:\n]{1,300}):\s*(.*)$/u.exec(line);
    if (!match) continue;
    const label = (match[1] ?? "").trim().toLowerCase();
    if (!label) continue;
    answers.set(label, (match[2] ?? "").trim());
  }
  return answers;
}

/**
 * A saved answer is proven only when it gives a concrete number, date, named
 * partner or signed document, and carries no vague adjective. "Not sure" and
 * vague answers are saved, but they never close a high-weight rubric question.
 */
function answerIsConcrete(answer: string): boolean {
  const clean = answer.replace(/\s+/gu, " ").trim();
  if (!clean) return false;
  if (/^(?:not sure|unsure|unknown|n\/?a|none yet|not yet)$/iu.test(clean)) return false;
  return answerIsSubstantive(clean) && hasConcreteDetail(clean);
}

/** A saved answer is an answer at all only when it is more than a word and not vague. */
function answerIsSubstantive(answer: string): boolean {
  const clean = answer.replace(/\s+/gu, " ").trim();
  if (!clean) return false;
  if (/^(?:not sure|unsure|unknown|n\/?a|none yet|not yet)$/iu.test(clean)) return false;
  if (clean.split(/\s+/u).filter(Boolean).length < 3) return false;
  return challengeAnswer(clean) === null;
}

function labelsWhere(
  answers: Map<string, string>,
  test: (answer: string) => boolean,
): Set<string> {
  const labels = new Set<string>();
  for (const [label, answer] of answers) {
    if (test(answer)) labels.add(label);
  }
  return labels;
}

/** Shared key so the panel and the plan compare the same criterion text. */
export function starkCriterionKey(value: string): string {
  return value.replace(/\s+/gu, " ").trim().toLowerCase();
}

const TERM_ALIAS: Record<string, string> = {
  fund: "budget",
  funding: "budget",
  funds: "budget",
  money: "budget",
  cost: "budget",
  costs: "budget",
  expense: "budget",
  expenses: "budget",
  financial: "budget",
  team: "staff",
  personnel: "staff",
  employee: "staff",
  employees: "staff",
  need: "need",
  needs: "need",
  demand: "need",
  poverty: "need",
  waitlist: "need",
  gap: "need",
  data: "data",
  assessment: "data",
  survey: "data",
  census: "data",
  statistic: "data",
  report: "data",
  study: "data",
  community: "community",
  local: "community",
  county: "community",
  city: "community",
  region: "community",
  regional: "community",
  resident: "community",
  population: "community",
};

function terms(value: string): Set<string> {
  const result = new Set<string>();
  for (const raw of criterionTerms(value)) {
    let word = raw;
    if (word.length > 5 && /(?:ing|ed|es|s)$/u.test(word)) {
      word = word.replace(/(?:ing|ed|es|s)$/u, "");
    } else if (word.length === 5 && /[^s]s$/u.test(word)) {
      // "needs" and "funds" must meet "need" and "fund" in the other line.
      word = word.slice(0, -1);
    }
    result.add(TERM_ALIAS[word] ?? TERM_ALIAS[raw] ?? word);
  }
  return result;
}

/** True when the question itself speaks to the criterion, not only a loose hint. */
function questionTextSharesCriterion(
  question: ReadinessQuestion,
  criterion: StarkCriterion,
): boolean {
  const wanted = terms(criterion.criterion);
  if (!wanted.size) return false;
  const found = terms(`${question.label} ${question.question}`);
  return [...wanted].some((word) => found.has(word));
}

/**
 * True when one profile, budget or Vault line proves a criterion. The line
 * must carry a real detail (a number, date or signed record) and share enough
 * meaningful words with the criterion: at least two words for a multi-word
 * criterion, including one distinctive word, or the one key word of a
 * single-word criterion. A generic industry word is not proof by itself.
 */
function lineCoversCriterion(criterion: StarkCriterion, line: string): boolean {
  const wanted = terms(criterion.criterion);
  if (!wanted.size) return false;
  const found = terms(line);
  const shared = [...wanted].filter((word) => found.has(word));
  if (!hasConcreteDetail(line)) return false;
  if (shared.length === 0) {
    const normalized = criterion.criterion.toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
    if (normalized.length < 8) return false;
    return line.toLowerCase().replace(/[^a-z0-9]+/gu, " ").includes(normalized);
  }
  const distinctive = shared.some((word) => word.length >= 6);
  if (!distinctive) return false;
  if (wanted.size === 1) return true;
  return shared.length >= 2;
}

function evidenceCoversCriterion(criterion: StarkCriterion, evidenceLines: readonly string[]): boolean {
  return evidenceLines.some((line) => lineCoversCriterion(criterion, line));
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

function reviewerInstructionsFor(matched: readonly StarkCriterion[]): string | undefined {
  const notes = [
    ...new Set(
      matched
        .map((item) => item.reviewerInstructions?.trim())
        .filter((item): item is string => Boolean(item)),
    ),
  ];
  return notes.length ? notes.join(" ") : undefined;
}

function publicQuestionFor(
  question: ReadinessQuestion,
  matched: readonly StarkCriterion[] = [],
): StarkQuestion {
  const reviewerInstructions = reviewerInstructionsFor(matched);
  return {
    ...question,
    why:
      WHY[question.id] ??
      "Reviewers look for a clear, checkable answer. A general promise loses points.",
    proof: PROOF[question.id] ?? "detail",
    matchedCriteria: matched,
    ...(reviewerInstructions ? { reviewerInstructions } : {}),
  };
}

function publicQuestion(item: ScoredQuestion): StarkQuestion {
  return publicQuestionFor(item.question, item.matched);
}

/**
 * A direct question for a published criterion the readiness bank cannot ask
 * about, or that the notice's own prompts do not cover. Its saved fact label
 * starts with "Criterion evidence —" so the writer knows which scored subject
 * the answer proves. The label has no colon because a saved fact splits at its
 * first colon.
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
  const instruction = criterion.reviewerInstructions?.trim();
  return {
    id: `criterion-${index + 1}`,
    label,
    question: `The funder scores “${clean}”. What real facts or proof from your business answer it?`,
    help: instruction
      ? `The notice says: “${instruction}” Use only facts you can prove. A number, date or named partner is stronger than a promise.`
      : "Use only facts you can prove. A named example or a real number is stronger than a promise.",
    placeholder: "Your proof",
    kind: "text",
    why:
      weight === undefined
        ? instruction
          ? "This is one of the funder's own published criteria, with reviewer instructions. A reviewer must see proof for it."
          : "This is one of the funder's own published criteria. A reviewer must see proof for it."
        : `This is the funder's own criterion and ${weight}% of its score. A reviewer must see proof for it.`,
    proof: "detail",
    matchedCriteria: [criterion],
    ...(instruction ? { reviewerInstructions: instruction } : {}),
  };
}

function normalizeQuestion(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
}

/**
 * The interview plan. When the notice extracted written-response prompts,
 * those exact funder questions come first and stay in the funder's order. A
 * high-weight criterion (20% or more, or explicit reviewer instructions) that
 * has no direct evidence in the saved answers, profile, budget or Vault still
 * gets a question: the matching funder prompt when one exists, otherwise a
 * direct criterion question. Without a rubric it keeps the old behaviour: the
 * three highest-value unanswered questions. A vague saved answer never counts
 * as proof. Ties keep the bank's own order, so a person sees a stable list
 * each time they open the studio.
 */
export function starkInterviewPlan(input: {
  track: ReadinessTrack;
  factsText: string;
  criteria?: readonly StarkCriterion[] | undefined;
  prompts?: readonly FunderPrompt[] | undefined;
  /** Lines from the profile, budget worksheet and Vault, checked before asking. */
  evidenceText?: string | undefined;
}): StarkInterviewPlan {
  const answers = factAnswers(input.factsText);
  const concrete = labelsWhere(answers, answerIsConcrete);
  const substantive = labelsWhere(answers, answerIsSubstantive);
  const evidenceLines = (input.evidenceText ?? "")
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const criteria = (input.criteria ?? [])
    .map((item) => ({
      ...item,
      criterion: item.criterion.trim(),
      ...(item.reviewerInstructions?.trim()
        ? { reviewerInstructions: item.reviewerInstructions.trim() }
        : {}),
    }))
    .filter((item) => item.criterion.length > 0);
  const gate = starkEligibilityGate(input);
  const withGate = (plan: StarkInterviewPlan): StarkInterviewPlan => {
    const question = gate.question;
    if (gate.open || !question) return plan;
    if (plan.questions.some((item) => item.id === question.id)) return plan;
    return { ...plan, questions: [publicQuestionFor(question), ...plan.questions] };
  };

  const scored = scoreQuestions(input.track, criteria);
  // An offered choice answer is a real answer for that question. "Not sure"
  // still never counts, and a free-text metric is never demanded for a pick.
  for (const item of scored) {
    if (item.question.kind !== "choice" || !item.question.choices?.length) continue;
    const answer = answers.get(item.question.label.toLowerCase());
    const picked = item.question.choices.find(
      (choice) => choice.toLowerCase() === answer?.toLowerCase(),
    );
    if (!picked || /^not sure$/iu.test(picked)) continue;
    const label = item.question.label.toLowerCase();
    concrete.add(label);
    substantive.add(label);
  }
  const uniqueCriteria = criteria.filter((criterion, index, all) => {
    const key = starkCriterionKey(criterion.criterion);
    return all.findIndex((item) => starkCriterionKey(item.criterion) === key) === index;
  });
  // A saved bank answer proves a criterion only when the question itself
  // speaks to it, or when it is the top matched question and nothing closer
  // exists. A partner letter must not close a community-need criterion.
  const coveredByBank = new Set<string>();
  for (const criterion of uniqueCriteria) {
    const key = starkCriterionKey(criterion.criterion);
    const matched = scored.filter((item) =>
      item.matched.some((match) => starkCriterionKey(match.criterion) === key),
    );
    if (!matched.length) continue;
    const textMatched = matched.filter((item) =>
      questionTextSharesCriterion(item.question, criterion),
    );
    const pool = textMatched.length
      ? textMatched
      : [
          [...matched].sort(
            (left, right) => right.score - left.score || left.index - right.index,
          )[0]!,
        ];
    if (pool.some((item) => concrete.has(item.question.label.toLowerCase()))) {
      coveredByBank.add(key);
    }
  }
  const highWeight = uniqueCriteria
    .filter(criterionIsHighWeight)
    .sort((left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0));

  // Weighted rubrics focus on high-weight criteria. When no criterion reaches
  // that line, every published criterion is in focus.
  const focus = highWeight.length
    ? highWeight
    : [...uniqueCriteria].sort(
        (left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0),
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
      .filter((question) => concrete.has(question.label.toLowerCase()))
      .flatMap((question) =>
        question.matchedCriteria.map((item) => starkCriterionKey(item.criterion)),
      ),
  );
  const coveredByEvidence = new Set(
    uniqueCriteria
      .filter((criterion) => evidenceCoversCriterion(criterion, evidenceLines))
      .map((criterion) => starkCriterionKey(criterion.criterion)),
  );
  const covered = (criterion: StarkCriterion) => {
    const key = starkCriterionKey(criterion.criterion);
    return (
      coveredByBank.has(key) ||
      directAnswered.has(key) ||
      coveredByEvidence.has(key)
    );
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
    const answeredKeys = (labels: Set<string>) => new Set([...labels].map(normalizeQuestion));
    const concreteQuestionKeys = answeredKeys(concrete);
    const substantiveQuestionKeys = answeredKeys(substantive);
    const promptAnswered = (
      label: string,
      question: string,
      highWeightMatch: boolean,
    ): boolean => {
      const labels = highWeightMatch ? concrete : substantive;
      const keys = highWeightMatch ? concreteQuestionKeys : substantiveQuestionKeys;
      if (labels.has(label.toLowerCase())) return true;
      const wanted = normalizeQuestion(question);
      if (!wanted) return false;
      if (keys.has(wanted)) return true;
      return [...keys].some(
        (key) =>
          key.length >= 20 && (wanted.startsWith(key) || key.startsWith(wanted.slice(0, 80))),
      );
    };
    const allPromptQuestions: StarkQuestion[] = funderPrompts.map((prompt) => {
      const matched = [...(matchesByPrompt.get(prompt.index) ?? [])].sort(
        (left, right) => (right.weightPercent ?? 0) - (left.weightPercent ?? 0),
      );
      const reviewerInstructions = reviewerInstructionsFor(matched);
      return {
        id: `funder-prompt-${prompt.index + 1}`,
        label: `Funder question ${prompt.index + 1}`,
        question: prompt.question.trim(),
        help: "Answer this exact funder question. Stark will use your answer in the draft.",
        placeholder: "Type the facts that answer this funder question.",
        kind: "text" as const,
        why: "The funder asks this exact question. A clear answer helps your score.",
        proof: "detail" as const,
        matchedCriteria: matched,
        ...(reviewerInstructions ? { reviewerInstructions } : {}),
        ...(prompt.maxWords === undefined ? {} : { maxWords: prompt.maxWords }),
        ...(prompt.maxCharacters === undefined ? {} : { maxCharacters: prompt.maxCharacters }),
      };
    });
    const promptHasHighWeight = (question: StarkQuestion): boolean =>
      question.matchedCriteria.some((criterion) => criterionIsHighWeight(criterion));
    const promptQuestions = allPromptQuestions.filter(
      (question) =>
        !promptAnswered(question.label, question.question, promptHasHighWeight(question)),
    );
    const promptCovered = new Set(
      allPromptQuestions
        .filter((question) =>
          promptAnswered(question.label, question.question, promptHasHighWeight(question)),
        )
        .flatMap((question) =>
          question.matchedCriteria.map((criterion) => starkCriterionKey(criterion.criterion)),
        ),
    );
    const matchedByPrompt = new Set(
      allPromptQuestions.flatMap((question) =>
        question.matchedCriteria.map((criterion) => starkCriterionKey(criterion.criterion)),
      ),
    );
    const openFocus = focus.filter((criterion) => {
      const key = starkCriterionKey(criterion.criterion);
      return !promptCovered.has(key) && !covered(criterion);
    });
    const directQuestions = openFocus
      .filter((criterion) => !matchedByPrompt.has(starkCriterionKey(criterion.criterion)))
      .map((criterion) => directByKey.get(starkCriterionKey(criterion.criterion)))
      .filter((question): question is StarkQuestion => Boolean(question));
    return withGate({
      questions: [...promptQuestions, ...directQuestions],
      highWeight,
      unaskable: [],
    });
  }

  if (!uniqueCriteria.length) {
    return withGate({
      questions: scored
        .filter((item) => !substantive.has(item.question.label.toLowerCase()))
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .slice(0, 3)
        .map(publicQuestion),
      highWeight: [],
      unaskable: [],
    });
  }
  const unanswered = scored.filter(
    (item) => !concrete.has(item.question.label.toLowerCase()),
  );

  const open = new Set(
    focus
      .filter((criterion) => !covered(criterion))
      .map((criterion) => starkCriterionKey(criterion.criterion)),
  );
  const askableKeys = new Set(
    focus
      .filter((criterion) =>
        unanswered.some((item) =>
          item.matched.some(
            (match) =>
              starkCriterionKey(match.criterion) === starkCriterionKey(criterion.criterion),
          ),
        ),
      )
      .map((criterion) => starkCriterionKey(criterion.criterion)),
  );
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

  return withGate({ questions: [...bankQuestions, ...directQuestions], highWeight, unaskable: [] });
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
  evidenceText?: string | undefined;
}): StarkQuestion[] {
  return starkInterviewPlan(input).questions;
}

/**
 * A plain-language nudge when an answer is too vague for a reviewer to check.
 * It never blocks the founder from saving what they know.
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
