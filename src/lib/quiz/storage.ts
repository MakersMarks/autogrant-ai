import type { QuizAnswers } from "./types";

/**
 * Quiz answers and derived notes live in localStorage so returning to the
 * wizard does not re-ask what was already answered, and the drafting studio can
 * state the same self-reported facts without a schema change.
 */
const ANSWERS_KEY = "autogrant.quizAnswers";
const NOTES_KEY = "autogrant.quizNotes";

function read(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A blocked or full store must not break onboarding.
  }
}

export function loadQuizAnswers(): QuizAnswers {
  const raw = read(ANSWERS_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as QuizAnswers;
  } catch {
    return {};
  }
}

export function saveQuizAnswers(answers: QuizAnswers) {
  write(ANSWERS_KEY, JSON.stringify(answers));
}

export function loadQuizNotes(): string[] {
  const raw = read(NOTES_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function saveQuizNotes(notes: string[]) {
  write(NOTES_KEY, JSON.stringify(notes));
}
