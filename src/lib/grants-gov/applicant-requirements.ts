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

const NO_REQUIREMENTS: GrantApplicantRequirements = {
  citizenship: null,
  ageMin: null,
  ageMax: null,
};

const CITIZENSHIP_SIGNAL =
  /\b(u\.?\s?s\.?\s?citizens?|u\.?\s?s\.?\s?citizenship|permanent residents?|green cards?|lawful permanent residents?)\b/i;
const CITIZEN_OR_PR =
  /\b(citizens?[^.]{0,80}(or|and)[^.]{0,60}(permanent residents?|green cards?)|(permanent residents?|green cards?)[^.]{0,60}(or|and)[^.]{0,40}citizens?)\b/i;
const CITIZEN_ONLY =
  /\b(u\.?\s?s\.?\s?citizens?\s+only|only\s+(u\.?\s?s\.?\s?)?citizens?|must\s+be\s+(a\s+)?(u\.?\s?s\.?\s?)?citizens?)\b/i;

const AGE_RANGE = /\b(?:ages?|aged)\s*(\d{1,2})\s*(?:-|to|through|–)\s*(\d{1,2})\b/i;
const AGE_MIN =
  /\b(?:at least|minimum(?: age)?(?: of)?|must be(?:\s+at least)?|aged?|older than)\s*(\d{1,2})\b(?:\s*(?:years|yrs))?/i;
/** "18+" and "18 years or older" spell the same floor without a leading verb. */
const AGE_PLUS =
  /\b(\d{1,2})\s*(?:\+\b(?!\s*(?:employees?|staff|workers?|people|months?|acres?|full[- ]time))|(?:years?|yrs?)?\s*(?:of age\s*)?or\s+(?:older|over)\b)/i;
const AGE_MAX =
  /\b(?:under|younger than|no older than|up to)\s*(?:the\s+age\s+of\s*)?(\d{1,2})\b(?:\s*(?:years|yrs))?(?:\s*(?:of age|old))?/i;

/**
 * "Serves youth ages 14-24" is a rule about who the program helps, not about
 * who may apply. When a sentence talks about the people served, its age range is
 * a participant rule and must never become an applicant requirement.
 */
const PARTICIPANT_CONTEXT =
  /\b(participants?|youths?|students?|children|child|clients?|beneficiar(?:y|ies)|residents?|attendees?|trainees?|enrollees?|campers?|learners?|minors|serv(?:e|es|ing|ed)|household members?|employees? (?:hired|served)|program members?)\b/i;

/** The sentence has to name the applicant side before its age can bind them. */
const APPLICANT_CONTEXT =
  /\b(applicants?|eligible (?:entity|entities|applicant|applicants|organizations?)|founders?|owners?|entrepreneurs?|organizations?|business(?:es)?|must be|be at least|minimum age|age limit)\b/i;

function sentences(value: string): string[] {
  return value
    .split(/(?<=[.;!?])\s+|\n+/u)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Reads an age rule only from a sentence that is about the applicant. A
 * participant ages sentence is skipped outright, and a bare "ages 18-24" with no
 * subject is ignored rather than guessed at.
 */
function scanAge(value: string): { ageMin: number | null; ageMax: number | null } {
  for (const sentence of sentences(value)) {
    if (
      !AGE_RANGE.test(sentence) &&
      !AGE_MIN.test(sentence) &&
      !AGE_MAX.test(sentence) &&
      !AGE_PLUS.test(sentence)
    ) {
      continue;
    }
    if (PARTICIPANT_CONTEXT.test(sentence)) continue;
    if (!APPLICANT_CONTEXT.test(sentence)) continue;
    const ageClue =
      /\b(?:ages?|aged|years?\s+(?:of\s+age|old)|years?\s+or\s+(?:older|over|younger)|months?\s+of\s+age)\b|\b\d{1,2}\s*\+/iu;
    const personRule =
      /\b(?:applicants?|founders?|owners?|entrepreneurs?|individuals?)\b[^.]{0,40}\b(?:must be|shall be|be at least|minimum age|at least)\b/iu;
    const range = AGE_RANGE.exec(sentence);
    if (!range) {
      const clue = ageClue.test(sentence) || personRule.test(sentence);
      if (!clue) continue;
      // "Businesses under 25 years old" is business tenure, not the owner's age.
      const namesBusiness =
        /\b(?:business(?:es)?|compan(?:y|ies)|organizations?|entities)\b/iu.test(sentence);
      const namesPerson =
        /\b(?:applicants?|founders?|owners?|entrepreneurs?|individuals?)\b/iu.test(sentence);
      if (namesBusiness && !namesPerson && !/\b(?:ages?|aged|of\s+age)\b/iu.test(sentence)) {
        continue;
      }
    }

    let ageMin: number | null = null;
    let ageMax: number | null = null;
    if (range) {
      ageMin = Number(range[1]);
      ageMax = Number(range[2]);
    } else {
      const minimum = AGE_MIN.exec(sentence);
      const plus = AGE_PLUS.exec(sentence);
      if (minimum) ageMin = Number(minimum[1]);
      else if (plus) ageMin = Number(plus[1]);
      const maximum = AGE_MAX.exec(sentence);
      if (maximum) ageMax = Number(maximum[1]);
    }
    // Only ages that can plausibly be an applicant age are requirements.
    if (ageMin !== null && (ageMin < 14 || ageMin > 80)) ageMin = null;
    if (ageMax !== null && (ageMax < 14 || ageMax > 80)) ageMax = null;
    if (ageMin !== null || ageMax !== null) return { ageMin, ageMax };
  }
  return { ageMin: null, ageMax: null };
}

export function detectApplicantRequirements(
  text: string | null | undefined,
): GrantApplicantRequirements {
  const value = text ?? "";
  if (!value.trim()) return NO_REQUIREMENTS;

  let citizenship: GrantApplicantRequirements["citizenship"] = null;
  if (CITIZENSHIP_SIGNAL.test(value)) {
    if (CITIZEN_OR_PR.test(value)) citizenship = "us_citizen_or_pr";
    else if (CITIZEN_ONLY.test(value)) citizenship = "us_citizen";
    else citizenship = "us_citizen";
  }

  const { ageMin, ageMax } = scanAge(value);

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
      warnings.push(
        "This listing states a U.S. citizenship requirement; the profile does not say. Confirm on the official notice.",
      );
    } else if (facts.citizenship !== "us_citizen") {
      warnings.push(
        `Requires U.S. citizenship; the profile says ${CITIZENSHIP_LABEL[facts.citizenship]}. Confirm on the official notice.`,
      );
    }
  } else if (requirements.citizenship === "us_citizen_or_pr") {
    if (!facts.citizenship) {
      warnings.push(
        "This listing requires U.S. citizenship or permanent residency; the profile does not say.",
      );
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

/** The inclusive age range a quiz band answer covers, or null when unanswered. */
export function ageRangeForBand(
  band: string | null | undefined,
): { minYears: number; maxYears: number } | null {
  return AGE_BANDS[String(band ?? "")] ?? null;
}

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
