import { OTHER_BUSINESS_KEY } from "@/lib/grants/preview-fit";

/**
 * The trade a visitor picked in the quiz, in this tab only.
 *
 * A guest types their business before they have an account. Keeping the answer
 * in session storage lets the directory show the same list in this tab, and lets
 * onboarding fill the Industry field after sign-in without one account's answer
 * leaking into another account's profile on a shared browser.
 */
const KEY = "autogrant.quizBusiness.v1";

export type QuizBusinessChoice = {
  key: string;
  description: string;
  /** The state code the visitor picked, so a reload resumes at the questions. */
  state?: string;
  /** The town the visitor typed, so local programs are judged by their town. */
  city?: string;
};

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveQuizBusiness(choice: QuizBusinessChoice): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(
      KEY,
      JSON.stringify({
        key: choice.key,
        description:
          choice.key === OTHER_BUSINESS_KEY ? choice.description.trim().slice(0, 80) : "",
        state: (choice.state ?? "").trim().slice(0, 2),
        city: (choice.city ?? "").trim().slice(0, 60),
      }),
    );
  } catch {
    // A blocked store must not break the quiz.
  }
}

export function loadQuizBusiness(): QuizBusinessChoice | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const { key, description, state, city } = parsed as {
      key?: unknown;
      description?: unknown;
      state?: unknown;
      city?: unknown;
    };
    if (typeof key !== "string" || !key) return null;
    return {
      key,
      description: typeof description === "string" ? description.slice(0, 80) : "",
      state: typeof state === "string" ? state.slice(0, 2) : "",
      city: typeof city === "string" ? city.slice(0, 60) : "",
    };
  } catch {
    return null;
  }
}
