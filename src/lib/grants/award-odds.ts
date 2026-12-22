/**
 * Award counts and reported odds.
 *
 * A funder sometimes states how many awards it makes and how many applicants
 * it received. Those two reported counts are useful to a founder; anything
 * else is a guess. This module reads only stated counts and calculates a share
 * (awards divided by applicants) only when both counts are present. It never
 * invents a count and never predicts a win.
 */

const UNITS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};

const TEENS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const WORD_NUMBER =
  "(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|hundred)";

const COUNT_TOKEN = `(?:\\d{1,3}(?:,\\d{3})+|\\d+|${WORD_NUMBER})`;

function parseCountToken(raw: string): number | null {
  const token = raw.trim().toLowerCase();
  if (!token) return null;
  if (/^\d+$/.test(token.replace(/,/g, ""))) {
    const value = Number(token.replace(/,/g, ""));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
  }
  if (token === "hundred") return 100;
  const parts = token.replace(/\s+/gu, "-").split("-");
  if (parts.length === 1) {
    const value = UNITS[parts[0]!] ?? TEENS[parts[0]!] ?? TENS[parts[0]!];
    return value ?? null;
  }
  if (parts.length === 2) {
    const tens = TENS[parts[0]!];
    const unit = UNITS[parts[1]!];
    if (tens && unit) return tens + unit;
  }
  return null;
}

function positiveCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const rounded = Math.floor(value);
  return rounded > 0 ? rounded : null;
}

function sentences(text: string): string[] {
  return text
    .replace(/\r/gu, "")
    .split(/(?<=[.!?])\s+|\n+/u)
    .map((sentence) => sentence.replace(/\s+/gu, " ").trim())
    .filter(Boolean);
}

function firstCount(
  unit: string,
  patterns: readonly RegExp[],
  reject?: (match: RegExpExecArray, value: number, countStart: number) => boolean,
): number | null {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match = pattern.exec(unit);
    while (match !== null) {
      const raw = match[1] ?? "";
      const value = parseCountToken(raw);
      const offset = match[0].indexOf(raw);
      const countStart = match.index + Math.max(0, offset);
      if (value !== null && value > 0 && !(reject?.(match, value, countStart) ?? false)) {
        return value;
      }
      match = pattern.exec(unit);
    }
  }
  return null;
}

const PER_ENTITY_SRC =
  "business(?:es)?|company|companies|applicant|applicants|application|applications|organization|organizations|employee|employees|employer|employers|worker|workers|firm|firms|founder|founders|startup|startups|person|people|household|households";

const PER_BUSINESS_LIMIT = `(?!\\s+(?:per|each|every)\\s+(?:${PER_ENTITY_SRC})\\b)`;

const AWARD_PHRASE_SRC = `(?<![$\\d.,-])(${COUNT_TOKEN})(?:\\s+(?:total\\s+)?)?(?:\\$[\\d,.]+(?:\\s*(?:k|m|million|thousand))?\\s+)?(?:new\\s+)?(?:grant\\s+)?(?:grants?|awards?|winners?|recipients?|prizes?|microgrants?|micro-grants?)\\b${PER_BUSINESS_LIMIT}`;

