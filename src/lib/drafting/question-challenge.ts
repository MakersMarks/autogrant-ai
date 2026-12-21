import { HAS_NUMBER_WORD } from "./number-words";

/**
 * The second question Stark asks when an answer sounds complete but cannot be
 * checked. A grant reviewer looks for a source, a number, a date or a signed
 * document. This check names the one thing the answer lacks, in plain words.
 *
 * It is deterministic. The founder can still keep the answer, but a vague
 * answer is not counted as proof for a high-weight rubric criterion.
 */

export type AnswerChallenge = {
  kind: "source" | "proof" | "number" | "commitment" | "vague";
  /** The follow-up question, written as Stark would say it. */
  ask: string;
};

const UNNAMED_SOURCE =
  /\b(?:studies|research|data|reports?|statistics)\s+(?:show|shows|suggest|suggests|prove|proves|say|says|found|finds|report|reports|estimate|estimates)\b|\ba\s+(?:(?:new|recent|national|independent)\s+)?(?:\d{4}\s+)?(?:study|survey|report|analysis)\s+(?:found|finds|shows|reports|estimates|says)\b|\beveryone knows\b|\bexperts?\s+(?:say|agree|recommend)\b|\bindustry[- ]standard\b/iu;

const SUPERLATIVE =
  /\b(?:best|only|first|largest|leading|world[- ]class|unmatched|unique|number one)\b/iu;

/** A comparison or a published source is proof; a count or a year is not. */
const SUPERLATIVE_PROOF =
  /\b(?:out of|one of|ranked|compared|survey|study|report|counted|registry|state data|per the)\b/iu;

const NEED_WORD = /\b(?:need|needs|problem|shortage|gap|lack|waitlist|crisis|demand)\b/iu;

/** A need for staff or equipment is a budget question, not a population count. */
const STAFFING_NEED =
  /\bneed(?:s|ed)?\s+(?:to\s+)?(?:hire|add|buy|purchase|build|renovate|lease|rent|expand|replace)\b|\bneed(?:s|ed)?\s+(?:more|another|a|an)\s+(?:staff|teacher|employee|person|room|office|van|car|oven|machine)\b/iu;

/** Only a need about people asks for a local count. */
const POPULATION_NEED =
  /\b(?:families|children|infants?|toddlers?|parents|residents|community|households|patients|students|clients|people|neighborhood|county|city|town|region)\b/iu;

/** A building or equipment need is a cost, not a population count. */
const CAPITAL_NEED =
  /\b(?:roof|building|equipment|kitchen|van|oven|machine|renovation|furniture|lease|facility|office|vehicle)\b/iu;

const PARTNER_WORD = /\b(?:partner|partnership|supported by|commitment|letter of support)\b/iu;

// A letter is not proof that it is signed or dated, so it is not listed here.
const PARTNER_PROOF =
  /\b(?:signed|agreement|MOU|contract|dated|in discussion|not yet|awaiting)\b/iu;

/** Quality words a reviewer cannot score without a measure. */
const VAGUE_QUALITY =
  /\b(?:top[- ]tier|best[- ]in[- ]class|world[- ]class|high[- ]quality|highest quality|excellent|outstanding|superior|exceptional|award[- ]winning|state[- ]of[- ]the[- ]art|cutting[- ]edge|industry[- ]leading|first[- ]rate|premier|unparalleled|stellar|amazing|incredible|fantastic|passionate|dedicated|hard[- ]working|committed|motivated|talented|innovative|revolutionary|game[- ]changing|second to none|premium quality|successful|very successful|highly successful|extensive experience|strong (?:track record|experience|results?)|proven (?:track record|results?|success)|track record of success|highly qualified|well[- ]established|wide range|broad range|comprehensive|robust|high (?:retention|satisfaction|demand|growth|quality|standards?|ratings?|returns?))\b/iu;

/** Quantity words with no number or source behind them. */
const VAGUE_QUANTITY =
  /\b(?:many|a lot(?: of)?|lots? of|tons? of|plenty of|several|numerous|countless|a great deal|substantial(?:ly)?|significant(?:ly)?|vast majority|the vast majority|various|a variety of|a wide range of|a broad range of|multiple|most (?:of )?(?:our )?(?:customers|clients|people|families|residents|businesses|students))\b/iu;

/** A named partner, institution or place, but not title-case fluff. */
function hasNamedEntity(text: string): boolean {
  if (
    /\b(?:with|from|by|through|partnered with|partnered by)\s+(?:the\s+)?[A-Z][A-Za-z]+(?:\s+(?:of\s+)?[A-Z][A-Za-z]+)*/u.test(
      text,
    )
  ) {
    return true;
  }
  const words = text.split(/\s+/u).filter(Boolean);
  const titleCase = words.length >= 3 && words.slice(1).every((word) => /^[A-Z]/u.test(word));
  if (titleCase) return false;
  if (/\b[A-Z][A-Za-z0-9&.'-]+(?:\s+[A-Z][A-Za-z0-9&.'-]+)+\b/u.test(text)) return true;
  return /\b(?:University|College|Clinic|Hospital|Foundation|Bank|Council|Agency|Association|Institute|Society|Cooperative|District|County)\b/u.test(
    text,
  );
}

/** A number, a date, a signed document or a named partner makes a claim checkable. */
export function hasConcreteDetail(text: string): boolean {
  return (
    /\d/u.test(text) ||
    /\b(?:signed|agreement|contract|policy|licen[cs]e|receipt|invoice|registry|per the)\b/iu.test(text) ||
    // Case-sensitive full month names, so the verb "may" is not a date.
    /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/u.test(
      text,
    ) ||
    hasNamedEntity(text)
  );
}

export function challengeAnswer(answer: string): AnswerChallenge | null {
  const clean = answer.replace(/\s+/gu, " ").trim();
  // A short answer is handled by the vagueness check, not this one.
  if (clean.length < 12) return null;

  const ownData =
    /\b(?:our|my)\s+(?:data|records|counts|numbers)\b|\bwe\s+(?:counted|tracked|measured)\b/iu.test(
      clean,
    );
  if (UNNAMED_SOURCE.test(clean) && !ownData) {
    return {
      kind: "source",
      ask: "Name the study or the place that publishes the number. A reviewer checks the source, not the claim.",
    };
  }

  // "The only provider, and 41 families use us" is still an unproven comparison.
  if (SUPERLATIVE.test(clean) && !SUPERLATIVE_PROOF.test(clean)) {
    return {
      kind: "proof",
      ask: "What proves that? Give a date, a count, or the document a reviewer can open.",
    };
  }

  if (
    NEED_WORD.test(clean) &&
    POPULATION_NEED.test(clean) &&
    !STAFFING_NEED.test(clean) &&
    !CAPITAL_NEED.test(clean) &&
    !HAS_NUMBER_WORD.test(clean)
  ) {
    return {
      kind: "number",
      ask: "Add the local count and who publishes it. One real number is stronger than a description of the problem.",
    };
  }

  if (PARTNER_WORD.test(clean) && !PARTNER_PROOF.test(clean)) {
    return {
      kind: "commitment",
      ask: 'Is it signed? If not, write "in discussion", so the draft does not claim a commitment you do not have.',
    };
  }

  const vagueClaim = VAGUE_QUALITY.test(clean) || VAGUE_QUANTITY.test(clean);
  if (vagueClaim && !hasConcreteDetail(clean)) {
    return {
      kind: "vague",
      ask: "Reviewers score metrics, not adjectives. Give a number, a named partner, or a dated milestone.",
    };
  }

  return null;
}
