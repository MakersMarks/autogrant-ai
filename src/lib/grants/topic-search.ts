/**
 * Topic and NAICS terms for the applicant's own work.
 *
 * The directory prefilter reads at most 2,000 rows by close date, and software
 * programs sit past that line while disability-services NOFOs with earlier
 * deadlines fill the page. These terms give the same query a second, topical
 * door: ask the table for the applicant's kind of program by title and summary
 * before the row cap applies, instead of only after it.
 *
 * The term table comes from the twenty NAICS sectors in industry-coverage.mjs,
 * so every sector the quiz can name has words to search for.
 */

import {
  NAICS_SECTORS,
  sectorForIndustryCode,
} from "../../../supabase/functions/_shared/industry-coverage.mjs";
import { resolveBusinessType } from "./business-type";

export type IndustryTopics = {
  topics: string[];
  naicsCodes: string[];
};

type SectorTopics = {
  match: RegExp;
  topics: readonly string[];
  naics: readonly string[];
};

/**
 * Small and explainable on purpose. A topic is a word funders actually print in
 * a title or synopsis ("software", "manufacturing", "nutrition"); the NAICS
 * codes are the ones those same NOFOs name when they scope a sector.
 */
const SECTOR_TOPICS: readonly SectorTopics[] = NAICS_SECTORS.map((sector) => ({
  match: new RegExp(sector.matchWords.join("|"), "i"),
  topics: sector.topics,
  naics: sector.naics,
}));

/** PostgREST `ilike` terms stay plain: no quotes or wildcards. Spaces are kept so
 * an industry phrase such as "car wash" can be searched as written. */
const SEARCHABLE_TERM = /^[a-z0-9][a-z0-9 -]{2,29}$/u;

function searchable(value: string): string {
  const term = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9 -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return SEARCHABLE_TERM.test(term) ? term : "";
}

/**
 * Reads the applicant's own industry words plus the sector synonyms and NAICS
 * codes funders use. Unanswered or empty text yields nothing, so no query runs
 * for a profile that never said what it does.
 */
export function industryTopicTerms(
  ...texts: ReadonlyArray<string | null | undefined>
): IndustryTopics {
  const cleaned = texts.map((text) => (text ?? "").trim());
  const joined = cleaned.filter(Boolean).join(" ");
  if (!joined) return { topics: [], naicsCodes: [] };

  // The saved industry leads. The story and other profile text only choose the
  // sector when the industry itself does not name one, so a story about solar
  // panels cannot replace an auto repair shop's sector topics with utilities
  // and retail. The story still adds its own words below and ranks grants.
  const primary = cleaned[0] ?? "";
  const primarySectors = SECTOR_TOPICS.filter((sector) => sector.match.test(primary));
  const sectorMatches = primarySectors.length
    ? primarySectors
    : SECTOR_TOPICS.filter((sector) => sector.match.test(joined));

  const topics = new Set<string>();
  const naicsCodes = new Set<string>();

  for (const sector of sectorMatches) {
    for (const topic of sector.topics) {
      const term = searchable(topic);
      if (term) topics.add(term);
    }
    for (const code of sector.naics) naicsCodes.add(code);
  }

  // The applicant's own words, resolved against the official industry index:
  // "laundromat" becomes "coin operated laundries", which funders do print.
  const primaryBusiness = resolveBusinessType(primary);
  const business =
    primarySectors.length > 0 && primaryBusiness ? primaryBusiness : resolveBusinessType(joined);
  let resolvedCode = "";
  if (business) {
    resolvedCode = business.code;
    for (const phrase of business.phrases) {
      const term = searchable(phrase);
      if (term) topics.add(term);
    }
    // The resolved industry is the sharpest signal, so it leads the code list.
    const industryCodes = [business.code];
    const sector = sectorForIndustryCode(business.code);
    if (sector) {
      for (const topic of sector.topics.slice(0, 2)) {
        const term = searchable(topic);
        if (term) topics.add(term);
      }
      for (const code of sector.naics.slice(0, 3)) industryCodes.push(code);
    }
    for (const code of industryCodes) naicsCodes.add(code);
  }

  // The applicant's own words are the best signal; keep the useful ones too.
  for (const word of joined.split(/[^a-zA-Z0-9]+/u)) {
    const term = searchable(word);
    if (term.length >= 4) topics.add(term);
  }

  // The resolved industry code leads, because it is the specific one.
  const orderedCodes = [
    ...(resolvedCode ? [resolvedCode] : []),
    ...[...naicsCodes].filter((code) => code !== resolvedCode),
  ];

  return {
    topics: [...topics].slice(0, 8),
    naicsCodes: orderedCodes.slice(0, 6),
  };
}

export function hasIndustryTopics(topics: IndustryTopics): boolean {
  return topics.topics.length > 0 || topics.naicsCodes.length > 0;
}
