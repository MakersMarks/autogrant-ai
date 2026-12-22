import {
  ageRangeForBand,
  detectApplicantRequirements,
} from "@/lib/grants-gov/applicant-requirements";
import { businessStageFromLifecycle } from "@/lib/business-stage";

/**
 * Structured hard eligibility limits read from a funder's own words.
 *
 * `site_grants` has no columns for age, revenue, employees, years in business,
 * industry or licence rules, so the portal scan stores this compact object in
 * the existing `geographic_scope` JSON under `eligibilityLimits`. Older rows
 * without the stored object are read again from their title, summary and
 * prerequisites so a revenue cap stops being only a text quote.
 *
 * Every field is optional: a limit is set only when the text states it. No
 * field is guessed from a missing sentence.
 */
export type HardEligibilityLimits = {
  minAge?: number;
  maxAge?: number;
  maxAnnualRevenue?: number;
  minEmployees?: number;
  maxEmployees?: number;
  minMonthsInBusiness?: number;
  maxYearsInBusiness?: number;
  eligibleIndustries?: string[];
  excludedIndustries?: string[];
  requiredLicenses?: string[];
  stageTags?: string[];
};

export const DEFAULT_STAGE_TAGS = ["0_plus", "all_stages"] as const;

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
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
  "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)";
const COUNT_TOKEN = `(?:\\d[\\d,]*|${WORD_NUMBER}(?:[-\\s]${WORD_NUMBER})*)`;
const EMPLOYEE_NOUN =
  "(?:employees?|staff(?: members?)?|workers?|team members?|full[- ]time equivalents?|FTEs?|headcount)";
const EMPLOYEE_MOD = "(?:(?:full[- ]time|part[- ]time)(?:\\s+or\\s+equivalent)?\\s+|paid\\s+)?";

