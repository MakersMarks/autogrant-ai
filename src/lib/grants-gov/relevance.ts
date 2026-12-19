/**
 * Topical relevance between what the applicant does and what a listing funds.
 *
 * Fit scores answer "can this applicant legally apply"; they say nothing about
 * whether the money is for their kind of work, which is why marine-science and
 * medical-research NOFOs used to sit beside software programs at the same
 * score. This is a deliberately small, explainable keyword match over the
 * applicant's own words, not a model call.
 */

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "your",
  "their",
  "have",
  "will",
  "would",
  "about",
  "other",
  "more",
  "than",
  "them",
  "they",
  "what",
  "when",
  "where",
  "which",
  "while",
  "also",
  "some",
  "such",
  "each",
  "over",
  "under",
  "small",
  "business",
  "businesses",
  "funding",
  "grant",
  "grants",
  "project",
  "program",
  "programs",
  "company",
  "credit",
  "credits",
  "costs",
  "cost",
  // Common words in a founder's own business story. They describe the person,
  // not the work, so they must not rank a grant.
  "are",
  "was",
  "were",
  "been",
  "being",
  "has",
  "had",
  "does",
  "did",
  "doing",
  "not",
  "but",
  "all",
  "any",
  "can",
  "could",
  "should",
  "may",
  "might",
  "must",
  "our",
  "you",
  "she",
  "her",
  "his",
  "him",
  "its",
  "who",
  "how",
  "why",
  "out",
  "off",
  "too",
  "very",
  "one",
  "two",
  "many",
  "much",
  "every",
  "like",
  "just",
  "know",
  "because",
  "since",
  "before",
  "after",
  "get",
  "got",
  "time",
  "times",
  "people",
  "used",
  "using",
  "years",
  "year",
  "customer",
  "customers",
  "want",
  "wants",
  "wanted",
  "need",
  "needs",
  "told",
  "license",
  "college",
  "start",
  "started",
  "starting",
  "help",
  "work",
  "working",
  "works",
  "make",
  "making",
  "money",
  "buy",
  "buying",
  "pay",
  "open",
  "opened",
  "opening",
  "own",
  "owner",
]);

/** Words funders use for the same work, so the feed can connect them. */
const SYNONYMS: Record<string, string[]> = {
  software: [
    "software",
    "saas",
    "application",
    "platform",
    "digital",
    "technology",
    "computing",
    "sbir",
    "sttr",
    "commercialization",
  ],
  saas: ["saas", "software", "platform", "cloud", "subscription", "sbir", "commercialization"],
  technology: ["technology", "technologies", "tech", "innovation", "digital", "software"],
  ai: ["artificial intelligence", "machine learning", "ai", "data"],
  app: ["application", "software", "mobile", "platform"],
  cyber: ["cybersecurity", "cyber", "security", "information"],
  data: ["data", "analytics", "information", "database", "ai"],
  // Trade words a founder uses in plain speech, so a story about fixing cars
  // finds a program that calls the work automotive or garage repair.
  mechanic: [
    "auto",
    "automotive",
    "car",
    "truck",
    "vehicle",
    "repair",
    "garage",
    "diesel",
    "engine",
  ],
  mechanics: ["mechanic", "auto", "automotive", "car", "truck", "vehicle", "repair", "garage"],
  car: ["cars", "auto", "automotive", "vehicle", "truck", "repair", "mechanic", "garage"],
  cars: ["car", "auto", "automotive", "vehicle", "truck", "repair", "mechanic", "garage"],
  truck: ["trucks", "auto", "automotive", "vehicle", "diesel", "repair", "mechanic"],
  trucks: ["truck", "auto", "automotive", "vehicle", "diesel", "repair", "mechanic"],
  garage: ["auto", "automotive", "mechanic", "repair", "car", "vehicle"],
  diesel: ["engine", "truck", "mechanic", "auto", "automotive", "repair"],
  engine: ["engines", "diesel", "mechanic", "auto", "automotive", "repair"],
  engines: ["engine", "diesel", "mechanic", "auto", "automotive", "repair"],
  repair: ["mechanic", "auto", "automotive", "garage"],
};

/** Funders' own words for the program a software company actually uses. */
const STRONG_SYNONYMS = new Set(["sbir", "sttr", "commercialization", "innovation"]);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+\s]/g, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
}

/** The applicant's words, expanded with funder synonyms, deduplicated. */
export function relevanceKeywords(profileText: string): string[] {
  const base = tokens(profileText);
  const expanded = new Set<string>(base);
  for (const word of base) {
    for (const synonym of SYNONYMS[word] ?? []) expanded.add(synonym);
  }
  return [...expanded];
}

export type RelevanceTarget = {
  title: string;
  categories?: readonly string[] | null;
  naicsCodes?: readonly string[] | null;
  description?: string | null;
};

/**
 * 0 means nothing in common, 1 means the title itself names the applicant's
 * work. Categories and description only support the title; they cannot carry a
 * listing on their own, so a random word in a long summary cannot rank it.
 */
