import { NAICS_INDUSTRIES } from "../../../supabase/functions/_shared/naics-industries.mjs";

/**
 * Turn what an applicant types into the industry funders actually name.
 *
 * "I want to open a car wash" is not how a NOFO or a city program writes it —
 * they write "Car Washes" (NAICS 811192). This scores the applicant's words
 * against all 1,701 NAICS 2022 industry titles.
 *
 * The matching is deliberately general: two words count as the same when one
 * carries the other's stem ("bakery"/"bakeries", "plumber"/"plumbing",
 * "roofer"/"roofing"), so any trade whose words appear in a title resolves
 * without being listed here. The alias table below is only for names NAICS
 * never uses at all ("laundromat", "food truck") — not a list of supported
 * businesses.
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
 * Everyday names for work that NAICS files under words nobody uses. Each entry
 * rewrites into the official wording, so the general matcher has words to find.
 * These are vocabulary, not a list of supported businesses: any other trade is
 * matched from its own words against the 1,701 titles.
 */
const ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  // Personal services.
  [/\blaundromats?\b/gu, "coin operated laundries"],
  [/\bcar ?wash(es|es)?\b/gu, "car washes"],
  [/\bauto ?detail(ing|ers?)?\b/gu, "car washes"],
  [/\bdry ?clean(ers?|ing)?\b/gu, "drycleaning laundries"],
  [/\bday ?care\b|\bdaycare\b|\bchild ?care\b/gu, "child day care services"],
  [/\bbarbers?\b/gu, "barber shops"],
  [/\bhair (salon|stylist)s?\b|\bhairstylists?\b/gu, "beauty salons"],
  [/\bnail (salon|tech)s?\b/gu, "nail salons"],
  [/\btattoo\b|\bpiercing\b/gu, "personal care services"],
  [/\bmassage\b/gu, "personal care services"],
  [/\bpet (store|shop|suppl(y|ies))\b/gu, "pet supplies retailers"],
  [/\bpet (groom|boarding|sitting|daycare)/gu, "pet care services"],
  [/\bvet\b|\bveterinar(y|ian)/gu, "veterinary services"],
  [/\bself ?storage\b|\bstorage units?\b/gu, "miniwarehouses self-storage"],
  [/\bevent (planning|planners?)\b/gu, "convention trade show organizers"],
  [/\bphoto ?graph(y|er)s?\b/gu, "photographic services"],
  [/\bvideo ?graph(y|er)s?\b|\bvideographers?\b/gu, "video production"],
  // Food and drink.
  [/\bfood ?trucks?\b|\bfood ?carts?\b/gu, "mobile food services"],
  [/\bcater(ing|ers?)\b/gu, "caterers"],
  [/\bpersonal chefs?\b|\bmeal ?prep\b|\bghost kitchens?\b/gu, "caterers"],
  [/\bice ?cream (shop|parlor|stand)s?\b/gu, "snack nonalcoholic beverage bars"],
  [/\bcookies?\b|\bcrackers?\b/gu, "cookie cracker manufacturing"],
  [/\bgold ?mines?\b/gu, "gold ore mining"],
  [/\b(silver|copper|iron|coal|metal) ?mines?\b|\bmining\b/gu, "metal ore mining"],
  [
    /\bcandy ?stores?\b|\bchocolate ?(shop|store)s?\b|\bconfection(ery|aries)\b/gu,
    "confectionery nut retailers",
  ],
  [/\bimport export\b|\bexporter\b|\bimporter\b/gu, "freight transportation arrangement"],
  [/\bcafes?\b|\bcoffee ?(shop|house)s?\b/gu, "snack nonalcoholic beverage bars"],
  [/\brestaurants?\b|\bdiner\b|\bbistro\b/gu, "restaurants"],
  [/\bpizzerias?\b|\bpizza (shop|parlor)s?\b/gu, "limited-service restaurants"],
  [/\bdeli(catessen)?s?\b/gu, "specialty food retailers"],
  [/\bbaker(y|ies)\b/gu, "retail bakeries"],
  [/\bbutcher (shop)?s?\b|\bmeat ?markets?\b/gu, "specialty food retailers"],
  [/\bgrocer(y|ies)\b|\bsupermarkets?\b/gu, "supermarkets grocery retailers"],
  [/\bconvenience ?stores?\b/gu, "convenience retailers vending machine operators"],
  [
    /\bliquor ?stores?\b|\bwine (shop|store)s?\b|\bpackage ?stores?\b/gu,
    "beer wine liquor retailers",
  ],
  [/\bbrewer(y|ies)\b/gu, "breweries"],
  [/\bwinery\b|\bwineries\b|\bvineyards?\b/gu, "wineries"],
  [/\bdistiller(y|ies)\b/gu, "distilleries"],
  [/\bcoffee ?roasters?\b/gu, "coffee tea manufacturing"],
  // Retail.
  [/\bflorists?\b|\bflower (shop|store)s?\b/gu, "florists"],
  [/\bhardware ?stores?\b/gu, "hardware retailers"],
  [/\bfurniture ?stores?\b/gu, "furniture retailers"],
  [/\bclothing ?stores?\b|\bboutiques?\b|\bapparel ?stores?\b/gu, "clothing retailers"],
  [/\bshoe ?stores?\b|\bfootwear ?stores?\b/gu, "shoe retailers"],
  [/\bjewel(ry|ers?)\b/gu, "jewelry retailers"],
  [/\bhotels?\b|\bmotels?\b|\binns?\b/gu, "hotels motels"],
  [/\bgift ?(shop|store)s?\b/gu, "gift novelty souvenir retailers"],
  [/\bbook ?(shop|store)s?\b/gu, "book retailers"],
  [/\btoy ?(shop|store)s?\b/gu, "hobby toy game retailers"],
  [
    /\bsporting ?goods\b|\bbike ?(shop|store)s?\b|\bbicycle ?(shop|store)s?\b/gu,
    "sporting goods retailers",
  ],
  [/\bpharmac(y|ies)\b|\bdrug ?stores?\b/gu, "pharmacies drug retailers"],
  [/\blumber ?yards?\b/gu, "lumber other building material dealers"],
  [/\bgarden ?centers?\b|\bnurser(y|ies)\b/gu, "lawn garden equipment supplies retailers"],
  [/\bused ?car (dealer|lot)s?\b/gu, "used car dealers"],
  [/\bcar (dealer|dealership)s?\b|\bauto ?dealers?\b/gu, "new car dealers"],
  [/\btire ?(shop|store)s?\b|\btire dealers?\b/gu, "tire dealers"],
  [
    /\bauto ?body\b|\bbody ?shop\b|\bcollision (repair|shop)s?\b/gu,
    "automotive body paint interior repair",
  ],
  [/\bauto ?shops?\b|\bcar ?shops?\b/gu, "automotive mechanical electrical repair"],
  [
    /\bmechanic\b|\bmechanics\b|\bauto ?repair\b|\bgarage\b|\btune ?up\b/gu,
    "automotive mechanical electrical repair",
  ],
  [/\boil ?change\b|\blube (shop|center)s?\b/gu, "automotive oil change lubrication"],
  [/\bappliance repair\b/gu, "appliance repair maintenance"],
  [/\bcomputer repair\b|\bphone repair\b/gu, "computer office machine repair"],
  [/\bshoe repair\b|\bcobbler\b/gu, "footwear leather goods repair"],
  // Trades and construction.
  [
    /\bgeneral contractor(s)?\b|\bconstruction (company|firm)s?\b|\bbuilders?\b/gu,
    "commercial institutional building construction",
  ],
  [/\broofing\b|\broofers?\b/gu, "roofing contractors"],
  [/\bplumbing\b|\bplumbers?\b/gu, "plumbing heating air-conditioning contractors"],
  [/\bhvac\b|\ba\/c\b|\bair ?conditioning\b/gu, "plumbing heating air-conditioning contractors"],
  [/\belectricians?\b|\belectrical (contractor|company)s?\b/gu, "electrical contractors"],
  [/\bsolar (installer|panel)s?\b/gu, "electrical contractors"],
  [/\bpainters?\b|\bpainting (contractor|company)s?\b/gu, "painting wall covering contractors"],
  [/\bmasons?\b|\bmasonry\b/gu, "masonry contractors"],
  [/\bconcrete\b/gu, "poured concrete foundation structure contractors"],
  [/\bwelding\b|\bwelders?\b|\bfabrication (shop|business)s?\b/gu, "welding soldering"],
  [/\bmachine ?shop\b|\bmachinists?\b/gu, "machine shops"],
  [
    /\blandscap(ers?|ing)\b|\blawn ?care\b|\btree (service|trimming|removal)s?\b/gu,
    "landscaping services",
  ],
  [
    /\bclean(ing)? (service|company|business)s?\b|\bjanitorial\b|\bhouse ?clean(ers?|ing)?\b/gu,
    "janitorial services",
  ],
  [/\bpest control\b|\bexterminators?\b/gu, "exterminating pest control services"],
  [/\bmovers?\b|\bmoving (company|business|service)s?\b/gu, "used household office goods moving"],
  [/\btowing\b|\btow ?trucks?\b/gu, "motor vehicle towing"],
  // Transport and logistics.
  [
    /\btrucking\b|\btruck ?(drivers?|companies)\b|\bfreight (company|broker)s?\b/gu,
    "general freight trucking",
  ],
  [
    /\bcouriers?\b|\bdelivery (service|company)s?\b|\bdrones? delivery\b/gu,
    "couriers express delivery services",
  ],
  [/\btaxi\b|\brideshare\b|\buber\b|\blyft\b/gu, "taxi ridesharing services"],
  [/\bwarehouse(s)?\b|\bfulfillment\b/gu, "general warehousing storage"],
  // Business and professional services.
  [
    /\baccounting\b|\bbookkeep(er|ing)s?\b|\bcpa\b/gu,
    "accounting tax preparation bookkeeping payroll",
  ],
  [/\bconsultants?\b|\bconsulting\b/gu, "administrative management consulting"],
  [/\bsoftware\b|\bapp (developer|company)s?\b|\bsaas\b/gu, "software publishers"],
  [
    /\bweb (design|developer|development)s?\b|\bit (company|services?)\b/gu,
    "computer systems design related services",
  ],
  [/\bgraphic design(er)?s?\b|\bdesign studio\b/gu, "graphic design services"],
  [
    /\bmarketing (agency|company|firm)s?\b|\badvertising (agency|firm)s?\b/gu,
    "advertising agencies",
  ],
  [/\bpublic relations\b|\bpr (agency|firm)s?\b/gu, "public relations agencies"],
  [/\bprinting\b|\bprint shop\b/gu, "printing"],
  [/\bstaffing (agency|firm)s?\b|\brecruit(er|ing|ment)s?\b/gu, "employment placement agencies"],
  [
    /\bsecurity guards?\b|\bsecurity (company|firm|agency)s?\b/gu,
    "security guards patrol services",
  ],
  [/\binsurance (agency|agent|broker)s?\b/gu, "insurance agencies brokerages"],
  [/\breal ?estate (agent|broker|agency)s?\b/gu, "real estate agents brokers"],
  [/\btravel (agency|agent)s?\b/gu, "travel agencies"],
  [/\bhome ?inspect(ors?|ion)s?\b/gu, "building inspection services"],
  // Health, education and care.
  [
    /\bhome (health|care) (agency|company|service)s?\b|\bcaregivers?\b/gu,
    "home health care services",
  ],
  [/\bnursing (home|facility)s?\b|\bassisted living\b/gu, "nursing care facilities"],
  [/\bphysical therap(y|ists?)\b/gu, "offices of physical occupational speech therapists"],
  [/\bdental\b|\bdentists?\b/gu, "offices of dentists"],
  [/\bclinic\b|\bmedical (practice|office)s?\b/gu, "offices of physicians"],
  [/\btutoring\b|\btutors?\b/gu, "educational support services"],
  [/\bdriving schools?\b/gu, "automobile driving schools"],
  [/\bdance studio\b|\bdance (school|academy)s?\b/gu, "fine arts schools"],
  [/\bmartial arts\b|\bdojo\b/gu, "sports recreation instruction"],
  [
    /\byoga\b|\bpilates\b|\bgym\b|\bfitness\b|\bcrossfit\b/gu,
    "fitness recreational sports centers",
  ],
  // Everything else common in small-business programs.
  [/\bphotocopy\b|\bcopy (shop|center)s?\b/gu, "printing"],
  [/\bday ?spa\b|\bspa\b/gu, "personal care services"],
  [/\bcannabis\b|\bmarijuana\b|\bdispensar(y|ies)\b/gu, "pharmacies drug retailers"],
];

