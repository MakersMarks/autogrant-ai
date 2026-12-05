import type { QuizAnswers } from "@/lib/quiz/types";

/**
 * Applicant requirements that some funders state and others do not. The app
 * reads them out of the listing text and compares them with what the applicant
 * told the quiz, so a US-citizen-only program cannot look like a clean match to
 * someone who is not a citizen, and a 25-year-old is not shown a youth program
 * as a fit without a word.
 */
export type CitizenshipStatus = "us_citizen" | "permanent_resident" | "other";

export type ApplicantFacts = {
  citizenship: CitizenshipStatus | null;
  /** Age band as an inclusive range, so no exact age is invented. */
  age: { minYears: number; maxYears: number } | null;
};

export type GrantApplicantRequirements = {
  citizenship: "us_citizen" | "us_citizen_or_pr" | null;
  ageMin: number | null;
  ageMax: number | null;
};

const NO_REQUIREMENTS: GrantApplicantRequirements = { citizenship: null, ageMin: null, ageMax: null };

const CITIZENSHIP_SIGNAL = /\b(u\.?\s?s\.?\s?citizens?|u\.?\s?s\.?\s?citizenship|permanent residents?|green cards?|lawful permanent residents?)\b/i;
const CITIZEN_OR_PR = /\b(citizens?[^.]{0,80}(or|and)[^.]{0,60}(permanent residents?|green cards?)|(permanent residents?|green cards?)[^.]{0,60}(or|and)[^.]{0,40}citizens?)\b/i;
const CITIZEN_ONLY = /\b(u\.?\s?s\.?\s?citizens?\s+only|only\s+(u\.?\s?s\.?\s?)?citizens?|must\s+be\s+(a\s+)?(u\.?\s?s\.?\s?)?citizens?)\b/i;

const AGE_RANGE = /\b(?:ages?|aged)\s*(\d{1,2})\s*(?:-|to|through|–)\s*(\d{1,2})\b/i;
const AGE_MIN = /\b(?:at least|minimum(?: age)?(?: of)?|must be|aged?|older than)\s*(\d{1,2})\b(?:\s*(?:years|yrs))?/i;
const AGE_MAX = /\b(?:under|younger than|no older than|up to)\s*(?:the\s+age\s+of\s*)?(\d{1,2})\b(?:\s*(?:years|yrs))?(?:\s*(?:of age|old))?/i;

export function detectApplicantRequirements(text: string | null | undefined): GrantApplicantRequirements {
  const value = text ?? "";
  if (!value.trim()) return NO_REQUIREMENTS;

  let citizenship: GrantApplicantRequirements["citizenship"] = null;
  if (CITIZENSHIP_SIGNAL.test(value)) {
    if (CITIZEN_OR_PR.test(value)) citizenship = "us_citizen_or_pr";
    else if (CITIZEN_ONLY.test(value)) citizenship = "us_citizen";
    else citizenship = "us_citizen";
  }

  let ageMin: number | null = null;
  let ageMax: number | null = null;
  const range = AGE_RANGE.exec(value);
  if (range) {
    ageMin = Number(range[1]);
    ageMax = Number(range[2]);
  } else {
    const minimum = AGE_MIN.exec(value);
    if (minimum) ageMin = Number(minimum[1]);
    const maximum = AGE_MAX.exec(value);
    if (maximum) ageMax = Number(maximum[1]);
  }
  // Only ages that can plausibly be an applicant age are treated as requirements.
  if (ageMin !== null && (ageMin < 14 || ageMin > 80)) ageMin = null;
  if (ageMax !== null && (ageMax < 14 || ageMax > 80)) ageMax = null;

  return { citizenship, ageMin, ageMax };
}

const CITIZENSHIP_LABEL: Record<CitizenshipStatus, string> = {
  us_citizen: "U.S. citizen",
  permanent_resident: "permanent resident",
  other: "neither a U.S. citizen nor a permanent resident",
};

export function applicantRequirementWarnings(
  requirements: GrantApplicantRequirements,
  facts: ApplicantFacts,
): string[] {
  const warnings: string[] = [];

  if (requirements.citizenship === "us_citizen") {
    if (!facts.citizenship) {
      warnings.push("This listing states a U.S. citizenship requirement; the profile does not say. Confirm on the official notice.");
    } else if (facts.citizenship !== "us_citizen") {
      warnings.push(
        `Requires U.S. citizenship; the profile says ${CITIZENSHIP_LABEL[facts.citizenship]}. Confirm on the official notice.`,
      );
    }
  } else if (requirements.citizenship === "us_citizen_or_pr") {
    if (!facts.citizenship) {
      warnings.push("This listing requires U.S. citizenship or permanent residency; the profile does not say.");
    } else if (facts.citizenship === "other") {
      warnings.push(
        "Requires U.S. citizenship or permanent residency; the profile matches neither. Confirm on the official notice.",
      );
    }
  }

  if (requirements.ageMin !== null && facts.age) {
    if (facts.age.maxYears < requirements.ageMin) {
      warnings.push(
        `Requires applicants aged ${requirements.ageMin} or older; the profile age band is younger than that.`,
      );
    }
  }
  if (requirements.ageMax !== null && facts.age) {
    if (facts.age.minYears > requirements.ageMax) {
      warnings.push(
        `Limited to applicants aged ${requirements.ageMax} or younger; the profile age band is older than that.`,
      );
    }
  }

  return warnings;
}

const AGE_BANDS: Record<string, { minYears: number; maxYears: number }> = {
  under_25: { minYears: 18, maxYears: 24 },
  "25_39": { minYears: 25, maxYears: 39 },
  "40_54": { minYears: 40, maxYears: 54 },
  "55_plus": { minYears: 55, maxYears: 120 },
};

const WORK_AUTH: Record<string, CitizenshipStatus> = {
  citizen: "us_citizen",
  permanent_resident: "permanent_resident",
  work_visa: "other",
  other: "other",
};

/** Reads only what the quiz actually asks; anything unanswered stays unknown. */
export function applicantFactsFromQuiz(answers: QuizAnswers): ApplicantFacts {
  const citizenship = WORK_AUTH[String(answers["i_work_auth"] ?? "")] ?? null;
  const age = AGE_BANDS[String(answers["i_age_band"] ?? "")] ?? null;
  return { citizenship, age };
}
