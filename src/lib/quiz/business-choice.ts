import {
  businessFor,
  businessForIndustry,
  OTHER_BUSINESS_KEY,
  type PreviewBusiness,
} from "@/lib/grants/preview-fit";

/**
 * The trade a visitor picked in the quiz, in this tab only.
 *
 * A guest types their business before they have an account. Keeping the answer
 * in session storage lets the directory show the same list in this tab, and lets
 * onboarding fill the Industry field after sign-in without one account's answer
 * leaking into another account's profile on a shared browser.
 */
const KEY = "autogrant.quizBusiness.v1";
/** The one tab-scoped sitting key for the public Smart Match quiz. */
export const SMART_QUIZ_SITTING_KEY = "autogrant.smartQuizSitting.v1";

export type QuizBusinessChoice = {
  key: string;
  description: string;
  /** The state code the visitor picked, so a reload resumes at the questions. */
  state?: string;
  /** The town the visitor typed, so local programs are judged by their town. */
  city?: string;
  /** The county the visitor typed, so county programs can match too. */
  county?: string;
};

/**
 * The trade rules for the quiz: the picked trade, or the trade in the visitor's
 * own words. An unknown pick keeps the plain small-business rule.
 */
export function quizBusiness(key: string, description = ""): PreviewBusiness {
  if (key !== OTHER_BUSINESS_KEY) return businessFor(key);
  return businessForIndustry(description);
}

/**
 * Trades that answer a work question yes by nature. These are always asked,
 * even when the trade rule hides federal research programs, because a maker or
 * a designer can still have a product the question describes.
 */
const ALWAYS_ASKED: Record<string, readonly string[]> = {
  technology_business: ["tech", "manufacturing", "creative", "professional", "ecommerce"],
  food_agriculture: ["farm", "bakery", "restaurant", "events", "manufacturing"],
};

/**
 * Questions a picked trade makes pointless.
 *
 * The trade rules already hide every program a question could open: a salon's
 * rules drop SBIR and farm programs, so asking a salon owner about software or
 * prototypes only wastes a screen. The test reads those same rules, so the
 * question comes back the moment the trade could use the answer.
 */
export function skippedIndustryQuestions(business: PreviewBusiness): Set<string> {
  const skipped = new Set<string>();
  // "any" is the unknown trade: ask everything rather than guess.
  if (business.key === "any") return skipped;
  for (const [tag, probe] of [
    ["technology_business", "sbir sttr"],
    ["food_agriculture", "agriculture farm"],
  ] as const) {
    if (ALWAYS_ASKED[tag]?.includes(business.key)) continue;
    if (business.excluded?.test(probe)) skipped.add(tag);
  }
  return skipped;
}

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
        county: (choice.county ?? "").trim().slice(0, 60),
      }),
    );
  } catch {
    // A blocked store must not break the quiz.
  }
}

/**
 * The identity tags a guest already gave in this tab. Onboarding uses them to
 * pre-fill a new account and to skip the same identity questions later.
 * It returns nothing when the saved sitting belongs to a signed-in account.
 */
export function loadGuestQuizTags(): string[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(SMART_QUIZ_SITTING_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const record = parsed as { owner?: unknown; tags?: unknown };
    if (record.owner !== "guest") return [];
    return Array.isArray(record.tags)
      ? record.tags.filter((tag): tag is string => typeof tag === "string")
      : [];
  } catch {
    return [];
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
    const { key, description, state, city, county } = parsed as {
      key?: unknown;
      description?: unknown;
      state?: unknown;
      city?: unknown;
      county?: unknown;
    };
    if (typeof key !== "string" || !key) return null;
    return {
      key,
      description: typeof description === "string" ? description.slice(0, 80) : "",
      state: typeof state === "string" ? state.slice(0, 2) : "",
      city: typeof city === "string" ? city.slice(0, 60) : "",
      county: typeof county === "string" ? county.slice(0, 60) : "",
    };
  } catch {
    return null;
  }
}