const WORD = /[a-z0-9]+/gu;

/** People type singular, NAICS titles are plural. */
function singular(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ss") || word.endsWith("us") || word.endsWith("is")) return word;
  // "washes" drops "es", "stores" only the "s". "bakeries" keeps its "ie" and
  // is matched to "bakery" by the edit tolerance below, which is enough.
  if (/(?:ches|shes|xes|zes)$/u.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

/** Edit distance, capped at two changes. */
function close(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 2) return false;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const keep = diagonal + (a[i - 1] === b[j - 1] ? 0 : 1);
      diagonal = previous[j]!;
      previous[j] = Math.min(keep, previous[j]! + 1, previous[j - 1]! + 1, 3);
    }
  }
  return previous[b.length]! <= 2;
}

/**
 * Two words name the same idea when they are the same word up to a plural or a
 * suffix: "bakery"/"bakeries", "plumber"/"plumbing", "roofers"/"roofing".
 * Short words must match exactly, so "car" does not absorb "care".
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || !close(a, b)) return false;
  // Two edits alone would pair "catering" with "covering"; keep them sharing a
  // real stem, not just an ending.
  let shared = 0;
  while (shared < Math.min(a.length, b.length) && a[shared] === b[shared]) shared += 1;
  return shared >= 4;
}

function words(value: string): string[] {
  return (value.toLowerCase().match(WORD) ?? [])
    .map(singular)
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
      cleaned
        .split(" ")
        .map((word) => singular(word))
        .join(" "),
    );
  }
  const head = cleaned.split(" ").slice(0, 3).join(" ");
  if (head.length >= 4) phrases.add(head);
  for (const word of words(title)) if (word.length >= 5) phrases.add(word);
  return [...phrases].sort((a, b) => b.length - a.length).slice(0, 4);
}

type Indexed = { code: string; title: string; tokens: string[] };

/** One row per title, kept at its most specific code (six digits over five). */
const INDEX: Indexed[] = (() => {
  const byTitle = new Map<string, Indexed>();
  for (const industry of NAICS_INDUSTRIES) {
    const tokens = [...new Set(words(industry.title))];
    if (tokens.length === 0) continue;
    const existing = byTitle.get(industry.title);
    if (existing && existing.code.length >= industry.code.length) continue;
    byTitle.set(industry.title, {
      code: industry.code,
      title: industry.title,
      tokens,
    });
  }
  return [...byTitle.values()];
})();

