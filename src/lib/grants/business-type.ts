import { NAICS_INDUSTRIES } from "../../../supabase/functions/_shared/naics-industries.mjs";

/**
 * Turn what an applicant types into the industry funders actually name.
 *
 * "I want to open a car wash" is not how a NOFO or a city program writes it —
 * they write "Car Washes" (NAICS 811192). Instead of a hand-written list of the
 * businesses we happened to think of, this scores the applicant's words against
 * all 1,701 NAICS 2022 industry titles, so any trade or shop resolves to the
 * official industry number and its wording.
 */
export type BusinessTypeMatch = {
  code: string;
  title: string;
  /** Searchable phrases from the matched title, longest first. */
  phrases: string[];
  score: number;
};

/** Words that say nothing about the industry. */
const FILLER = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "business",
  "businesses",
  "company",
  "do",
  "for",
  "from",
  "get",
  "going",
  "i",
  "im",
  "in",
  "into",
  "is",
  "it",
  "like",
  "little",
  "local",
  "my",
  "new",
  "of",
  "on",
  "open",
  "opening",
  "or",
  "our",
  "own",
  "plan",
  "planning",
  "run",
  "running",
  "small",
  "start",
  "starting",
  "the",
  "to",
  "want",
  "we",
  "with",
  "would",
]);

/**
 * Everyday names that the official title does not contain. NAICS says
 * "Coin-Operated Laundries and Drycleaners", not "laundromat"; it says "Mobile
 * Food Services", not "food truck". Synonyms rewrite into the official words so
 * the scorer has something to match.
 */
const SYNONYMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\blaundromats?\b/gu, "coin operated laundries"],
  [/\bcar ?wash(es)?\b/gu, "car washes"],
  [/\bauto ?detail(ing|ers?)?\b/gu, "car washes"],
  [/\bfood trucks?\b/gu, "mobile food services"],
  [/\bfood carts?\b/gu, "mobile food services"],
  [/\bdry ?clean(ers?|ing)?\b/gu, "drycleaning"],
  [/\bday ?care\b|\bdaycare\b/gu, "child day care"],
  [/\bchild ?care\b/gu, "child day care"],
  [/\bbarber ?shops?\b/gu, "barber shops"],
  [/\bhair salons?\b/gu, "beauty salons"],
  [/\bnail salons?\b/gu, "nail salons"],
  [/\bpet (?:store|shop|suppl(y|ies))\b/gu, "pet supplies retailers"],
  [/\bpet groom(ers?|ing)?\b/gu, "pet grooming"],
  [/\btrucking\b|\btruck drivers?\b/gu, "general freight trucking"],
  [/\bmechanics?\b|\bauto repair\b|\bgarage\b/gu, "automotive repair"],
  [/\broofing\b|\broofers?\b/gu, "roofing contractors"],
  [/\bplumbing\b|\bplumbers?\b/gu, "plumbing contractors"],
  [/\belectricians?\b/gu, "electrical contractors"],
  [/\blandscap(ers?|ing)\b/gu, "landscaping services"],
  [/\bjanitor(ial)?\b|\bcleaning service\b/gu, "janitorial services"],
  [/\bcafes?\b|\bcoffee shops?\b/gu, "snack and nonalcoholic beverage bars"],
  [/\bbrewer(y|ies)\b/gu, "breweries"],
  [/\bbaker(y|ies)\b/gu, "bakeries"],
  [/\bfood service\b|\bcatering\b/gu, "food service contractors"],
  [/\btattoo\b/gu, "tattoo studios"],
  [/\bgym\b|\bfitness\b/gu, "fitness and recreational sports centers"],
  [/\bpharmacy\b|\bdrugstore\b/gu, "pharmacies and drug stores"],
  [/\bclothing store\b|\bboutique\b/gu, "clothing stores"],
  [/\bhome care\b|\bcaregiv(er|ing)\b/gu, "home health care services"],
  [/\baccounting\b|\bbookkeep(er|ing)\b/gu, "accounting tax preparation"],
  [/\bconsultant\b|\bconsulting\b/gu, "administrative management consulting"],
  [/\bsoftware\b|\bapp\b|\bsaas\b/gu, "software publishers"],
  [/\bgraphic design\b|\bdesign studio\b/gu, "graphic design services"],
  [/\bwelding\b|\bwelders?\b/gu, "welding and soldering"],
  [/\bprint shop\b|\bprinting\b/gu, "printing"],
  [/\bself storage\b|\bstorage units?\b/gu, "lessors of miniwarehouses"],
  [/\bdeli\b|\bdeli(catessen)?\b/gu, "delicatessens"],
  [/\bbar\b|\btavern\b|\bpub\b/gu, "drinking places"],
  [/\bhotel\b|\bmotel\b|\binn\b/gu, "hotels and motels"],
];

