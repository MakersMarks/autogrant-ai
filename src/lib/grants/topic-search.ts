/**
 * Topic and NAICS terms for the applicant's own work.
 *
 * The directory prefilter reads at most 2,000 rows by close date, and software
 * programs sit past that line while disability-services NOFOs with earlier
 * deadlines fill the page. These terms give the same query a second, topical
 * door: ask the table for the applicant's kind of program by title and summary
 * before the row cap applies, instead of only after it.
 */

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
const SECTOR_TOPICS: readonly SectorTopics[] = [
  {
    match: /software|saas|app\b|application|tech|digital|ai\b|artificial intelligence|data|cyber|computer|information technology/i,
    topics: ["software", "technology", "digital", "computing", "cybersecurity", "artificial intelligence"],
    naics: ["5415", "5112", "541511", "541512", "541519"],
  },
  {
    match: /food|catering|restaurant|bakery|cafe|hospitality/i,
    topics: ["food", "restaurant", "catering", "hospitality", "nutrition"],
    naics: ["722", "3118", "311811"],
  },
  {
    match: /farm|agri|agricult|ranch|producer/i,
    topics: ["agriculture", "farm", "rural", "producer", "food"],
    naics: ["111", "112"],
  },
  {
    match: /manufactur|fabricat|machin|weld|construction|trade/i,
    topics: ["manufacturing", "construction", "machining", "fabrication"],
    naics: ["31-33", "332", "333", "23"],
  },
  {
    match: /health|medical|clinic|care|wellness|therap|nursing/i,
    topics: ["health", "medical", "wellness", "care"],
    naics: ["62"],
  },
  {
    match: /transport|truck|logistic|freight|delivery|shipping/i,
    topics: ["transportation", "logistics", "freight"],
    naics: ["48-49"],
  },
  {
    match: /retail|e-?commerce|shop|store|boutique/i,
    topics: ["retail", "commerce", "small business"],
    naics: ["44-45"],
  },
  {
    match: /education|school|tutor|training|workforce|childcare|child care/i,
    topics: ["education", "training", "workforce", "youth"],
    naics: ["61", "6244"],
  },
  {
    match: /art|creative|design|media|music|film|photograph/i,
    topics: ["arts", "creative", "design", "media"],
    naics: ["71", "54"],
  },
  {
    match: /energy|climate|environment|sustain|solar|renewable/i,
    topics: ["energy", "climate", "environment", "sustainability"],
    naics: ["21", "22"],
  },
  {
    match: /nonprofit|non-profit|501\(c\)\(3\)|charit|community|social service/i,
    topics: ["community", "nonprofit", "social services", "youth"],
    naics: ["624", "813"],
  },
];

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