/** A word's rarity across titles: "pest" says more than "service". */
const DOC_FREQUENCY = (() => {
  const counts = new Map<string, number>();
  for (const entry of INDEX)
    for (const token of entry.tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
})();

/** Every word the industry titles use, for spotting words that can match. */
const VOCABULARY: string[] = [...new Set(INDEX.flatMap((entry) => entry.tokens))];
const VOCABULARY_SET = new Set(VOCABULARY);

function knows(word: string): boolean {
  return VOCABULARY_SET.has(word) || VOCABULARY.some((token) => sameWord(word, token));
}

/**
 * "barbershop" and "bookstore" are one word in every directory, two words in
 * NAICS ("Barber Shops", "Book Retailers"). Split a word the titles do not know
 * into two words they do.
 */
function splitCompound(word: string): string[] {
  for (let cut = 3; cut <= word.length - 3; cut += 1) {
    const left = word.slice(0, cut);
    const right = word.slice(cut);
    if (knows(left) && knows(right)) return [left, right];
  }
  return [];
}

function information(word: string): number {
  return Math.log((INDEX.length + 1) / ((DOC_FREQUENCY.get(word) ?? 1) + 0.5));
}

/**
 * The industry the applicant means, or null when their words are too common to
 * point at one. "repair" alone resolves to a repair industry; "bluebird" alone
 * resolves to nothing, and the caller still searches the applicant's own words.
 */
export function resolveBusinessType(text: string | null | undefined): BusinessTypeMatch | null {
  const raw = String(text ?? "").toLowerCase();
  if (!raw.trim()) return null;
  const rewritten = ALIASES.reduce(
    (value, [pattern, replacement]) => value.replace(pattern, replacement),
    raw,
  );
  // Only words some industry title actually uses can point at an industry; a
  // town, a country or "own" is ignored instead of diluting the match.
  const inputWords = [
    ...new Set(words(rewritten).flatMap((word) => (knows(word) ? [word] : splitCompound(word)))),
  ];
  if (inputWords.length === 0) return null;
  const total = inputWords.reduce((sum, word) => sum + Math.max(information(word), 0.5), 0);

  let best: BusinessTypeMatch | null = null;
  let bestTokens = 0;
  for (const entry of INDEX) {
    const matched = inputWords.filter((word) =>
      entry.tokens.some((token) => sameWord(word, token)),
    );
    if (matched.length === 0) continue;
    const weight = matched.reduce((sum, word) => sum + Math.max(information(word), 0.5), 0);
    // Half for how much of what they typed landed, half for how much of what
    // landed was specific ("pest" counts, "service" barely).
    const score = 0.5 * (matched.length / inputWords.length) + 0.5 * (weight / total);
    const better =
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) <= 1e-9 &&
        (entry.tokens.length !== bestTokens
          ? entry.tokens.length < bestTokens
          : entry.code.length > best.code.length));
    if (better) {
      best = {
        code: entry.code,
        title: entry.title,
        phrases: phrasesFromTitle(entry.title),
        score,
      };
      bestTokens = entry.tokens.length;
    }
  }
  // Half the applicant's meaning has to land on the industry, or it is a guess.
  return best && best.score >= 0.45 ? best : null;
}