const WORD = /[a-z0-9]+/gu;

/** Crude but predictable: NAICS titles are plural, people type singular. */
function normalizeWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.endsWith("sses")) return word.slice(0, -2);
  if (word.endsWith("ses") || word.endsWith("xes") || word.endsWith("ches")) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function words(value: string): string[] {
  return (value.toLowerCase().match(WORD) ?? [])
    .map(normalizeWord)
    .filter((word) => word.length >= 3 && !FILLER.has(word));
}

/** Phrases to search the directory with, from an official industry title. */
export function phrasesFromTitle(title: string): string[] {
  const cleaned = title
    .replace(/\([^)]*\)/gu, " ")
    .replace(/\b(?:except|and|including|n\.?e\.?c\.?)\b.*$/iu, " ")
    .replace(/[^a-zA-Z0-9 ]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
  const phrases = new Set<string>();
  if (cleaned.length >= 4) {
    phrases.add(cleaned);
    // People type the singular ("car wash"), the title is plural ("Car Washes").
    phrases.add(
      /(?:ches|shes|sses|xes)$/u.test(cleaned)
        ? cleaned.slice(0, -2)
        : cleaned.replace(/s$/u, ""),
    );
  }
  const head = cleaned.split(" ").slice(0, 3).join(" ");
  if (head.length >= 4) phrases.add(head);
  for (const word of words(title)) if (word.length >= 5) phrases.add(word);
  return [...phrases].sort((a, b) => b.length - a.length).slice(0, 4);
}

type Indexed = { code: string; title: string; tokens: Set<string> };

const INDEX: Indexed[] = NAICS_INDUSTRIES.map((industry) => ({
  code: industry.code,
  title: industry.title,
  tokens: new Set(words(industry.title)),
}));

/** How rare a word is across industry titles; common words count for less. */
const DOC_FREQUENCY = (() => {
  const counts = new Map<string, number>();
  for (const entry of INDEX) for (const token of entry.tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
})();

/**
 * The industry the applicant means, or null when nothing scores. A match needs
 * at least one distinctive word: "repair" alone is in dozens of titles, while
 * "laundromat" collapses to one.
 */
export function resolveBusinessType(text: string | null | undefined): BusinessTypeMatch | null {
  const raw = String(text ?? "").toLowerCase();
  if (!raw.trim()) return null;
  const rewritten = SYNONYMS.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), raw);
  const inputWords = [...new Set(words(rewritten))];
  if (inputWords.length === 0) return null;

  let best: BusinessTypeMatch | null = null;
  for (const entry of INDEX) {
    let matched = 0;
    let weight = 0;
    for (const word of inputWords) {
      if (!entry.tokens.has(word)) continue;
      matched += 1;
      weight += 1 / Math.max(1, DOC_FREQUENCY.get(word) ?? 1);
    }
    if (matched === 0) continue;
    const coverage = matched / inputWords.length;
    // Distinctive words must carry the match; a single very common word is not
    // enough. A title that contains every word the applicant used always counts,
    // even when those words are common ("mobile food services").
    if (weight < 0.25 && coverage < 1) continue;
    const score = weight * (0.5 + coverage) + (coverage === 1 ? 0.75 : 0);
    // The five- and six-digit rows for one industry share a title; the six-digit
    // code is the specific one funders scope programs to.
    const better =
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 && entry.code.length > best.code.length);
    if (better) {
      best = { code: entry.code, title: entry.title, phrases: phrasesFromTitle(entry.title), score };
    }
  }
  // Six-digit industries are more specific; prefer one when scores are close.
  return best;
}