const AWARD_PATTERNS: readonly RegExp[] = [
  new RegExp(
    `\\b(?:number\\s+of\\s+(?:awards?|grants?|winners?)|expected\\s+(?:number\\s+of\\s+)?awards?|awards?\\s+(?:available|offered|made|awarded))\\s*(?:is|are|was|were|:|=|-|–|—|of)?\\s*(${COUNT_TOKEN})\\b`,
    "giu",
  ),
  new RegExp(`\\b(?:awards?|grants?|winners?)\\s*[:=]\\s*(${COUNT_TOKEN})\\b`, "giu"),
  new RegExp(
    `\\b(?:will|would|plans?\\s+to|expects?\\s+to|intends?\\s+to|is\\s+going\\s+to)\\s+(?:award|make|give|fund|provide|select|grant)\\s+(?:up\\s+to\\s+|a\\s+total\\s+of\\s+)?(${COUNT_TOKEN})\\b${PER_BUSINESS_LIMIT}`,
    "giu",
  ),
  new RegExp(AWARD_PHRASE_SRC, "giu"),
  new RegExp(
    `(?:grants?|awards?|prizes?)\\b[^.]{0,30}?\\b(?:to|for|among|across|between)\\s+(?:up\\s+to\\s+)?(${COUNT_TOKEN})\\s+(?:[a-z-]+\\s+){0,2}(?:business(?:es)?|companies|founders?|winners?|recipients?|organizations|nonprofits?|startups?)\\b`,
    "giu",
  ),
  new RegExp(
    `\\b(?:fund(?:s|ed|ing)?|award(?:s|ed|ing)?|select(?:s|ed|ing)?|choos(?:e|es|ing)|picks?|support(?:s|ed|ing)?|provide(?:s|d)?|give(?:s|n)?)\\s+(?:up\\s+to\\s+|a\\s+total\\s+of\\s+)?(${COUNT_TOKEN})\\s+(?:[a-z-]+\\s+){0,2}(?:business(?:es)?|companies|founders?|startups?|winners?|recipients?|nonprofits?|organizations)\\b`,
    "giu",
  ),
  new RegExp(
    `(${COUNT_TOKEN})\\s+(?:small\\s+)?(?:business(?:es)?|companies|founders?|startups?|winners?|recipients?)\\s+(?:will|can|may|are|were|each)?\\s*(?:receive|receives|get|gets|win|wins|be awarded|be selected|are awarded|are selected)\\b`,
    "giu",
  ),
];

const HISTORICAL_WINDOW_SRC =
  "(?:over|in|during|for)\\s+the\\s+(?:past|last)\\s+(?:few\\s+|several\\s+|many\\s+)?(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred)\\s+years?|over\\s+the\\s+years?";

const HISTORICAL_GIVING_CUE = new RegExp(
  `\\b(?:${HISTORICAL_WINDOW_SRC}|since\\s+(?:19|20)\\d{2}|last\\s+(?:year|cycle|round|fiscal\\s+year|year's)|to\\s+date|so\\s+far|in\\s+total|historically|past\\s+\\d+\\s+years?|over\\s+the\\s+past|previous\\s+(?:year|cycle)|(?:have|has|had)\\s+(?:funded|awarded|given|made|provided|distributed|granted)|(?:funded|awarded|gave|given|distributed|granted|paid|provided)\\b[^.]{0,30}\\b(?:since|last\\s+year|to\\s+date|in\\s+total))\\b`,
  "iu",
);

const HISTORICAL_LEADING_CUE = new RegExp(
  `^\\s*(?:last\\s+(?:year|cycle|round)|since\\s+(?:19|20)\\d{2}|historically|previously|to\\s+date|so\\s+far|overall|in\\s+total|${HISTORICAL_WINDOW_SRC})\\b[,\\s]*`,
  "iu",
);

const TRAILING_HISTORICAL_WINDOW = /\b(?:since\s+(?:19|20)\d{2}|to\s+date|in\s+total)\b/iu;

const PAST_GIVING_VERB = /\b(?:funded|awarded|gave|given|distributed|granted|paid|provided)\b/iu;

type Clause = { start: number; end: number; text: string };

function clausesOf(unit: string): Clause[] {
  const delimiters = /[,;]|\b(?:and|but|plus|while)\b/giu;
  const clauses: Clause[] = [];
  let from = 0;
  let match: RegExpExecArray | null;
  while ((match = delimiters.exec(unit)) !== null) {
    clauses.push({ start: from, end: match.index, text: unit.slice(from, match.index) });
    from = match.index + match[0].length;
  }
  clauses.push({ start: from, end: unit.length, text: unit.slice(from) });
  return clauses;
}

function hasPastYear(text: string, currentYear: number): boolean {
  const pattern = /\b(?:in|during|for|of)\s+((?:19|20)\d{2})\b/giu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (Number(match[1]) < currentYear) return true;
  }
  return false;
}