export function topicalRelevance(target: RelevanceTarget, profileText: string): number {
  const own = tokens(profileText);
  if (own.length === 0) return 0;
  const synonyms = relevanceKeywords(profileText).filter((word) => !own.includes(word));

  const title = target.title.toLowerCase();
  const categories = (target.categories ?? []).join(" ").toLowerCase();
  const naics = (target.naicsCodes ?? []).join(" ").toLowerCase();
  const description = (target.description ?? "").toLowerCase();

  let titleHits = 0;
  let supportHits = 0;
  for (const keyword of own) {
    if (title.includes(keyword)) titleHits += 1;
    if (categories.includes(keyword) || naics.includes(keyword)) supportHits += 1;
    else if (description.includes(keyword)) supportHits += 1;
  }

  // A funder synonym ("technology" for a software company) is a hint, not a
  // match: on its own it must not lift a disability-services NOFO above a
  // program that names the applicant's actual work. Program words such as SBIR
  // or commercialization are the exception — those are the instruments a
  // software company applies through.
  let strongSynonymHits = 0;
  let synonymTitleHits = 0;
  for (const keyword of synonyms) {
    if (!title.includes(keyword)) continue;
    if (STRONG_SYNONYMS.has(keyword)) strongSynonymHits += 1;
    else synonymTitleHits += 1;
  }

  const score =
    titleHits * 0.34 +
    Math.min(strongSynonymHits, 1) * 0.34 +
    Math.min(synonymTitleHits, 1) * 0.12 +
    Math.min(supportHits, 3) * 0.11;
  return Math.min(1, Math.round(score * 100) / 100);
}

/** "FY 2011 …" or "… FY12" titles are closed cycles, not current matches. */
export function listingYear(title: string): number | null {
  const match = /\bFY\s?'?(\d{2}|\d{4})\b/i.exec(title);
  if (!match) return null;
  const raw = match[1] ?? "";
  const year = raw.length === 2 ? 2000 + Number(raw) : Number(raw);
  return year >= 1990 && year <= 2100 ? year : null;
}

export function isStaleListing(title: string, now = new Date()): boolean {
  const year = listingYear(title);
  return year !== null && year <= now.getFullYear() - 4;
}

/** Three buckets keep ranking stable: strong topical match, some, none. */
export function relevanceBucket(score: number): 0 | 1 | 2 {
  if (score >= 0.34) return 2;
  if (score > 0) return 1;
  return 0;
}

/**
 * Orders grants by topical relevance first, then the existing fit score, then
 * the nearest deadline. Eligibility filtering happens before this runs.
 */
export function rankByTopicalRelevance<T>(
  grants: readonly T[],
  options: {
    profileText: string;
    /** Extra words from the founder's own story. They rank after the saved industry. */
    storyText?: string;
    target: (grant: T) => RelevanceTarget;
    fitScore?: (grant: T) => number | undefined;
    daysLeft?: (grant: T) => number | null | undefined;
    /** True when repeated founder feedback says this grant is a poor fit. */
    demoted?: (grant: T) => boolean;
  },
): T[] {
  const story = options.storyText?.trim() ?? "";
  const combinedText = story
    ? [options.profileText.trim(), story].filter(Boolean).join(" ")
    : options.profileText;
  const hasStory = combinedText !== options.profileText;
  const relevance = new Map<T, number>();
  const industryRelevance = new Map<T, number>();
  const stale = new Map<T, boolean>();
  const demoted = new Map<T, boolean>();
  for (const grant of grants) {
    const target = options.target(grant);
    relevance.set(grant, topicalRelevance(target, combinedText));
    if (hasStory) industryRelevance.set(grant, topicalRelevance(target, options.profileText));
    stale.set(grant, isStaleListing(target.title));
    demoted.set(grant, options.demoted?.(grant) === true);
  }
  return [...grants].sort((a, b) => {
    // A closed FY2011 cycle is never a better match than a live one.
    if (stale.get(a) !== stale.get(b)) return stale.get(a) ? 1 : -1;
    // The saved industry stays primary. Story words only break ties inside the
    // same industry bucket, so they help find grants without outranking the trade.
    if (hasStory) {
      const industryDiff =
        relevanceBucket(industryRelevance.get(b) ?? 0) -
        relevanceBucket(industryRelevance.get(a) ?? 0);
      if (industryDiff !== 0) return industryDiff;
    }
    const bucketDiff =
      relevanceBucket(relevance.get(b) ?? 0) - relevanceBucket(relevance.get(a) ?? 0);
    if (bucketDiff !== 0) return bucketDiff;
    // A grant that many founders in the same sector marked as a poor fit moves
    // below better-fit grants in the same relevance bucket. It stays visible.
    const demotedDiff = Number(demoted.get(a) ?? false) - Number(demoted.get(b) ?? false);
    if (demotedDiff !== 0) return demotedDiff;
    const fitDiff = (options.fitScore?.(b) ?? 0) - (options.fitScore?.(a) ?? 0);
    if (fitDiff !== 0) return fitDiff;
    return (options.daysLeft?.(a) ?? 9999) - (options.daysLeft?.(b) ?? 9999);
  });
}
