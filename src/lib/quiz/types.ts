/**
 * Types for the adaptive grant-eligibility quiz.
 *
 * The quiz is a bank of questions, not a fixed form: a question appears only
 * when the answers before it make it relevant (`showIf`), so an applicant is
 * asked about 25 of them instead of all 100. Answers are kept as plain JSON so
 * they can live in localStorage or a profile metadata field without a schema
 * change.
 */

export type QuizSection = "business" | "identity" | "justice" | "capital" | "evidence" | "fit";

export type QuizAnswer = string | number | boolean | string[];

/** Answers keyed by question id. A missing key means "not asked yet". */
export type QuizAnswers = Record<string, QuizAnswer | undefined>;

export type QuizOption = {
  value: string;
  label: string;
  /** Matching tags this choice implies (see canonicalDemographicTag in grants-gov/rules). */
  tags?: string[];
};

export type QuizQuestion = {
  id: string;
  section: QuizSection;
  prompt: string;
  /** One sentence in plain language, shown under the prompt. */
  help?: string;
  kind: "single" | "multi" | "number" | "text" | "boolean";
  options?: QuizOption[];
  /** Only ids that appear earlier in the bank may be referenced. */
  showIf?: (answers: QuizAnswers) => boolean;
  /**
   * The ids `showIf` reads. Keeping them declared lets a test prove every
   * branch points at a real, earlier question instead of silently never firing.
   */
  dependsOn?: readonly string[];
  /** Lower number is asked first. Assigned by position in the bank. */
  priority: number;
  maxSelections?: number;
};