function leadingHistoricalEnd(unit: string, currentYear: number): number | null {
  const staticLead = unit.match(HISTORICAL_LEADING_CUE);
  if (staticLead) return staticLead[0].length;
  const yearLead = unit.match(/^\s*in\s+((?:19|20)\d{2})\b[,\s]*/iu);
  if (yearLead && Number(yearLead[1]) < currentYear) return yearLead[0].length;
  return null;
}

function isHistoricalAward(unit: string, start: number, end: number, currentYear: number): boolean {
  const clauses = clausesOf(unit);
  const leadingEnd = leadingHistoricalEnd(unit, currentYear);
  const leadingClause =
    leadingEnd !== null ? clauses.findIndex((clause) => clause.end > leadingEnd) : -1;
  const clauseIndex = clauses.findIndex((clause) => start >= clause.start && start < clause.end);
  const clause = clauses[clauseIndex];
  if (!clause) return false;
  if (clauseIndex === leadingClause) return true;
  if (HISTORICAL_GIVING_CUE.test(clause.text)) return true;
  if (hasPastYear(clause.text, currentYear)) return true;
  if (PAST_GIVING_VERB.test(clause.text)) {
    const after = unit.slice(end);
    if (TRAILING_HISTORICAL_WINDOW.test(after) || hasPastYear(after, currentYear)) return true;
  }
  return false;
}

/** A per-business cap is not a total award count, in either word order. */
function isPerBusinessAward(unit: string, start: number): boolean {
  const clauses = clausesOf(unit);
  const clause = clauses.find((item) => start >= item.start && start < item.end);
  if (!clause) return false;
  if (new RegExp(`\\b(?:each|every|per)\\s+(?:${PER_ENTITY_SRC})\\b`, "iu").test(clause.text)) {
    return true;
  }
  const before = unit.slice(clause.start, start);
  return new RegExp(
    `\\b(?:${PER_ENTITY_SRC})\\b[^.;]{0,50}\\b(?:may|can|will|would|is\\s+eligible|are\\s+eligible|qualify|appl(?:y|ies)|receive|receives|get|gets|win|wins|be\\s+awarded|be\\s+selected|obtain|obtains)\\b[^.;]{0,25}$`,
    "iu",
  ).test(before);
}

const COORDINATED_AWARD_PHRASE = new RegExp(AWARD_PHRASE_SRC, "giu");

/** "Four $10,000 grants and one $25,000 grant" states five awards in one sentence. */
function coordinatedAwardTotal(unit: string, currentYear: number): number | null {
  if (/\b(?:each|every|per)\b|\b(?:monthly|quarterly|annually|yearly|year-end)\b/iu.test(unit)) {
    return null;
  }
  let total = 0;
  let count = 0;
  COORDINATED_AWARD_PHRASE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = COORDINATED_AWARD_PHRASE.exec(unit)) !== null) {
    const value = parseCountToken(match[1] ?? "");
    if (value === null || (value >= 1900 && value <= 2100)) continue;
    if (isHistoricalAward(unit, match.index, match.index + match[0].length, currentYear)) continue;
    if (isPerBusinessAward(unit, match.index)) continue;
    total += value;
    count += 1;
  }
  return count >= 2 ? total : null;
}

const APPLICANT_PATTERNS: readonly RegExp[] = [
  new RegExp(
    `\\b(?:number\\s+of\\s+(?:applicants?|applications?)|total\\s+(?:applicants?|applications?)|(?:applicants?|applications?)\\s+(?:received|submitted|reviewed|total|count))\\s*(?:is|are|was|were|:|=|-|–|—|of)?\\s*(${COUNT_TOKEN})\\b`,
    "giu",
  ),
  new RegExp(`\\b(?:applicants?|applications?)\\s*[:=]\\s*(${COUNT_TOKEN})\\b`, "giu"),
  new RegExp(
    `(?<![$\\d.,-])(${COUNT_TOKEN})\\s+(?:total\\s+|unique\\s+)?(?:applicants|applications)\\b${PER_BUSINESS_LIMIT}`,
    "giu",
  ),
  new RegExp(
    `(${COUNT_TOKEN})\\s+(?:small\\s+)?(?:business(?:es)?|companies|founders?|startups?)\\s+(?:applied|submitted|entered|competed|responded)\\b`,
    "giu",
  ),
  new RegExp(
    `\\b(?:applications?|applicants?)\\b[^.]{0,30}?\\b(?:received\\s+from|submitted\\s+by|came\\s+from|from)\\s+(?:a\\s+total\\s+of\\s+|about\\s+|over\\s+|more\\s+than\\s+)?(${COUNT_TOKEN})\\s+(?:[a-z-]+\\s+){0,2}(?:business(?:es)?|companies|founders?|startups?|applicants?|organizations|nonprofits?)\\b`,
    "giu",
  ),
];

