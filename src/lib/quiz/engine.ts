import { questions } from "./question-bank";
import type { QuizAnswer, QuizAnswers, QuizQuestion } from "./types";

/** A sitting stops at this many answers. The founder can ask for more. */
export const MAX_QUESTIONS = 15;

/** The extra answers one "Answer more questions" choice adds. */
export const MORE_QUESTIONS = 10;

export function isAnswered(question: QuizQuestion, answers: QuizAnswers): boolean {
  const value: QuizAnswer | undefined = answers[question.id];
  if (value === undefined || value === null) return false;
  switch (question.kind) {
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "multi":
      return Array.isArray(value) && value.length > 0;
    case "single":
    case "text":
      return typeof value === "string" && value.trim().length > 0;
  }
}

/** Questions whose branch condition currently holds, whether answered or not. */
export function visibleQuestions(answers: QuizAnswers): QuizQuestion[] {
  return questions.filter((question) => (question.showIf ? question.showIf(answers) : true));
}

/**
 * The next question to ask: visible, unanswered, not already asked this sitting,
 * highest priority first. Returning null means the sitting is finished.
 */
export function nextQuestion(
  answers: QuizAnswers,
  asked: readonly string[] = [],
): QuizQuestion | null {
  const alreadyAsked = new Set(asked);
  const candidates = visibleQuestions(answers)
    .filter((question) => !alreadyAsked.has(question.id) && !isAnswered(question, answers))
    .sort((a, b) => a.priority - b.priority);
  return candidates[0] ?? null;
}

/**
 * Walk the path a given applicant would be taken down. Answers not present in
 * `answers` end the walk, because the next question genuinely depends on how
 * they answer; the result is therefore a real path, not a guess.
 */
export function buildPath(answers: QuizAnswers): string[] {
  const path: string[] = [];
  const considered: QuizAnswers = {};
  for (let step = 0; step < MAX_QUESTIONS; step += 1) {
    const question = nextQuestion(considered, path);
    if (!question) break;
    path.push(question.id);
    const value = answers[question.id];
    if (value === undefined) break;
    considered[question.id] = value;
  }
  return path;
}

export function quizProgress(answers: QuizAnswers): {
  answered: number;
  visible: number;
  remaining: number;
} {
  const visible = visibleQuestions(answers);
  const answered = visible.filter((question) => isAnswered(question, answers)).length;
  return {
    answered,
    visible: visible.length,
    remaining: Math.min(MAX_QUESTIONS - answered, visible.length - answered),
  };
}