function cleanLine(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

/** Lines, short heading joins and sentences, matching the scan's own unit reader. */
function limitUnits(text: string): string[] {
  const lines = text.replace(/\r\n?/gu, "\n").split(/\n+/u).map(cleanLine).filter(Boolean);
  const units: string[] = [];
  const seen = new Set<string>();
  const add = (value: string) => {
    const unit = value.trim();
    if (unit.length < 3 || unit.length > 2_000 || seen.has(unit)) return;
    seen.add(unit);
    units.push(unit);
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const next = lines[index + 1] ?? "";
    const heading = /:$/u.test(line);
    const continues =
      /^[a-z0-9$€£(]/u.test(next) ||
      /^(?:and|or|of|to|for|in|with|by|the|a|an|under|over|at|less|more)\b/iu.test(next);
    const joined =
      next &&
      line.length <= 60 &&
      !/[.!?]$/u.test(line) &&
      next.length <= 220 &&
      (heading || continues)
        ? `${line}: ${next}`
        : "";
    for (const piece of joined ? [line, joined] : [line]) {
      for (const sentence of piece.split(/(?<=[.!?])\s+/u)) add(sentence);
    }
  }
  return units;
}

function parseCount(raw: string): number | null {
  const cleaned = raw.replace(/,/gu, "").trim().toLowerCase();
  if (!cleaned) return null;
  if (/^\d+$/u.test(cleaned)) {
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : null;
  }
  let total = 0;
  let current = 0;
  for (const word of cleaned.split(/[-\s]+/u)) {
    if (!word) continue;
    if (word === "hundred") {
      current = (current || 1) * 100;
    } else if (word === "thousand") {
      total += (current || 1) * 1_000;
      current = 0;
    } else {
      const value = NUMBER_WORDS[word];
      if (value === undefined) return null;
      current += value;
    }
  }
  const value = total + current;
  return Number.isFinite(value) ? value : null;
}

function parseMoney(raw: string, unit?: string | undefined): number | null {
  const amount = Number(raw.replace(/,/gu, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const suffix = (unit ?? "").toLowerCase();
  const multiplier =
    suffix === "b" || suffix === "billion"
      ? 1_000_000_000
      : suffix === "m" || suffix === "million"
        ? 1_000_000
        : suffix === "k" || suffix === "thousand"
          ? 1_000
          : 1;
  const value = Math.round(amount * multiplier);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function extractRevenueCap(units: readonly string[]): number | undefined {
  const revenueWord =
    /\b(?:annual|yearly|gross|total|prior[- ]year)?\s*(?:revenue|sales|gross receipts|receipts|turnover)\b/iu;
  const money = /\$\s*(\d[\d,]*(?:\.\d+)?)\s*(billion|million|thousand|b|m|k)?\b/giu;
  const capBefore =
    /(?:less than|under|below|no more than|not more than|not exceed|cannot exceed|may not exceed|does not exceed|do not exceed|at most|maximum(?: of)?|max(?:\.)?|up to|cap(?:ped)?\s+(?:at|of)|limit(?:ed)?\s+(?:to|of)|≤|<=)\s*(?:of\s*)?$/iu;
  const capAfter =
    /^(?:\s*(?:or less|or under|maximum|max(?:imum)?|cap|limit)\b|\s*(?:annual|yearly|gross)?\s*(?:revenue|sales|receipts|turnover)\s+(?:cap|limit|maximum)\b)/iu;
  const floorBefore =
    /(?:at least|minimum(?: of)?|more than|over|greater than|exceeding|in excess of|above)\s*(?:of\s*)?$/iu;
  for (const unit of units) {
    if (!revenueWord.test(unit)) continue;
    for (const clause of unit.split(/\s*;\s*/u)) {
      if (!revenueWord.test(clause)) continue;
      money.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = money.exec(clause)) !== null) {
        const start = match.index;
        const end = money.lastIndex;
        const before = clause.slice(0, start);
        const after = clause.slice(end);
        const near = `${before.slice(-90)} ${after.slice(0, 90)}`;
        if (!revenueWord.test(near)) continue;
        if (
          /\b(?:averag(?:e|es|ed|ing)|median|typical|mean)\b/iu.test(
            `${before.slice(-50)} ${after.slice(0, 50)}`,
          )
        ) {
          continue;
        }
        const trimmedBefore = before.trim();
        const noMoreThan = /\b(?:no|not)\s+more than\s*$/iu.test(trimmedBefore);
        if (!noMoreThan && floorBefore.test(trimmedBefore)) continue;
        const tableRow = /(?:revenue|sales|receipts|turnover)\s*[:|–—-]\s*$/iu.test(before.trim());
        const capped = capBefore.test(before.trim()) || capAfter.test(after) || tableRow;
        if (!capped) continue;
        if (tableRow && /^\s*(?:or more|or above|minimum|at least|\+)/iu.test(after)) continue;
        const amount = parseMoney(match[1] ?? "", match[2]);
        if (amount === null || amount < 10_000 || amount > 1_000_000_000) continue;
        return amount;
      }
    }
  }
  return undefined;
}

type CountRule = {
  pattern: RegExp;
  exact?: boolean;
};

function extractEmployeeLimits(units: readonly string[]): {
  minEmployees?: number;
  maxEmployees?: number;
} {
  const maxRules: CountRule[] = [
    {
      pattern: new RegExp(
        `\\b(${COUNT_TOKEN})\\s*(?:or\\s+(?:fewer|less)|or under)\\s+${EMPLOYEE_MOD}${EMPLOYEE_NOUN}\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(?:no more than|not more than|at most|up to|maximum(?: of)?|max(?:imum)?\\.?|not exceed|cannot exceed|may not exceed)\\s+(${COUNT_TOKEN})\\s+${EMPLOYEE_MOD}${EMPLOYEE_NOUN}\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b${EMPLOYEE_NOUN}\\s*(?:of|is|are|:)?\\s*(?:no more than|not more than|at most|up to|maximum(?: of)?|not exceed)\\s+(${COUNT_TOKEN})\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b${EMPLOYEE_NOUN}\\s*(?:of|is|are|:)?\\s*(${COUNT_TOKEN})\\s*(?:or fewer|or less)\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(?:employee cap|headcount cap|team size|staff size|number of employees)\\s*(?:of|is|:|up to|maximum of)?\\s*(${COUNT_TOKEN})\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(?:fewer than|less than|under|below)\\s+(${COUNT_TOKEN})\\s+${EMPLOYEE_MOD}${EMPLOYEE_NOUN}\\b`,
        "iu",
      ),
      exact: true,
    },
    {
      pattern: new RegExp(
        `\\b${EMPLOYEE_NOUN}\\s*(?:of|is|are|:)?\\s*(?:fewer than|less than|under|below)\\s+(${COUNT_TOKEN})\\b`,
        "iu",
      ),
      exact: true,
    },
    {
      pattern: new RegExp(
        `\\b(?:employ|employs|employing|have|has|with)\\s+(?:at most|no more than|up to|fewer than|less than)\\s+(${COUNT_TOKEN})\\s+(?:employees|staff|workers|people)\\b`,
        "iu",
      ),
    },
  ];
  const minRules: Array<{ pattern: RegExp; strictMore?: boolean }> = [
    {
      pattern: new RegExp(
        `\\b(?:at least|minimum of|a minimum of|minimum|no fewer than|no less than|not less than)\\s+(${COUNT_TOKEN})\\s+${EMPLOYEE_MOD}${EMPLOYEE_NOUN}\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(${COUNT_TOKEN})\\s*(?:or more|or greater|\\+)\\s+${EMPLOYEE_MOD}${EMPLOYEE_NOUN}\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(?:more than|over|greater than|in excess of|above)\\s+(${COUNT_TOKEN})\\s+${EMPLOYEE_MOD}${EMPLOYEE_NOUN}\\b`,
        "iu",
      ),
      strictMore: true,
    },
    {
      pattern: new RegExp(
        `\\b${EMPLOYEE_NOUN}\\s*(?:of|is|are|:)?\\s*(?:at least|minimum of|no fewer than|no less than)\\s+(${COUNT_TOKEN})\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(?:employ|employs|employing|have|has)\\s+(?:at least|a minimum of)\\s+(${COUNT_TOKEN})\\s+(?:employees|staff|workers|people)\\b`,
        "iu",
      ),
    },
  ];
  const maxCandidates: number[] = [];
  const minCandidates: number[] = [];
  for (const unit of units) {
    for (const clause of unit.split(/\s*;\s*/u)) {
      for (const rule of maxRules) {
        const match = rule.pattern.exec(clause);
        if (!match) continue;
        const before = clause.slice(0, match.index);
        if (/(?:\bno\s+|\bnot\s+)$/iu.test(before)) continue;
        if (/^\s*%/u.test(clause.slice(match.index + match[0].length))) continue;
        const count = parseCount(match[1] ?? "");
        if (count === null || count < 1 || count > 200_000) continue;
        const cap = rule.exact ? count - 1 : count;
        if (cap >= 0) maxCandidates.push(cap);
      }
      for (const rule of minRules) {
        const match = rule.pattern.exec(clause);
        if (!match) continue;
        const before = clause.slice(0, match.index);
        if (/(?:\bno\s+|\bnot\s+|\bno more\s+|\bnot more\s+)$/iu.test(before)) continue;
        if (/^\s*%/u.test(clause.slice(match.index + match[0].length))) continue;
        const count = parseCount(match[1] ?? "");
        if (count === null || count < 1 || count > 200_000) continue;
        minCandidates.push(rule.strictMore ? count + 1 : count);
      }
    }
  }
  return compactLimits({
    ...(minCandidates.length ? { minEmployees: Math.max(...minCandidates) } : {}),
    ...(maxCandidates.length ? { maxEmployees: Math.min(...maxCandidates) } : {}),
  });
}

function countToMonths(count: number, unit: string): number {
  return /^m/iu.test(unit.trim()) ? count : count * 12;
}

function extractTenureLimits(units: readonly string[]): {
  minMonthsInBusiness?: number;
  maxYearsInBusiness?: number;
} {
  const unitPattern = `(${COUNT_TOKEN})\\s*(years?|yrs?|months?)`;
  const minPatterns = [
    new RegExp(
      `\\b(?:in business|in operation|operating|operated|open for business|doing business|established|founded|formed)\\s+(?:for\\s+)?(?:at least\\s+|a minimum of\\s+|no less than\\s+|not less than\\s+|minimum of\\s+)?${unitPattern}\\b`,
      "iu",
    ),
    new RegExp(
      `\\b(?:been|be)\\s+(?:in business|operating|in operation|open for business|doing business)\\s+(?:for\\s+)?(?:at least\\s+|a minimum of\\s+|no less than\\s+)?${unitPattern}\\b`,
      "iu",
    ),
    new RegExp(
      `\\b(?:at least|minimum of|a minimum of|no less than|not less than)\\s+${unitPattern}\\s+(?:in business|in operation|operating|of operation|of business|track record)\\b`,
      "iu",
    ),
    new RegExp(
      `\\b(${COUNT_TOKEN})\\s*(?:(?:years?|yrs?|months?)\\s*(?:or more|or older|or greater|\\+)?|(?:\\+|or more|or older|or greater)\\s*(?:years?|yrs?|months?)?)\\s+(?:in business|in operation|operating|of operation|of business|old)\\b`,
      "iu",
    ),
    new RegExp(
      `\\b(?:must|shall|needs? to|has to)\\s+(?:have\\s+been|be)\\s+(?:in business|operating|in operation|open for business)\\s+(?:for\\s+)?(${COUNT_TOKEN})\\s*(years?|yrs?|months?)\\s*(?:or more|or older|or greater|\\+)?\\b`,
      "iu",
    ),
    new RegExp(
      `\\b(?:must|shall|needs? to|has to)\\s+have\\s+(${COUNT_TOKEN})\\s*(?:\\+|or more|or older|or greater)?\\s*(years?|yrs?|months?)\\s*(?:or more|or older|or greater|\\+)?\\s+(?:in business|in operation|operating|of operation|of business|old)\\b`,
      "iu",
    ),
    new RegExp(
      `\\b(${COUNT_TOKEN})\\s*(?:years?|yrs?|months?)\\s+(?:of\\s+)?(?:operations?|operating history|in business|in operation)\\b`,
      "iu",
    ),
    new RegExp(
      `\\b(?:business|company|firm|startup|applicant)\\s+(?:must|shall|needs? to|has to)\\s+(?:be\\s+)?(?:at least\\s+)?${unitPattern}\\s*(?:old|of age)?\\b`,
      "iu",
    ),
  ];
  const maxPatterns: Array<{ pattern: RegExp; exact?: boolean }> = [
    {
      pattern: new RegExp(
        `\\b(?:in business|in operation|operating|operated|open for business|founded|formed|established)\\s*(?:for\\s+)?(?:less than|under|fewer than|no more than|not more than|at most|up to|maximum of|a maximum of|not exceeding)\\s+${unitPattern}\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(?:less than|under|fewer than|no more than|not more than|at most|up to)\\s+${unitPattern}\\s+(?:in business|in operation|operating|of operation|old)\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b${unitPattern}\\s*(?:or less|or fewer|or under)\\s+(?:in business|in operation|operating|old)?\\b`,
        "iu",
      ),
    },
    {
      pattern: new RegExp(
        `\\b(?:startups?|businesses|companies)\\s+(?:under|younger than|less than)\\s+${unitPattern}\\s*(?:old|in business|in operation)?\\b`,
        "iu",
      ),
    },
  ];
  const requirementCue =
    /\b(?:must|shall|require[sd]?|required|needs?|needed|minimum|at least|eligible|eligibility|applicants?|only|qualify|open to|for businesses|for startups)\b/iu;
  const businessCue =
    /\b(?:business(?:es)?|company|companies|firm|startup|operat(?:e|es|ed|ing)|in operation|in business|doing business|founded|formed|established)\b/iu;
  const minCandidates: number[] = [];
  const maxCandidates: number[] = [];
  for (const unit of units) {
    if (!businessCue.test(unit)) continue;
    for (const pattern of minPatterns) {
      const match = pattern.exec(unit);
      if (!match) continue;
      const before = unit.slice(0, match.index);
      if (/\b(?:not|never|no longer)\b[^.]{0,25}$/iu.test(before)) continue;
      const hasComparator =
        /(?:\b(?:at least|minimum|no less|not less|or more|or older)\b|\+)/iu.test(match[0]);
      if (!hasComparator && !requirementCue.test(unit)) continue;
      const count = parseCount(match[1] ?? "");
      const unitWord = match[2] ?? (/\b(?:months?|mos?)\b/iu.test(match[0]) ? "months" : "years");
      if (count === null || count <= 0 || count > 10_000) continue;
      const months = countToMonths(count, unitWord);
      if (months >= 1 && months <= 1_200) minCandidates.push(months);
    }
    for (const pattern of maxPatterns) {
      const match = pattern.pattern.exec(unit);
      if (!match) continue;
      const before = unit.slice(0, match.index);
      if (/\b(?:not|no)\s+$/iu.test(before)) continue;
      const matched = match[0];
      const count = parseCount(match[1] ?? "");
      const unitWord = match[2] ?? "years";
      if (count === null || count <= 0 || count > 10_000) continue;
      const strict = /\b(?:less than|under|fewer than|younger than)\b/iu.test(matched);
      if (
        !strict &&
        !requirementCue.test(unit) &&
        !/\b(?:up to|no more|not more|at most|maximum|or less|or fewer)\b/iu.test(matched)
      ) {
        continue;
      }
      const months = countToMonths(count, unitWord);
      const maxYears = strict
        ? unitWord.startsWith("m") || /^m/iu.test(unitWord)
          ? Math.floor((months - 1) / 12)
          : count - 1
        : /^m/iu.test(unitWord)
          ? Math.floor(months / 12)
          : count;
      if (maxYears >= 0 && maxYears <= 100) maxCandidates.push(maxYears);
    }
    // "Businesses older than 5 years are not eligible" allows up to 5 years.
    const overLimit =
      /\b(?:older than|more than|over)\s+(\d+)\s*(years?|yrs?|months?)\s*(?:old\s+)?(?:are|is)?\s*(?:not eligible|ineligible)\b/iu.exec(
        unit,
      );
    if (overLimit) {
      const count = parseCount(overLimit[1] ?? "");
      const unitWord = overLimit[2] ?? "years";
      if (count !== null && count > 0) {
        const maxYears = /^m/iu.test(unitWord) ? Math.floor(count / 12) : count;
        if (maxYears >= 0 && maxYears <= 100) maxCandidates.push(maxYears);
      }
    }
  }
  return compactLimits({
    ...(minCandidates.length ? { minMonthsInBusiness: Math.max(...minCandidates) } : {}),
    ...(maxCandidates.length ? { maxYearsInBusiness: Math.min(...maxCandidates) } : {}),
  });
}

const GENERIC_INDUSTRY =
  /^(?:etc\.?|and so on|other|others|all|any|various|related|similar|small business(?:es)?|business(?:es)?|for[- ]profit business(?:es)?|non-?profit(?:s)?|organizations?|entities|individuals?|companies|startups?)$/iu;
const STAGE_ONLY_INDUSTRY =
  /^(?:established|existing|operating|mature|growth|early[- ]stage|startup|start-ups?|pre[- ]launch|launch(?:ed)?|new|newly formed|micro|very small|home[- ]based|large|minority|women|veteran)(?:\s+(?:business(?:es)?|companies|firms|startups?|ventures|enterprises))?$/iu;
const SCOPE_ONLY_INDUSTRY =
  /\b(?:outside|within|inside|located in|based in|headquartered|out[- ]of[- ]state|out[- ]of[- ]country|out[- ]of[- ]town|non[- ]?local|non[- ]?resident|residing|residents?|geographic|geography|city limits?|county|other states?|other cities|abroad|international|foreign|statewide)\b/iu;

function cleanIndustryList(raw: string): string[] {
  const withoutNotes = raw
    .replace(/\([^)]*\)/gu, " ")
    .replace(/\[[^\]]*\]/gu, " ")
    .replace(/\b(?:naics|sic)\s*(?:codes?|industries)?\s*[:#]?\s*[\d,\s-]+/giu, " ")
    .trim();
  if (!withoutNotes) return [];
  const split = /[,;|•▪◦]/u.test(withoutNotes)
    ? withoutNotes.split(/[,;|•▪◦]/u)
    : withoutNotes.split(/\s+(?:and\/or|and|or)\s+/iu);
  const items: string[] = [];
  for (const part of split) {
    const item = part
      .replace(/^[\s\-–—*]+/u, "")
      .replace(/^(?:and\/or|and|or)\s+/iu, "")
      .replace(/\s+(?:and\/or|and|or)$/iu, "")
      .replace(
        /\b(?:industries|industry|sectors?|business types?|types? of businesses?|businesses?|activities|trades?)\b\.?\s*$/iu,
        "",
      )
      .replace(/[.;:]+$/u, "")
      .replace(/^the\s+/iu, "")
      .replace(/\s+/gu, " ")
      .trim()
      .toLowerCase();
    if (item.length < 2 || item.length > 70) continue;
    if (
      GENERIC_INDUSTRY.test(item) ||
      STAGE_ONLY_INDUSTRY.test(item) ||
      SCOPE_ONLY_INDUSTRY.test(item)
    ) {
      continue;
    }
    if (items.includes(item)) continue;
    items.push(item);
    if (items.length >= 12) break;
  }
  return items;
}

function extractIndustries(units: readonly string[]): {
  eligibleIndustries?: string[];
  excludedIndustries?: string[];
} {
  const eligiblePatterns = [
    /\b(?:eligible|targeted|target|priority|supported|qualifying|approved)\s+(?:business\s+)?(?:industries|sectors|trades|business types|types of business(?:es)?)\s*(?:include|includes|are|means|:|-)\s*([^.\n]{3,300})/iu,
    /\b(?:industries|sectors|trades|business types)\s+(?:that are\s+)?eligible\s*(?:include|are|:|-)\s*([^.\n]{3,300})/iu,
    /\b(?:must|required to|only)\s+(?:be\s+)?(?:engaged in|operate in|operating in|work in|belong to)\s+(?:one of\s+)?(?:the following\s+)?(?:eligible\s+)?(?:industries|sectors|trades)\s*[:-]?\s*([^.\n]{3,300})/iu,
    /\b(?:eligible|qualifying)\s+(?:business\s+)?(?:industries|sectors)\s*\(([^)]{3,300})\)/iu,
    /\b(?:eligible|qualifying)\s+(?:business\s+)?(?:industries|sectors)\s*[:-]\s*([^.\n]{3,300})/iu,
  ];
  const excludedPatterns = [
    /\b(?:ineligible|excluded|non-?eligible|not eligible|not funded|prohibited)\s+(?:business\s+)?(?:industries|sectors|trades|business types|types of business(?:es)?)\s*(?:include|includes|are|:|-)\s*([^.\n]{3,300})/iu,
    /\b(?:industries|sectors|trades|business types)\s+(?:that are\s+)?(?:not eligible|ineligible|excluded|not funded)\s*(?:include|are|:|-)\s*([^.\n]{3,300})/iu,
    /\b(?:does|do|will)\s+not\s+fund\s+([^.\n]{3,300})/iu,
    /\b(?:the following\s+)?(?:industries|sectors|businesses)\s+(?:are|is)\s+not\s+eligible\s*[:-]?\s*([^.\n]{3,300})/iu,
    /\b([^.\n]{3,200}?)\s+(?:industries|sectors|businesses)\s+(?:are|is)\s+not\s+eligible/iu,
    /\bnot eligible\s*[:-]\s*([^.\n]{3,300})/iu,
  ];
  let eligible: string[] = [];
  let excluded: string[] = [];
  for (const unit of units) {
    if (!eligible.length) {
      for (const pattern of eligiblePatterns) {
        const match = pattern.exec(unit);
        if (!match) continue;
        const list = cleanIndustryList(match[1] ?? "");
        if (list.length) {
          eligible = list;
          break;
        }
      }
    }
    if (!excluded.length) {
      for (const pattern of excludedPatterns) {
        const match = pattern.exec(unit);
        if (!match) continue;
        const list = cleanIndustryList(match[1] ?? "");
        if (list.length) {
          excluded = list;
          break;
        }
      }
    }
  }
  return compactLimits({
    ...(eligible.length ? { eligibleIndustries: eligible } : {}),
    ...(excluded.length ? { excludedIndustries: excluded } : {}),
  });
}

function cleanLicensePhrase(raw: string): string {
  let value = raw
    .replace(/^[^a-z0-9]+/iu, "")
    .replace(/[.,;:]+$/u, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase()
    .replace(/licence/gu, "license");
  value = value.replace(
    /^(?:(?:a|an|the|valid|current|active|copy of|proof of|their|your|a copy of|proof of a)\s+)+/iu,
    "",
  );
  value = value
    .replace(/contractor'?s?/gu, "contractor")
    .replace(/plumber'?s?/gu, "plumber")
    .replace(/electrician'?s?/gu, "electrician")
    .replace(/vendor'?s?/gu, "vendor")
    .replace(/peddler'?s?/gu, "peddler")
    .replace(/\s+/gu, " ")
    .trim();
  if (!value) return "";
  if (value === "license") return "business license";
  if (value === "permit") return "business permit";
  if (value === "certification") return "business certification";
  return value;
}

function extractRequiredLicenses(units: readonly string[]): string[] {
  const phrase =
    /\b((?:(?:valid|current|active|required|state|local|city|county|municipal|occupational|professional|trade|general|business|sales tax|health|food(?: service| handler| safety)?|home occupation|liquor|contractor'?s?|electrician'?s?|plumber'?s?|cosmetology|child ?care|operating|export|import|building|zoning|fire|sign|peddler'?s?|vendor'?s?|itinerant|resale|tax)\s+){1,4}(?:license|licence|permit|certification))\b/giu;
  const barePhrase =
    /\b(?:must|shall|require[sd]?|required|needs?|have to|has to)\s+(?:have|hold|possess|maintain|obtain|provide|submit|include)\s+(?:a\s+|an\s+|the\s+)?(?:valid\s+|current\s+|active\s+)?(?:license|licence|permit|certification)\b|\b(?:a\s+|an\s+)(?:valid\s+)?(?:license|licence|permit|certification)\s+(?:is|are)\s+required\b/iu;
  const requirementCue =
    /\b(?:must|shall|require[sd]?|required|needs?|needed|have to|has to|hold|holds|possess|maintain|obtain|provide|submit|include|attach|only|eligible|currently hold|valid)\b/iu;
  const negation =
    /\b(?:no|not|without|does not|do not|don'?t|isn'?t|aren'?t|need not)\b[^.]{0,30}\b(?:required|needed|necessary|license|licence|permit)\b/iu;
  const found: string[] = [];
  const push = (raw: string) => {
    const value = cleanLicensePhrase(raw);
    if (!value || value.length > 70) return;
    if (found.includes(value)) return;
    if (found.length >= 6) return;
    found.push(value);
  };
  for (const unit of units) {
    if (negation.test(unit)) continue;
    if (/\b(?:drivers?'?|driver|marriage)\s+license\b/iu.test(unit)) continue;
    let match: RegExpExecArray | null;
    phrase.lastIndex = 0;
    let matched = false;
    while ((match = phrase.exec(unit)) !== null) {
      const before = unit.slice(Math.max(0, match.index - 80), match.index);
      const after = unit.slice(phrase.lastIndex, phrase.lastIndex + 50);
      if (!requirementCue.test(`${before} ${after}`)) continue;
      push(match[1] ?? "");
      matched = true;
    }
    if (!matched && barePhrase.test(unit)) {
      if (/\bpermit\b/iu.test(unit) && !/\blicen[cs]e\b/iu.test(unit)) push("permit");
      else if (/\bcertification\b/iu.test(unit) && !/\blicen[cs]e\b/iu.test(unit)) {
        push("certification");
      } else push("license");
      matched = true;
    }
    if (!matched) {
      const beLicensed =
        /\b(?:must|shall|required to|needs? to)\s+be\s+(?:a\s+)?(?:validly\s+)?licensed\b/iu.test(
          unit,
        );
      const licensedNoun = requirementCue.test(unit)
        ? /\blicensed\s+(?!(?:and|or)\b)([a-z][a-z' -]{1,38})\b/iu.exec(unit)
        : null;
      if (beLicensed || licensedNoun) {
        const noun = licensedNoun?.[1]?.trim() ?? "";
        push(
          noun &&
            /^(?:contractor|electrician|plumber|cosmetologist|barber|child ?care provider|daycare|food handler|restaurant|vendor)\b/iu.test(
              noun,
            )
            ? `${noun} license`
            : "business license",
        );
      }
    }
  }
  return found;
}

function negatedStage(unit: string, match: RegExpExecArray): boolean {
  const before = unit.slice(Math.max(0, match.index - 45), match.index);
  const after = unit.slice(match.index + match[0].length, match.index + match[0].length + 40);
  return (
    /\b(?:not|no longer|excluding|ineligible|excluded|cannot|can't|may not|do not|does not)\b[^.;]{0,25}$/iu.test(
      before,
    ) ||
    /^[^.;]{0,30}\b(?:not eligible|ineligible|excluded|not available|may not apply|cannot apply|do not qualify|does not qualify)\b/iu.test(
      after,
    )
  );
}

function extractStageTags(
  units: readonly string[],
  limits: HardEligibilityLimits,
): string[] | undefined {
  const tags = new Set<string>();
  let explicit = false;
  const preLaunchPattern = /\b(?:pre[- ]?launch|idea[- ]?stage|concept[- ]?stage)\b/giu;
  const earlyPattern =
    /\b(?:startups?|start-ups?|early[- ]?stage|seed[- ]?stage|newly (?:formed|launched|established)|new businesses?)\b/giu;
  const laterPattern =
    /\b(?:established (?:businesses?|companies|firms)|existing (?:for[- ]profit )?business(?:es)?|mature businesses?|growth[- ]?stage|scale[- ]?ups?|operating (?:businesses?|companies))\b/giu;
  const firstUnnegated = (unit: string, pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(unit)) !== null) {
      if (!negatedStage(unit, match)) return match;
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
    return null;
  };
  const broadStage = units.some((unit) =>
    [
      /\b(?:any|all|every|regardless of|no matter (?:what|the))\s+(?:business\s+)?stage\b|\bat any stage\b|\bfor all stages?\b/iu,
      /\b(?:new\s+(?:business(?:es)?|companies|firms|startups?|ventures|enterprises)|startups?|start-ups?|early[- ]?stage|pre[- ]?launch|idea[- ]?stage)\b[^.]{0,30}\b(?:and|or|to)\b[^.]{0,30}\b(?:established|existing|operating|mature)\b/iu,
      /\b(?:established|existing|operating|mature)\b[^.]{0,30}\b(?:and|or)\b[^.]{0,30}\b(?:new\s+(?:business(?:es)?|companies|firms|startups?|ventures|enterprises)|startups?|start-ups?|early[- ]?stage|pre[- ]?launch|idea[- ]?stage)\b/iu,
      /\bnew\s+(?:and|or)\s+(?:established|existing|operating|mature)\s+(?:business(?:es)?|companies|firms|startups?|ventures|enterprises)\b/iu,
      /\b(?:established|existing|operating|mature)\s+(?:and|or)\s+new\s+(?:business(?:es)?|companies|firms|startups?|ventures|enterprises)\b/iu,
      /\bsmall businesses?\b[^.]{0,30}\b(?:startups?|new businesses?|early[- ]?stage|idea[- ]?stage|pre[- ]?launch)\b/iu,
      /\b(?:startups?|new businesses?|early[- ]?stage|idea[- ]?stage|pre[- ]?launch)\b[^.]{0,30}\bsmall businesses?\b/iu,
      /\bidea\b[^.]{0,25}\bexisting\b|\bexisting\b[^.]{0,25}\bidea\b/iu,
    ].some((pattern) => pattern.test(unit)),
  );
  for (const unit of units) {
    if (
      firstUnnegated(unit, preLaunchPattern) &&
      /\b(?:stage|business(?:es)?|startups?|founders?|companies|ventures|open to|only|for|eligible|applicants?)\b/iu.test(
        unit,
      )
    ) {
      tags.add("pre_launch");
      tags.add("0_to_12_months");
      explicit = true;
    }
    if (
      firstUnnegated(unit, earlyPattern) &&
      /\b(?:stage|open to|only|eligible|must be|designed for|intended for|accepts?|targets?|for startups?|for new businesses?|for early)\b/iu.test(
        unit,
      )
    ) {
      const matched = firstUnnegated(unit, earlyPattern)?.[0] ?? "";
      if (/\bnew businesses?\b/iu.test(matched) && /\band\s+established\b/iu.test(unit)) {
        tags.add("startup");
        tags.add("early_stage");
        tags.add("established");
        tags.add("operating");
      } else {
        tags.add("startup");
        tags.add("early_stage");
      }
      explicit = true;
    }
    const later = firstUnnegated(unit, laterPattern);
    if (later) {
      if (/\b(?:growth[- ]?stage|scale[- ]?ups?)\b/iu.test(later[0])) tags.add("growth");
      else {
        tags.add("established");
        tags.add("operating");
      }
      explicit = true;
    }
  }
  const minMonths = limits.minMonthsInBusiness;
  if (minMonths !== undefined && minMonths > 0) {
    if (minMonths >= 12) {
      tags.add("established");
      tags.add("operating");
    } else {
      tags.add("early_stage");
      tags.add("startup");
      tags.add("0_to_12_months");
    }
    explicit = true;
  }
  if (limits.maxYearsInBusiness !== undefined) {
    if (limits.maxYearsInBusiness <= 3) {
      tags.add("startup");
      tags.add("early_stage");
      explicit = true;
    }
    if (limits.maxYearsInBusiness <= 1) tags.add("0_to_12_months");
  }
  if (broadStage) return [...DEFAULT_STAGE_TAGS];
  if (!explicit || tags.size === 0) return undefined;
  return Array.from(tags);
}

export type HardLimitGrantFields = {
  minAge?: number;
  maxAge?: number;
  maxAnnualRevenue?: number;
  minEmployees?: number;
  maxEmployees?: number;
  maxYearsInBusiness?: number;
  eligibleIndustries?: string[];
  excludedIndustries?: string[];
  requiredLicenses?: string[];
};

/** One conversion from limits to UnifiedGrant fields; shared by directory and site rows. */
export function hardLimitGrantFields(limits: HardEligibilityLimits): HardLimitGrantFields {
  const clean = compactLimits(limits);
  return {
    ...(clean.minAge !== undefined ? { minAge: clean.minAge } : {}),
    ...(clean.maxAge !== undefined ? { maxAge: clean.maxAge } : {}),
    ...(clean.maxAnnualRevenue !== undefined ? { maxAnnualRevenue: clean.maxAnnualRevenue } : {}),
    ...(clean.minEmployees !== undefined ? { minEmployees: clean.minEmployees } : {}),
    ...(clean.maxEmployees !== undefined ? { maxEmployees: clean.maxEmployees } : {}),
    ...(clean.maxYearsInBusiness !== undefined
      ? { maxYearsInBusiness: clean.maxYearsInBusiness }
      : {}),
    ...(clean.eligibleIndustries?.length ? { eligibleIndustries: clean.eligibleIndustries } : {}),
    ...(clean.excludedIndustries?.length ? { excludedIndustries: clean.excludedIndustries } : {}),
    ...(clean.requiredLicenses?.length ? { requiredLicenses: clean.requiredLicenses } : {}),
  };
}

export type HardLimitPreviewFields = {
  minAge?: number;
  maxAge?: number;
  maxAnnualRevenue?: number;
  minEmployees?: number;
  maxEmployees?: number;
  maxYearsInBusiness?: number;
  eligible_industries?: string[];
  excluded_industries?: string[];
  required_licenses?: string[];
  stage_tags?: string[];
};

/** One conversion from limits to public preview row fields. */
export function hardLimitPreviewFields(limits: HardEligibilityLimits): HardLimitPreviewFields {
  const clean = compactLimits(limits);
  return {
    ...(clean.minAge !== undefined ? { minAge: clean.minAge } : {}),
    ...(clean.maxAge !== undefined ? { maxAge: clean.maxAge } : {}),
    ...(clean.maxAnnualRevenue !== undefined ? { maxAnnualRevenue: clean.maxAnnualRevenue } : {}),
    ...(clean.minEmployees !== undefined ? { minEmployees: clean.minEmployees } : {}),
    ...(clean.maxEmployees !== undefined ? { maxEmployees: clean.maxEmployees } : {}),
    ...(clean.maxYearsInBusiness !== undefined
      ? { maxYearsInBusiness: clean.maxYearsInBusiness }
      : {}),
    ...(clean.eligibleIndustries?.length ? { eligible_industries: clean.eligibleIndustries } : {}),
    ...(clean.excludedIndustries?.length ? { excluded_industries: clean.excludedIndustries } : {}),
    ...(clean.requiredLicenses?.length ? { required_licenses: clean.requiredLicenses } : {}),
    ...(clean.stageTags?.length ? { stage_tags: clean.stageTags } : {}),
  };
}

export function compactLimits(limits: HardEligibilityLimits): HardEligibilityLimits {
  const out: HardEligibilityLimits = {};
  const numberFields = [
    "minAge",
    "maxAge",
    "maxAnnualRevenue",
    "minEmployees",
    "maxEmployees",
    "minMonthsInBusiness",
    "maxYearsInBusiness",
  ] as const;
  for (const key of numberFields) {
    const value = limits[key];
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
  }
  const listFields = [
    "eligibleIndustries",
    "excludedIndustries",
    "requiredLicenses",
    "stageTags",
  ] as const;
  for (const key of listFields) {
    const value = limits[key];
    if (!Array.isArray(value)) continue;
    const list = [...new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean))];
    if (list.length) out[key] = list;
  }
  return out;
}

/** Read a stored limits object without trusting the JSON shape. */
export function normalizeHardLimits(value: unknown): HardEligibilityLimits {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const number = (
    key: keyof HardEligibilityLimits,
    min: number,
    max: number,
  ): number | undefined => {
    const candidate = raw[key];
    const parsed =
      typeof candidate === "number"
        ? candidate
        : typeof candidate === "string"
          ? Number(candidate)
          : NaN;
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) return undefined;
    return Math.round(parsed * 100) / 100;
  };
  const list = (
    key: keyof HardEligibilityLimits,
    maxItems: number,
    maxLength: number,
  ): string[] | undefined => {
    const candidate = raw[key];
    if (!Array.isArray(candidate)) return undefined;
    const items = candidate
      .map((item) =>
        String(item ?? "")
          .replace(/\s+/gu, " ")
          .trim()
          .slice(0, maxLength),
      )
      .filter(Boolean);
    const unique = [...new Set(items)].slice(0, maxItems);
    return unique.length ? unique : undefined;
  };
  const out: HardEligibilityLimits = {};
  const minAge = number("minAge", 13, 100);
  if (minAge !== undefined) out.minAge = minAge;
  const maxAge = number("maxAge", 13, 100);
  if (maxAge !== undefined) out.maxAge = maxAge;
  const maxAnnualRevenue = number("maxAnnualRevenue", 1_000, 1_000_000_000_000);
  if (maxAnnualRevenue !== undefined) out.maxAnnualRevenue = maxAnnualRevenue;
  const minEmployees = number("minEmployees", 1, 200_000);
  if (minEmployees !== undefined) out.minEmployees = minEmployees;
  const maxEmployees = number("maxEmployees", 0, 200_000);
  if (maxEmployees !== undefined) out.maxEmployees = maxEmployees;
  const minMonths = number("minMonthsInBusiness", 1, 1_200);
  if (minMonths !== undefined) out.minMonthsInBusiness = minMonths;
  const maxYears = number("maxYearsInBusiness", 0, 100);
  if (maxYears !== undefined) out.maxYearsInBusiness = maxYears;
  const eligibleIndustries = list("eligibleIndustries", 12, 70);
  if (eligibleIndustries !== undefined) out.eligibleIndustries = eligibleIndustries;
  const excludedIndustries = list("excludedIndustries", 12, 70);
  if (excludedIndustries !== undefined) out.excludedIndustries = excludedIndustries;
  const requiredLicenses = list("requiredLicenses", 6, 70);
  if (requiredLicenses !== undefined) out.requiredLicenses = requiredLicenses;
  const stageTags = list("stageTags", 12, 40);
  if (stageTags !== undefined) out.stageTags = stageTags;
  return out;
}

/** Field-by-field merge where the second value wins only where it is stated. */
export function mergeHardLimits(
  base: HardEligibilityLimits | undefined,
  override: HardEligibilityLimits | undefined,
): HardEligibilityLimits {
  const left = compactLimits(base ?? {});
  const right = compactLimits(override ?? {});
  return compactLimits({ ...left, ...right });
}

export function hasHardLimits(limits: HardEligibilityLimits): boolean {
  return Object.keys(compactLimits(limits)).length > 0;
}

/** Extract structured limits from a page, notice, summary or rules file. */
export function extractHardEligibilityLimits(text: string): HardEligibilityLimits {
  const source = String(text ?? "");
  if (!source.trim()) return {};
  const units = limitUnits(source);
  const age = detectApplicantRequirements(source);
  const revenue = extractRevenueCap(units);
  const employees = extractEmployeeLimits(units);
  const tenure = extractTenureLimits(units);
  const industries = extractIndustries(units);
  const requiredLicenses = extractRequiredLicenses(units);
  const base = compactLimits({
    ...(age.ageMin !== null ? { minAge: age.ageMin } : {}),
    ...(age.ageMax !== null ? { maxAge: age.ageMax } : {}),
    ...(revenue !== undefined ? { maxAnnualRevenue: revenue } : {}),
    ...employees,
    ...tenure,
    ...industries,
    ...(requiredLicenses.length ? { requiredLicenses } : {}),
  });
  const stageTags = extractStageTags(units, base);
  return compactLimits({ ...base, ...(stageTags !== undefined ? { stageTags } : {}) });
}

const INDUSTRY_ALIASES: Record<string, string[]> = {
  "child care": ["childcare", "daycare", "day care", "preschool", "early childhood"],
  childcare: ["child care", "daycare", "day care", "preschool"],
  manufacturing: ["manufacturer", "factory", "fabrication", "assembly", "maker"],
  construction: ["contractor", "trades", "plumbing", "electrical", "hvac", "builder"],
  "food and beverage": ["restaurant", "bakery", "cafe", "catering", "food truck", "food service"],
  "food service": ["restaurant", "bakery", "cafe", "catering", "food truck"],
  retail: ["shop", "storefront", "boutique", "merchant", "ecommerce", "e-commerce"],
  agriculture: ["farm", "ranch", "agriculture", "crop", "livestock", "dairy"],
  technology: ["software", "saas", "tech", "app", "developer", "it services", "cyber"],
  healthcare: ["health", "medical", "clinic", "dental", "therapy", "pharmacy"],
  "professional services": [
    "consulting",
    "consultant",
    "accounting",
    "bookkeeping",
    "marketing",
    "design",
  ],
  construction_trades: ["construction", "contractor", "plumbing", "electrical", "hvac"],
  hospitality: ["restaurant", "hotel", "cafe", "catering", "tourism", "food"],
  "creative industries": ["artist", "photography", "designer", "creative", "music", "maker"],
  logistics: ["trucking", "delivery", "freight", "courier", "transportation", "shipping"],
  transportation: ["trucking", "delivery", "freight", "courier", "transportation", "rideshare"],
  "beauty and personal care": ["salon", "barber", "spa", "cosmetology", "stylist", "nail"],
  "real estate": ["property", "rental", "landlord", "realtor"],
};

function normalizeWords(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function phraseMatches(haystack: string, phrase: string): boolean {
  const wanted = normalizeWords(phrase);
  if (!wanted) return false;
  if (
    new RegExp(`(?:^|\\s)${wanted.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?:\\s|$)`, "u").test(
      haystack,
    )
  ) {
    return true;
  }
  const tokens = wanted.split(" ").filter((token) => token.length > 2);
  if (!tokens.length) return false;
  const hayTokens = new Set(haystack.split(" ").filter(Boolean));
  return tokens.every(
    (token) =>
      hayTokens.has(token) ||
      hayTokens.has(`${token}s`) ||
      hayTokens.has(token.replace(/s$/u, "")) ||
      [...hayTokens].some((word) => word.startsWith(token) && token.length >= 4),
  );
}

/**
 * True when a business description matches one of the funder's named
 * industries. A short alias table keeps "daycare" matched to "child care".
 */
export function industryListMatches(profileText: string, industries: readonly string[]): boolean {
  const haystack = normalizeWords(profileText);
  if (!haystack) return false;
  return industries.some((industry) => {
    if (phraseMatches(haystack, industry)) return true;
    const aliases = INDUSTRY_ALIASES[normalizeWords(industry)] ?? [];
    return aliases.some((alias) => phraseMatches(haystack, alias));
  });
}

export type HardLimitFactKey =
  "annualRevenue" | "employeeCount" | "ownerAgeBand" | "monthsInBusiness" | "hasRequiredLicenses";

export type HardLimitFactsInput = {
  annualRevenue?: number | null | undefined;
  employeeCount?: number | null | undefined;
  ownerAge?: number | null | undefined;
  ownerAgeBand?: string | null | undefined;
  monthsInBusiness?: number | null | undefined;
  yearsInBusiness?: number | null | undefined;
  industryText?: string | undefined;
  hasRequiredLicenses?: boolean | null | undefined;
  lifecycleStage?: string | null | undefined;
};

export type HardLimitFinding = {
  code:
    | "age_min"
    | "age_max"
    | "revenue_cap"
    | "max_employees"
    | "min_employees"
    | "min_months"
    | "max_years"
    | "excluded_industry"
    | "eligible_industry"
    | "license"
    | "stage";
  severity: "block" | "unknown";
  message: string;
  fact?: HardLimitFactKey;
  missingLabel?: string;
};

/**
 * One shared decision table for every surface. The same stated limits and the
 * same known facts always give the same block or missing-fact finding; callers
 * only choose how to show it (hide, ask, block, caution or warn).
 */
export function evaluateHardLimits(
  limits: HardEligibilityLimits,
  facts: HardLimitFactsInput,
  options: { subject?: string } = {},
): HardLimitFinding[] {
  const subject = options.subject ?? "This program";
  const findings: HardLimitFinding[] = [];
  const ageRange =
    typeof facts.ownerAge === "number" && Number.isFinite(facts.ownerAge)
      ? { minYears: facts.ownerAge, maxYears: facts.ownerAge }
      : ageRangeForBand(facts.ownerAgeBand);
  if (limits.minAge !== undefined) {
    if (ageRange && ageRange.maxYears < limits.minAge) {
      findings.push({
        code: "age_min",
        severity: "block",
        message: `${subject} requires applicants to be age ${limits.minAge} or older.`,
      });
    } else if (!ageRange) {
      findings.push({
        code: "age_min",
        severity: "unknown",
        fact: "ownerAgeBand",
        missingLabel: "owner age",
        message: `${subject} requires applicants to be age ${limits.minAge} or older.`,
      });
    }
  }
  if (limits.maxAge !== undefined) {
    if (ageRange && ageRange.minYears > limits.maxAge) {
      findings.push({
        code: "age_max",
        severity: "block",
        message: `${subject} is limited to applicants age ${limits.maxAge} or younger.`,
      });
    } else if (!ageRange) {
      findings.push({
        code: "age_max",
        severity: "unknown",
        fact: "ownerAgeBand",
        missingLabel: "owner age",
        message: `${subject} is limited to applicants age ${limits.maxAge} or younger.`,
      });
    }
  }
  if (limits.maxAnnualRevenue !== undefined) {
    const revenue = facts.annualRevenue;
    const known = typeof revenue === "number" && Number.isFinite(revenue);
    if (known && revenue > limits.maxAnnualRevenue) {
      findings.push({
        code: "revenue_cap",
        severity: "block",
        message: `${subject} limits annual revenue to ${moneyLabel(limits.maxAnnualRevenue)}.`,
      });
    } else if (!known) {
      findings.push({
        code: "revenue_cap",
        severity: "unknown",
        fact: "annualRevenue",
        missingLabel: "annual revenue",
        message: `${subject} limits annual revenue to ${moneyLabel(limits.maxAnnualRevenue)}.`,
      });
    }
  }
  if (limits.maxEmployees !== undefined) {
    const employees = facts.employeeCount;
    const known = typeof employees === "number" && Number.isFinite(employees);
    if (known && employees > limits.maxEmployees) {
      findings.push({
        code: "max_employees",
        severity: "block",
        message: `${subject} is for businesses with ${limits.maxEmployees} employees or fewer.`,
      });
    } else if (!known) {
      findings.push({
        code: "max_employees",
        severity: "unknown",
        fact: "employeeCount",
        missingLabel: "employee count",
        message: `${subject} allows ${limits.maxEmployees} employees or fewer.`,
      });
    }
  }
  if (limits.minEmployees !== undefined) {
    const employees = facts.employeeCount;
    const known = typeof employees === "number" && Number.isFinite(employees);
    if (known && employees < limits.minEmployees) {
      findings.push({
        code: "min_employees",
        severity: "block",
        message: `${subject} is for businesses with at least ${limits.minEmployees} employees.`,
      });
    } else if (!known) {
      findings.push({
        code: "min_employees",
        severity: "unknown",
        fact: "employeeCount",
        missingLabel: "employee count",
        message: `${subject} requires at least ${limits.minEmployees} employees.`,
      });
    }
  }
  const months =
    typeof facts.monthsInBusiness === "number" && Number.isFinite(facts.monthsInBusiness)
      ? facts.monthsInBusiness
      : typeof facts.yearsInBusiness === "number" && Number.isFinite(facts.yearsInBusiness)
        ? facts.yearsInBusiness * 12
        : null;
  if (limits.minMonthsInBusiness !== undefined) {
    if (months === null) {
      findings.push({
        code: "min_months",
        severity: "unknown",
        fact: "monthsInBusiness",
        missingLabel: "business age",
        message: `${subject} requires a business open at least ${limits.minMonthsInBusiness} months.`,
      });
    } else if (months < limits.minMonthsInBusiness) {
      findings.push({
        code: "min_months",
        severity: "block",
        message: `${subject} requires a business open at least ${limits.minMonthsInBusiness} months.`,
      });
    }
  }
  if (limits.maxYearsInBusiness !== undefined) {
    if (months === null) {
      findings.push({
        code: "max_years",
        severity: "unknown",
        fact: "monthsInBusiness",
        missingLabel: "business age",
        message: `${subject} is limited to businesses open no more than ${limits.maxYearsInBusiness} years.`,
      });
    } else if (Math.floor(months / 12) > limits.maxYearsInBusiness) {
      findings.push({
        code: "max_years",
        severity: "block",
        message: `${subject} is limited to businesses open no more than ${limits.maxYearsInBusiness} years.`,
      });
    }
  }
  const industryText = (facts.industryText ?? "").trim();
  if (limits.excludedIndustries?.length && industryText) {
    if (industryListMatches(industryText, limits.excludedIndustries)) {
      findings.push({
        code: "excluded_industry",
        severity: "block",
        message: `${subject} does not fund these businesses: ${limits.excludedIndustries.join(", ")}.`,
      });
    }
  }
  if (limits.eligibleIndustries?.length && industryText) {
    if (!industryListMatches(industryText, limits.eligibleIndustries)) {
      findings.push({
        code: "eligible_industry",
        severity: "block",
        message: `${subject} is limited to these industries: ${limits.eligibleIndustries.join(", ")}.`,
      });
    }
  }
  if (limits.requiredLicenses?.length) {
    const list = limits.requiredLicenses.join(", ");
    if (facts.hasRequiredLicenses === false) {
      findings.push({
        code: "license",
        severity: "block",
        message: `${subject} requires ${list}.`,
      });
    } else if (facts.hasRequiredLicenses !== true) {
      findings.push({
        code: "license",
        severity: "unknown",
        fact: "hasRequiredLicenses",
        missingLabel: "license or permit",
        message: `${subject} requires ${list}.`,
      });
    }
  }
  const stageBlock = stageLimitBlock(limits.stageTags, facts, subject);
  if (stageBlock) findings.push({ code: "stage", severity: "block", message: stageBlock });
  return findings;
}

function stageLimitBlock(
  stageTags: readonly string[] | undefined,
  facts: HardLimitFactsInput,
  subject: string,
): string | null {
  const tags = new Set((stageTags ?? []).map((tag) => tag.toLowerCase()));
  if (!tags.size || tags.has("all_stages") || tags.has("0_plus")) return null;
  const preLaunchTag = tags.has("pre_launch");
  const earlyTag = preLaunchTag || tags.has("startup") || tags.has("early_stage");
  const laterTag = tags.has("established") || tags.has("operating") || tags.has("growth");
  if (earlyTag && laterTag) return null;
  const derived = businessStageFromLifecycle(facts.lifecycleStage);
  const months =
    typeof facts.monthsInBusiness === "number" && Number.isFinite(facts.monthsInBusiness)
      ? facts.monthsInBusiness
      : typeof facts.yearsInBusiness === "number" && Number.isFinite(facts.yearsInBusiness)
        ? facts.yearsInBusiness * 12
        : null;
  const stage =
    derived ??
    (months === null
      ? null
      : months <= 0
        ? "pre_launch"
        : months < 12
          ? "early_business"
          : "established");
  if (!stage) return null;
  if (preLaunchTag && !tags.has("startup") && !tags.has("early_stage") && !laterTag) {
    return stage === "pre_launch"
      ? null
      : `${subject} is for pre-launch businesses. Your profile is past launch.`;
  }
  if (earlyTag && !laterTag && stage === "established") {
    return `${subject} is for early-stage or startup businesses. Your profile is an established business.`;
  }
  if (laterTag && !earlyTag && stage !== "established") {
    return stage === "pre_launch"
      ? `${subject} is for established businesses. Your profile is pre-launch.`
      : `${subject} is for established businesses. Your profile is an early-stage business.`;
  }
  return null;
}

function moneyLabel(amount: number): string {
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}

function tenureLabel(months: number): string {
  if (months % 12 === 0) return `${months / 12} ${months / 12 === 1 ? "year" : "years"}`;
  return `${months} ${months === 1 ? "month" : "months"}`;
}

/** Plain lines for a card or playbook. Every line comes from a stated field. */
export function hardLimitLabels(limits: HardEligibilityLimits): string[] {
  const labels: string[] = [];
  if (limits.minAge !== undefined || limits.maxAge !== undefined) {
    if (limits.minAge !== undefined && limits.maxAge !== undefined) {
      labels.push(`Ages ${limits.minAge} to ${limits.maxAge}`);
    } else if (limits.minAge !== undefined) {
      labels.push(limits.minAge <= 18 ? "Age 18 or older" : `Age ${limits.minAge} or older`);
    } else if (limits.maxAge !== undefined) {
      labels.push(`Age ${limits.maxAge} or younger`);
    }
  }
  if (limits.maxAnnualRevenue !== undefined) {
    labels.push(`Annual revenue capped at ${moneyLabel(limits.maxAnnualRevenue)}`);
  }
  if (limits.maxEmployees !== undefined) {
    labels.push(
      limits.maxEmployees === 0
        ? "No employees"
        : `${limits.maxEmployees} ${limits.maxEmployees === 1 ? "employee" : "employees"} or fewer`,
    );
  }
  if (limits.minEmployees !== undefined) {
    labels.push(
      `At least ${limits.minEmployees} ${limits.minEmployees === 1 ? "employee" : "employees"}`,
    );
  }
  if (limits.minMonthsInBusiness !== undefined) {
    labels.push(`In business at least ${tenureLabel(limits.minMonthsInBusiness)}`);
  }
  if (limits.maxYearsInBusiness !== undefined) {
    labels.push(
      limits.maxYearsInBusiness === 0
        ? "Less than 1 year in business"
        : `No more than ${limits.maxYearsInBusiness} ${limits.maxYearsInBusiness === 1 ? "year" : "years"} in business`,
    );
  }
  if (limits.eligibleIndustries?.length) {
    labels.push(`Eligible industries: ${limits.eligibleIndustries.join(", ")}`);
  }
  if (limits.excludedIndustries?.length) {
    labels.push(`Not eligible: ${limits.excludedIndustries.join(", ")}`);
  }
  if (limits.requiredLicenses?.length) {
    labels.push(`Requires: ${limits.requiredLicenses.join(", ")}`);
  }
  const stage = limits.stageTags ?? [];
  if (stage.length && !stage.includes("all_stages")) {
    const early =
      stage.includes("pre_launch") || stage.includes("startup") || stage.includes("early_stage");
    const later =
      stage.includes("established") || stage.includes("operating") || stage.includes("growth");
    if (early && later) {
      labels.push("Stage: early-stage through established businesses");
    } else if (stage.includes("pre_launch")) {
      labels.push("Stage: pre-launch businesses");
    } else if (stage.includes("growth")) {
      labels.push("Stage: growth-stage businesses");
    } else if (stage.includes("established") || stage.includes("operating")) {
      labels.push("Stage: established or operating businesses");
    } else if (stage.includes("early_stage") || stage.includes("startup")) {
      labels.push("Stage: early-stage or startup businesses");
    }
  }
  return labels;
}

export function hardLimitSummary(limits: HardEligibilityLimits): string {
  return hardLimitLabels(limits).join(" · ");
}