/** Counts stated in the funder's own words. No count is inferred. */
export function extractAwardOdds(
  text: string,
  options: { today?: Date | string } = {},
): {
  awardCount?: number;
  applicantCount?: number;
} {
  const currentYear = new Date(options.today ?? Date.now()).getUTCFullYear();
  let awardCount: number | undefined;
  let applicantCount: number | undefined;
  for (const unit of sentences(text)) {
    if (awardCount === undefined) {
      const value = firstCount(unit, AWARD_PATTERNS, (match, count) => {
        // A four-digit year next to "awards" or "grants" is a date, not a count.
        if (count >= 1900 && count <= 2100) return true;
        // Past aggregate giving ("funded 200 businesses since 2020") is not a
        // current-cycle award count; the current year stays valid.
        return (
          isHistoricalAward(unit, match.index, match.index + match[0].length, currentYear) ||
          isPerBusinessAward(unit, match.index)
        );
      });
      const total = coordinatedAwardTotal(unit, currentYear);
      if (total !== null) awardCount = total;
      else if (value !== null) awardCount = value;
    }
    if (applicantCount === undefined) {
      const value = firstCount(unit, APPLICANT_PATTERNS, (match, value, countStart) => {
        // "one in four applicants" is a ratio, not a count of four applicants.
        if (value < 2) return true;
        const before = unit.slice(Math.max(0, countStart - 18), countStart);
        if (/\b(?:in|of|to|per|every|each)\s+$/iu.test(before)) return true;
        // A year such as "2027 applications open" is a date, not an applicant count.
        if (value >= 1900 && value <= 2100 && /\bapplications?\b/iu.test(match[0] ?? "")) {
          const after = unit.slice(match.index + (match[0]?.length ?? 0));
          if (/\b(?:open|opens|close|closes|deadline|cycle|season|accepted)\b/iu.test(after)) {
            return true;
          }
        }
        return false;
      });
      if (value !== null) applicantCount = value;
    }
    if (awardCount !== undefined && applicantCount !== undefined) break;
  }
  return {
    ...(awardCount !== undefined ? { awardCount } : {}),
    ...(applicantCount !== undefined ? { applicantCount } : {}),
  };
}

/** Read counts stored in the existing `geographic_scope.competition` JSON. */
export function normalizeStoredAwardOdds(value: unknown): {
  awardCount?: number;
  applicantCount?: number;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const awardCount = positiveCount(record["awardCount"]);
  const applicantCount = positiveCount(record["applicantCount"]);
  return {
    ...(awardCount !== null ? { awardCount } : {}),
    ...(applicantCount !== null ? { applicantCount } : {}),
  };
}

export function resolveAwardOdds(input: {
  text?: string | undefined;
  stored?: unknown;
  awardCount?: number | null | undefined;
  applicantCount?: number | null | undefined;
}): { awardCount?: number; applicantCount?: number } {
  const storedCounts = normalizeStoredAwardOdds(input.stored);
  const textCounts = extractAwardOdds(input.text ?? "");
  const explicitAward = positiveCount(input.awardCount);
  const explicitApplicant = positiveCount(input.applicantCount);
  const awardCount = explicitAward ?? storedCounts.awardCount ?? textCounts.awardCount;
  const applicantCount =
    explicitApplicant ?? storedCounts.applicantCount ?? textCounts.applicantCount;
  return {
    ...(awardCount !== undefined && awardCount !== null ? { awardCount } : {}),
    ...(applicantCount !== undefined && applicantCount !== null ? { applicantCount } : {}),
  };
}

