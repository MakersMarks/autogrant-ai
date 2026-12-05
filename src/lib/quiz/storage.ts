import type { QuizAnswers } from "./types";

/**
 * Quiz answers and derived notes live in localStorage so returning to the
 * wizard does not re-ask what was already answered, and the drafting studio can
 * state the same self-reported facts without a schema change.
 *
 * They are scoped to the signed-in account: two applicants sharing a browser
 * must never inherit each other's answers.
 */
const ANSWERS_KEY = "autogrant.quizAnswers";
const NOTES_KEY = "autogrant.quizNotes";

let scope: string | null = null;

/** The exact keys used for one account, so callers and tests can name them. */
export function quizStorageKeys(userId: string) {
  return {
    answers: `${ANSWERS_KEY}:${userId}`,
    notes: `${NOTES_KEY}:${userId}`,
  };
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Binds quiz storage to the signed-in account. `null` means signed out: nothing
 * is read or written, so a shared browser cannot show the last user's answers.
 */
export function scopeQuizStorage(userId: string | null | undefined) {
  const next = (userId ?? "").trim() || null;
  if (next === scope) return;
  scope = next;
  const store = storage();
  if (!store || !next) return;
  // Answers saved before this scoping existed have no owner. Adopting them
  // would hand one applicant's answers to whoever signs in next, so drop them.
  for (const legacy of [ANSWERS_KEY, NOTES_KEY]) {
    try {
      store.removeItem(legacy);
    } catch {
      // A blocked store must not break sign-in.
    }
  }
}

function read(base: string): string | null {
  const store = storage();
  if (!store || !scope) return null;
  try {
    return store.getItem(`${base}:${scope}`);
  } catch {
    return null;
  }
}

function write(base: string, value: string) {
  const store = storage();
  if (!store || !scope) return;
  try {
    store.setItem(`${base}:${scope}`, value);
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
