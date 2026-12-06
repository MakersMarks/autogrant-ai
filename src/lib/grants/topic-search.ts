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

import { NAICS_SECTORS } from "../../../supabase/functions/_shared/industry-coverage.mjs";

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

/** PostgREST `ilike` terms stay plain: no spaces, quotes or wildcards. */
const SEARCHABLE_TERM = /^[a-z0-9][a-z0-9-]{2,29}$/u;

function searchable(value: string): string {
  const term = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "");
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
  const joined = texts
    .map((text) => (text ?? "").trim())
    .filter(Boolean)
    .join(" ");
  if (!joined) return { topics: [], naicsCodes: [] };

  const topics = new Set<string>();
  const naicsCodes = new Set<string>();

  for (const sector of SECTOR_TOPICS) {
    if (!sector.match.test(joined)) continue;
    for (const topic of sector.topics) {
      const term = searchable(topic);
      if (term) topics.add(term);
    }
    for (const code of sector.naics) naicsCodes.add(code);
  }

  // The applicant's own words are the best signal; keep the useful ones too.
  for (const word of joined.split(/[^a-zA-Z0-9]+/u)) {
    const term = searchable(word);
    if (term.length >= 4) topics.add(term);
  }

  return {
    topics: [...topics].slice(0, 8),
    naicsCodes: [...naicsCodes].slice(0, 5),
  };
}

export function hasIndustryTopics(topics: IndustryTopics): boolean {
  return topics.topics.length > 0 || topics.naicsCodes.length > 0;
}