export type ReportedOdds = {
  awardCount: number | null;
  applicantCount: number | null;
  historicalAwards: number | null;
  historicalApplications: number | null;
  /** 0–100, or null when both report counts are missing. */
  oddsPercent: number | null;
  basis: "reported-history" | "reported" | "insufficient" | "none";
  /** The number of awards, or "Not published". */
  awardLabel: string;
  /** Plain label for the share, with the two counts behind it. */
  oddsLabel: string;
};

function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function awardsLabel(count: number | null): string {
  if (count === null) return "Not published";
  return `${count} award${count === 1 ? "" : "s"}`;
}

/** Never present a historical aggregate as the current cycle's award count. */
function awardLabelFor(current: number | null, historical: number | null): string {
  if (current !== null) return awardsLabel(current);
  if (historical !== null) return `${awardsLabel(historical)} reported historically`;
  return "Not published";
}

/**
 * Calculate a reported share only from stated counts. Historical awards over
 * historical applications is used when both exist; otherwise current awards
 * over reported applicants. A missing count never produces a number.
 */
export function reportedAwardOdds(input: {
  awardCount?: number | null | undefined;
  applicantCount?: number | null | undefined;
  historicalAwards?: number | null | undefined;
  historicalApplications?: number | null | undefined;
}): ReportedOdds {
  const awardCount = positiveCount(input.awardCount);
  const applicantCount = positiveCount(input.applicantCount);
  const historicalAwards = positiveCount(input.historicalAwards);
  const historicalApplications = positiveCount(input.historicalApplications);

  if (historicalAwards !== null && historicalApplications !== null) {
    const percent = Math.min(100, (historicalAwards / historicalApplications) * 100);
    return {
      awardCount,
      applicantCount,
      historicalAwards,
      historicalApplications,
      oddsPercent: Math.round(percent * 10) / 10,
      basis: "reported-history",
      awardLabel: awardLabelFor(awardCount, historicalAwards),
      oddsLabel: `${formatPercent(percent)} share of applications funded (${historicalAwards} awards / ${historicalApplications} applications reported)`,
    };
  }

  if (awardCount !== null && applicantCount !== null) {
    const percent = Math.min(100, (awardCount / applicantCount) * 100);
    return {
      awardCount,
      applicantCount,
      historicalAwards,
      historicalApplications,
      oddsPercent: Math.round(percent * 10) / 10,
      basis: "reported",
      awardLabel: awardsLabel(awardCount),
      oddsLabel: `${formatPercent(percent)} from reported counts (${awardCount} award${awardCount === 1 ? "" : "s"} / ${applicantCount} applicants); an estimate, not a prediction`,
    };
  }

  if (awardCount === null && applicantCount === null) {
    const hasHistorical = historicalAwards !== null || historicalApplications !== null;
    return {
      awardCount: null,
      applicantCount: null,
      historicalAwards,
      historicalApplications,
      oddsPercent: null,
      basis: hasHistorical ? "insufficient" : "none",
      awardLabel: awardLabelFor(null, historicalAwards),
      oddsLabel: hasHistorical
        ? "Not estimable — historical counts need both historical awards and historical applications"
        : "Not published — funder does not state award and applicant counts",
    };
  }

  const missing =
    awardCount !== null ? "applicant count not published" : "award count not published";
  return {
    awardCount,
    applicantCount,
    historicalAwards,
    historicalApplications,
    oddsPercent: null,
    basis: "insufficient",
    awardLabel: awardLabelFor(awardCount, historicalAwards),
    oddsLabel: `Not estimable — ${missing}`,
  };
}

/** Preview rows carry the two counts; the share is derived from them. */
export function previewReportedOdds(row: {
  award_count?: number | null;
  applicant_count?: number | null;
  awardCount?: number | null;
  historicalApplicantCount?: number | null;
}): ReportedOdds {
  return reportedAwardOdds({
    awardCount: row.award_count ?? row.awardCount,
    applicantCount: row.applicant_count ?? row.historicalApplicantCount,
  });
}
